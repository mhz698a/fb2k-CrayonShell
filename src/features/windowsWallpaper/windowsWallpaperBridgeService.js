import { getFooSdk } from '../../services/fooSdk.js';
import { createWindowsColorBridgeService } from '../windowsColorAutoPresets/windowsColorBridgeService.js';
const IMAGE_REFERENCE_PATTERN = /^backgrounds\/(bg_[a-f0-9]{32}\.(?:png|jpg|webp))$/i;
export function createWindowsWallpaperBridgeService({ getSdk = getFooSdk, bridge = createWindowsColorBridgeService() } = {}) {
    let profilePathPromise = null;
    async function getProfilePath() {
        if (!profilePathPromise) profilePathPromise = Promise.resolve().then(async () => {
            const sdk = getSdk();
            if (typeof sdk?.misc?.getProfilePath !== 'function') throw new Error('El SDK no puede resolver la ruta del perfil.');
            const result = await sdk.misc.getProfilePath();
            const path = String(result?.path || result?.value || '').trim();
            if (result?.success !== true || !path) throw new Error('foobar2000 no devolvió una ruta de perfil válida.');
            return path.replace(/[\\/]+$/, '');
        }).catch((error) => { profilePathPromise = null; throw error; });
        return profilePathPromise;
    }
    async function resolveImagePath(reference) {
        const match = String(reference || '').trim().match(IMAGE_REFERENCE_PATTERN);
        if (!match) throw new TypeError('La referencia no pertenece a la biblioteca de fondos de CrayonShell.');
        return (await getProfilePath()) + '\\CrayonShell\\backgrounds\\' + match[1];
    }
    return Object.freeze({
        connect: bridge.connect, getSnapshot: bridge.getSnapshot, subscribe: bridge.subscribe,
        queryCapabilities: bridge.queryWallpaperCapabilities,
        queryStatus: bridge.queryWallpaperStatus,
        resolveImagePath,
        applyImageReference: async (reference) => bridge.applyWallpaperImage(await resolveImagePath(reference)),
        applySolidColor: bridge.applyWallpaperColor,
        restore: bridge.restoreWallpaper
    });
}
export const windowsWallpaperBridgeService = createWindowsWallpaperBridgeService();
