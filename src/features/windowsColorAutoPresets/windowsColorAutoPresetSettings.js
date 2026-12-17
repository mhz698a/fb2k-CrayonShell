export const WINDOWS_COLOR_AUTO_PRESET_SETTINGS_STORAGE_KEY =
    'crayonshell.windowsColorAutoPresets.v1';

export const WINDOWS_COLOR_AUTO_PRESET_SETTINGS_VERSION = 6;

export const DEFAULT_WINDOWS_COLOR_AUTO_PRESET_SETTINGS = Object.freeze({
    enabled: false,
    presets: Object.freeze({})
});

const THEME_ID_PATTERN = /^[a-z0-9](?:[a-z0-9_-]{0,38}[a-z0-9])?$/;
const HEX_COLOR_PATTERN = /^#[0-9a-f]{6}$/i;
const DEFAULT_WINDOWS_LIGHT_ACCENT_COLOR = '#007acc';
const PRESET_TARGETS = new Set(['accent', 'taskbar']);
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

    const mode = value.mode === undefined
        ? 'custom-color'
        : String(value.mode).trim().toLowerCase();

    if (mode === 'windows-light') {
        // Older v5 rules never exposed a Light Accent picker. New v6 rules
        // preserve the explicit color selected in CrayonShell.
        const color = value.color === undefined
            ? DEFAULT_WINDOWS_LIGHT_ACCENT_COLOR
            : typeof value.color === 'string' ? value.color.trim().toLowerCase() : '';
        if (!HEX_COLOR_PATTERN.test(color)) {
            throw new TypeError('El color Accent de "' + themeId + '" debe ser un color sólido #RRGGBB.');
        }
        return Object.freeze({ mode: 'windows-light', color });
    }

    if (mode !== 'custom-color') {
        throw new TypeError('La regla de "' + themeId + '" contiene un modo de apariencia no válido.');
    }

    if (value.mode === undefined) {
        const legacyTarget = String(value.target || 'taskbar').trim().toLowerCase();
        if (!PRESET_TARGETS.has(legacyTarget)) {
            throw new TypeError('La regla de "' + themeId + '" contiene un destino de Windows no válido.');
        }
    }

    const color = typeof value.color === 'string' ? value.color.trim().toLowerCase() : '';
    if (!HEX_COLOR_PATTERN.test(color)) {
        throw new TypeError('El color de "' + themeId + '" debe ser un color sólido #RRGGBB.');
    }

    // Legacy taskbar/accent rules converge on the new custom-color mode.
    // Alpha belonged to ExplorerTAP and is no longer part of this model.
    return Object.freeze({ mode: 'custom-color', color });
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

export function migrateWindowsColorAutoPresetSettings(value, fromVersion) {
    if (![1, 2, 3, 4, 5].includes(fromVersion)) {
        throw new RangeError('No existe una migración de Windows Color Auto Presets desde la versión ' + fromVersion + '.');
    }

    // Versions 1–5 stored Windows Light without a selectable Accent color.
    // Drop dormant legacy color fields and migrate to the documented fallback.
    const source = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
    const legacyPresets = source.presets && typeof source.presets === 'object'
        && !Array.isArray(source.presets) ? source.presets : null;
    if (!legacyPresets) return normalizeWindowsColorAutoPresetSettings(source);
    const presets = Object.fromEntries(Object.entries(legacyPresets).map(([themeId, preset]) => [
        themeId,
        preset && typeof preset === 'object' && preset.mode === 'windows-light'
            ? { mode: 'windows-light' }
            : preset
    ]));
    return normalizeWindowsColorAutoPresetSettings({ ...source, presets });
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
        const isEnvelope = parsed && typeof parsed === 'object' && !Array.isArray(parsed)
            && parsed.settings && typeof parsed.settings === 'object'
            && !Array.isArray(parsed.settings);
        const source = isEnvelope ? parsed.settings
            : parsed && typeof parsed === 'object' && !Array.isArray(parsed)
                ? parsed
                : {};

        if (isEnvelope && Number.isSafeInteger(parsed.version)
            && parsed.version < WINDOWS_COLOR_AUTO_PRESET_SETTINGS_VERSION) {
            const migrated = migrateWindowsColorAutoPresetSettings(source, parsed.version);
            try {
                storage?.setItem?.(WINDOWS_COLOR_AUTO_PRESET_SETTINGS_STORAGE_KEY, JSON.stringify({
                    version: WINDOWS_COLOR_AUTO_PRESET_SETTINGS_VERSION,
                    settings: migrated
                }));
            } catch (migrationError) {
                console.warn('[Windows Color Auto Presets] No se pudo persistir la migración local.', migrationError);
            }
            return migrated;
        }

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
        description: 'Modalidad de apariencia de Windows y color personalizado por tema de CrayonShell.',
        version: WINDOWS_COLOR_AUTO_PRESET_SETTINGS_VERSION,
        order: 90,
        readSettings: () => readWindowsColorAutoPresetSettings(storageOverride),
        validateSettings: normalizeWindowsColorAutoPresetSettings,
        migrateSettings: migrateWindowsColorAutoPresetSettings,
        applySettings: (value) => writeWindowsColorAutoPresetSettings(value, storageOverride)
    });
}
