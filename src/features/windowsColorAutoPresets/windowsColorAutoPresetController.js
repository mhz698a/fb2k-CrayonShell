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

export function resolveWindowsColorAutoPresetTarget(themeSnapshot, settingsValue) {
    const settings = normalizeWindowsColorAutoPresetSettings(settingsValue);
    const theme = themeSnapshot?.activeTheme
        || themeSnapshot?.themes?.find((item) => item.id === themeSnapshot?.activeThemeId)
        || null;
    const themeId = String(theme?.id || '').toLowerCase();
    const isDefaultTheme = themeId === 'default'
        || (Boolean(themeId)
            && themeId === String(themeSnapshot?.defaultThemeId || 'default').toLowerCase());

    if (!settings.enabled || !theme || isDefaultTheme) {
        return Object.freeze({
            enabled: false,
            themeId: themeId || null,
            accentColor: null,
            taskbarColor: null,
            taskbarAlpha: settings.taskbarAlpha,
            reason: !theme ? 'theme-unavailable'
                : isDefaultTheme ? 'default-theme'
                    : 'disabled'
        });
    }

    const themeAccent = normalizeWindowsColorHex(theme.tokens?.accent);
    const accentColor = settings.accentColorOverrides[themeId] || themeAccent;
    const taskbarColor = settings.taskbarColorOverrides[themeId]
        || settings.accentColorOverrides[themeId]
        || themeAccent;

    return Object.freeze({
        enabled: true,
        themeId,
        accentColor: settings.accentEnabled ? accentColor : null,
        taskbarColor: settings.taskbarEnabled ? taskbarColor : null,
        taskbarAlpha: settings.taskbarAlpha,
        reason: null,
        invalidAccentColor: settings.accentEnabled && !accentColor,
        invalidTaskbarColor: settings.taskbarEnabled && !taskbarColor
    });
}

export function createWindowsColorAutoPresetsController({
    bridgeService = createWindowsColorBridgeService(),
    getThemeSnapshot = () => themeService.getSnapshot(),
    subscribeThemeUpdates = (listener) => themeService.subscribe(listener),
    getSettings = () => readWindowsColorAutoPresetSettings(),
    subscribeSettings = null,
    setIntervalFn = globalThis.setInterval?.bind(globalThis),
    clearIntervalFn = globalThis.clearInterval?.bind(globalThis),
    reconnectIntervalMs = RECONNECT_INTERVAL_MS
} = {}) {
    let started = false;
    let sequence = 0;
    let queue = Promise.resolve();
    let intervalId = null;
    let lastIntentSignature = null;
    let state = {
        status: 'idle',
        themeId: null,
        accent: { status: 'idle', color: null, error: null },
        taskbar: { status: 'idle', color: null, alpha: 255, error: null },
        bridge: bridgeService.getSnapshot(),
        updatedAt: null
    };
    const listeners = new Set();
    const unsubscribers = [];

    function publish(patch) {
        state = {
            ...state,
            ...patch,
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

    function readTarget() {
        let settings = getSettings();
        if (settings && typeof settings.then === 'function') {
            throw new Error('La configuración de Windows Color Auto Presets debe leerse de forma síncrona.');
        }
        settings = normalizeWindowsColorAutoPresetSettings(settings);
        return resolveWindowsColorAutoPresetTarget(getThemeSnapshot(), settings);
    }

    async function restoreSubsystems(target, generation) {
        const accentPromise = bridgeService.restoreAccent().then((response) => ({
            status: 'restored',
            color: null,
            response,
            error: null
        })).catch((error) => ({
            status: 'error',
            color: null,
            error: error?.message || String(error)
        }));
        const taskbarPromise = bridgeService.restoreTaskbar().then((response) => ({
            status: 'restored',
            color: null,
            alpha: target.taskbarAlpha,
            response,
            error: null
        })).catch((error) => ({
            status: 'error',
            color: null,
            alpha: target.taskbarAlpha,
            error: error?.message || String(error)
        }));
        const [accent, taskbar] = await Promise.all([accentPromise, taskbarPromise]);
        if (generation !== sequence) return getState();
        return publish({
            status: accent.status === 'error' || taskbar.status === 'error' ? 'partial' : 'inactive',
            themeId: target.themeId,
            accent,
            taskbar
        });
    }

    async function applySubsystems(target, generation) {
        const accentReady = target.accentColor
            ? bridgeService.queryAccentCapabilities().then((value) => value.supported === true)
                .catch((error) => ({ error }))
            : Promise.resolve(false);
        const taskbarReady = target.taskbarColor
            ? bridgeService.queryTaskbarCapabilities().then((value) => value.supported === true)
                .catch((error) => ({ error }))
            : Promise.resolve(false);
        const [accentSupported, taskbarSupported] = await Promise.all([accentReady, taskbarReady]);
        if (generation !== sequence) return getState();

        const accentPromise = !target.accentColor
            ? bridgeService.restoreAccent().then(() => ({
                status: 'restored', color: null, error: null
            })).catch((error) => ({
                status: 'error', color: null, error: error?.message || String(error)
            }))
            : accentSupported === true
                ? bridgeService.applyAccent(target.accentColor).then((response) => ({
                    status: response.status === 'deferred-by-focus' ? 'deferred' : 'applied',
                    color: target.accentColor,
                    response,
                    error: null
                })).catch((error) => ({
                    status: 'error', color: target.accentColor, error: error?.message || String(error)
                }))
                : Promise.resolve({
                    status: accentSupported?.error ? 'error' : 'unsupported',
                    color: target.accentColor,
                    error: accentSupported?.error?.message || null
                });

        const taskbarPromise = !target.taskbarColor
            ? bridgeService.restoreTaskbar().then(() => ({
                status: 'restored', color: null, alpha: target.taskbarAlpha, error: null
            })).catch((error) => ({
                status: 'error', color: null, alpha: target.taskbarAlpha, error: error?.message || String(error)
            }))
            : taskbarSupported === true
                ? bridgeService.applyTaskbar(target.taskbarColor, target.taskbarAlpha).then((response) => ({
                    status: response.state === 'applied' ? 'applied' : response.state || 'accepted',
                    color: target.taskbarColor,
                    alpha: target.taskbarAlpha,
                    response,
                    error: null
                })).catch((error) => ({
                    status: 'error', color: target.taskbarColor, alpha: target.taskbarAlpha,
                    error: error?.message || String(error)
                }))
                : Promise.resolve({
                    status: taskbarSupported?.error ? 'error' : 'unsupported',
                    color: target.taskbarColor,
                    alpha: target.taskbarAlpha,
                    error: taskbarSupported?.error?.message || null
                });

        const [accent, taskbar] = await Promise.all([accentPromise, taskbarPromise]);
        if (generation !== sequence) return getState();
        const hasError = accent.status === 'error' || taskbar.status === 'error';
        const hasUnsupported = accent.status === 'unsupported' || taskbar.status === 'unsupported';
        return publish({
            status: hasError ? 'partial' : hasUnsupported ? 'unsupported' : 'active',
            themeId: target.themeId,
            accent,
            taskbar
        });
    }

    async function syncNow(generation) {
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

        const signature = JSON.stringify(target);
        if (signature === lastIntentSignature && state.bridge.connected) return getState();
        lastIntentSignature = signature;

        const connection = await bridgeService.connect();
        if (generation !== sequence) return getState();
        if (!connection.connected) {
            return publish({
                status: 'unavailable',
                themeId: target.themeId,
                accent: {
                    status: target.accentColor ? 'pending' : 'inactive',
                    color: target.accentColor,
                    error: connection.error
                },
                taskbar: {
                    status: target.taskbarColor ? 'pending' : 'inactive',
                    color: target.taskbarColor,
                    alpha: target.taskbarAlpha,
                    error: connection.error
                }
            });
        }

        if (!target.enabled) {
            const result = await restoreSubsystems(target, generation);
            if (result.status === 'partial') lastIntentSignature = null;
            return result;
        }
        if (target.invalidAccentColor || target.invalidTaskbarColor) {
            const invalid = 'El token Accent del tema no se puede convertir a un color RGB de Windows.';
            const sanitizedTarget = {
                ...target,
                accentColor: target.invalidAccentColor ? null : target.accentColor,
                taskbarColor: target.invalidTaskbarColor ? null : target.taskbarColor
            };
            const result = await applySubsystems(sanitizedTarget, generation);
            if (generation !== sequence) return result;
            const published = publish({
                status: 'partial',
                accent: target.invalidAccentColor
                    ? { status: 'invalid-color', color: null, error: invalid }
                    : result.accent,
                taskbar: target.invalidTaskbarColor
                    ? { status: 'invalid-color', color: null, alpha: target.taskbarAlpha, error: invalid }
                    : result.taskbar
            });
            lastIntentSignature = null;
            return published;
        }
        const result = await applySubsystems(target, generation);
        if (result.status === 'partial') lastIntentSignature = null;
        return result;
    }

    function scheduleSync() {
        if (!started) return Promise.resolve(getState());
        const generation = ++sequence;
        queue = queue.catch(() => undefined).then(() => syncNow(generation));
        return queue;
    }

    function start() {
        if (started) {
            scheduleSync();
            return () => stop();
        }
        started = true;
        unsubscribers.push(subscribeThemeUpdates(() => {
            lastIntentSignature = null;
            scheduleSync();
        }));
        if (typeof subscribeSettings === 'function') {
            unsubscribers.push(subscribeSettings(() => {
                lastIntentSignature = null;
                scheduleSync();
            }));
        }
        if (typeof bridgeService.subscribe === 'function') {
            unsubscribers.push(bridgeService.subscribe(() => {
                publish({ bridge: bridgeService.getSnapshot() });
            }));
        }
        scheduleSync();
        if (typeof setIntervalFn === 'function') {
            intervalId = setIntervalFn(async () => {
                const wasConnected = bridgeService.getSnapshot().connected === true;
                const connection = await bridgeService.connect();
                if (!connection.connected) {
                    lastIntentSignature = null;
                    publish({ status: 'unavailable', bridge: connection });
                    return;
                }
                if (!wasConnected
                    || state.status === 'partial'
                    || state.status === 'unsupported'
                    || state.status === 'unavailable') {
                    lastIntentSignature = null;
                    scheduleSync();
                }
            }, reconnectIntervalMs);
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
