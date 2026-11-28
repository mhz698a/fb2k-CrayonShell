import { getFooSdk } from '../../services/fooSdk.js';
import {
    BUILT_IN_THEMES,
    BUILT_IN_THEME_IDS,
    THEME_ACTIVE_STORAGE_KEY,
    normalizeThemeDefinition,
    serializeThemeDefinition
} from './themePresets.js';

export const THEME_DIRECTORY = '%profile%\\CrayonShell\\themes';

const CSS_TOKEN_PROPERTIES = Object.freeze({
    appBackground: '--cs-app-background',
    sidebarBackground: '--cs-sidebar-background',
    panelBackground: '--cs-panel-background',
    panelRaised: '--cs-panel-raised',
    surfaceBackground: '--cs-surface-background',
    surfaceRaised: '--cs-surface-raised',
    inputBackground: '--cs-input-background',
    controlBackground: '--cs-control-background',
    hoverBackground: '--cs-hover-background',
    border: '--cs-border',
    borderStrong: '--cs-border-strong',
    textPrimary: '--cs-text-primary',
    textSecondary: '--cs-text-secondary',
    textMuted: '--cs-text-muted',
    textSubtle: '--cs-text-subtle',
    accent: '--cs-accent',
    accentStrong: '--cs-accent-strong',
    accentHover: '--cs-accent-hover',
    textOnAccent: '--cs-text-on-accent',
    success: '--cs-success',
    warning: '--cs-warning',
    danger: '--cs-danger',
    scrollTrack: '--cs-scroll-track',
    scrollThumb: '--cs-scroll-thumb'
});

function normalizeFilename(value) {
    const filename = typeof value === 'string' ? value.trim() : '';
    if (!filename || filename.includes('\\') || filename.includes('/') || !filename.toLowerCase().endsWith('.json')) {
        return null;
    }
    return filename;
}

function getStorageValue(storage, key) {
    try {
        return storage?.getItem(key) || null;
    } catch {
        return null;
    }
}

function describeHostFailure(response, operation) {
    const message = typeof response?.error === 'string'
        ? response.error
        : 'El host rechazó la operación.';
    const error = new Error(operation + ': ' + message);
    error.code = response?.code || 'FILE_OPERATION_FAILED';
    return error;
}

function getThemeIdFromFilename(filename) {
    return filename.slice(0, -5).toLocaleLowerCase();
}

export function createThemeService({
    getSdk = getFooSdk,
    storage = globalThis.localStorage,
    root = globalThis.document?.documentElement
} = {}) {
    const themes = new Map(BUILT_IN_THEMES.map((theme) => [theme.id, theme]));
    const listeners = new Set();
    let activeThemeId = 'default';
    let initialized = false;
    let lastError = null;
    let lastSavedPath = null;

    function emit() {
        const snapshot = getSnapshot();
        for (const listener of listeners) {
            try {
                listener(snapshot);
            } catch (error) {
                console.error('[ThemeService] Error notificando un cambio.', error);
            }
        }
    }

    function getSnapshot() {
        return Object.freeze({
            initialized,
            activeThemeId,
            activeTheme: themes.get(activeThemeId) || themes.get('default'),
            themes: Object.freeze(Array.from(themes.values())
                .map((theme) => Object.freeze({
                    ...theme,
                    builtIn: BUILT_IN_THEME_IDS.includes(theme.id),
                    active: theme.id === activeThemeId
                }))),
            lastError,
            lastSavedPath
        });
    }

    function applyTheme(themeId, options = {}) {
        const requestedId = typeof themeId === 'string' ? themeId.trim().toLocaleLowerCase() : '';
        let theme = themes.get(requestedId);
        if (!theme && options.fallbackToDefault === true) {
            theme = themes.get('default');
        }
        if (!theme) {
            throw new Error('No existe un tema disponible con el ID "' + requestedId + '".');
        }

        for (const [key, property] of Object.entries(CSS_TOKEN_PROPERTIES)) {
            root?.style?.setProperty(property, theme.tokens[key]);
        }

        // Compatibility aliases keep existing component styles and layout variables stable.
        root?.style?.setProperty('--bg-principal', theme.tokens.appBackground);
        root?.style?.setProperty('--bg-sidebar', theme.tokens.sidebarBackground);
        root?.style?.setProperty('--texto-color', theme.tokens.textPrimary);
        root?.style?.setProperty('--accent-color', theme.tokens.accent);
        root?.style?.setProperty('--text-primary', theme.tokens.textPrimary);
        root?.style?.setProperty('--primary-text', theme.tokens.textPrimary);
        root?.style?.setProperty('--panel-background', theme.tokens.panelBackground);
        root?.style?.setProperty('--background', theme.tokens.appBackground);
        root?.style?.setProperty('--border-color', theme.tokens.border);
        root?.style?.setProperty('--text-secondary', theme.tokens.textMuted);
        root?.style?.setProperty('--hover-background', theme.tokens.hoverBackground);
        root?.style?.setProperty('--input-background', theme.tokens.inputBackground);
        root?.setAttribute?.('data-crayonshell-theme', theme.id);

        activeThemeId = theme.id;
        lastError = null;
        emit();
        return theme;
    }

    async function refreshSavedThemes() {
        let sdk;
        try {
            sdk = getSdk();
        } catch (error) {
            lastError = error instanceof Error ? error.message : String(error);
            emit();
            return getSnapshot();
        }

        if (!sdk?.file || typeof sdk.file.list !== 'function' || typeof sdk.file.read !== 'function') {
            lastError = 'El SDK no ofrece file.list y file.read para cargar temas guardados.';
            emit();
            return getSnapshot();
        }

        let listing;
        try {
            listing = await sdk.file.list(THEME_DIRECTORY, { pattern: '*.json' });
        } catch (error) {
            lastError = error instanceof Error ? error.message : String(error);
            emit();
            return getSnapshot();
        }

        if (!listing || listing.success === false) {
            if (listing?.code === 'NOT_FOUND') {
                for (const id of Array.from(themes.keys())) {
                    if (!BUILT_IN_THEME_IDS.includes(id)) themes.delete(id);
                }
                lastError = null;
            } else {
                lastError = describeHostFailure(listing, 'No se pudieron listar los temas guardados').message;
            }
            emit();
            return getSnapshot();
        }

        for (const id of Array.from(themes.keys())) {
            if (!BUILT_IN_THEME_IDS.includes(id)) themes.delete(id);
        }

        lastError = null;
        const filenames = Array.isArray(listing.files) ? listing.files : [];
        for (const rawFilename of filenames) {
            const filename = normalizeFilename(rawFilename);
            if (!filename) continue;
            const id = getThemeIdFromFilename(filename);
            if (BUILT_IN_THEME_IDS.includes(id)) continue;

            try {
                const response = await sdk.file.read(THEME_DIRECTORY + String.fromCharCode(92) + filename);
                if (!response || response.success === false || typeof response.content !== 'string') {
                    throw describeHostFailure(response, 'No se pudo leer el archivo de tema');
                }

                const parsed = JSON.parse(response.content);
                const theme = normalizeThemeDefinition(parsed);
                if (theme.id !== id) {
                    throw new Error('El ID del tema no coincide con el nombre del archivo.');
                }
                themes.set(theme.id, theme);
            } catch (error) {
                lastError = error instanceof Error ? error.message : String(error);
            }
        }

        if (!lastError) lastError = null;
        emit();
        return getSnapshot();
    }

    async function initialize() {
        await refreshSavedThemes();
        initialized = true;
        let storedId = 'default';
        const storedValue = getStorageValue(storage, THEME_ACTIVE_STORAGE_KEY);
        if (storedValue) {
            try {
                const parsed = JSON.parse(storedValue);
                storedId = typeof parsed === 'string'
                    ? parsed
                    : parsed?.activeThemeId || 'default';
            } catch {
                storedId = storedValue;
            }
        }
        applyTheme(storedId, { fallbackToDefault: true });
        return getSnapshot();
    }

    async function writeThemeFile(theme) {
        let sdk;
        try {
            sdk = getSdk();
        } catch (error) {
            throw new Error('No se pudo acceder al almacenamiento de temas: '
                + (error instanceof Error ? error.message : String(error)));
        }

        if (!sdk?.file || typeof sdk.file.write !== 'function') {
            throw new Error('El SDK de foo_ui_webview2 no ofrece file.write.');
        }

        const path = THEME_DIRECTORY + String.fromCharCode(92) + theme.id + '.json';
        const response = await sdk.file.write(path, serializeThemeDefinition(theme), { atomic: true });
        if (!response || response.success === false) {
            throw describeHostFailure(response, 'No se pudo guardar el tema');
        }
        lastSavedPath = path;
        lastError = null;
        emit();
        return Object.freeze({ path, bytesWritten: response.bytesWritten ?? null });
    }

    async function saveActiveTheme() {
        const theme = themes.get(activeThemeId);
        if (!theme) throw new Error('No hay un tema activo que se pueda exportar.');
        const saved = await writeThemeFile(theme);
        if (!BUILT_IN_THEME_IDS.includes(theme.id)) themes.set(theme.id, theme);
        emit();
        return saved;
    }

    async function importThemeDefinition(value) {
        const theme = normalizeThemeDefinition(value);
        if (BUILT_IN_THEME_IDS.includes(theme.id)) {
            throw new Error('No se permite reemplazar los temas integrados. Cambia el ID del tema importado.');
        }
        await writeThemeFile(theme);
        themes.set(theme.id, theme);
        lastError = null;
        emit();
        return theme;
    }

    function subscribe(listener) {
        if (typeof listener !== 'function') {
            throw new TypeError('El suscriptor de ThemeService debe ser una función.');
        }
        listeners.add(listener);
        return () => listeners.delete(listener);
    }

    return Object.freeze({
        initialize,
        refreshSavedThemes,
        applyTheme,
        saveActiveTheme,
        importThemeDefinition,
        getTheme: (id) => themes.get(String(id || '').toLocaleLowerCase()) || null,
        getSnapshot,
        subscribe
    });
}
