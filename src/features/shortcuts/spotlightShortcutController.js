import { getFooSdk } from '../../services/fooSdk.js';

export const SPOTLIGHT_HOTKEY = 'Ctrl+P';
export const PLAYLIST_RENAME_HOTKEY = 'F2';
export const SPOTLIGHT_HOTKEY_ACTION = 'CrayonShell.Spotlight';
export const RESERVED_HOTKEYS = Object.freeze([
    SPOTLIGHT_HOTKEY,
    PLAYLIST_RENAME_HOTKEY
]);

function subscribeSdkEvent(sdk, eventName, handler) {
    if (typeof sdk?.on !== 'function') return () => {};
    const unsubscribe = sdk.on(eventName, handler);
    if (typeof unsubscribe === 'function') return unsubscribe;
    return () => {
        if (typeof sdk.off === 'function') sdk.off(eventName, handler);
    };
}

export function createSpotlightShortcutController({
    getSdk = getFooSdk,
    onOpen = () => {},
    windowRef = typeof window !== 'undefined' ? window : null,
    documentRef = typeof document !== 'undefined' ? document : null,
    logger = console
} = {}) {
    let started = false;
    let sdk = null;
    let active = false;
    let nativeHotkeyId = null;
    let registrationGeneration = 0;
    let registrationPending = false;
    let retryAfterPending = false;
    let lastOpenedAt = -Infinity;
    const unsubscribers = [];

    function reportFailure(message, error) {
        logger?.warn?.('[SpotlightShortcut] ' + message, error?.message || error || '');
    }

    function openSpotlight() {
        const now = Date.now();
        if (now - lastOpenedAt < 180) return;
        lastOpenedAt = now;
        onOpen();
    }

    function unregisterNativeHotkey(id = nativeHotkeyId, sdkRef = sdk) {
        if (id === null || id === undefined || typeof sdkRef?.keyboard?.unregisterHotkey !== 'function') return;
        if (nativeHotkeyId === id) nativeHotkeyId = null;
        Promise.resolve(sdkRef.keyboard.unregisterHotkey({ id })).catch((error) => {
            reportFailure('No se pudo liberar el atajo nativo.', error);
        });
    }

    async function activateNativeHotkey() {
        active = true;
        const registrationSdk = sdk;
        if (!started || typeof registrationSdk?.keyboard?.registerHotkey !== 'function') return;
        if (nativeHotkeyId !== null) return;
        if (registrationPending) {
            retryAfterPending = true;
            return;
        }

        const generation = ++registrationGeneration;
        registrationPending = true;
        try {
            const response = await registrationSdk.keyboard.registerHotkey(
                SPOTLIGHT_HOTKEY,
                SPOTLIGHT_HOTKEY_ACTION
            );
            if (!response?.success || !Number.isSafeInteger(response.id)) {
                throw new Error(response?.error || 'El host no confirmó el registro del atajo.');
            }

            if (!started || !active || generation !== registrationGeneration) {
                unregisterNativeHotkey(response.id, registrationSdk);
            } else {
                nativeHotkeyId = response.id;
            }
        } catch (error) {
            reportFailure('No se pudo registrar Ctrl+P mientras CrayonShell está activo.', error);
        } finally {
            registrationPending = false;
            const retry = retryAfterPending;
            retryAfterPending = false;
            if (retry && started && active && nativeHotkeyId === null) {
                void activateNativeHotkey();
            }
        }
    }

    function deactivateNativeHotkey() {
        active = false;
        registrationGeneration += 1;
        retryAfterPending = false;
        unregisterNativeHotkey();
    }

    function handleNativeHotkey(payload) {
        if (!active || payload?.action !== SPOTLIGHT_HOTKEY_ACTION) return;
        if (nativeHotkeyId !== null && payload.id !== nativeHotkeyId) return;
        openSpotlight();
    }

    function handleWindowActivated(payload) {
        if (payload?.active === true) void activateNativeHotkey();
        else if (payload?.active === false) deactivateNativeHotkey();
    }

    function handleWindowStateChanged(payload) {
        if (payload?.windowId !== 'main') return;
        if (payload?.isActive === true || payload?.active === true) void activateNativeHotkey();
        else if (payload?.isActive === false || payload?.active === false) deactivateNativeHotkey();
    }

    function handleWindowFocus() {
        void activateNativeHotkey();
    }

    function handleKeydown(event) {
        if (event?.defaultPrevented || event?.altKey || !(event?.ctrlKey || event?.metaKey)) return;
        if (String(event?.key || '').toLocaleLowerCase() !== 'p') return;
        event.preventDefault?.();
        openSpotlight();
    }

    function start() {
        if (started) return () => stop();
        started = true;

        windowRef?.addEventListener?.('keydown', handleKeydown, true);
        windowRef?.addEventListener?.('focus', handleWindowFocus);

        try {
            sdk = getSdk();
            unsubscribers.push(
                subscribeSdkEvent(sdk, 'keyboard:hotkey', handleNativeHotkey),
                subscribeSdkEvent(sdk, 'window:activated', handleWindowActivated),
                subscribeSdkEvent(sdk, 'window:stateChanged', handleWindowStateChanged)
            );

            if (typeof sdk?.keyboard?.setReservedKeys === 'function') {
                Promise.resolve(sdk.keyboard.setReservedKeys(RESERVED_HOTKEYS)).catch((error) => {
                    reportFailure('No se pudo reservar Ctrl+P cuando el WebView tiene el foco.', error);
                });
            }
        } catch (error) {
            reportFailure('El puente nativo no está disponible; se conserva el listener local.', error);
        }

        if (documentRef?.hasFocus?.()) void activateNativeHotkey();
        return () => stop();
    }

    function stop() {
        if (!started) return;
        started = false;
        deactivateNativeHotkey();

        windowRef?.removeEventListener?.('keydown', handleKeydown, true);
        windowRef?.removeEventListener?.('focus', handleWindowFocus);

        while (unsubscribers.length) {
            try {
                unsubscribers.pop()?.();
            } catch {
                // Continue removing the remaining native listeners.
            }
        }

        if (typeof sdk?.keyboard?.setReservedKeys === 'function') {
            Promise.resolve(sdk.keyboard.setReservedKeys([])).catch((error) => {
                reportFailure('No se pudieron liberar las teclas reservadas.', error);
            });
        }
        sdk = null;
    }

    return Object.freeze({ start, stop });
}

export function startSpotlightShortcutController(onOpen) {
    return createSpotlightShortcutController({ onOpen }).start();
}
