export const WINDOWS_WALLPAPER_SETTINGS_STORAGE_KEY = 'crayonshell.windowsWallpaper.v1';
export const WINDOWS_WALLPAPER_SETTINGS_VERSION = 1;
export const DEFAULT_WINDOWS_WALLPAPER_SETTINGS = Object.freeze({
    enabled: false, fallbackMode: 'restore', fallbackColor: '#202020'
});
const HEX_COLOR_PATTERN = /^#[0-9a-f]{6}$/i;
export function normalizeWindowsWallpaperSettings(value = {}) {
    const source = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
    return Object.freeze({
        enabled: source.enabled === true,
        fallbackMode: source.fallbackMode === 'solid' || source.fallbackMode === 'accent'
            ? source.fallbackMode : 'restore',
        fallbackColor: typeof source.fallbackColor === 'string' && HEX_COLOR_PATTERN.test(source.fallbackColor.trim())
            ? source.fallbackColor.trim().toLowerCase() : DEFAULT_WINDOWS_WALLPAPER_SETTINGS.fallbackColor
    });
}
function getStorage(storage) {
    if (storage !== undefined) return storage;
    try { return globalThis.localStorage || null; } catch { return null; }
}
export function readWindowsWallpaperSettings(storageOverride) {
    const storage = getStorage(storageOverride);
    try {
        const raw = storage?.getItem(WINDOWS_WALLPAPER_SETTINGS_STORAGE_KEY);
        if (!raw) return normalizeWindowsWallpaperSettings();
        const parsed = JSON.parse(raw);
        return normalizeWindowsWallpaperSettings(parsed?.settings || parsed);
    } catch { return normalizeWindowsWallpaperSettings(); }
}
export function writeWindowsWallpaperSettings(value, storageOverride) {
    const storage = getStorage(storageOverride);
    if (!storage || typeof storage.setItem !== 'function') throw new Error('El almacenamiento de Windows Wallpaper no está disponible.');
    const settings = normalizeWindowsWallpaperSettings(value);
    storage.setItem(WINDOWS_WALLPAPER_SETTINGS_STORAGE_KEY, JSON.stringify({
        version: WINDOWS_WALLPAPER_SETTINGS_VERSION, settings
    }));
    return settings;
}
export function createWindowsWallpaperSettingsProvider(storageOverride) {
    return Object.freeze({
        id: 'windows.wallpaper', label: 'Windows Wallpaper',
        description: 'Sincronización opcional del fondo efectivo de CrayonShell con el escritorio de Windows.',
        version: WINDOWS_WALLPAPER_SETTINGS_VERSION, order: 95,
        readSettings: () => readWindowsWallpaperSettings(storageOverride),
        validateSettings: normalizeWindowsWallpaperSettings,
        applySettings: (value) => writeWindowsWallpaperSettings(value, storageOverride)
    });
}
