import { themeService } from '../theme/index.js';
import { settingsService } from '../settings/index.js';
import {
    normalizeWindowsColorAutoPresetSettings,
    readWindowsColorAutoPresetSettings
} from './windowsColorAutoPresetSettings.js';
import { createWindowsColorBridgeService } from './windowsColorBridgeService.js';
import { createWindowsAppearanceSessionCoordinator } from './windowsAppearanceSessionCoordinator.js';

const SETTINGS_ID = 'windows.color-auto-presets';
const RECONNECT_INTERVAL_MS = 15000;

export const WINDOWS_COLOR_PENDING_RESTORE_STORAGE_KEY =
    'crayonshell.windowsColorAutoPresets.pendingRestore.v2';
export const LEGACY_WINDOWS_COLOR_PENDING_RESTORE_STORAGE_KEY =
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
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
        return Object.freeze({ appearance: true, taskbar: true });
    }

    if (value.version === 2
        && typeof value.appearance === 'boolean'
        && typeof value.taskbar === 'boolean') {
        return Object.freeze({
            appearance: value.appearance,
            taskbar: value.taskbar
        });
    }

    // Version 1 used "accent" for the entire native Accent session. The
    // unified appearance session now owns both Windows mode and Accent.
    if (value.version === 1
        && typeof value.accent === 'boolean'
        && typeof value.taskbar === 'boolean') {
        return Object.freeze({
            appearance: value.accent,
            taskbar: value.taskbar
        });
    }

    return Object.freeze({ appearance: true, taskbar: true });
}

export function readWindowsColorPendingRestoreState(storageOverride) {
    const storage = resolveStorage(storageOverride);
    try {
        const currentRaw = storage?.getItem(WINDOWS_COLOR_PENDING_RESTORE_STORAGE_KEY);
        if (currentRaw) return normalizeWindowsColorPendingRestoreState(JSON.parse(currentRaw));

        const legacyRaw = storage?.getItem(LEGACY_WINDOWS_COLOR_PENDING_RESTORE_STORAGE_KEY);
        if (legacyRaw) return normalizeWindowsColorPendingRestoreState(JSON.parse(legacyRaw));

        return Object.freeze({ appearance: false, taskbar: false });
    } catch {
        // If storage is readable only partially, err on the side of recovery.
        return Object.freeze({ appearance: true, taskbar: true });
    }
}

export function writeWindowsColorPendingRestoreState(value, storageOverride) {
    const storage = resolveStorage(storageOverride);
    if (!storage || typeof storage.setItem !== 'function') {
        throw new Error('No hay almacenamiento local para guardar la marca de restauración de Windows.');
    }
    const state = normalizeWindowsColorPendingRestoreState({
        version: 2,
        appearance: value?.appearance === true,
        taskbar: value?.taskbar === true
    });
    if (!state.appearance && !state.taskbar) {
        if (typeof storage.removeItem === 'function') {
            storage.removeItem(WINDOWS_COLOR_PENDING_RESTORE_STORAGE_KEY);
        } else {
            storage.setItem(WINDOWS_COLOR_PENDING_RESTORE_STORAGE_KEY, JSON.stringify({
                version: 2, appearance: false, taskbar: false
            }));
        }
    } else {
        storage.setItem(WINDOWS_COLOR_PENDING_RESTORE_STORAGE_KEY, JSON.stringify({
            version: 2,
            appearance: state.appearance,
            taskbar: state.taskbar
        }));
    }
    if (typeof storage.removeItem === 'function') {
        storage.removeItem(LEGACY_WINDOWS_COLOR_PENDING_RESTORE_STORAGE_KEY);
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
        mode: null,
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
        method: 'appearance',
        mode: preset.mode,
        color: preset.color,
        accentColor: preset.color,
        reason: null
    });
}

export function createWindowsColorAutoPresetsController({
    bridgeService = createWindowsColorBridgeService(),
    getThemeSnapshot = () => themeService.getSnapshot(),
    subscribeThemeUpdates = (listener) => themeService.subscribe(listener),
    getSettings = () => readWindowsColorAutoPresetSettings(),
    subscribeSettings = null,
    sessionCoordinator = null,
    storage,
    setIntervalFn = globalThis.setInterval?.bind(globalThis),
    clearIntervalFn = globalThis.clearInterval?.bind(globalThis),
    reconnectIntervalMs = RECONNECT_INTERVAL_MS,
} = {}) {
    const appearanceCoordinator = sessionCoordinator
        || createWindowsAppearanceSessionCoordinator({ bridgeService });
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
        appearance: appearanceCoordinator.getState(),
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
            appearance: appearanceCoordinator.getState(),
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
            appearance: { ...state.appearance },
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
        return pendingRestore.appearance || pendingRestore.taskbar;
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
                status: pendingRestore.appearance ? 'restore-pending' : 'inactive',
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
            return subsystem === 'appearance'
                ? { status: 'inactive', color: null, error: null }
                : { status: 'inactive', color: null, alpha: target.taskbarAlpha, error: null };
        }

        try {
            const response = subsystem === 'appearance'
                ? await appearanceCoordinator.restore({ force: true })
                : await bridgeService.restoreTaskbar();
            if (generation !== sequence) return { status: 'stale' };
            if (subsystem === 'appearance'
                && !['restored', 'restored-with-external-changes'].includes(response?.status)) {
                throw new Error(response?.error || 'Windows Bridge no confirmó la restauración de la apariencia.');
            }
            if (subsystem === 'taskbar'
                && response?.success !== true) {
                throw new Error(response?.error || response?.message || 'Taskbar Tint no confirmó su restauración.');
            }
            if (!clearManaged(subsystem)) {
                throw new Error('El sistema fue restaurado, pero no se pudo confirmar la limpieza de su marca pendiente.');
            }
            if (activeMethod === subsystem || (subsystem === 'appearance' && activeMethod === 'appearance')) {
                activeMethod = null;
            }
            return subsystem === 'appearance'
                ? {
                    status: response.status,
                    color: null,
                    mode: null,
                    response,
                    error: null
                }
                : { status: 'restored', color: null, alpha: target.taskbarAlpha, response, error: null };
        } catch (error) {
            return subsystem === 'appearance'
                ? { status: 'error', color: null, mode: null, error: error?.message || String(error) }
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
        const accent = await restoreManagedSubsystem(target, generation, 'appearance');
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

    async function applySelectedSubsystem(target, generation) {
        if (target.method !== 'appearance') {
            return restoreManagedSubsystems(target, generation);
        }

        // Reconcile Taskbar Tint sessions created by an older build before
        // the unified native appearance session takes ownership.
        const legacyTaskbar = await restoreManagedSubsystem(target, generation, 'taskbar');
        if (generation !== sequence) return getState();
        if (legacyTaskbar.status === 'error') {
            return publish({
                status: 'partial',
                themeId: target.themeId,
                accent: {
                    status: 'blocked',
                    mode: target.mode,
                    color: target.color,
                    error: 'No se aplicó la apariencia porque una sesión anterior de Taskbar Tint no pudo restaurarse.'
                },
                taskbar: legacyTaskbar
            });
        }

        // Keep the durable marker set across mode/color transitions. The
        // Bridge owns the first baseline and updates only its expected values.
        if (!markManaged('appearance')) {
            return publish({
                status: 'partial',
                themeId: target.themeId,
                accent: {
                    status: 'error',
                    mode: target.mode,
                    color: target.color,
                    error: 'No se puede aplicar la apariencia sin guardar primero su marca de restauración.'
                },
                taskbar: legacyTaskbar
            });
        }

        activeMethod = 'appearance';
        const selected = await appearanceCoordinator.apply({
            mode: target.mode,
            color: target.color
        });
        if (generation !== sequence) return getState();
        const applied = selected.status === 'applied';
        return publish({
            status: applied ? 'active' : 'partial',
            themeId: target.themeId,
            accent: {
                status: applied ? 'applied' : selected.status || 'error',
                mode: target.mode,
                color: target.color,
                response: selected.response || null,
                error: selected.error || null
            },
            taskbar: legacyTaskbar
        });
    }

    function shouldContactBridge(target) {
        // Do not discover the local service for themes without a user rule.
        // A durable restore marker is the only exception while no rule is active.
        return target.enabled || hasPendingRestore();
    }

    function hasActiveIntent(target) {
        if (!target?.enabled || target.method !== 'appearance'
            || state.status !== 'active'
            || state.themeId !== target.themeId
            || activeMethod !== 'appearance'
            || !pendingRestore.appearance) {
            return false;
        }

        return state.accent?.mode === target.mode
            && state.accent?.color === target.color;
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
                    status: target.method === 'appearance' ? 'pending'
                        : pendingRestore.appearance ? 'restore-pending' : 'inactive',
                    mode: target.method === 'appearance' ? target.mode : null,
                    color: target.method === 'appearance' ? target.color : null,
                    error: connection.error
                },
                taskbar: {
                    status: 'inactive',
                    color: null,
                    alpha: 255,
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
        if (!wasConnected || (!target.enabled && state.status === 'partial')) {
            // Retry failed restores for inactive targets even when the HTTP
            // service stayed connected. Do not automatically repeat a failed
            // apply while an active user rule is still selected.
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

        const legacyTaskbar = {
            status: 'legacy-disabled',
            supported: false,
            data: null,
            error: null
        };

        if (!connection?.connected) {
            const error = connection?.error || 'Windows Bridge no está conectado.';
            return publish({
                capabilities: {
                    accent: { status: 'unavailable', supported: false, data: null, error },
                    taskbar: legacyTaskbar
                },
                diagnosticsCheckedAt: new Date().toISOString()
            });
        }

        let accent;
        try {
            const [capabilities, status] = await Promise.all([
                bridgeService.queryWindowsAppearanceCapabilities(),
                bridgeService.queryWindowsAppearanceStatus()
            ]);
            accent = {
                status: capabilities?.supported === true ? 'available'
                    : capabilities?.supported === false ? 'unsupported' : 'unknown',
                supported: capabilities?.supported === true ? true
                    : capabilities?.supported === false ? false : null,
                data: { capabilities, status },
                error: capabilities?.supported === false
                    ? capabilities.reason || capabilities.message
                        || 'Windows Bridge no admite los dos modos de apariencia en este entorno.'
                    : null
            };
        } catch (error) {
            accent = {
                status: 'error',
                supported: null,
                data: null,
                error: error?.message || String(error)
            };
        }

        return publish({
            capabilities: { accent, taskbar: legacyTaskbar },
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
        if (typeof appearanceCoordinator.subscribe === 'function') {
            unsubscribers.push(appearanceCoordinator.subscribe((appearance) => {
                publish({ appearance });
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
        appearanceCoordinator.stop?.();
    }

    return Object.freeze({
        start,
        stop,
        sync: scheduleSync,
        refreshDiagnostics,
        getState,
        subscribe,
        appearanceCoordinator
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
