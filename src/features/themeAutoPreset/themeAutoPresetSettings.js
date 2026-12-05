import {
    requireSettingsStorage,
    resolveSettingsStorage
} from '../settings/storageAccess.js';

export const THEME_AUTO_PRESET_SETTINGS_STORAGE_KEY = 'crayonshell.theme.auto-preset.settings.v1';
export const THEME_AUTO_PRESET_SETTINGS_VERSION = 1;

let nextRuleId = 0;

function normalizeThemeId(value, fieldName = 'El tema') {
    const id = String(value ?? '').trim().toLocaleLowerCase();
    if (!id || id.length > 100) {
        throw new TypeError(fieldName + ' debe tener un identificador válido.');
    }
    return id;
}

function toThemeFilesystemPath(path) {
    let normalized = String(path || '').trim();
    normalized = normalized.replace(/\|subsong:\d+$/i, '');

    if (/^file:\/\//i.test(normalized)) {
        normalized = normalized.replace(/^file:\/\//i, '');
        if (/^\/[a-z]:[\\/]/i.test(normalized)) {
            normalized = normalized.slice(1);
        } else if (!/^[a-z]:[\\/]/i.test(normalized) && !normalized.startsWith('/')) {
            normalized = '\\\\' + normalized;
        }
        try {
            normalized = decodeURIComponent(normalized);
        } catch {
            // Keep the path unchanged when the URI contains invalid escapes.
        }
    }

    return normalized.replace(/\//g, '\\');
}

export function normalizeThemeAutoPresetPath(path) {
    return toThemeFilesystemPath(path).replace(/\\+$/, '').toLocaleLowerCase('en-US');
}

/** Returns an absolute local parent directory. Streams and relative paths return an empty string. */
export function getThemeTrackDirectory(path) {
    const filesystemPath = toThemeFilesystemPath(path);
    const isDrivePath = /^[a-z]:\\/i.test(filesystemPath);
    const isUncPath = filesystemPath.startsWith('\\\\');
    if (!filesystemPath || (!isDrivePath && !isUncPath)) return '';

    const separatorIndex = filesystemPath.lastIndexOf('\\');
    if (separatorIndex < 0) return '';
    if (/^[a-z]:$/i.test(filesystemPath.slice(0, separatorIndex))) {
        return filesystemPath.slice(0, separatorIndex + 1);
    }
    return filesystemPath.slice(0, separatorIndex);
}

function normalizeRule(rule) {
    if (!rule || typeof rule !== 'object' || Array.isArray(rule)) {
        throw new TypeError('Cada regla Theme Auto-Preset debe ser un objeto.');
    }

    const id = String(rule.id || '').trim();
    const path = String(rule.path || '').trim();
    const themeId = normalizeThemeId(rule.themeId, 'El tema de la regla');
    const priority = Number(rule.priority ?? 0);

    if (!id || id.length > 100) {
        throw new TypeError('Cada regla Theme Auto-Preset debe tener un identificador estable.');
    }
    if (!path || path.length > 32768) {
        throw new TypeError('Cada regla Theme Auto-Preset debe contener una ruta válida.');
    }
    const normalizedPath = normalizeThemeAutoPresetPath(path);
    if (!/^[a-z]:\\/i.test(normalizedPath) && !normalizedPath.startsWith('\\\\')) {
        throw new TypeError('Las reglas Theme Auto-Preset requieren una ruta absoluta local (unidad o UNC).');
    }
    if (!Number.isFinite(priority)) {
        throw new TypeError('La prioridad de la regla debe ser numérica.');
    }

    return {
        id,
        path,
        themeId,
        enabled: rule.enabled !== false,
        priority: Math.max(-1000, Math.min(1000, Math.trunc(priority)))
    };
}

export function normalizeThemeAutoPresetSettings(value = {}) {
    const source = value && typeof value === 'object' && !Array.isArray(value)
        ? value
        : {};
    const folderRulesSource = Array.isArray(source.folderRules) ? source.folderRules : [];
    const trackRulesSource = Array.isArray(source.trackRules) ? source.trackRules : [];

    if (folderRulesSource.length > 1000 || trackRulesSource.length > 5000) {
        throw new TypeError('El administrador Theme Auto-Presets supera el límite permitido de reglas.');
    }

    const ids = new Set();
    const normalizeUniqueRule = (rule) => {
        const normalized = normalizeRule(rule);
        if (ids.has(normalized.id)) {
            throw new TypeError('Existe más de una regla con el identificador ' + normalized.id + '.');
        }
        ids.add(normalized.id);
        return normalized;
    };

    return {
        enabled: source.enabled !== false,
        folderRules: folderRulesSource.map(normalizeUniqueRule),
        trackRules: trackRulesSource.map(normalizeUniqueRule)
    };
}

export function readThemeAutoPresetSettings(storageOverride) {
    const storage = resolveSettingsStorage(storageOverride);
    if (!storage || typeof storage.getItem !== 'function') {
        return normalizeThemeAutoPresetSettings();
    }

    try {
        const raw = storage.getItem(THEME_AUTO_PRESET_SETTINGS_STORAGE_KEY);
        if (!raw) return normalizeThemeAutoPresetSettings();
        const parsed = JSON.parse(raw);
        if (parsed?.version !== undefined
            && parsed.version !== THEME_AUTO_PRESET_SETTINGS_VERSION) {
            return normalizeThemeAutoPresetSettings();
        }
        return normalizeThemeAutoPresetSettings(parsed);
    } catch {
        return normalizeThemeAutoPresetSettings();
    }
}

export function writeThemeAutoPresetSettings(value, storageOverride) {
    const storage = requireSettingsStorage(storageOverride);
    const settings = normalizeThemeAutoPresetSettings(value);
    storage.setItem(THEME_AUTO_PRESET_SETTINGS_STORAGE_KEY, JSON.stringify({
        version: THEME_AUTO_PRESET_SETTINGS_VERSION,
        ...settings
    }));
    return settings;
}

export function createThemeAutoPresetRule(path, themeId, options = {}) {
    const id = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : 'theme-rule-' + Date.now().toString(36) + '-' + (++nextRuleId).toString(36);

    return {
        id,
        path: String(path || '').trim(),
        themeId: String(themeId || '').trim().toLocaleLowerCase(),
        enabled: options.enabled !== false,
        priority: Number.isFinite(Number(options.priority)) ? Math.trunc(Number(options.priority)) : 0
    };
}
