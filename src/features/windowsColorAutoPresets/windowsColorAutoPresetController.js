import { themeService } from '../theme/index.js';
import { settingsService } from '../settings/index.js';
import {
    normalizeWindowsColorAutoPresetSettings,
    readWindowsColorAutoPresetSettings
} from './windowsColorAutoPresetSettings.js';
import { normalizeWindowsColorHex } from './windowsColorValue.js';
import { createWindowsColorBridgeService } from './windowsColorBridgeService.js';

const SETTINGS_ID = 'windows.color-auto-presets';
const RECONNECT_INTERVAL_MS = 15000;
const TASKBAR_STATUS_POLL_INTERVAL_MS = 1000;
const TASKBAR_STATUS_POLL_TIMEOUT_MS = 105000;
const TASKBAR_PENDING_STATES = new Set(['injecting', 'waiting-for-taskbar', 'restoring']);

export const WINDOWS_COLOR_PENDING_RESTORE_STORAGE_KEY =
    'crayonshell.windowsColorAutoPresets.pendingRestore.v1';

function resolveStorage(storageOverride) {
    if (storageOverride !== undefined) return storageOverride;
    try {
        return globalThis.localStorage || null;
    } catch {
        return null;
    }
}

export function normalizeWindowsColorPendingRestoreState(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)
        || value.version !== 1
        || typeof value.accent !== 'boolean'
        || typeof value.taskbar !== 'boolean') {
        // A damaged marker must be handled conservatively. A restore against
        // an inactive provider is idempotent, whereas forgetting a real marker
        // could abandon a global Windows change.
        return Object.freeze({ accent: true, taskbar: true });
    }
    return Object.freeze({
        accent: value.accent,
        taskbar: value.taskbar
    });
}

export function readWindowsColorPendingRestoreState(storageOverride) {
    const storage = resolveStorage(storageOverride);
    try {
        const raw = storage?.getItem(WINDOWS_COLOR_PENDING_RESTORE_STORAGE_KEY);
        if (!raw) return Object.freeze({ accent: false, taskbar: false });
        return normalizeWindowsColorPendingRestoreState(JSON.parse(raw));
    } catch {
        // If storage is readable only partially, err on the side of recovery.
        return Object.freeze({ accent: true, taskbar: true });
    }
}

export function writeWindowsColorPendingRestoreState(value, storageOverride) {
    const storage = resolveStorage(storageOverride);
    if (!storage || typeof storage.setItem !== 'function') {
        throw new Error('No hay almacenamiento local para guardar la marca de restauración de Windows.');
    }
    const state = normalizeWindowsColorPendingRestoreState({
        version: 1,
        accent: value?.accent === true,
        taskbar: value?.taskbar === true
    });
    if (!state.accent && !state.taskbar) {
        if (typeof storage.removeItem === 'function') {
            storage.removeItem(WINDOWS_COLOR_PENDING_RESTORE_STORAGE_KEY);
        } else {
            storage.setItem(WINDOWS_COLOR_PENDING_RESTORE_STORAGE_KEY, JSON.stringify({
                version: 1, accent: false, taskbar: false
            }));
        }
    } else {
        storage.setItem(WINDOWS_COLOR_PENDING_RESTORE_STORAGE_KEY, JSON.stringify({
            version: 1,
            accent: state.accent,
            taskbar: state.taskbar
        }));
    }
    return state;
}

export function resolveWindowsColorAutoPresetTarget(themeSnapshot, settingsValue) {
    const settings = normalizeWindowsColorAutoPresetSettings(settingsValue);
    const theme = themeSnapshot?.activeTheme
        || themeSnapshot?.themes?.find((item) => item.id === themeSnapshot?.activeThemeId)
        || null;
    const themeId = String(theme?.id || '').toLowerCase();
    const isDefaultTheme = themeId === 'default'
        || (Boolean(themeId)
            && themeId === String(themeSnapshot?.defaultThemeId || 'default').toLowerCase());

    const base = {
        featureEnabled: settings.enabled,
        enabled: false,
        themeId: themeId || null,
        method: null,
        color: null,
        alpha: 255,
        accentColor: null,
        taskbarColor: null,
        taskbarAlpha: 255,
        reason: null
    };

    if (!theme) return Object.freeze({ ...base, reason: 'theme-unavailable' });
    if (isDefaultTheme) return Object.freeze({ ...base, reason: 'default-theme' });
    if (!settings.enabled) return Object.freeze({ ...base, reason: 'disabled' });

    const preset = settings.presets[themeId];
    if (!preset) return Object.freeze({ ...base, reason: 'no-preset' });

    return Object.freeze({
        ...base,
        enabled: true,
        method: 'taskbar',
        color: preset.color,
        alpha: preset.alpha,
        accentColor: null,
        taskbarColor: preset.color,
        taskbarAlpha: preset.alpha,
        reason: null
    });
}

export function createWindowsColorAutoPresetsController({
    bridgeService = createWindowsColorBridgeService(),
    getThemeSnapshot = () => themeService.getSnapshot(),
    subscribeThemeUpdates = (listener) => themeService.subscribe(listener),
    getSettings = () => readWindowsColorAutoPresetSettings(),
    subscribeSettings = null,
    storage,
    setIntervalFn = globalThis.setInterval?.bind(globalThis),
    clearIntervalFn = globalThis.clearInterval?.bind(globalThis),
    reconnectIntervalMs = RECONNECT_INTERVAL_MS,
    taskbarStatusPollIntervalMs = TASKBAR_STATUS_POLL_INTERVAL_MS,
    taskbarStatusPollTimeoutMs = TASKBAR_STATUS_POLL_TIMEOUT_MS,
    delayFn = (milliseconds) => new Promise((resolve) => globalThis.setTimeout(resolve, milliseconds))
} = {}) {
    const pendingStorage = resolveStorage(storage);
    let pendingRestore = readWindowsColorPendingRestoreState(pendingStorage);
    let started = false;
    let sequence = 0;
    let queue = Promise.resolve();
    let intervalId = null;
    let syncInProgress = false;
    let connectionCheckInProgress = false;
    let lastIntentSignature = null;
    // Tracks the destination applied by this controller instance. Durable
    // markers found at startup are restored before a fresh rule is activated.
    let activeMethod = null;
    let state = {
        status: 'idle',
        themeId: null,
        accent: { status: 'idle', color: null, error: null },
        taskbar: { status: 'idle', color: null, alpha: 255, error: null },
        pendingRestore: { ...pendingRestore },
        capabilities: {
            accent: { status: 'unknown', supported: null, data: null, error: null },
            taskbar: { status: 'unknown', supported: null, data: null, error: null }
        },
        diagnosticsCheckedAt: null,
        bridge: bridgeService.getSnapshot(),
        updatedAt: null
    };
    const listeners = new Set();
    const unsubscribers = [];

    function publish(patch) {
        state = {
            ...state,
            ...patch,
            pendingRestore: { ...pendingRestore },
            bridge: bridgeService.getSnapshot(),
            updatedAt: new Date().toISOString()
        };
        for (const listener of listeners) {
            try {
                listener(getState());
            } catch (error) {
                console.error('[Windows Color Auto Presets] Error notificando el estado.', error);
            }
        }
        return getState();
    }

    function getState() {
        return {
            ...state,
            accent: { ...state.accent },
            taskbar: { ...state.taskbar },
            pendingRestore: { ...pendingRestore },
            capabilities: {
                accent: { ...state.capabilities.accent },
                taskbar: { ...state.capabilities.taskbar }
            },
            bridge: { ...state.bridge }
        };
    }

    function subscribe(listener) {
        if (typeof listener !== 'function') {
            throw new TypeError('El suscriptor de Windows Color Auto Presets debe ser una función.');
        }
        listeners.add(listener);
        return () => listeners.delete(listener);
    }

    function persistPendingRestore(nextState) {
        try {
            const saved = writeWindowsColorPendingRestoreState(nextState, pendingStorage);
            pendingRestore = saved;
            state = { ...state, pendingRestore: { ...saved } };
            return true;
        } catch (error) {
            console.error('[Windows Color Auto Presets] No se pudo guardar la recuperación pendiente.', error);
            return false;
        }
    }

    function markManaged(subsystem) {
        if (pendingRestore[subsystem]) return true;
        return persistPendingRestore({
            ...pendingRestore,
            [subsystem]: true
        });
    }

    function clearManaged(subsystem) {
        if (!pendingRestore[subsystem]) return true;
        return persistPendingRestore({
            ...pendingRestore,
            [subsystem]: false
        });
    }

    function readTarget() {
        let settings = getSettings();
        if (settings && typeof settings.then === 'function') {
            throw new Error('La configuración de Windows Color Auto Presets debe leerse de forma síncrona.');
        }
        settings = normalizeWindowsColorAutoPresetSettings(settings);
        return resolveWindowsColorAutoPresetTarget(getThemeSnapshot(), settings);
    }

    function hasPendingRestore() {
        return pendingRestore.accent || pendingRestore.taskbar;
    }

    function publishInactive(target) {
        const status = target.reason === 'default-theme' ? 'default-theme'
            : target.reason === 'no-preset' ? 'no-preset'
                : target.reason === 'theme-unavailable' ? 'inactive'
                    : 'disabled';
        return publish({
            status,
            themeId: target.themeId,
            accent: {
                status: pendingRestore.accent ? 'restore-pending' : 'inactive',
                color: null,
                error: null
            },
            taskbar: {
                status: pendingRestore.taskbar ? 'restore-pending' : 'inactive',
                color: null,
                alpha: 255,
                error: null
            }
        });
    }

    async function restoreManagedSubsystem(target, generation, subsystem) {
        if (!pendingRestore[subsystem]) {
            return subsystem === 'accent'
                ? { status: 'inactive', color: null, error: null }
                : { status: 'inactive', color: null, alpha: target.taskbarAlpha, error: null };
        }

        try {
            const response = subsystem === 'accent'
                ? await bridgeService.restoreAccent()
                : await bridgeService.restoreTaskbar();
            if (generation !== sequence) return { status: 'stale' };
            if (!clearManaged(subsystem)) {
                throw new Error('El sistema fue restaurado, pero no se pudo confirmar la limpieza de su marca pendiente.');
            }
            if (activeMethod === subsystem) activeMethod = null;
            return subsystem === 'accent'
                ? { status: 'restored', color: null, response, error: null }
                : { status: 'restored', color: null, alpha: target.taskbarAlpha, response, error: null };
        } catch (error) {
            return subsystem === 'accent'
                ? { status: 'error', color: null, error: error?.message || String(error) }
                : {
                    status: 'error',
                    color: null,
                    alpha: target.taskbarAlpha,
                    error: error?.message || String(error)
                };
        }
    }

    async function restoreManagedSubsystems(target, generation) {
        // Restore sequentially. A prior session can leave one or both durable
        // markers set; never overlap native ownership transitions.
        const accent = await restoreManagedSubsystem(target, generation, 'accent');
        if (generation !== sequence) return getState();
        const taskbar = await restoreManagedSubsystem(target, generation, 'taskbar');
        if (generation !== sequence) return getState();

        const failed = accent.status === 'error' || taskbar.status === 'error';
        return publish({
            status: failed ? 'partial'
                : target.reason === 'default-theme' ? 'default-theme'
                    : target.reason === 'no-preset' ? 'no-preset' : 'disabled',
            themeId: target.themeId,
            accent,
            taskbar
        });
    }

    async function applyAccent(target, generation, supported) {
        if (!target.accentColor) {
            return restoreManagedSubsystem(target, generation, 'accent');
        }
        if (supported !== true) {
            if (pendingRestore.accent) {
                return restoreManagedSubsystem(target, generation, 'accent');
            }
            return {
                status: supported?.error ? 'error' : 'unsupported',
                color: target.accentColor,
                error: supported?.error?.message || null
            };
        }

        // Persist ownership before sending a request. The server may apply the
        // color even when WebView2 loses the response or closes unexpectedly.
        if (!markManaged('accent')) {
            return {
                status: 'error',
                color: target.accentColor,
                error: 'No se puede aplicar Accent sin guardar primero su marca de restauración.'
            };
        }

        activeMethod = 'accent';
        try {
            const response = await bridgeService.applyAccent(target.accentColor);
            if (generation !== sequence) return { status: 'stale' };
            return {
                status: response.status === 'deferred-by-focus' ? 'deferred' : 'applied',
                color: target.accentColor,
                response,
                error: null
            };
        } catch (error) {
            return {
                status: 'error',
                color: target.accentColor,
                error: error?.message || String(error)
            };
        }
    }

    async function waitForTaskbarResult(initialResponse, generation) {
        if (!TASKBAR_PENDING_STATES.has(initialResponse?.state)
            || typeof bridgeService.queryTaskbarStatus !== 'function') {
            return initialResponse;
        }

        const expectedJobId = Number(initialResponse.jobId) || 0;
        const interval = Math.max(50, Number(taskbarStatusPollIntervalMs) || TASKBAR_STATUS_POLL_INTERVAL_MS);
        const timeout = Math.max(interval, Number(taskbarStatusPollTimeoutMs) || TASKBAR_STATUS_POLL_TIMEOUT_MS);
        const maxAttempts = Math.ceil(timeout / interval);
        let latest = initialResponse;

        for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
            if (generation !== sequence) return { state: 'stale' };
            await delayFn(interval);
            if (generation !== sequence) return { state: 'stale' };
            try {
                const observed = await bridgeService.queryTaskbarStatus();
                if (expectedJobId > 0 && Number(observed?.jobId) !== expectedJobId) continue;
                latest = observed;
            } catch (error) {
                return { ...latest, state: 'error', error: error?.message || String(error) };
            }
            if (!TASKBAR_PENDING_STATES.has(latest?.state)) return latest;
        }

        return {
            ...latest,
            state: 'timeout',
            error: 'Windows Bridge no confirmó la aplicación del color de la barra de tareas dentro del tiempo esperado.'
        };
    }

    async function applyTaskbar(target, generation, supported) {
        if (!target.taskbarColor) {
            return restoreManagedSubsystem(target, generation, 'taskbar');
        }
        if (supported !== true) {
            if (pendingRestore.taskbar) {
                return restoreManagedSubsystem(target, generation, 'taskbar');
            }
            const message = supported?.externalTranslucentTbConflict
                ? 'Se detectó una instancia externa de TranslucentTB; Taskbar Tint no modificará la barra.'
                : supported?.explorerFound === false
                    ? 'No se encontró la ventana de Explorer que contiene la barra de tareas.'
                    : supported?.error?.message || supported?.reason || 'El proveedor Taskbar Tint no es compatible con este entorno.';
            return {
                status: supported?.externalTranslucentTbConflict ? 'external-conflict'
                    : supported?.explorerFound === false ? 'explorer-unavailable'
                        : supported?.error ? 'error' : 'unsupported',
                color: target.taskbarColor,
                alpha: target.taskbarAlpha,
                error: message
            };
        }

        if (!markManaged('taskbar')) {
            return {
                status: 'error',
                color: target.taskbarColor,
                alpha: target.taskbarAlpha,
                error: 'No se puede aplicar Taskbar Tint sin guardar primero su marca de restauración.'
            };
        }

        activeMethod = 'taskbar';
        try {
            const accepted = await bridgeService.applyTaskbar(
                target.taskbarColor, target.taskbarAlpha
            );
            if (generation !== sequence) return { status: 'stale' };
            const response = await waitForTaskbarResult(accepted, generation);
            if (generation !== sequence || response?.state === 'stale') return { status: 'stale' };
            const failures = {
                unsupported: Number(response?.taskbarCount) === 0
                    ? 'Explorer no expuso el elemento XAML Taskbar.TaskbarFrame/BackgroundFill; no se pudo aplicar el color.'
                    : 'El entorno de Windows no admite Taskbar Tint.',
                'external-conflict': 'Se detectó una instancia externa de TranslucentTB; la barra no se modificó.',
                'explorer-unavailable': 'No se pudo localizar la instancia de Explorer que contiene la barra de tareas.',
                timeout: response?.error || 'No se confirmó la aplicación del color de la barra de tareas.',
                error: Number(response?.win32Error) === 1460
                    ? 'Windows Agent agotó la espera de comunicación con Explorer/TAP (Win32 1460). Revisa el Registro de Aplicación del Visor de eventos para identificar la operación nativa que no respondió.'
                    : response?.error || 'Explorer rechazó la operación de Taskbar Tint.'
            };
            const win32Diagnostic = Number(response?.win32Error) > 0
                ? ' (Win32 ' + response.win32Error + ')'
                : '';
            return {
                status: response.state === 'applied' ? 'applied' : response.state || 'accepted',
                color: target.taskbarColor,
                alpha: target.taskbarAlpha,
                response,
                error: (failures[response?.state] || response?.error || null)
                    ? (failures[response?.state] || response?.error) + win32Diagnostic
                    : null
            };
        } catch (error) {
            return {
                status: 'error',
                color: target.taskbarColor,
                alpha: target.taskbarAlpha,
                error: error?.message || String(error)
            };
        }
    }

    async function applySelectedSubsystem(target, generation) {
        const method = target.method;
        if (method !== 'accent' && method !== 'taskbar') {
            return restoreManagedSubsystems(target, generation);
        }

        // A theme can select a different destination than the previous theme.
        // Restore the old destination and confirm ownership release before the
        // new destination is allowed to apply anything.
        const inactiveSubsystem = method === 'accent' ? 'taskbar' : 'accent';
        const inactive = await restoreManagedSubsystem(target, generation, inactiveSubsystem);
        if (generation !== sequence) return getState();

        const selectedIsBlocked = inactive.status === 'error';
        if (selectedIsBlocked) {
            const selected = method === 'accent'
                ? {
                    status: 'blocked',
                    color: target.color,
                    error: 'No se aplicó Accent: primero debe confirmarse la restauración de la barra de tareas.'
                }
                : {
                    status: 'blocked',
                    color: target.color,
                    alpha: target.alpha,
                    error: 'No se aplicó la barra de tareas: primero debe confirmarse la restauración de Accent.'
                };
            return publish({
                status: 'partial',
                themeId: target.themeId,
                accent: method === 'accent' ? selected : inactive,
                taskbar: method === 'taskbar' ? selected : inactive
            });
        }

        // A durable marker without an in-memory owner belongs to an earlier
        // controller instance. Restore it before starting a new application
        // session on the same destination.
        if (pendingRestore[method] && activeMethod !== method) {
            const staleSelected = await restoreManagedSubsystem(target, generation, method);
            if (generation !== sequence) return getState();
            if (staleSelected.status === 'error') {
                const blocked = method === 'accent'
                    ? {
                        status: 'blocked',
                        color: target.color,
                        error: 'No se aplicó Accent porque su sesión anterior aún no fue restaurada.'
                    }
                    : {
                        status: 'blocked',
                        color: target.color,
                        alpha: target.alpha,
                        error: 'No se aplicó la barra de tareas porque su sesión anterior aún no fue restaurada.'
                    };
                return publish({
                    status: 'partial',
                    themeId: target.themeId,
                    accent: method === 'accent' ? blocked : staleSelected,
                    taskbar: method === 'taskbar' ? blocked : staleSelected
                });
            }
        }

        let supported;
        try {
            const capabilities = method === 'accent'
                ? await bridgeService.queryAccentCapabilities()
                : await bridgeService.queryTaskbarCapabilities();
            supported = capabilities?.supported === true
                ? true
                : method === 'taskbar' ? capabilities : false;
        } catch (error) {
            supported = { error };
        }
        if (generation !== sequence) return getState();

        const selected = method === 'accent'
            ? await applyAccent(target, generation, supported)
            : await applyTaskbar(target, generation, supported);
        if (generation !== sequence || selected.status === 'stale') return getState();
        if (pendingRestore[method]) activeMethod = method;

        const accent = method === 'accent' ? selected : inactive;
        const taskbar = method === 'taskbar' ? selected : inactive;
        const hasError = selected.status === 'error' || selected.status === 'blocked';
        const hasUnsupported = ['unsupported', 'external-conflict', 'explorer-unavailable', 'timeout']
            .includes(selected.status);
        return publish({
            status: hasError ? 'partial' : hasUnsupported ? 'unsupported' : 'active',
            themeId: target.themeId,
            accent,
            taskbar
        });
    }

    function shouldContactBridge(target) {
        // Do not discover the local service for themes without a user rule.
        // A durable restore marker is the only exception while no rule is active.
        return target.enabled || hasPendingRestore();
    }

    function hasActiveIntent(target) {
        if (!target?.enabled || !['accent', 'taskbar'].includes(target.method)
            || state.status !== 'active'
            || state.themeId !== target.themeId
            || activeMethod !== target.method
            || !pendingRestore[target.method]) {
            return false;
        }

        const selected = target.method === 'accent' ? state.accent : state.taskbar;
        if (selected?.color !== target.color) return false;
        return target.method !== 'taskbar'
            || Number(selected?.alpha) === Number(target.alpha);
    }

    function scheduleSyncIfIntentChanged() {
        try {
            const signature = JSON.stringify(readTarget());
            if (signature === lastIntentSignature) return Promise.resolve(getState());
        } catch {
            // Let syncNow publish the actual target-resolution error.
        }
        return scheduleSync();
    }

    async function syncNow(generation) {
        if (generation !== sequence) return getState();
        let target;
        try {
            target = readTarget();
        } catch (error) {
            return publish({
                status: 'error',
                accent: { ...state.accent, error: error?.message || String(error) },
                taskbar: { ...state.taskbar, error: error?.message || String(error) }
            });
        }

        if (!shouldContactBridge(target)) {
            lastIntentSignature = JSON.stringify(target);
            return publishInactive(target);
        }

        const signature = JSON.stringify(target);
        if (signature === lastIntentSignature && bridgeService.getSnapshot().connected
            && hasActiveIntent(target)) {
            return getState();
        }
        lastIntentSignature = signature;

        let connection;
        try {
            connection = await bridgeService.connect();
        } catch (error) {
            connection = {
                connected: false,
                status: 'unavailable',
                error: error?.message || String(error)
            };
        }
        if (generation !== sequence) return getState();
        if (!connection.connected) {
            return publish({
                status: 'unavailable',
                themeId: target.themeId,
                accent: {
                    status: target.method === 'accent' ? 'pending'
                        : pendingRestore.accent ? 'restore-pending' : 'inactive',
                    color: target.method === 'accent' ? target.color : null,
                    error: connection.error
                },
                taskbar: {
                    status: target.method === 'taskbar' ? 'pending'
                        : pendingRestore.taskbar ? 'restore-pending' : 'inactive',
                    color: target.method === 'taskbar' ? target.color : null,
                    alpha: target.method === 'taskbar' ? target.alpha : 255,
                    error: connection.error
                }
            });
        }

        if (!target.enabled) return restoreManagedSubsystems(target, generation);

        const result = await applySelectedSubsystem(target, generation);
        if (result.status === 'partial' || result.status === 'unsupported') {
            lastIntentSignature = null;
        }
        return result;
    }

    function scheduleSync() {
        if (!started) return Promise.resolve(getState());
        const generation = ++sequence;
        queue = queue.catch(() => undefined).then(async () => {
            syncInProgress = true;
            try {
                return await syncNow(generation);
            } finally {
                syncInProgress = false;
            }
        });
        return queue;
    }

    async function checkConnection() {
        if (syncInProgress || connectionCheckInProgress) return getState();
        connectionCheckInProgress = true;
        try {
        let target;
        try {
            target = readTarget();
        } catch (error) {
            return publish({
                status: 'error',
                accent: { ...state.accent, error: error?.message || String(error) },
                taskbar: { ...state.taskbar, error: error?.message || String(error) }
            });
        }

        // Do not touch the loopback service until the user has opted in, or
        // the previous WebView session left a durable restore marker.
        if (!shouldContactBridge(target)) {
            if (state.status !== 'disabled' && state.status !== 'default-theme'
                && state.status !== 'no-preset' && state.status !== 'inactive') {
                return scheduleSync();
            }
            return getState();
        }

        const wasConnected = bridgeService.getSnapshot().connected === true;
        let connection;
        try {
            connection = await bridgeService.connect();
        } catch (error) {
            connection = {
                connected: false,
                status: 'unavailable',
                error: error?.message || String(error)
            };
        }
        if (!connection.connected) {
            lastIntentSignature = null;
            return publish({ status: 'unavailable', bridge: connection });
        }
        if (!wasConnected) {
            lastIntentSignature = null;
            return scheduleSync();
        }
        return getState();
        } finally {
            connectionCheckInProgress = false;
        }
    }

    async function refreshDiagnostics() {
        let connection;
        try {
            connection = await bridgeService.connect({ force: true });
        } catch (error) {
            connection = {
                connected: false,
                status: 'unavailable',
                error: error?.message || String(error)
            };
        }

        if (!connection?.connected) {
            const error = connection?.error || 'Windows Bridge no está conectado.';
            const unavailable = {
                status: 'unavailable',
                supported: false,
                data: null,
                error
            };
            return publish({
                capabilities: {
                    accent: { ...unavailable },
                    taskbar: { ...unavailable }
                },
                diagnosticsCheckedAt: new Date().toISOString()
            });
        }

        async function inspectCapability(query) {
            try {
                const data = await query();
                const supported = data?.supported === true;
                return {
                    status: supported ? 'available'
                        : data?.supported === false ? 'unsupported' : 'unknown',
                    supported: data?.supported === true ? true
                        : data?.supported === false ? false : null,
                    data,
                    error: data?.supported === false
                        ? data.reason || data.message || 'El proveedor no admite este subsistema.'
                        : null
                };
            } catch (error) {
                return {
                    status: 'error',
                    supported: null,
                    data: null,
                    error: error?.message || String(error)
                };
            }
        }

        const [accent, taskbar] = await Promise.all([
            inspectCapability(() => bridgeService.queryAccentCapabilities()),
            inspectCapability(() => bridgeService.queryTaskbarCapabilities())
        ]);

        return publish({
            capabilities: { accent, taskbar },
            diagnosticsCheckedAt: new Date().toISOString()
        });
    }

    function start() {
        if (started) {
            scheduleSync();
            return () => stop();
        }
        started = true;
        unsubscribers.push(subscribeThemeUpdates(() => {
            scheduleSyncIfIntentChanged();
        }));
        if (typeof subscribeSettings === 'function') {
            unsubscribers.push(subscribeSettings(() => {
                scheduleSyncIfIntentChanged();
            }));
        }
        if (typeof bridgeService.subscribe === 'function') {
            unsubscribers.push(bridgeService.subscribe(() => {
                publish({ bridge: bridgeService.getSnapshot() });
            }));
        }
        scheduleSync();
        if (typeof setIntervalFn === 'function') {
            intervalId = setIntervalFn(() => checkConnection(), reconnectIntervalMs);
        }
        return () => stop();
    }

    function stop() {
        while (unsubscribers.length) {
            try {
                unsubscribers.pop()?.();
            } catch {
                // Dispose remaining subscriptions even if one fails.
            }
        }
        if (intervalId !== null && typeof clearIntervalFn === 'function') {
            clearIntervalFn(intervalId);
        }
        intervalId = null;
        started = false;
        sequence += 1;
        lastIntentSignature = null;
    }

    return Object.freeze({
        start,
        stop,
        sync: scheduleSync,
        refreshDiagnostics,
        getState,
        subscribe
    });
}

export const windowsColorAutoPresetController = createWindowsColorAutoPresetsController({
    getSettings: () => settingsService.getSettings(SETTINGS_ID),
    subscribeSettings: (listener) => settingsService.subscribe((event) => {
        if (event?.type === 'settings-applied'
            && event.providerIds?.includes(SETTINGS_ID)) listener(event);
    })
});

export function startWindowsColorAutoPresetsController() {
    return windowsColorAutoPresetController.start();
}
