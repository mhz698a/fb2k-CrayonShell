import {
    BUILT_IN_THEME_IDS,
    THEME_ACTIVE_STORAGE_KEY
} from './themePresets.js';

export function normalizeThemeSettings(value = {}) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
        throw new TypeError('Los ajustes del tema deben ser un objeto.');
    }

    const activeThemeId = typeof value.activeThemeId === 'string'
        ? value.activeThemeId.trim().toLocaleLowerCase()
        : 'default';

    if (!/^[a-z0-9](?:[a-z0-9_-]{0,38}[a-z0-9])?$/.test(activeThemeId)) {
        throw new TypeError('El ID del tema activo no es válido.');
    }

    return { activeThemeId };
}

function readStoredTheme(storage) {
    try {
        const raw = storage?.getItem(THEME_ACTIVE_STORAGE_KEY);
        return raw ? JSON.parse(raw) : { activeThemeId: 'default' };
    } catch {
        return { activeThemeId: 'default' };
    }
}

export function createThemeSettingsProvider(themeService, storage = globalThis.localStorage) {
    if (!themeService || typeof themeService.applyTheme !== 'function') {
        throw new TypeError('Se requiere un ThemeService válido.');
    }

    return Object.freeze({
        id: 'theme.active',
        label: 'Tema de CrayonShell',
        description: 'Identificador del tema activo. Las definiciones personalizadas se exportan como archivos JSON independientes.',
        version: 1,
        order: 15,
        readSettings: () => normalizeThemeSettings(readStoredTheme(storage)),
        validateSettings: normalizeThemeSettings,
        getImportWarnings: (value) => !BUILT_IN_THEME_IDS.includes(value.activeThemeId)
            ? ['El respaldo guarda el ID del tema activo; exporta también el archivo JSON del tema personalizado para trasladarlo a otra instalación.']
            : [],
        applySettings: (value) => {
            const normalized = normalizeThemeSettings(value);
            const theme = themeService.applyTheme(normalized.activeThemeId, {
                fallbackToDefault: true
            });
            try {
                storage?.setItem(THEME_ACTIVE_STORAGE_KEY, JSON.stringify({
                    activeThemeId: theme.id
                }));
            } catch (error) {
                throw new Error('No se pudo persistir el tema activo: '
                    + (error instanceof Error ? error.message : String(error)));
            }
            return { activeThemeId: theme.id };
        }
    });
}

export function registerThemeSettingsProvider(registry, themeService, storage) {
    if (!registry || typeof registry.register !== 'function'
        || typeof registry.has !== 'function') {
        throw new TypeError('Se requiere un SettingsRegistry válido.');
    }
    if (registry.has('theme.active')) return () => false;
    return registry.register(createThemeSettingsProvider(themeService, storage));
}
