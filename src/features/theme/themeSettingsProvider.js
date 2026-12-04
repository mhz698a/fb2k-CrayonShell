import {
    BUILT_IN_THEME_IDS,
    THEME_ACTIVE_STORAGE_KEY
} from './themePresets.js';
import { THEME_DEFAULT_STORAGE_KEY } from './themeService.js';

const THEME_ID_PATTERN = /^[a-z0-9](?:[a-z0-9_-]{0,38}[a-z0-9])?$/;

export function normalizeThemeSettings(value = {}) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
        throw new TypeError('Los ajustes del tema deben ser un objeto.');
    }

    const activeThemeId = typeof value.activeThemeId === 'string'
        ? value.activeThemeId.trim().toLocaleLowerCase()
        : 'default';
    const defaultThemeId = typeof value.defaultThemeId === 'string'
        ? value.defaultThemeId.trim().toLocaleLowerCase()
        : 'default';

    if (!THEME_ID_PATTERN.test(activeThemeId)) {
        throw new TypeError('El ID del tema activo no es válido.');
    }
    if (!THEME_ID_PATTERN.test(defaultThemeId)) {
        throw new TypeError('El ID del tema predeterminado no es válido.');
    }

    return { activeThemeId, defaultThemeId };
}

function readStoredTheme(storage) {
    try {
        const raw = storage?.getItem(THEME_ACTIVE_STORAGE_KEY);
        return raw ? JSON.parse(raw) : { activeThemeId: 'default' };
    } catch {
        return { activeThemeId: 'default' };
    }
}

function readStoredDefaultTheme(storage) {
    try {
        return storage?.getItem(THEME_DEFAULT_STORAGE_KEY) || 'default';
    } catch {
        return 'default';
    }
}

export function createThemeSettingsProvider(themeService, storage = globalThis.localStorage) {
    if (!themeService
        || typeof themeService.applyTheme !== 'function'
        || typeof themeService.setDefaultTheme !== 'function') {
        throw new TypeError('Se requiere un ThemeService válido.');
    }

    return Object.freeze({
        id: 'theme.active',
        label: 'Tema de CrayonShell',
        description: 'Tema activo y predeterminado. Las definiciones personalizadas se exportan como archivos JSON independientes.',
        version: 1,
        order: 15,
        readSettings: () => normalizeThemeSettings({
            ...readStoredTheme(storage),
            defaultThemeId: readStoredDefaultTheme(storage)
        }),
        validateSettings: normalizeThemeSettings,
        getImportWarnings: (value) => {
            const normalized = normalizeThemeSettings(value);
            const customIds = [normalized.activeThemeId, normalized.defaultThemeId]
                .filter((id) => !BUILT_IN_THEME_IDS.includes(id));
            return customIds.length
                ? ['El respaldo conserva los IDs de los temas personalizados; importa también sus archivos JSON o ZIP en esta instalación.']
                : [];
        },
        applySettings: (value) => {
            const normalized = normalizeThemeSettings(value);
            const requestedDefault = themeService.getTheme(normalized.defaultThemeId)
                ? normalized.defaultThemeId
                : 'default';
            themeService.setDefaultTheme(requestedDefault);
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
            return {
                activeThemeId: theme.id,
                defaultThemeId: requestedDefault
            };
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
