import {
    getEffectiveThemeAutoPresetSnapshot,
    subscribeThemeAutoPresetState
} from '../themeAutoPreset/themeAutoPresetController.js';
import { settingsService } from '../settings/index.js';
import {
    normalizeWindowsColorAutoPresetSettings,
    readWindowsColorAutoPresetSettings
} from './windowsColorAutoPresetSettings.js';
import { normalizeWindowsColorHex } from './windowsColorValue.js';
import { createWindowsColorBridgeService } from './windowsColorBridgeService.js';
import { windowsColorAutoPresetDiagnostics } from './windowsColorAutoPresetDiagnostics.js';

const SETTINGS_ID = 'windows.color-auto-presets';
const RECONNECT_INTERVAL_MS = 15000;
const TASKBAR_STATUS_POLL_INTERVAL_MS = 1000;
const TASKBAR_STATUS_POLL_TIMEOUT_MS = 105000;
const TASKBAR_PENDING_STATES = new Set(['injecting', 'waiting-for-taskbar', 'restoring']);
const DEFERRED_ACCENT_RETRY_BASE_DELAY_MS = 250;
const DEFERRED_ACCENT_RETRY_MAX_DELAY_MS = 2000;
const DEFERRED_ACCENT_RETRY_ATTEMPTS = 5;
const ACCENT_NOTIFICATION_DIAGNOSTICS_POLL_INTERVAL_MS = 100;
const ACCENT_NOTIFICATION_DIAGNOSTICS_POLL_TIMEOUT_MS = 15000;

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
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
        return Object.freeze({ accent: true, taskbar: true, appearance: true });
    }
    if (value.version === 1
        && typeof value.accent === 'boolean'
        && typeof value.taskbar === 'boolean') {
        return Object.freeze({
            accent: value.accent,
            taskbar: value.taskbar,
            appearance: false
        });
    }
    if (value.version !== 2
        || typeof value.accent !== 'boolean'
        || typeof value.taskbar !== 'boolean'
        || typeof value.appearance !== 'boolean') {
        return Object.freeze({ accent: true, taskbar: true, appearance: true });
    }
    return Object.freeze({
        accent: value.accent,
        taskbar: value.taskbar,
        appearance: value.appearance
    });
}

export function readWindowsColorPendingRestoreState(storageOverride) {
    const storage = resolveStorage(storageOverride);
    try {
        const raw = storage?.getItem(WINDOWS_COLOR_PENDING_RESTORE_STORAGE_KEY);
        if (!raw) return Object.freeze({ accent: false, taskbar: false, appearance: false });
        return normalizeWindowsColorPendingRestoreState(JSON.parse(raw));
    } catch {
        return Object.freeze({ accent: true, taskbar: true, appearance: true });
    }
}

export function writeWindowsColorPendingRestoreState(value, storageOverride) {
    const storage = resolveStorage(storageOverride);
    if (!storage || typeof storage.setItem !== 'function') {
        throw new Error('No hay almacenamiento local para guardar la marca de restauración de Windows.');
    }
    const state = normalizeWindowsColorPendingRestoreState({
        version: 2,
        accent: value?.accent === true,
        taskbar: value?.taskbar === true,
        appearance: value?.appearance === true
    });
    if (!state.accent && !state.taskbar && !state.appearance) {
        if (typeof storage.removeItem === 'function') {
            storage.removeItem(WINDOWS_COLOR_PENDING_RESTORE_STORAGE_KEY);
        } else {
            storage.setItem(WINDOWS_COLOR_PENDING_RESTORE_STORAGE_KEY, JSON.stringify({
                version: 2, accent: false, taskbar: false, appearance: false
            }));
        }
    } else {
        storage.setItem(WINDOWS_COLOR_PENDING_RESTORE_STORAGE_KEY, JSON.stringify({
            version: 2,
            accent: state.accent,
            taskbar: state.taskbar,
            appearance: state.appearance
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
        mode: null,
        appearanceMode: null,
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

    if (preset.mode === 'windows-light') {
        return Object.freeze({
            ...base,
            mode: 'windows-light',
            appearanceMode: 'light',
            enabled: true,
            method: 'accent',
            color: preset.color,
            accentColor: preset.color,
            taskbarColor: null,
            taskbarAlpha: 255,
            reason: null
        });
    }

    return Object.freeze({
        ...base,
        mode: 'custom-color',
        appearanceMode: 'dark',
        enabled: true,
        method: 'accent',
        color: preset.color,
        alpha: 255,
        accentColor: preset.color,
        taskbarColor: null,
        taskbarAlpha: 255,
        reason: null
    });
}

export function createWindowsColorAutoPresetsController({
    bridgeService = createWindowsColorBridgeService(),
    // Consume only the effective theme published after Theme Auto-Presets
    // has resolved the playback context, rather than observing an intermediate
    // ThemeService mutation during that resolution.
    getThemeSnapshot = getEffectiveThemeAutoPresetSnapshot,
    subscribeThemeUpdates = subscribeThemeAutoPresetState,
    getSettings = () => readWindowsColorAutoPresetSettings(),
    subscribeSettings = null,
    storage,
    setIntervalFn = globalThis.setInterval?.bind(globalThis),
    clearIntervalFn = globalThis.clearInterval?.bind(globalThis),
    reconnectIntervalMs = RECONNECT_INTERVAL_MS,
    taskbarStatusPollIntervalMs = TASKBAR_STATUS_POLL_INTERVAL_MS,
    taskbarStatusPollTimeoutMs = TASKBAR_STATUS_POLL_TIMEOUT_MS,
    deferredAccentRetryBaseDelayMs = DEFERRED_ACCENT_RETRY_BASE_DELAY_MS,
    deferredAccentRetryMaxDelayMs = DEFERRED_ACCENT_RETRY_MAX_DELAY_MS,
    maxDeferredAccentRetries = DEFERRED_ACCENT_RETRY_ATTEMPTS,
    diagnostics = windowsColorAutoPresetDiagnostics,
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
    let activeAppearanceMode = null;
    let deferredRetrySignature = null;
    let deferredRetryCount = 0;
    let state = {
        status: 'idle',
        themeId: null,
        accent: { status: 'idle', color: null, error: null },
        appearance: { status: 'idle', mode: null, error: null },
        taskbar: { status: 'idle', color: null, alpha: 255, error: null },
        pendingRestore: { ...pendingRestore },
        capabilities: {
            accent: { status: 'unknown', supported: null, data: null, error: null },
            appearance: { status: 'unknown', supported: null, data: null, error: null },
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
            appearance: { ...state.appearance },
            taskbar: { ...state.taskbar },
            pendingRestore: { ...pendingRestore },
            capabilities: {
                accent: { ...state.capabilities.accent },
                appearance: { ...state.capabilities.appearance },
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

    function recordDiagnostic(event, details = {}) {
        try {
            if (diagnostics?.getSnapshot?.().enabled !== true) return null;
            return diagnostics.record(event, {
                ...details,
                controllerGeneration: sequence
            });
        } catch (error) {
            console.warn('[Windows Color Auto Presets] No se pudo registrar el diagnóstico.', error);
            return null;
        }
    }

    async function traceBridgeOperation(operation, callback, details = {}) {
        const startedAt = Date.now();
        recordDiagnostic('bridge-request', { operation, ...details });
        try {
            const response = await callback();
            const durationMs = Math.max(0, Date.now() - startedAt);
            const responseStatus = String(response?.status || response?.state || '').toLowerCase();
            const failedResponseStatuses = new Set([
                'error', 'failed', 'timeout', 'unavailable',
                'unsupported', 'external-conflict', 'explorer-unavailable'
            ]);
            const operationSucceeded = response?.success !== false
                && response?.connected !== false
                && !failedResponseStatuses.has(responseStatus);
            recordDiagnostic('bridge-response', {
                operation,
                durationMs,
                success: operationSucceeded,
                response
            });
            if (response?.bridgeTrace) {
                recordDiagnostic('bridge-trace', {
                    operation,
                    durationMs,
                    trace: response.bridgeTrace
                });
            }
            if (Array.isArray(response?.operationTrace?.steps)) {
                recordDiagnostic('bridge-operation-steps', {
                    operation,
                    stepCount: response.operationTrace.stepCount,
                    steps: response.operationTrace.steps
                });
            }
            return response;
        } catch (error) {
            if (Array.isArray(error?.responsePayload?.operationTrace?.steps)) {
                recordDiagnostic('bridge-operation-steps', {
                    operation,
                    failed: true,
                    stepCount: error.responsePayload.operationTrace.stepCount,
                    steps: error.responsePayload.operationTrace.steps
                });
            }
            recordDiagnostic('bridge-error', {
                operation,
                durationMs: Math.max(0, Date.now() - startedAt),
                error: error?.message || String(error),
                code: error?.code || null,
                status: Number.isFinite(error?.status) ? error.status : null,
                win32Error: Number.isFinite(error?.win32Error) ? error.win32Error : null,
                response: error?.responsePayload || null
            });
            throw error;
        }
    }

    function scheduleAccentWorkerDiagnostics(operation, response, target) {
        const expectedGeneration = Number(response?.notificationGeneration) || 0;
        if (expectedGeneration <= 0 || diagnostics?.getSnapshot?.().enabled !== true
            || typeof bridgeService.queryAccentDiagnostics !== 'function') return;

        recordDiagnostic('accent-notification-queued', {
            operation,
            themeId: target?.themeId || null,
            mode: target?.mode || null,
            requestedColor: target?.accentColor || target?.color || response?.appliedRgb || null,
            notificationGeneration: expectedGeneration
        });

        Promise.resolve().then(async () => {
            const maximumAttempts = Math.ceil(
                ACCENT_NOTIFICATION_DIAGNOSTICS_POLL_TIMEOUT_MS
                    / ACCENT_NOTIFICATION_DIAGNOSTICS_POLL_INTERVAL_MS
            );
            for (let attempt = 1; attempt <= maximumAttempts; attempt += 1) {
                if (diagnostics?.getSnapshot?.().enabled !== true) return;
                await delayFn(ACCENT_NOTIFICATION_DIAGNOSTICS_POLL_INTERVAL_MS);
                if (diagnostics?.getSnapshot?.().enabled !== true) return;

                let snapshot;
                try {
                    snapshot = await traceBridgeOperation(
                        'accent.diagnostics',
                        () => bridgeService.queryAccentDiagnostics(),
                        { themeId: target?.themeId || null, requestedGeneration: expectedGeneration, attempt }
                    );
                } catch (error) {
                    recordDiagnostic('accent-notification-diagnostics-error', {
                        operation,
                        notificationGeneration: expectedGeneration,
                        attempt,
                        error: error?.message || String(error)
                    });
                    return;
                }

                const latestGeneration = Number(snapshot?.latestGeneration) || 0;
                const completedGeneration = Number(snapshot?.completedGeneration) || 0;
                const requestedCompleted = completedGeneration >= expectedGeneration;
                const coalescedIntoNewer = latestGeneration > expectedGeneration
                    && completedGeneration >= latestGeneration
                    && snapshot?.notificationPending !== true;
                if (requestedCompleted || coalescedIntoNewer) {
                    recordDiagnostic('accent-notification-completed', {
                        operation,
                        themeId: target?.themeId || null,
                        requestedGeneration: expectedGeneration,
                        coalescedIntoNewerGeneration: coalescedIntoNewer,
                        attempt,
                        worker: snapshot
                    });
                    return;
                }
            }

            recordDiagnostic('accent-notification-timeout', {
                operation,
                themeId: target?.themeId || null,
                requestedGeneration: expectedGeneration,
                message: 'El worker no confirmó el despacho dentro de 15 segundos.'
            });
        }).catch((error) => {
            recordDiagnostic('accent-notification-poll-error', {
                operation,
                notificationGeneration: expectedGeneration,
                error: error?.message || String(error)
            });
        });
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
        return pendingRestore.accent || pendingRestore.taskbar || pendingRestore.appearance;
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
            appearance: {
                status: pendingRestore.appearance ? 'restore-pending' : 'inactive',
                mode: null,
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
            if (subsystem === 'accent') return { status: 'inactive', color: null, error: null };
            if (subsystem === 'appearance') return { status: 'inactive', mode: null, error: null };
            return { status: 'inactive', color: null, alpha: target.taskbarAlpha, error: null };
        }

        try {
            const operation = subsystem === 'accent' ? 'accent.restore'
                : subsystem === 'appearance' ? 'appearance.restore' : 'taskbar.restore';
            const response = await traceBridgeOperation(operation, () => (
                subsystem === 'accent'
                    ? bridgeService.restoreAccent()
                    : subsystem === 'taskbar'
                        ? bridgeService.restoreTaskbar()
                        : bridgeService.restoreAppearance()
            ), { themeId: target.themeId, subsystem });
            if (subsystem === 'accent' && response?.notificationGeneration) {
                scheduleAccentWorkerDiagnostics(operation, response, target);
            }
            if (generation !== sequence) return { status: 'stale' };
            if (response?.success === false
                || response?.externalChangesPreserved === true
                || response?.status === 'restored-with-external-changes') {
                throw new Error(response.message || response.error
                    || 'Windows conservó cambios externos; la sesión ' + subsystem + ' sigue pendiente de reconciliación.');
            }
            if (!clearManaged(subsystem)) {
                throw new Error('Windows restauró el subsistema, pero no se pudo confirmar la limpieza de su marca pendiente.');
            }
            if (activeMethod === subsystem) activeMethod = null;
            if (subsystem === 'appearance') activeAppearanceMode = null;
            if (subsystem === 'accent') return { status: 'restored', color: null, response, error: null };
            if (subsystem === 'appearance') return { status: 'restored', mode: null, response, error: null };
            return {
                status: 'restored',
                color: null,
                alpha: target.taskbarAlpha,
                response,
                error: null
            };
        } catch (error) {
            const message = error?.message || String(error);
            if (subsystem === 'accent') return { status: 'error', color: null, error: message };
            if (subsystem === 'appearance') return { status: 'error', mode: null, error: message };
            return {
                status: 'error',
                color: null,
                alpha: target.taskbarAlpha,
                error: message
            };
        }
    }

    async function restoreManagedSubsystems(target, generation) {
        const accent = await restoreManagedSubsystem(target, generation, 'accent');
        if (generation !== sequence) return getState();
        if (accent.status === 'error') {
            return publish({
                status: 'partial',
                themeId: target.themeId,
                accent,
                taskbar: pendingRestore.taskbar
                    ? { status: 'restore-pending', color: null, alpha: 255, error: null }
                    : { status: 'inactive', color: null, alpha: 255, error: null },
                appearance: pendingRestore.appearance
                    ? { status: 'restore-blocked', mode: null, error: 'Appearance permanece pendiente porque Accent no se pudo restaurar.' }
                    : { status: 'inactive', mode: null, error: null }
            });
        }

        const taskbar = await restoreManagedSubsystem(target, generation, 'taskbar');
        if (generation !== sequence) return getState();
        const appearance = await restoreManagedSubsystem(target, generation, 'appearance');
        if (generation !== sequence) return getState();
        const failed = taskbar.status === 'error' || appearance.status === 'error';
        return publish({
            status: failed ? 'partial'
                : target.reason === 'default-theme' ? 'default-theme'
                    : target.reason === 'no-preset' ? 'no-preset' : 'disabled',
            themeId: target.themeId,
            accent,
            appearance,
            taskbar
        });
    }

    function resetDeferredAccentRetries(signature = null) {
        deferredRetrySignature = signature;
        deferredRetryCount = 0;
    }

    function scheduleDeferredAccentRetry(generation, signature) {
        if (!signature) return;
        if (deferredRetrySignature !== signature) resetDeferredAccentRetries(signature);
        const retryLimit = Math.max(0, Math.floor(Number(maxDeferredAccentRetries) || 0));
        if (deferredRetryCount >= retryLimit) return;

        const baseDelay = Math.max(0, Number(deferredAccentRetryBaseDelayMs) || 0);
        const maxDelay = Math.max(0, Number(deferredAccentRetryMaxDelayMs) || 0);
        const delay = Math.min(baseDelay * (2 ** deferredRetryCount), maxDelay);
        deferredRetryCount += 1;

        Promise.resolve()
            .then(() => delayFn(delay))
            .then(() => {
                if (!started || generation !== sequence || state.accent?.status !== 'deferred') return;
                let currentTarget;
                try {
                    currentTarget = readTarget();
                } catch {
                    return;
                }
                if (JSON.stringify(currentTarget) !== signature) return;
                lastIntentSignature = null;
                scheduleSync();
            })
            .catch((error) => {
                console.error('[Windows Color Auto Presets] Error reintentando Windows Accent.', error);
            });
    }

    async function applyAppearance(generation, mode) {
        if (pendingRestore.appearance
            && activeAppearanceMode === mode
            && state.appearance?.status === 'applied'
            && state.appearance?.mode === mode) {
            return {
                status: 'applied',
                mode,
                response: state.appearance.response || null,
                error: null
            };
        }

        let capabilities;
        try {
            capabilities = await traceBridgeOperation('appearance.capabilities',
                () => bridgeService.queryAppearanceCapabilities(), { themeId: state.themeId, mode });
        } catch (error) {
            return { status: 'error', mode, error: error?.message || String(error) };
        }
        if (generation !== sequence) return { status: 'stale' };
        if (capabilities?.supported !== true) {
            return {
                status: 'unsupported',
                mode,
                error: capabilities?.reason || capabilities?.message
                    || 'Windows Appearance no es compatible con este entorno.'
            };
        }
        if (capabilities?.recoveryReady === false) {
            return {
                status: 'error',
                mode,
                error: 'Windows Appearance todavía no ha completado la recuperación de su journal.'
            };
        }

        if (!markManaged('appearance')) {
            return {
                status: 'error',
                mode,
                error: 'No se puede cambiar la apariencia sin guardar primero su marca de restauración.'
            };
        }

        try {
            const response = await traceBridgeOperation('appearance.apply',
                () => bridgeService.applyAppearance(mode), { themeId: state.themeId, mode });
            if (generation !== sequence) return { status: 'stale' };
            if (response?.success !== true
                || response.mode !== mode
                || response.readbackVerified !== true
                || response.notificationSent !== true) {
                throw new Error(response?.message || response?.error
                    || 'Windows no confirmó la modalidad, la lectura posterior y la notificación de Appearance.');
            }
            activeMethod = 'appearance';
            activeAppearanceMode = mode;
            return { status: 'applied', mode, response, error: null };
        } catch (error) {
            return { status: 'error', mode, error: error?.message || String(error) };
        }
    }

    async function disableAccentForLight(generation, color) {
        const normalizedColor = normalizeWindowsColorHex(color);
        if (!normalizedColor) {
            return {
                status: 'error',
                color: null,
                error: 'La regla de Windows Light no contiene un color Accent #RRGGBB válido.'
            };
        }
        const requestedRgb = Number.parseInt(normalizedColor.slice(1), 16);
        if (!markManaged('accent')) {
            return {
                status: 'error',
                color: null,
                error: 'No se puede pasar a modo claro sin guardar primero la marca de restauración de Accent.'
            };
        }

        try {
            const response = await traceBridgeOperation('accent.disable-start-taskbar',
                () => bridgeService.disableAccentForLight(normalizedColor), {
                    themeId: state.themeId, mode: 'windows-light', color: normalizedColor
                });
            if (generation !== sequence) return { status: 'stale' };
            if (response?.success !== true
                || response.status !== 'disabled-for-light'
                || response.readbackVerified !== true
                || (response.notificationQueued !== true && response.notificationSent !== true)
                || response.snapshotActive !== true
                || response.appliedRgb !== requestedRgb) {
                const detail = response?.message || response?.error
                    || 'Windows no confirmó el Accent solicitado ni su ocultación en Inicio y la barra de tareas.';
                throw new Error(detail);
            }
            activeMethod = 'accent';
            scheduleAccentWorkerDiagnostics('accent.disable-start-taskbar', response, {
                themeId: state.themeId, mode: 'windows-light', accentColor: normalizedColor
            });
            return {
                status: 'disabled-for-light',
                color: normalizedColor,
                response,
                error: null
            };
        } catch (error) {
            return {
                status: 'error',
                color: null,
                error: error?.message || String(error)
            };
        }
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

        try {
            const response = await traceBridgeOperation('accent.apply',
                () => bridgeService.applyAccent(target.accentColor), {
                    themeId: target.themeId, mode: target.mode, color: target.accentColor
                });
            if (generation !== sequence) return { status: 'stale' };
            if (response?.success !== true) {
                throw new Error(response?.message || response?.error
                    || 'Windows Bridge no confirmó la aplicación de Accent.');
            }

            activeMethod = 'accent';
            if (response.status === 'deferred-by-focus' || response.applied === false) {
                return {
                    status: 'deferred',
                    color: target.accentColor,
                    response,
                    error: null
                };
            }

            const requestedRgb = Number.parseInt(target.accentColor.slice(1), 16);
            if (response.status !== 'applied'
                || response.applied !== true
                || response.appliedRgb !== requestedRgb
                || response.readbackVerified !== true
                || (response.notificationQueued !== true && response.notificationSent !== true)) {
                throw new Error(response?.message || response?.error
                    || 'Windows no confirmó el Accent solicitado, su lectura posterior y la cola de notificación del sistema.');
            }
            scheduleAccentWorkerDiagnostics('accent.apply', response, target);
            return {
                status: 'applied',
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
                const observed = await traceBridgeOperation('taskbar.status',
                    () => bridgeService.queryTaskbarStatus(),
                    { requestedJobId: expectedJobId, attempt: attempt + 1 });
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
            const accepted = await traceBridgeOperation('taskbar.apply',
                () => bridgeService.applyTaskbar(target.taskbarColor, target.taskbarAlpha), {
                    themeId: target.themeId,
                    color: target.taskbarColor,
                    alpha: target.taskbarAlpha
                });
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
        if (target.mode === 'windows-light') {
            const accent = await disableAccentForLight(generation, target.accentColor);
            if (generation !== sequence || accent.status === 'stale') return getState();
            if (accent.status === 'error') {
                return publish({
                    status: 'partial',
                    themeId: target.themeId,
                    accent,
                    appearance: {
                        status: 'blocked',
                        mode: 'light',
                        error: 'No se aplicó el modo claro porque Windows no confirmó antes la desactivación del color de énfasis en Inicio y la barra de tareas.'
                    },
                    taskbar: pendingRestore.taskbar
                        ? { status: 'restore-pending', color: null, alpha: 255, error: null }
                        : { status: 'inactive', color: null, alpha: 255, error: null }
                });
            }

            const taskbar = await restoreManagedSubsystem(target, generation, 'taskbar');
            if (generation !== sequence) return getState();
            if (taskbar.status === 'error') {
                return publish({
                    status: 'partial',
                    themeId: target.themeId,
                    accent,
                    appearance: {
                        status: 'blocked',
                        mode: 'light',
                        error: 'No se aplicó el modo claro porque una sesión Taskbar Tint heredada no se pudo restaurar.'
                    },
                    taskbar
                });
            }

            const appearance = await applyAppearance(generation, 'light');
            if (generation !== sequence || appearance.status === 'stale') return getState();
            return publish({
                status: appearance.status === 'applied' ? 'active'
                    : appearance.status === 'unsupported' ? 'unsupported' : 'partial',
                themeId: target.themeId,
                accent,
                appearance,
                taskbar
            });
        }

        if (target.mode !== 'custom-color' || target.method !== 'accent') {
            return restoreManagedSubsystems(target, generation);
        }

        const taskbar = await restoreManagedSubsystem(target, generation, 'taskbar');
        if (generation !== sequence) return getState();
        if (taskbar.status === 'error') {
            return publish({
                status: 'partial',
                themeId: target.themeId,
                accent: {
                    status: 'blocked',
                    color: target.color,
                    error: 'No se aplicó el color personalizado porque una sesión Taskbar Tint anterior no pudo restaurarse.'
                },
                appearance: {
                    status: 'blocked',
                    mode: 'dark',
                    error: 'La transición quedó bloqueada por la sesión Taskbar Tint heredada.'
                },
                taskbar
            });
        }

        if (pendingRestore.accent && activeMethod !== 'accent'
            && state.accent?.status !== 'disabled-for-light') {
            const staleAccent = await restoreManagedSubsystem(target, generation, 'accent');
            if (generation !== sequence) return getState();
            if (staleAccent.status === 'error') {
                return publish({
                    status: 'partial',
                    themeId: target.themeId,
                    accent: {
                        status: 'blocked',
                        color: target.color,
                        error: 'No se aplicó el color personalizado porque la sesión Accent anterior aún no fue restaurada.'
                    },
                    appearance: {
                        status: 'blocked',
                        mode: 'dark',
                        error: 'La transición quedó bloqueada por la restauración pendiente de Accent.'
                    },
                    taskbar
                });
            }
        }

        const appearance = await applyAppearance(generation, 'dark');
        if (generation !== sequence || appearance.status === 'stale') return getState();
        if (appearance.status !== 'applied') {
            return publish({
                status: appearance.status === 'unsupported' ? 'unsupported' : 'partial',
                themeId: target.themeId,
                accent: {
                    status: 'blocked',
                    color: target.color,
                    error: 'No se aplicó Accent porque Windows no confirmó primero el modo oscuro.'
                },
                appearance,
                taskbar
            });
        }

        let supported;
        try {
            const capabilities = await traceBridgeOperation('accent.capabilities',
                () => bridgeService.queryAccentCapabilities(), { themeId: target.themeId, mode: target.mode });
            supported = capabilities?.supported === true ? true : capabilities;
        } catch (error) {
            supported = { error };
        }
        if (generation !== sequence) return getState();

        const selected = await applyAccent(target, generation, supported);
        if (generation !== sequence || selected.status === 'stale') return getState();
        const hasError = selected.status === 'error' || selected.status === 'blocked';
        const hasUnsupported = selected.status === 'unsupported';
        const isDeferred = selected.status === 'deferred';
        return publish({
            status: isDeferred ? 'pending' : hasError || hasUnsupported ? 'partial' : 'active',
            themeId: target.themeId,
            accent: selected,
            appearance,
            taskbar
        });
    }

    function shouldContactBridge(target) {
        // Do not discover the local service for themes without a user rule.
        // A durable restore marker is the only exception while no rule is active.
        return target.enabled || hasPendingRestore();
    }

    function hasActiveIntent(target) {
        if (!target?.enabled
            || state.status !== 'active'
            || state.themeId !== target.themeId
            || !pendingRestore.appearance
            || state.appearance?.status !== 'applied'
            || state.appearance?.mode !== target.appearanceMode
            || activeAppearanceMode !== target.appearanceMode) {
            return false;
        }
        if (target.mode === 'windows-light') {
            // Light owns both Appearance and the suspended Accent preference.
            // activeMethod remains a single marker for the last subsystem
            // written, so it cannot represent this combined state.
            return pendingRestore.accent
                && state.accent?.status === 'disabled-for-light'
                && state.accent?.color === target.accentColor;
        }
        return target.mode === 'custom-color'
            && activeMethod === 'accent'
            && pendingRestore.accent
            && state.accent?.color === target.color
            && state.accent?.status === 'applied';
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
            recordDiagnostic('preset-target-resolved', {
                themeId: target.themeId,
                featureEnabled: target.featureEnabled,
                enabled: target.enabled,
                mode: target.mode,
                appearanceMode: target.appearanceMode,
                color: target.accentColor || target.color,
                reason: target.reason
            });
        } catch (error) {
            return publish({
                status: 'error',
                accent: { ...state.accent, error: error?.message || String(error) },
                taskbar: { ...state.taskbar, error: error?.message || String(error) }
            });
        }

        if (!shouldContactBridge(target)) {
            lastIntentSignature = JSON.stringify(target);
            resetDeferredAccentRetries(null);
            return publishInactive(target);
        }

        const signature = JSON.stringify(target);
        if (deferredRetrySignature !== signature) resetDeferredAccentRetries(signature);
        if (signature === lastIntentSignature && bridgeService.getSnapshot().connected
            && hasActiveIntent(target)) {
            return getState();
        }
        lastIntentSignature = signature;

        let connection;
        try {
            connection = await traceBridgeOperation('bridge.connect',
                () => bridgeService.connect(), { themeId: target.themeId, mode: target.mode });
        } catch (error) {
            connection = {
                connected: false,
                status: 'unavailable',
                error: error?.message || String(error)
            };
        }
        if (generation !== sequence) return getState();
        if (!connection.connected) {
            recordDiagnostic('preset-application-blocked', {
                themeId: target.themeId, mode: target.mode,
                reason: 'bridge-disconnected', error: connection.error || null
            });
            return publish({
                status: 'unavailable',
                themeId: target.themeId,
                accent: {
                    status: target.method === 'accent' ? 'pending'
                        : pendingRestore.accent ? 'restore-pending' : 'inactive',
                    color: target.method === 'accent' ? target.color : null,
                    error: connection.error
                },
                appearance: {
                    status: target.enabled ? 'pending'
                        : pendingRestore.appearance ? 'restore-pending' : 'inactive',
                    mode: target.appearanceMode,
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
        if (generation !== sequence) return getState();
        recordDiagnostic('preset-application-result', {
            themeId: target.themeId,
            mode: target.mode,
            requestedColor: target.accentColor || target.color,
            status: result?.status || 'unknown',
            appearance: result?.appearance || null,
            accent: result?.accent || null,
            taskbar: result?.taskbar || null
        });
        if (result.accent?.status === 'deferred') {
            lastIntentSignature = null;
            scheduleDeferredAccentRetry(generation, signature);
        } else {
            resetDeferredAccentRetries(null);
        }
        const hasTerminalUnsupportedSubsystem = result.status === 'unsupported'
            || ['accent', 'appearance', 'taskbar'].some(
                (subsystem) => result[subsystem]?.status === 'unsupported'
            );
        // Keep unsupported hardware/OS configurations stable. Retry partial
        // operational failures, but do not poll a known unsupported provider
        // every 15 seconds; a changed target or Bridge reconnection can still
        // trigger a fresh evaluation.
        if (result.status === 'partial' && !hasTerminalUnsupportedSubsystem) {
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
            connection = await traceBridgeOperation('bridge.connect',
                () => bridgeService.connect(), { source: 'health-reconciliation' });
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
        // The Bridge may remain healthy while an individual Agent/registry
        // operation fails. In that case syncNow leaves the intent uncommitted
        // (lastIntentSignature=null); retry it on the next health poll instead
        // of treating a healthy HTTP connection as proof that Accent applied.
        // Comparing the resolved target also catches a missed ThemeService
        // notification without introducing a second playback activation path.
        const targetSignature = JSON.stringify(target);
        if (!wasConnected || targetSignature !== lastIntentSignature
            || (target.enabled && state.accent?.status === 'deferred')) {
            if (target.enabled && state.accent?.status === 'deferred') {
                resetDeferredAccentRetries(targetSignature);
            }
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
            connection = await traceBridgeOperation('bridge.connect',
                () => bridgeService.connect({ force: true }),
                { source: 'manual-diagnostics-refresh', force: true });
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
                    accent: {
                        status: 'unavailable',
                        supported: false,
                        data: null,
                        error
                    },
                    appearance: {
                        status: 'unavailable',
                        supported: false,
                        data: null,
                        error
                    },
                    taskbar: legacyTaskbar
                },
                diagnosticsCheckedAt: new Date().toISOString()
            });
        }

        let accent;
        try {
            const data = await traceBridgeOperation('accent.capabilities',
                () => bridgeService.queryAccentCapabilities(),
                { source: 'manual-diagnostics-refresh' });
            accent = {
                status: data?.supported === true ? 'available'
                    : data?.supported === false ? 'unsupported' : 'unknown',
                supported: data?.supported === true ? true
                    : data?.supported === false ? false : null,
                data,
                error: data?.supported === false
                    ? data.reason || data.message || 'El proveedor nativo de Windows Accent no admite este entorno.'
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

        let appearance;
        try {
            const data = await traceBridgeOperation('appearance.capabilities',
                () => bridgeService.queryAppearanceCapabilities(),
                { source: 'manual-diagnostics-refresh' });
            appearance = {
                status: data?.supported === true ? 'available'
                    : data?.supported === false ? 'unsupported' : 'unknown',
                supported: data?.supported === true ? true
                    : data?.supported === false ? false : null,
                data,
                error: data?.supported === false
                    ? data.reason || data.message || 'Windows Appearance no admite este entorno.'
                    : null
            };
        } catch (error) {
            appearance = {
                status: 'error',
                supported: null,
                data: null,
                error: error?.message || String(error)
            };
        }

        if (diagnostics?.getSnapshot?.().enabled === true
            && typeof bridgeService.queryAccentDiagnostics === 'function') {
            try {
                const nativeDiagnostics = await traceBridgeOperation(
                    'accent.diagnostics',
                    () => bridgeService.queryAccentDiagnostics(),
                    { source: 'manual-diagnostics-refresh' }
                );
                recordDiagnostic('accent-worker-snapshot', {
                    source: 'manual-diagnostics-refresh',
                    worker: nativeDiagnostics
                });
            } catch (failure) {
                recordDiagnostic('accent-worker-diagnostics-error', {
                    source: 'manual-diagnostics-refresh',
                    error: failure?.message || String(failure)
                });
            }
        }

        return publish({
            capabilities: { accent, appearance, taskbar: legacyTaskbar },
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
        resetDeferredAccentRetries(null);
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
