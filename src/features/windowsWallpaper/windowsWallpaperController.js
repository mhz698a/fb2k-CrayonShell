import { settingsService } from '../settings/index.js';
import { backgroundAutoPresetController } from '../backgrounds/backgroundAutoPresetController.js';
import { windowsWallpaperBridgeService } from './windowsWallpaperBridgeService.js';
import { normalizeWindowsWallpaperSettings } from './windowsWallpaperSettings.js';
import { themeService } from '../theme/index.js';
import { resolveWindowsColorAutoPresetTarget } from '../windowsColorAutoPresets/windowsColorAutoPresetController.js';
import { normalizeWindowsColorHex } from '../windowsColorAutoPresets/windowsColorValue.js';

const SETTINGS_ID = 'windows.wallpaper';
const WINDOWS_COLOR_SETTINGS_ID = 'windows.color-auto-presets';

function getResponseError(response, operation) {
    const message = response?.error?.message
        || response?.error
        || response?.message
        || ('Windows Bridge no confirmó la operación: ' + operation + '.');
    const error = new Error(String(message));
    error.code = response?.error?.code || response?.code || 'WINDOWS_WALLPAPER_OPERATION_FAILED';
    return error;
}

function assertBridgeSuccess(response, operation) {
    if (!response || response.success !== true) {
        throw getResponseError(response, operation);
    }
    return response;
}

export function createWindowsWallpaperController({
    bridge = windowsWallpaperBridgeService,
    backgrounds = backgroundAutoPresetController,
    settings = settingsService,
    getAccentColor = null,
    subscribeThemeUpdates = (listener) => themeService.subscribe(listener)
} = {}) {
    let started = false;
    let requestId = 0;
    let queue = Promise.resolve();
    let lastOperationKey = '';
    let state = {
        status: 'idle',
        enabled: false,
        source: 'neutral',
        imageReference: '',
        accentColor: null,
        notice: '',
        error: '',
        errorCode: '',
        updatedAt: null
    };
    const listeners = new Set();
    const unsubscribers = [];

    function publish(patch) {
        state = { ...state, ...patch, updatedAt: new Date().toISOString() };
        listeners.forEach((listener) => {
            try {
                listener({ ...state });
            } catch (error) {
                console.error('[Windows Wallpaper] Error notificando un cambio.', error);
            }
        });
        return { ...state };
    }

    function getSnapshot() {
        return { ...state };
    }

    function resolveAccentFallbackColor() {
        if (typeof getAccentColor === 'function') {
            return normalizeWindowsColorHex(getAccentColor());
        }

        const target = resolveWindowsColorAutoPresetTarget(
            themeService.getSnapshot(),
            settings.getSettings(WINDOWS_COLOR_SETTINGS_ID)
        );
        if (target?.enabled !== true || target.method !== 'accent') return null;
        return normalizeWindowsColorHex(target.accentColor);
    }

    function subscribe(listener) {
        if (typeof listener !== 'function') {
            throw new TypeError('El suscriptor de Windows Wallpaper debe ser una función.');
        }
        listeners.add(listener);
        listener(getSnapshot());
        return () => listeners.delete(listener);
    }

    function scheduleSync() {
        const current = ++requestId;
        queue = queue.catch(() => undefined).then(async () => {
            if (current !== requestId) return { stale: true };

            const prefs = normalizeWindowsWallpaperSettings(settings.getSettings(SETTINGS_ID));
            const bg = backgrounds.getSnapshot() || {};
            const activeImage = bg.status === 'active' && Boolean(bg.imageReference);
            const source = activeImage ? (bg.source || 'neutral') : 'neutral';
            const imageReference = activeImage ? bg.imageReference : '';

            try {
                if (!prefs.enabled) {
                    if (lastOperationKey !== 'disabled') {
                        assertBridgeSuccess(await bridge.restore(), 'restaurar el fondo original');
                    }
                    if (current !== requestId) return { stale: true };
                    lastOperationKey = 'disabled';
                    return publish({
                        status: 'disabled',
                        enabled: false,
                        source: 'neutral',
                        imageReference: '',
                        accentColor: null,
                        notice: '',
                        error: '',
                        errorCode: ''
                    });
                }

                const connection = await bridge.connect();
                if (current !== requestId) return { stale: true };
                if (connection?.connected !== true) {
                    const diagnostic = connection?.lastError || null;
                    const error = new Error(
                        connection?.error || diagnostic?.message
                        || 'Windows Bridge no confirmó la conexión con Windows Agent.'
                    );
                    error.code = diagnostic?.code || 'WINDOWS_WALLPAPER_BRIDGE_UNAVAILABLE';
                    error.phase = diagnostic?.phase || connection?.phase || 'agent-health';
                    error.httpStatus = diagnostic?.httpStatus ?? null;
                    error.win32Error = diagnostic?.win32Error ?? null;
                    error.agentStartError = diagnostic?.agentStartError ?? null;
                    error.agentProcessId = diagnostic?.agentProcessId ?? null;
                    error.hresult = diagnostic?.hresult ?? null;
                    error.responseBody = diagnostic?.responseBody || '';
                    error.endpoint = diagnostic?.endpoint || '';
                    error.method = diagnostic?.method || '';
                    throw error;
                }

                if (activeImage) {
                    const key = 'image:' + imageReference;
                    if (lastOperationKey !== key) {
                        const response = assertBridgeSuccess(
                            await bridge.applyImageReference(imageReference),
                            'aplicar la imagen de fondo'
                        );
                        if (response.externalChangesPreserved === true
                            || response.state === 'external-changes-preserved') {
                            if (current !== requestId) return { stale: true };
                            lastOperationKey = '';
                            return publish({
                                status: 'external-conflict',
                                enabled: true,
                                source,
                                imageReference,
                                accentColor: null,
                                notice: '',
                                error: 'Windows detectó un cambio externo y conservó el fondo elegido fuera de CrayonShell.',
                                errorCode: 'WINDOWS_WALLPAPER_EXTERNAL_CHANGE'
                            });
                        }
                    }
                    if (current !== requestId) return { stale: true };
                    lastOperationKey = key;
                    return publish({
                        status: 'applied',
                        enabled: true,
                        source,
                        imageReference,
                        accentColor: null,
                        notice: '',
                        error: '',
                        errorCode: ''
                    });
                }

                if (prefs.fallbackMode === 'solid') {
                    const key = 'color:' + prefs.fallbackColor;
                    if (lastOperationKey !== key) {
                        assertBridgeSuccess(
                            await bridge.applySolidColor(prefs.fallbackColor),
                            'aplicar el color de respaldo'
                        );
                    }
                    if (current !== requestId) return { stale: true };
                    lastOperationKey = key;
                    return publish({
                        status: 'fallback-color',
                        enabled: true,
                        source: 'neutral',
                        imageReference: '',
                        accentColor: null,
                        notice: '',
                        error: '',
                        errorCode: ''
                    });
                }

                if (prefs.fallbackMode === 'accent') {
                    const accentColor = resolveAccentFallbackColor();
                    if (accentColor) {
                        const key = 'fallback-accent:' + accentColor;
                        if (lastOperationKey !== key) {
                            assertBridgeSuccess(
                                await bridge.applySolidColor(accentColor),
                                'aplicar el Color Accent definido por CrayonShell'
                            );
                        }
                        if (current !== requestId) return { stale: true };
                        lastOperationKey = key;
                        return publish({
                            status: 'fallback-accent',
                            enabled: true,
                            source: 'windows-accent',
                            imageReference: '',
                            accentColor,
                            notice: '',
                            error: '',
                            errorCode: ''
                        });
                    }

                    const key = 'fallback-accent-unavailable';
                    if (lastOperationKey !== key) {
                        assertBridgeSuccess(
                            await bridge.restore(),
                            'restaurar el fondo original porque el tema activo no tiene una regla de Color Accent'
                        );
                    }
                    if (current !== requestId) return { stale: true };
                    lastOperationKey = key;
                    return publish({
                        status: 'fallback-accent-unavailable',
                        enabled: true,
                        source: 'neutral',
                        imageReference: '',
                        accentColor: null,
                        notice: 'El tema activo no tiene una regla de Color Accent habilitada. Se restauró el fondo original de Windows.',
                        error: '',
                        errorCode: ''
                    });
                }

                if (lastOperationKey !== 'fallback-restore') {
                    assertBridgeSuccess(await bridge.restore(), 'restaurar el fondo original');
                }
                if (current !== requestId) return { stale: true };
                lastOperationKey = 'fallback-restore';
                return publish({
                    status: 'fallback-restored',
                    enabled: true,
                    source: 'neutral',
                    imageReference: '',
                    accentColor: null,
                    notice: '',
                    error: '',
                    errorCode: ''
                });
            } catch (error) {
                if (current !== requestId) return { stale: true };
                // Keep the operation retryable on the next playback/preset update.
                lastOperationKey = '';
                return publish({
                    status: 'error',
                    enabled: prefs.enabled,
                    source,
                    imageReference,
                    accentColor: null,
                    notice: '',
                    error: error?.message || String(error),
                    errorCode: error?.code || 'WINDOWS_WALLPAPER_ERROR',
                    errorDetails: {
                        phase: error?.phase || '',
                        method: error?.method || '',
                        endpoint: error?.endpoint || '',
                        httpStatus: error?.httpStatus ?? null,
                        win32Error: error?.win32Error ?? null,
                        agentStartError: error?.agentStartError ?? null,
                        agentProcessId: error?.agentProcessId ?? null,
                        hresult: error?.hresult ?? null,
                        responseBody: error?.responseBody || ''
                    }
                });
            }
        });
        return queue;
    }

    function start() {
        if (started) return () => stop();
        started = true;

        unsubscribers.push(backgrounds.subscribe(() => {
            void scheduleSync();
        }));
        unsubscribers.push(settings.subscribe((event) => {
            if (event?.type !== 'settings-applied') return;
            const providerIds = event.providerIds || [];
            if (providerIds.includes(SETTINGS_ID)) {
                lastOperationKey = '';
                void scheduleSync();
                return;
            }
            if (providerIds.includes(WINDOWS_COLOR_SETTINGS_ID)) {
                void scheduleSync();
            }
        }));
        unsubscribers.push(subscribeThemeUpdates(() => {
            void scheduleSync();
        }));
        void scheduleSync();
        return () => stop();
    }

    function stop() {
        requestId += 1;
        while (unsubscribers.length) {
            try {
                unsubscribers.pop()?.();
            } catch {
                // Continue disposing remaining subscriptions.
            }
        }
        started = false;
    }

    return Object.freeze({
        start,
        stop,
        getSnapshot,
        subscribe,
        sync: scheduleSync
    });
}

export const windowsWallpaperController = createWindowsWallpaperController();

export function startWindowsWallpaperController() {
    return windowsWallpaperController.start();
}
