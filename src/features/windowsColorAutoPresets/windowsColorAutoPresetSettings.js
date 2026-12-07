export const WINDOWS_COLOR_AUTO_PRESET_SETTINGS_STORAGE_KEY =
    'crayonshell.windowsColorAutoPresets.v1';

export const WINDOWS_COLOR_AUTO_PRESET_SETTINGS_VERSION = 1;

export const DEFAULT_WINDOWS_COLOR_AUTO_PRESET_SETTINGS = Object.freeze({
    enabled: false,
    accentEnabled: false,
    taskbarEnabled: true,
    accentColorOverrides: Object.freeze({}),
    taskbarColorOverrides: Object.freeze({}),
    taskbarAlpha: 255
});

const THEME_ID_PATTERN = /^[a-z0-9](?:[a-z0-9_-]{0,38}[a-z0-9])?$/;
const HEX_COLOR_PATTERN = /^#[0-9a-f]{6}$/i;

function normalizeColorOverrides(value, fieldName) {
    if (value === undefined || value === null) return {};
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
        throw new TypeError(fieldName + ' debe ser un objeto por ID de tema.');
    }

    const entries = Object.entries(value);
    if (entries.length > 100) {
        throw new RangeError(fieldName + ' no puede contener más de 100 temas.');
    }

    const normalized = {};
    for (const [rawThemeId, rawColor] of entries) {
        const themeId = String(rawThemeId).trim().toLowerCase();
        if (!THEME_ID_PATTERN.test(themeId)) {
            throw new TypeError('El ID de tema "' + rawThemeId + '" no es válido en ' + fieldName + '.');
        }
        if (typeof rawColor !== 'string' || !HEX_COLOR_PATTERN.test(rawColor.trim())) {
            throw new TypeError('El color de "' + themeId + '" en ' + fieldName + ' debe usar #RRGGBB.');
        }
        normalized[themeId] = rawColor.trim().toLowerCase();
    }
    return normalized;
}

export function normalizeWindowsColorAutoPresetSettings(value = {}) {
    const source = value && typeof value === 'object' && !Array.isArray(value)
        ? value
        : {};
    const rawAlpha = source.taskbarAlpha === undefined
        ? DEFAULT_WINDOWS_COLOR_AUTO_PRESET_SETTINGS.taskbarAlpha
        : Number(source.taskbarAlpha);

    if (!Number.isInteger(rawAlpha) || rawAlpha < 0 || rawAlpha > 255) {
        throw new RangeError('La opacidad de Taskbar Tint debe estar entre 0 y 255.');
    }

    // Accent Color and Taskbar Tint are alternative ways to drive the
    // Windows appearance. When legacy settings enable both, prefer Taskbar Tint.
    const wantsAccent = source.accentEnabled === true;
    const wantsTaskbar = source.taskbarEnabled === true;
    const accentEnabled = wantsAccent && !wantsTaskbar;

    return Object.freeze({
        enabled: source.enabled === true,
        accentEnabled,
        taskbarEnabled: !accentEnabled,
        accentColorOverrides: Object.freeze(normalizeColorOverrides(
            source.accentColorOverrides, 'accentColorOverrides'
        )),
        taskbarColorOverrides: Object.freeze(normalizeColorOverrides(
            source.taskbarColorOverrides, 'taskbarColorOverrides'
        )),
        taskbarAlpha: rawAlpha
    });
}

function getStorage(storage) {
    if (storage !== undefined) return storage;
    try {
        return globalThis.localStorage || null;
    } catch {
        return null;
    }
}

export function readWindowsColorAutoPresetSettings(storageOverride) {
    const storage = getStorage(storageOverride);
    try {
        const raw = storage?.getItem(WINDOWS_COLOR_AUTO_PRESET_SETTINGS_STORAGE_KEY);
        if (!raw) return normalizeWindowsColorAutoPresetSettings();
        const parsed = JSON.parse(raw);
        const source = parsed && typeof parsed === 'object' && !Array.isArray(parsed)
            ? parsed.settings && typeof parsed.settings === 'object'
                ? parsed.settings
                : parsed
            : {};
        return normalizeWindowsColorAutoPresetSettings(source);
    } catch {
        return normalizeWindowsColorAutoPresetSettings();
    }
}

export function writeWindowsColorAutoPresetSettings(value, storageOverride) {
    const storage = getStorage(storageOverride);
    if (!storage || typeof storage.setItem !== 'function') {
        throw new Error('El almacenamiento de Windows Color Auto Presets no está disponible.');
    }
    const settings = normalizeWindowsColorAutoPresetSettings(value);
    storage.setItem(WINDOWS_COLOR_AUTO_PRESET_SETTINGS_STORAGE_KEY, JSON.stringify({
        version: WINDOWS_COLOR_AUTO_PRESET_SETTINGS_VERSION,
        settings
    }));
    return settings;
}

export function createWindowsColorAutoPresetSettingsProvider(storageOverride) {
    return Object.freeze({
        id: 'windows.color-auto-presets',
        label: 'Windows Color Auto Presets',
        description: 'Activación, colores de énfasis, colores por tema y opacidad de la barra de tareas.',
        version: WINDOWS_COLOR_AUTO_PRESET_SETTINGS_VERSION,
        order: 90,
        readSettings: () => readWindowsColorAutoPresetSettings(storageOverride),
        validateSettings: normalizeWindowsColorAutoPresetSettings,
        applySettings: (value) => writeWindowsColorAutoPresetSettings(value, storageOverride)
    });
}
