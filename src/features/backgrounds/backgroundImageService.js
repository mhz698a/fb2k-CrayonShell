import { getFooSdk } from '../../services/fooSdk.js';
import { BUILT_IN_THEME_IDS } from '../theme/themePresets.js';
import {
    DEFAULT_BACKGROUND_SETTINGS,
    getBackgroundImageReferences,
    normalizeBackgroundImageReference,
    normalizeBackgroundImageSettings,
    serializeBackgroundImageSettings
} from './backgroundImageSettings.js';

export const BACKGROUND_IMAGE_DIRECTORY = '%profile%\\CrayonShell\\backgrounds';
export const BACKGROUND_SETTINGS_PATH = '%profile%\\CrayonShell\\background-presets.json';
export const MAX_BACKGROUND_IMAGE_BYTES = 20 * 1024 * 1024;
export const MAX_BACKGROUND_IMAGE_EDGE = 8192;
export const MAX_BACKGROUND_IMAGE_PIXELS = 24 * 1000 * 1000;
export const BACKGROUND_IMAGE_CACHE_LIMIT_BYTES = 64 * 1024 * 1024;

const EXTENSION_TO_MIME = Object.freeze({
    png: 'image/png',
    jpg: 'image/jpeg',
    webp: 'image/webp'
});
const MIME_TO_EXTENSION = Object.freeze({
    'image/png': 'png',
    'image/jpeg': 'jpg',
    'image/webp': 'webp'
});

function isFailure(response) {
    return !response || response.success === false;
}

function hostError(response, operation) {
    const error = new Error(operation + ': '
        + (typeof response?.error === 'string' ? response.error : 'el host rechazó la operación.'));
    error.code = response?.code || 'FILE_OPERATION_FAILED';
    return error;
}

function assertSuccess(response, operation) {
    if (isFailure(response)) throw hostError(response, operation);
    return response;
}

function joinHostPath(directory, filename) {
    return directory.replace(/[\\/]+$/, '') + '\\' + filename;
}

function getFilename(path) {
    return String(path || '').replace(/\\/g, '/').split('/').pop() || '';
}

function getApproximateBase64Size(value) {
    const base64 = String(value || '');
    const padding = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0;
    return Math.max(0, Math.floor(base64.length * 3 / 4) - padding);
}

function getPrefixBytes(base64) {
    if (typeof globalThis.atob !== 'function') {
        throw new Error('Este WebView no ofrece decodificación Base64 para validar la imagen.');
    }
    const sample = String(base64 || '').slice(0, 64);
    const binary = globalThis.atob(sample);
    return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

function detectImageMimeType(base64) {
    const bytes = getPrefixBytes(base64);
    const startsWith = (signature) => signature.every((byte, index) => bytes[index] === byte);

    if (startsWith([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
        return 'image/png';
    }
    if (startsWith([0xff, 0xd8, 0xff])) {
        return 'image/jpeg';
    }
    if (startsWith([0x52, 0x49, 0x46, 0x46])
        && bytes[8] === 0x57 && bytes[9] === 0x45
        && bytes[10] === 0x42 && bytes[11] === 0x50) {
        return 'image/webp';
    }
    throw new Error('El archivo no contiene una imagen PNG, JPEG o WebP válida.');
}

async function defaultGetImageDimensions(dataUrl) {
    if (typeof globalThis.Image !== 'function') {
        throw new Error('Este WebView no ofrece un decodificador de imágenes compatible.');
    }

    return new Promise((resolve, reject) => {
        const image = new globalThis.Image();
        image.onload = () => resolve({
            width: image.naturalWidth || image.width,
            height: image.naturalHeight || image.height
        });
        image.onerror = () => reject(new Error('El contenido de la imagen no se pudo decodificar.'));
        image.src = dataUrl;
    });
}

function createAssetId() {
    if (globalThis.crypto?.randomUUID) {
        return globalThis.crypto.randomUUID().replace(/-/g, '').toLocaleLowerCase();
    }
    return Array.from({ length: 32 }, () => (
        Math.floor(Math.random() * 16).toString(16)
    )).join('');
}

function normalizeImageMetadata(name, info) {
    const extension = name.split('.').pop()?.toLocaleLowerCase() || '';
    if (!Object.hasOwn(EXTENSION_TO_MIME, extension)) return null;
    if (info && (info.success === false || info.exists === false || info.isFile === false)) return null;

    return Object.freeze({
        name,
        extension,
        mimeType: EXTENSION_TO_MIME[extension],
        reference: 'backgrounds/' + name,
        size: Number.isFinite(Number(info?.size)) ? Number(info.size) : 0,
        modified: Number.isFinite(Number(info?.modified)) ? Number(info.modified) : 0
    });
}

function normalizeImportFailure(error, filePath) {
    const result = {
        filename: getFilename(filePath),
        message: error instanceof Error ? error.message : String(error)
    };
    if (error?.code) result.code = error.code;
    return Object.freeze(result);
}

export function createBackgroundImageService({
    getSdk = getFooSdk,
    getImageDimensions = defaultGetImageDimensions,
    imageCacheLimitBytes = BACKGROUND_IMAGE_CACHE_LIMIT_BYTES
} = {}) {
    let settings = normalizeBackgroundImageSettings(DEFAULT_BACKGROUND_SETTINGS);
    let initialized = false;
    let initializePromise = null;
    let libraryItems = [];
    let lastError = null;
    const listeners = new Set();
    const imageCache = new Map();
    let imageCacheBytes = 0;
    let themeReferenceProvider = () => [];

    function emit() {
        const snapshot = getSnapshot();
        for (const listener of listeners) {
            try {
                listener(snapshot);
            } catch (error) {
                console.error('[BackgroundImageService] Error notificando un cambio.', error);
            }
        }
    }

    function getSnapshot() {
        return Object.freeze({
            initialized,
            directory: BACKGROUND_IMAGE_DIRECTORY,
            settings,
            images: Object.freeze([...libraryItems]),
            lastError
        });
    }

    function sdkFile() {
        const sdk = getSdk();
        if (!sdk?.file) throw new Error('El SDK no ofrece operaciones de archivos.');
        return sdk.file;
    }

    async function initialize() {
        if (initialized) return getSnapshot();
        if (initializePromise) return initializePromise;

        initializePromise = (async () => {
            const file = sdkFile();
            if (typeof file.mkdir !== 'function' || typeof file.read !== 'function'
                || typeof file.write !== 'function' || typeof file.list !== 'function'
                || typeof file.getInfo !== 'function' || typeof file.delete !== 'function') {
                throw new Error('El SDK no ofrece todas las operaciones necesarias para administrar la biblioteca de fondos.');
            }

            assertSuccess(await file.mkdir(BACKGROUND_IMAGE_DIRECTORY), 'No se pudo crear la biblioteca de fondos');

            let response;
            try {
                response = await file.read(BACKGROUND_SETTINGS_PATH);
            } catch (error) {
                if (error?.code !== 'NOT_FOUND') throw error;
                response = { success: false, code: 'NOT_FOUND' };
            }

            if (response?.success === false && response.code === 'NOT_FOUND') {
                settings = normalizeBackgroundImageSettings(DEFAULT_BACKGROUND_SETTINGS);
            } else {
                assertSuccess(response, 'No se pudo leer la configuración de fondos');
                try {
                    settings = normalizeBackgroundImageSettings(JSON.parse(response.content));
                } catch (error) {
                    throw new Error('La configuración de fondos está dañada: '
                        + (error instanceof Error ? error.message : String(error)));
                }
            }

            initialized = true;
            lastError = null;
            return getSnapshot();
        })().catch((error) => {
            initializePromise = null;
            lastError = error instanceof Error ? error.message : String(error);
            throw error;
        });

        return initializePromise;
    }

    async function writeSettings(nextValue) {
        await initialize();
        const next = normalizeBackgroundImageSettings(nextValue);
        const file = sdkFile();
        const response = await file.write(
            BACKGROUND_SETTINGS_PATH,
            serializeBackgroundImageSettings(next),
            { atomic: true }
        );
        assertSuccess(response, 'No se pudo guardar la configuración de fondos');
        settings = next;
        lastError = null;
        emit();
        return settings;
    }

    async function refreshLibrary() {
        await initialize();
        const file = sdkFile();
        const listing = assertSuccess(
            await file.list(BACKGROUND_IMAGE_DIRECTORY, { pattern: '*' }),
            'No se pudo consultar la biblioteca de imágenes'
        );
        const names = Array.isArray(listing.files) ? listing.files : [];
        const metadata = await Promise.all(names.map(async (rawName) => {
            const name = getFilename(rawName);
            if (!/^bg_[a-f0-9]{32}\.(?:png|jpg|webp)$/i.test(name)) return null;
            try {
                const info = await file.getInfo(joinHostPath(BACKGROUND_IMAGE_DIRECTORY, name));
                if (isFailure(info)) return null;
                return normalizeImageMetadata(name, info);
            } catch {
                return null;
            }
        }));
        libraryItems = metadata.filter(Boolean).sort((left, right) => (
            right.modified - left.modified || left.name.localeCompare(right.name)
        ));
        lastError = null;
        emit();
        return getSnapshot();
    }

    async function validateImage(base64, byteSize) {
        const content = String(base64 || '').trim();
        if (!content || !/^[A-Za-z0-9+/]+={0,2}$/.test(content)) {
            throw new Error('El host devolvió un contenido Base64 vacío o inválido.');
        }

        const size = Number.isFinite(Number(byteSize)) && Number(byteSize) >= 0
            ? Number(byteSize)
            : getApproximateBase64Size(content);
        if (size <= 0) throw new Error('La imagen está vacía.');
        if (size > MAX_BACKGROUND_IMAGE_BYTES) {
            throw new Error('La imagen supera el límite de 20 MiB.');
        }

        const mimeType = detectImageMimeType(content);
        const dataUrl = 'data:' + mimeType + ';base64,' + content;
        const dimensions = await getImageDimensions(dataUrl);
        const width = Number(dimensions?.width);
        const height = Number(dimensions?.height);

        if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) {
            throw new Error('La imagen no tiene dimensiones válidas.');
        }
        if (width > MAX_BACKGROUND_IMAGE_EDGE || height > MAX_BACKGROUND_IMAGE_EDGE
            || width * height > MAX_BACKGROUND_IMAGE_PIXELS) {
            throw new Error('La imagen supera el límite de 8192 px por lado o 24 megapíxeles.');
        }

        return Object.freeze({ mimeType, extension: MIME_TO_EXTENSION[mimeType], size, width, height, dataUrl });
    }

    async function importFiles(filePaths) {
        await initialize();
        if (!Array.isArray(filePaths) || filePaths.length === 0) {
            return Object.freeze({ imported: Object.freeze([]), failures: Object.freeze([]) });
        }

        const file = sdkFile();
        const imported = [];
        const failures = [];

        for (const filePath of filePaths) {
            try {
                if (typeof filePath !== 'string' || !filePath.trim()) {
                    throw new Error('El selector devolvió una ruta de archivo inválida.');
                }
                const source = assertSuccess(
                    await file.read(filePath, { encoding: 'binary' }),
                    'No se pudo leer el archivo seleccionado'
                );
                const validated = await validateImage(source.content, source.size);
                const filename = 'bg_' + createAssetId() + '.' + validated.extension;
                const response = await file.write(
                    joinHostPath(BACKGROUND_IMAGE_DIRECTORY, filename),
                    'base64:' + source.content,
                    { encoding: 'binary', atomic: true }
                );
                assertSuccess(response, 'No se pudo guardar la imagen en la biblioteca');

                imported.push(Object.freeze({
                    name: filename,
                    reference: 'backgrounds/' + filename,
                    mimeType: validated.mimeType,
                    size: validated.size,
                    width: validated.width,
                    height: validated.height
                }));
            } catch (error) {
                failures.push(normalizeImportFailure(error, filePath));
            }
        }

        if (imported.length) await refreshLibrary();
        return Object.freeze({
            imported: Object.freeze(imported),
            failures: Object.freeze(failures)
        });
    }

    async function importClipboardImage(base64, byteSize) {
        await initialize();
        const file = sdkFile();
        const validated = await validateImage(base64, byteSize);
        const filename = 'bg_' + createAssetId() + '.' + validated.extension;
        const response = await file.write(
            joinHostPath(BACKGROUND_IMAGE_DIRECTORY, filename),
            'base64:' + String(base64 || '').trim(),
            { encoding: 'binary', atomic: true }
        );
        assertSuccess(response, 'No se pudo guardar la imagen del portapapeles en la biblioteca');

        const imported = Object.freeze({
            name: filename,
            reference: 'backgrounds/' + filename,
            mimeType: validated.mimeType,
            size: validated.size,
            width: validated.width,
            height: validated.height
        });
        await refreshLibrary();
        return Object.freeze({
            imported: Object.freeze([imported]),
            failures: Object.freeze([])
        });
    }

    async function pickAndImport() {
        await initialize();
        const sdk = getSdk();
        if (typeof sdk?.dialog?.openFile !== 'function') {
            throw new Error('El host no ofrece dialog.openFile para seleccionar imágenes.');
        }
        const response = await sdk.dialog.openFile({
            title: 'Importar imágenes de fondo',
            multiple: true,
            defaultPath: '%music%'
        });
        assertSuccess(response, 'No se pudo abrir el selector de imágenes');
        if (response.canceled || !Array.isArray(response.filePaths) || response.filePaths.length === 0) {
            return Object.freeze({ imported: Object.freeze([]), failures: Object.freeze([]), canceled: true });
        }
        return importFiles(response.filePaths);
    }

    function assertValidReference(value) {
        return normalizeBackgroundImageReference(value);
    }

    async function ensureImageExists(reference) {
        const normalized = assertValidReference(reference);
        const filename = getFilename(normalized);
        const file = sdkFile();
        const info = assertSuccess(
            await file.getInfo(joinHostPath(BACKGROUND_IMAGE_DIRECTORY, filename)),
            'No se pudo comprobar la imagen seleccionada'
        );
        if (!info.exists || !info.isFile) {
            const error = new Error('La imagen seleccionada ya no existe en la biblioteca.');
            error.code = 'BACKGROUND_IMAGE_NOT_FOUND';
            throw error;
        }
        return normalized;
    }

    async function verifyImageReference(reference) {
        await initialize();
        return ensureImageExists(reference);
    }

    async function updateSettings(nextValue) {
        await initialize();
        return writeSettings(nextValue);
    }

    async function setDefaultImage(reference) {
        await initialize();
        const normalized = reference ? await ensureImageExists(reference) : '';
        return writeSettings({ ...settings, defaultImage: normalized });
    }

    async function setThemeImage(themeId, reference) {
        await initialize();
        const id = String(themeId || '').trim().toLocaleLowerCase();
        if (!/^[a-z0-9](?:[a-z0-9_-]{0,38}[a-z0-9])?$/.test(id)) {
            throw new TypeError('El identificador del tema no es válido.');
        }
        if (BUILT_IN_THEME_IDS.includes(id)) {
            const error = new Error('Los temas integrados no se pueden modificar. Duplica el tema antes de asignarle una imagen.');
            error.code = 'BUILT_IN_THEME';
            throw error;
        }
        const nextThemeImages = { ...settings.themeImages };
        if (!reference) {
            delete nextThemeImages[id];
        } else {
            nextThemeImages[id] = await ensureImageExists(reference);
        }
        return writeSettings({ ...settings, themeImages: nextThemeImages });
    }

    async function removeThemeImage(themeId) {
        await initialize();
        const id = String(themeId || '').trim().toLocaleLowerCase();
        if (!/^[a-z0-9](?:[a-z0-9_-]{0,38}[a-z0-9])?$/.test(id)) {
            throw new TypeError('El identificador del tema no es válido.');
        }
        const nextThemeImages = { ...settings.themeImages };
        delete nextThemeImages[id];
        return writeSettings({ ...settings, themeImages: nextThemeImages });
    }

    function setThemeReferenceProvider(provider) {
        if (typeof provider !== 'function') {
            throw new TypeError('El proveedor de referencias de temas debe ser una función.');
        }
        themeReferenceProvider = provider;
    }

    function getReferences(reference) {
        const normalized = assertValidReference(reference);
        const themeReferences = themeReferenceProvider();
        if (!Array.isArray(themeReferences)) {
            throw new TypeError('El proveedor de referencias de temas devolvió un resultado inválido.');
        }
        return [
            ...getBackgroundImageReferences(settings),
            ...themeReferences
        ].filter((entry) => entry?.reference === normalized);
    }

    async function deleteImage(reference) {
        await initialize();
        const normalized = assertValidReference(reference);
        const references = getReferences(normalized);
        if (references.length) {
            const error = new Error('No se puede eliminar esta imagen porque todavía está asignada: '
                + references.map((entry) => entry.label).join(', ') + '.');
            error.code = 'BACKGROUND_IMAGE_IN_USE';
            error.references = references;
            throw error;
        }

        const filename = getFilename(normalized);
        const file = sdkFile();
        assertSuccess(
            await file.delete(joinHostPath(BACKGROUND_IMAGE_DIRECTORY, filename), { moveToTrash: true }),
            'No se pudo enviar la imagen a la Papelera de reciclaje'
        );
        for (const [key, entry] of imageCache) {
            if (!key.startsWith(normalized + '|')) continue;
            imageCache.delete(key);
            imageCacheBytes = Math.max(0, imageCacheBytes - (entry?.size || 0));
        }
        await refreshLibrary();
        return true;
    }

    async function loadImageDataUrl(reference) {
        await initialize();
        const normalized = assertValidReference(reference);
        const filename = getFilename(normalized);
        const file = sdkFile();
        const info = assertSuccess(
            await file.getInfo(joinHostPath(BACKGROUND_IMAGE_DIRECTORY, filename)),
            'No se pudo consultar la imagen'
        );
        if (!info.exists || !info.isFile) {
            const error = new Error('La imagen asignada ya no existe en la biblioteca.');
            error.code = 'BACKGROUND_IMAGE_NOT_FOUND';
            throw error;
        }

        const cacheKey = normalized + '|' + String(info.size) + '|' + String(info.modified);
        const cached = imageCache.get(cacheKey);
        if (cached) {
            imageCache.delete(cacheKey);
            imageCache.set(cacheKey, cached);
            return cached.dataUrl;
        }

        const response = assertSuccess(
            await file.read(joinHostPath(BACKGROUND_IMAGE_DIRECTORY, filename), { encoding: 'binary' }),
            'No se pudo leer la imagen de la biblioteca'
        );
        const validated = await validateImage(response.content, response.size);
        const dataUrl = validated.dataUrl;
        const entrySize = validated.size;

        imageCache.set(cacheKey, { dataUrl, size: entrySize });
        imageCacheBytes += entrySize;
        while (imageCacheBytes > imageCacheLimitBytes && imageCache.size > 1) {
            const oldestKey = imageCache.keys().next().value;
            const oldest = imageCache.get(oldestKey);
            imageCache.delete(oldestKey);
            imageCacheBytes = Math.max(0, imageCacheBytes - (oldest?.size || 0));
        }
        return dataUrl;
    }

    function subscribe(listener) {
        if (typeof listener !== 'function') {
            throw new TypeError('El suscriptor debe ser una función.');
        }
        listeners.add(listener);
        return () => listeners.delete(listener);
    }

    function dispose() {
        listeners.clear();
        imageCache.clear();
        imageCacheBytes = 0;
    }

    return Object.freeze({
        initialize,
        refreshLibrary,
        pickAndImport,
        importClipboardImage,
        importFiles,
        setDefaultImage,
        setThemeImage,
        verifyImageReference,
        updateSettings,
        removeThemeImage,
        deleteImage,
        loadImageDataUrl,
        getSnapshot,
        getReferences,
        setThemeReferenceProvider,
        subscribe,
        dispose
    });
}

export const backgroundImageService = createBackgroundImageService();
