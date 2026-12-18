export const WINDOWS_COLOR_AUTO_PRESET_SETTINGS_STORAGE_KEY =
    'crayonshell.windowsColorAutoPresets.v1';

export const WINDOWS_COLOR_AUTO_PRESET_SETTINGS_VERSION = 5;

export const DEFAULT_WINDOWS_COLOR_AUTO_PRESET_SETTINGS = Object.freeze({
    enabled: false,
    presets: Object.freeze({})
});

const THEME_ID_PATTERN = /^[a-z0-9](?:[a-z0-9_-]{0,38}[a-z0-9])?$/;
const HEX_COLOR_PATTERN = /^#[0-9a-f]{6}$/i;
const PRESET_MODES = new Set(['dark-accent', 'light-taskbar']);
const LEGACY_PRESET_TARGETS = new Set(['accent', 'taskbar']);
const MAX_THEME_PRESETS = 100;

function normalizeThemeId(value) {
    const themeId = String(value || '').trim().toLowerCase();
    if (!THEME_ID_PATTERN.test(themeId)) {
        throw new TypeError('El ID de tema "' + value + '" no es válido en los presets de Windows.');
    }
    return themeId;
}

function normalizePreset(value, themeId) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
        throw new TypeError('La regla de Windows para "' + themeId + '" debe ser un objeto.');
    }

    let mode = typeof value.mode === 'string'
        ? value.mode.trim().toLowerCase()
        : '';
    if (!mode) {
        const legacyTarget = String(value.target || 'taskbar').trim().toLowerCase();
        if (!LEGACY_PRESET_TARGETS.has(legacyTarget)) {
            throw new TypeError('La regla de "' + themeId + '" contiene un destino de Windows no válido.');
        }
        // Previous schemas used Accent or Taskbar Tint as a single destination.
        // Their effective behavior was the custom Accent color in dark mode.
        mode = 'dark-accent';
    }
    if (!PRESET_MODES.has(mode)) {
        throw new TypeError('La regla de "' + themeId + '" contiene un modo de apariencia de Windows no válido.');
    }

    const color = typeof value.color === 'string' ? value.color.trim().toLowerCase() : '';
    if (!HEX_COLOR_PATTERN.test(color)) {
        throw new TypeError('El color de "' + themeId + '" debe ser un color sólido #RRGGBB.');
    }

    return Object.freeze({ mode, color });
}

function normalizePresetCollection(value) {
    if (value === undefined || value === null) return Object.freeze({});
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
        throw new TypeError('presets debe ser un objeto indexado por ID de tema.');
    }

    const entries = Object.entries(value);
    if (entries.length > MAX_THEME_PRESETS) {
        throw new RangeError('Windows Color Auto Presets admite hasta 100 reglas por tema.');
    }

    const presets = {};
    for (const [rawThemeId, rawPreset] of entries) {
        const themeId = normalizeThemeId(rawThemeId);
        presets[themeId] = normalizePreset(rawPreset, themeId);
    }
    return Object.freeze(presets);
}

function normalizeLegacyColorOverrides(value, fieldName) {
    if (value === undefined || value === null) return {};
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
        throw new TypeError(fieldName + ' debe ser un objeto por ID de tema.');
    }

    const entries = Object.entries(value);
    if (entries.length > MAX_THEME_PRESETS) {
        throw new RangeError(fieldName + ' no puede contener más de 100 temas.');
    }

    const normalized = {};
    for (const [rawThemeId, rawColor] of entries) {
        const themeId = normalizeThemeId(rawThemeId);
        if (typeof rawColor !== 'string' || !HEX_COLOR_PATTERN.test(rawColor.trim())) {
            throw new TypeError('El color de "' + themeId + '" en ' + fieldName + ' debe usar #RRGGBB.');
        }
        normalized[themeId] = rawColor.trim().toLowerCase();
    }
    return normalized;
}

/**
 * Converts the previous global-method schema into one explicit rule per theme.
 * Only colors that the user had explicitly overridden are migrated. Theme Accent
 * tokens are deliberately not used as implicit Windows colors.
 */
function migrateLegacyPresets(source) {
    const accentOverrides = normalizeLegacyColorOverrides(
        source.accentColorOverrides, 'accentColorOverrides'
    );
    const taskbarOverrides = normalizeLegacyColorOverrides(
        source.taskbarColorOverrides, 'taskbarColorOverrides'
    );
    const legacyTarget = source.accentEnabled === true && source.taskbarEnabled !== true
        ? 'accent'
        : 'taskbar';
    const selectedOverrides = legacyTarget === 'accent' ? accentOverrides : taskbarOverrides;
    const presets = {};

    for (const [themeId, color] of Object.entries(selectedOverrides)) {
        presets[themeId] = { target: 'accent', color };
    }
    return presets;
}

export function normalizeWindowsColorAutoPresetSettings(value = {}) {
    const source = value && typeof value === 'object' && !Array.isArray(value)
        ? value
        : {};
    const presets = Object.prototype.hasOwnProperty.call(source, 'presets')
        ? normalizePresetCollection(source.presets)
        : normalizePresetCollection(migrateLegacyPresets(source));

    return Object.freeze({
        enabled: source.enabled === true,
        presets
    });
}

/**
 * Returns normalized settings with one explicit theme rule added or replaced.
 * The caller remains responsible for persisting the returned settings.
 */
export function withWindowsColorAutoPresetRule(settings, themeId, rule) {
    const current = normalizeWindowsColorAutoPresetSettings(settings);
    const normalizedThemeId = normalizeThemeId(themeId);

    return normalizeWindowsColorAutoPresetSettings({
        ...current,
        enabled: true,
        presets: {
            ...current.presets,
            [normalizedThemeId]: rule
        }
    });
}

export function migrateWindowsColorAutoPresetSettings(value, fromVersion) {
    if (![1, 2, 3, 4].includes(fromVersion)) {
        throw new RangeError('No existe una migración de Windows Color Auto Presets desde la versión ' + fromVersion + '.');
    }
    // Version 5 adds an explicit Windows appearance mode to each theme rule.
    // Older Accent/Taskbar rules map to the established dark custom-color mode.
    return normalizeWindowsColorAutoPresetSettings(value);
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
        description: 'Activación y reglas de color definidas por el usuario para cada tema de CrayonShell.',
        version: WINDOWS_COLOR_AUTO_PRESET_SETTINGS_VERSION,
        order: 90,
        readSettings: () => readWindowsColorAutoPresetSettings(storageOverride),
        validateSettings: normalizeWindowsColorAutoPresetSettings,
        migrateSettings: migrateWindowsColorAutoPresetSettings,
        applySettings: (value) => writeWindowsColorAutoPresetSettings(value, storageOverride)
    });
}
