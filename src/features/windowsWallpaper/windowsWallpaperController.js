import { settingsService } from '../settings/index.js';
import { backgroundAutoPresetController } from '../backgrounds/backgroundAutoPresetController.js';
import { windowsWallpaperBridgeService } from './windowsWallpaperBridgeService.js';
import { normalizeWindowsWallpaperSettings } from './windowsWallpaperSettings.js';
const SETTINGS_ID = 'windows.wallpaper';
export function createWindowsWallpaperController({ bridge = windowsWallpaperBridgeService, backgrounds = backgroundAutoPresetController, settings = settingsService } = {}) {
    let started = false, requestId = 0, queue = Promise.resolve(), lastOperationKey = '';
    let state = { status: 'idle', enabled: false, source: 'neutral', error: '', updatedAt: null };
    const listeners = new Set(), unsubscribers = [];
    function publish(patch) {
        state = { ...state, ...patch, updatedAt: new Date().toISOString() };
        listeners.forEach((listener) => { try { listener({ ...state }); } catch (error) { console.error('[Windows Wallpaper] Error notificando un cambio.', error); } });
        return { ...state };
    }
    function getSnapshot() { return { ...state }; }
    function subscribe(listener) {
        if (typeof listener !== 'function') throw new TypeError('El suscriptor de Windows Wallpaper debe ser una función.');
        listeners.add(listener); listener(getSnapshot()); return () => listeners.delete(listener);
    }
    function scheduleSync() {
        const current = ++requestId;
        queue = queue.catch(() => undefined).then(async () => {
            if (current !== requestId) return { stale: true };
            const prefs = normalizeWindowsWallpaperSettings(settings.getSettings(SETTINGS_ID));
            const bg = backgrounds.getSnapshot() || {};
            try {
                if (!prefs.enabled) {
                    if (lastOperationKey !== 'disabled') await bridge.restore();
                    if (current !== requestId) return { stale: true };
                    lastOperationKey = 'disabled';
                    return publish({ status: 'restored', enabled: false, source: 'neutral', error: '' });
                }
                await bridge.connect();
                if (current !== requestId) return { stale: true };
                if (bg.status === 'active' && bg.imageReference) {
                    const key = 'image:' + bg.imageReference;
                    if (lastOperationKey !== key) await bridge.applyImageReference(bg.imageReference);
                    if (current !== requestId) return { stale: true };
                    lastOperationKey = key;
                    return publish({ status: 'applied', enabled: true, source: bg.source || 'neutral', error: '' });
                }
                if (prefs.fallbackMode === 'solid') {
                    const key = 'color:' + prefs.fallbackColor;
                    if (lastOperationKey !== key) await bridge.applySolidColor(prefs.fallbackColor);
                    if (current !== requestId) return { stale: true };
                    lastOperationKey = key;
                    return publish({ status: 'fallback-color', enabled: true, source: 'neutral', error: '' });
                }
                if (lastOperationKey !== 'fallback-restore') await bridge.restore();
                if (current !== requestId) return { stale: true };
                lastOperationKey = 'fallback-restore';
                return publish({ status: 'fallback-restored', enabled: true, source: 'neutral', error: '' });
            } catch (error) {
                return publish({ status: 'error', enabled: prefs.enabled, source: bg.source || 'neutral', error: error?.message || String(error) });
            }
        });
        return queue;
    }
    function start() {
        if (started) return () => stop();
        started = true;
        unsubscribers.push(backgrounds.subscribe(() => { void scheduleSync(); }));
        unsubscribers.push(settings.subscribe((event) => {
            if (event?.type === 'settings-applied' && event.providerIds?.includes(SETTINGS_ID)) {
                lastOperationKey = ''; void scheduleSync();
            }
        }));
        void scheduleSync();
        return () => stop();
    }
    function stop() {
        requestId += 1;
        while (unsubscribers.length) { try { unsubscribers.pop()?.(); } catch { /* Continue disposing. */ } }
        started = false;
    }
    return Object.freeze({ start, stop, getSnapshot, subscribe, sync: scheduleSync });
}
export const windowsWallpaperController = createWindowsWallpaperController();
export function startWindowsWallpaperController() { return windowsWallpaperController.start(); }
