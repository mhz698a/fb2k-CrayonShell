import { getFooSdk } from '../../services/fooSdk.js';
import { backgroundImageService } from '../backgrounds/backgroundImageService.js';
import {
    BUILT_IN_THEMES,
    BUILT_IN_THEME_IDS,
    THEME_ACTIVE_STORAGE_KEY,
    THEME_TOKEN_KEYS,
    normalizeThemeDefinition,
    serializeThemeDefinition,
    toBackgroundLibraryImageReference,
    toThemeBackgroundImageReference
} from './themePresets.js';

export const THEME_DIRECTORY = '%profile%\\CrayonShell\\themes';
export const THEME_DEFAULT_STORAGE_KEY = 'crayonshell.theme.default.v1';

function toCssTokenProperty(key) {
    return '--cs-' + key.replace(/[A-Z]/g, (letter) => '-' + letter.toLowerCase());
}

const CSS_TOKEN_PROPERTIES = Object.freeze(Object.fromEntries(
    THEME_TOKEN_KEYS.map((key) => [key, toCssTokenProperty(key)])
));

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
    root = globalThis.document?.documentElement,
    imageService = null
} = {}) {
    const themes = new Map(BUILT_IN_THEMES.map((theme) => [theme.id, theme]));
    const listeners = new Set();
    let activeThemeId = 'default';
    let preferredThemeId = 'default';
    let defaultThemeId = 'default';
    let previewTheme = null;
    let initialized = false;
    let lastError = null;
    let lastSavedPath = null;
    let initializationPromise = null;
    let backgroundMigrationWarnings = [];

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
            preferredThemeId,
            defaultThemeId,
            activeTheme: themes.get(activeThemeId) || themes.get('default'),
            previewTheme,
            themes: Object.freeze(Array.from(themes.values())
                .map((theme) => Object.freeze({
                    ...theme,
                    builtIn: BUILT_IN_THEME_IDS.includes(theme.id),
                    active: theme.id === activeThemeId,
                    isDefault: theme.id === defaultThemeId
                }))),
            lastError,
            lastSavedPath,
            backgroundMigrationWarnings: Object.freeze([...backgroundMigrationWarnings])
        });
    }

    if (typeof imageService?.setThemeReferenceProvider === 'function') {
        imageService.setThemeReferenceProvider(() => Array.from(themes.values())
            .filter((theme) => theme.backgroundImage)
            .map((theme) => ({
                reference: toBackgroundLibraryImageReference(theme.backgroundImage),
                owner: 'theme',
                ownerId: theme.id,
                label: 'Tema ' + theme.id
            })));
    }

    function applyThemeStyles(theme) {
        for (const [key, property] of Object.entries(CSS_TOKEN_PROPERTIES)) {
            root?.style?.setProperty(property, theme.tokens[key]);
        }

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

        applyThemeStyles(theme);
        previewTheme = null;
        root?.setAttribute?.('data-crayonshell-theme', theme.id);
        root?.removeAttribute?.('data-crayonshell-theme-preview');
        activeThemeId = theme.id;
        if (options.persist !== false) {
            preferredThemeId = theme.id;
            try {
                storage?.setItem(THEME_ACTIVE_STORAGE_KEY, JSON.stringify({
                    activeThemeId: theme.id
                }));
            } catch (error) {
                lastError = 'No se pudo guardar la selección del tema: '
                    + (error instanceof Error ? error.message : String(error));
            }
        }
        emit();
        return theme;
    }

    function previewThemeDefinition(value) {
        const theme = normalizeThemeDefinition(value);
        previewTheme = theme;
        applyThemeStyles(theme);
        root?.setAttribute?.('data-crayonshell-theme-preview', theme.id);
        emit();
        return theme;
    }

    function cancelThemePreview() {
        const activeTheme = themes.get(activeThemeId) || themes.get('default');
        previewTheme = null;
        applyThemeStyles(activeTheme);
        root?.removeAttribute?.('data-crayonshell-theme-preview');
        emit();
        return activeTheme;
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

    async function migrateLegacyThemeImages() {
        if (!imageService || typeof imageService.initialize !== 'function') return;
        backgroundMigrationWarnings = [];

        let imageSnapshot;
        try {
            imageSnapshot = await imageService.initialize();
        } catch (error) {
            backgroundMigrationWarnings.push(
                'No se pudo consultar la configuración anterior de imágenes: '
                + (error?.message || String(error))
            );
            return;
        }

        const assignments = Object.entries(imageSnapshot?.settings?.themeImages || {});
        for (const [themeId, libraryReference] of assignments) {
            const theme = themes.get(themeId);
            if (!theme) {
                // Keep unresolved legacy assignments so they can be repaired instead of discarded.
                continue;
            }
            if (BUILT_IN_THEME_IDS.includes(themeId)) {
                backgroundMigrationWarnings.push(
                    'La asignación anterior del tema integrado ' + themeId + ' no se migró.'
                );
                continue;
            }

            try {
                const updatedTheme = theme.backgroundImage
                    ? theme
                    : normalizeThemeDefinition({
                        ...theme,
                        backgroundImage: toThemeBackgroundImageReference(libraryReference)
                    });

                if (!theme.backgroundImage) {
                    await writeThemeFile(updatedTheme);
                    themes.set(themeId, updatedTheme);
                }

                // Remove the old mapping only after the theme JSON has been saved.
                await imageService.removeThemeImage(themeId);

                const reference = toBackgroundLibraryImageReference(updatedTheme.backgroundImage);
                if (reference && typeof imageService.loadImageDataUrl === 'function') {
                    try {
                        await imageService.loadImageDataUrl(reference);
                    } catch (error) {
                        backgroundMigrationWarnings.push(
                            'El tema ' + updatedTheme.name + ' conserva la referencia de fondo, '
                            + 'pero la imagen no está disponible o no se pudo validar: '
                            + (error?.message || String(error))
                        );
                    }
                }
            } catch (error) {
                backgroundMigrationWarnings.push(
                    'No se pudo migrar la imagen del tema ' + themeId + ': '
                    + (error?.message || String(error))
                );
            }
        }
        emit();
    }

    async function initialize() {
        if (initialized) return getSnapshot();
        if (initializationPromise) return initializationPromise;

        initializationPromise = (async () => {
            await refreshSavedThemes();
            await migrateLegacyThemeImages();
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
        const storedDefault = getStorageValue(storage, THEME_DEFAULT_STORAGE_KEY);
        if (storedDefault && themes.has(storedDefault)) defaultThemeId = storedDefault;
        else defaultThemeId = 'default';
            applyTheme(storedId, { fallbackToDefault: true });
            return getSnapshot();
        })();

        try {
            return await initializationPromise;
        } finally {
            initializationPromise = null;
        }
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

    async function importThemeDefinition(value, options = {}) {
        let theme = normalizeThemeDefinition(value);
        if (themes.has(theme.id)) {
            const requestedId = typeof options.newId === 'string'
                ? options.newId.trim().toLocaleLowerCase()
                : '';
            if (!requestedId) {
                const error = new Error('Ya existe un tema con el ID "' + theme.id + '". Asigna un ID nuevo para importarlo sin sobrescribir el existente.');
                error.code = 'THEME_ID_CONFLICT';
                throw error;
            }
            theme = normalizeThemeDefinition({ ...theme, id: requestedId });
            if (themes.has(theme.id)) {
                const error = new Error('El ID nuevo "' + theme.id + '" también está ocupado. Elige otro.');
                error.code = 'THEME_ID_CONFLICT';
                throw error;
            }
        }
        await writeThemeFile(theme);
        themes.set(theme.id, theme);
        lastError = null;
        emit();
        return theme;
    }


    function createThemeId(name) {
        const base = String(name || 'tema')
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .toLocaleLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-+|-+$/g, '')
            .slice(0, 32) || 'tema';
        let candidate = base;
        let suffix = 2;
        while (themes.has(candidate)) {
            candidate = base.slice(0, 36 - String(suffix).length) + '-' + suffix;
            suffix += 1;
        }
        return candidate;
    }

    async function createTheme(name, sourceId = activeThemeId) {
        const cleanName = typeof name === 'string' ? name.trim() : '';
        if (!cleanName || cleanName.length > 64) {
            throw new TypeError('El nombre del tema debe tener entre 1 y 64 caracteres.');
        }
        const source = themes.get(String(sourceId || '').toLocaleLowerCase())
            || themes.get('default');
        const theme = normalizeThemeDefinition({
            id: createThemeId(cleanName),
            name: cleanName,
            description: 'Tema personalizado creado en CrayonShell.',
            backgroundImage: source.backgroundImage || '',
            tokens: { ...source.tokens }
        });
        await writeThemeFile(theme);
        themes.set(theme.id, theme);
        emit();
        return theme;
    }

    async function duplicateTheme(themeId, name) {
        const source = themes.get(String(themeId || '').toLocaleLowerCase());
        if (!source) throw new Error('No existe el tema que se quiere duplicar.');
        return createTheme(name || (source.name + ' (copia)'), source.id);
    }

    async function updateThemeDefinition(value) {
        const theme = normalizeThemeDefinition(value);
        if (BUILT_IN_THEME_IDS.includes(theme.id)) {
            throw new Error('Los temas integrados no se pueden modificar.');
        }
        if (!themes.has(theme.id)) {
            throw new Error('El tema personalizado ya no existe. Actualiza la lista antes de editarlo.');
        }
        await writeThemeFile(theme);
        themes.set(theme.id, theme);
        if (activeThemeId === theme.id) applyTheme(theme.id);
        else emit();
        return theme;
    }

    async function renameTheme(themeId, name) {
        const current = themes.get(String(themeId || '').toLocaleLowerCase());
        if (!current || BUILT_IN_THEME_IDS.includes(current.id)) {
            throw new Error('Solo se pueden renombrar temas personalizados.');
        }
        return updateThemeDefinition({
            ...current,
            name: String(name || '').trim()
        });
    }

    async function deleteTheme(themeId) {
        const id = String(themeId || '').trim().toLocaleLowerCase();
        const theme = themes.get(id);
        if (!theme) throw new Error('El tema seleccionado ya no existe.');
        if (BUILT_IN_THEME_IDS.includes(id)) {
            throw new Error('Los temas integrados no se pueden eliminar.');
        }
        const sdk = getSdk();
        if (typeof sdk?.file?.delete !== 'function') {
            throw new Error('El SDK no ofrece file.delete para eliminar temas.');
        }
        const response = await sdk.file.delete(
            THEME_DIRECTORY + String.fromCharCode(92) + id + '.json',
            { moveToTrash: true }
        );
        if (!response || response.success === false) {
            throw describeHostFailure(response, 'No se pudo eliminar el tema');
        }
        themes.delete(id);
        if (defaultThemeId === id) setDefaultTheme('default');
        if (preferredThemeId === id && activeThemeId !== id) {
            preferredThemeId = themes.has(defaultThemeId) ? defaultThemeId : 'default';
            try {
                storage?.setItem(THEME_ACTIVE_STORAGE_KEY, JSON.stringify({ activeThemeId: preferredThemeId }));
            } catch {
                // Keep the valid in-memory fallback when storage is unavailable.
            }
        }
        if (activeThemeId === id) {
            applyTheme(defaultThemeId === id ? 'default' : defaultThemeId, { fallbackToDefault: true });
            try {
                storage?.setItem(THEME_ACTIVE_STORAGE_KEY, JSON.stringify({
                    activeThemeId
                }));
            } catch {
                // The in-memory theme remains active for this session.
            }
        } else {
            emit();
        }
        return true;
    }

    function setDefaultTheme(themeId) {
        const id = String(themeId || '').trim().toLocaleLowerCase();
        if (!themes.has(id)) throw new Error('No existe el tema que se quiere establecer como predeterminado.');
        defaultThemeId = id;
        try {
            storage?.setItem(THEME_DEFAULT_STORAGE_KEY, id);
        } catch (error) {
            throw new Error('No se pudo guardar el tema predeterminado: '
                + (error instanceof Error ? error.message : String(error)));
        }
        emit();
        return id;
    }

    function restoreBuiltInTheme(themeId) {
        const id = String(themeId || '').trim().toLocaleLowerCase();
        if (!BUILT_IN_THEME_IDS.includes(id)) {
            throw new Error('Solo se pueden restaurar los temas integrados.');
        }
        const restored = applyTheme(id);
        try {
            storage?.setItem(THEME_ACTIVE_STORAGE_KEY, JSON.stringify({
                activeThemeId: id
            }));
        } catch (error) {
            throw new Error('El tema integrado se restauró, pero no se pudo persistir la selección: '
                + (error instanceof Error ? error.message : String(error)));
        }
        return restored;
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
        previewThemeDefinition,
        cancelThemePreview,
        saveActiveTheme,
        importThemeDefinition,
        createTheme,
        duplicateTheme,
        updateThemeDefinition,
        renameTheme,
        deleteTheme,
        setDefaultTheme,
        restoreBuiltInTheme,
        migrateLegacyThemeImages,
        getTheme: (id) => themes.get(String(id || '').toLocaleLowerCase()) || null,
        getSnapshot,
        subscribe
    });
}
