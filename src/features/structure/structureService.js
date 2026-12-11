import { getFooSdk } from '../../services/fooSdk.js';
import { normalizeStructureInfrastructure } from './structureInfrastructure.js';

export const CRAYONSHELL_DATA_DIRECTORY = '%profile%\\CrayonShell\\data';
export const STRUCTURE_INFRASTRUCTURE_FILE = 'infrastructure.json';
export const CRAYONSHELL_INFRASTRUCTURE_PATH =
    CRAYONSHELL_DATA_DIRECTORY + '\\' + STRUCTURE_INFRASTRUCTURE_FILE;

export function getStructureSourcePaths() {
    return Object.freeze({ infrastructure: CRAYONSHELL_INFRASTRUCTURE_PATH });
}

function freezeTree(value) {
    if (!value || typeof value !== 'object' || Object.isFrozen(value)) return value;
    Object.values(value).forEach(freezeTree);
    return Object.freeze(value);
}

function describeReadFailure(response, label) {
    const detail = typeof response?.error === 'string'
        ? response.error
        : typeof response?.message === 'string'
            ? response.message
            : 'el host rechazó la operación';
    const error = new Error('No se pudo leer ' + label + ': ' + detail);
    error.code = response?.code || 'READ_FAILED';
    return error;
}

async function readTextFile(sdk, path, label) {
    if (!sdk?.file || typeof sdk.file.read !== 'function') {
        throw new Error('El SDK de foo_ui_webview2 no ofrece file.read.');
    }
    const response = await sdk.file.read(path);
    if (!response || response.success === false || typeof response.content !== 'string') {
        throw describeReadFailure(response, label);
    }
    return response.content;
}

/** Reads the local infrastructure copy published by AnuarySignature. */
export function createStructureService({
    getSourcePath = () => getStructureSourcePaths().infrastructure,
    getSdk = getFooSdk,
    now = () => new Date()
} = {}) {
    let lastValidSnapshot = null;
    let lastError = null;
    let lastErrorCode = null;
    let lastAttemptAt = null;
    let lastAttemptedSourcePath = null;

    async function load() {
        lastAttemptAt = now().toISOString();
        try {
            const sourcePath = String(getSourcePath() || '').trim();
            if (!sourcePath) {
                throw new TypeError('No se configuró la ruta local de infrastructure.json para CrayonShell.');
            }
            lastAttemptedSourcePath = sourcePath;
            const infrastructureText = await readTextFile(getSdk(), sourcePath, 'infrastructure.json');
            let parsedInfrastructure;
            try {
                parsedInfrastructure = JSON.parse(infrastructureText);
            } catch {
                throw new TypeError('infrastructure.json no contiene JSON válido.');
            }
            const infrastructure = normalizeStructureInfrastructure(parsedInfrastructure);
            lastValidSnapshot = freezeTree({
                sourcePath,
                loadedAt: now().toISOString(),
                infrastructure
            });
            lastError = null;
            lastErrorCode = null;
            return Object.freeze({ success: true, stale: false, snapshot: lastValidSnapshot, error: null, code: null });
        } catch (error) {
            lastError = error instanceof Error ? error.message : String(error);
            lastErrorCode = typeof error?.code === 'string' ? error.code : null;
            return Object.freeze({
                success: false,
                stale: Boolean(lastValidSnapshot),
                snapshot: lastValidSnapshot,
                error: lastError,
                code: lastErrorCode
            });
        }
    }

    return Object.freeze({
        load,
        getSnapshot: () => lastValidSnapshot,
        getStatus: () => Object.freeze({
            loaded: Boolean(lastValidSnapshot),
            stale: Boolean(lastValidSnapshot && lastError),
            sourcePath: lastAttemptedSourcePath,
            lastAttemptAt,
            errorCode: lastErrorCode,
            error: lastError
        }),
        clearCache() {
            lastValidSnapshot = null;
            lastError = null;
            lastErrorCode = null;
            lastAttemptAt = null;
            lastAttemptedSourcePath = null;
        }
    });
}



export const VERBOSE_FOLDER_MAP_FILES = Object.freeze({
    architecture: 'verbose_architecture.json',
    business: 'verbose_business.json'
});

/** Derive both Verbose map paths from the actual infrastructure.json path. */
export function getVerboseFolderMapPaths(infrastructurePath = CRAYONSHELL_INFRASTRUCTURE_PATH) {
    const sourcePath = String(infrastructurePath || '').trim();
    const separatorIndex = Math.max(sourcePath.lastIndexOf('\\\\'), sourcePath.lastIndexOf('/'));
    if (!sourcePath || separatorIndex < 0) {
        throw new TypeError('La ruta de infrastructure.json debe incluir su directorio.'); 
    }
    const directory = sourcePath.slice(0, separatorIndex);
    return Object.freeze({
        architecture: directory + (directory.endsWith('\\\\') || directory.endsWith('/') ? '' : '\\\\')
            + VERBOSE_FOLDER_MAP_FILES.architecture,
        business: directory + (directory.endsWith('\\\\') || directory.endsWith('/') ? '' : '\\\\')
            + VERBOSE_FOLDER_MAP_FILES.business
    });
}

export function normalizeVerboseFolderMap(value, label = 'Verbose') {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
        throw new TypeError(label + ' debe contener un objeto JSON de identificadores y etiquetas.');
    }

    const entries = Object.entries(value);
    if (entries.length === 0) {
        throw new TypeError(label + ' no contiene identificadores.');
    }

    const normalized = Object.create(null);
    const labels = new Set();
    for (const [rawValue, displayValue] of entries) {
        const raw = rawValue.trim();
        const display = typeof displayValue === 'string' ? displayValue.trim() : '';
        if (!raw || !display) {
            throw new TypeError(label + ' contiene un identificador o etiqueta descriptiva vacíos.');
        }
        const normalizedDisplay = display.toLocaleLowerCase('es-MX');
        if (labels.has(normalizedDisplay)) {
            throw new TypeError(label + ' contiene etiquetas descriptivas duplicadas: ' + display + '.');
        }
        labels.add(normalizedDisplay);
        normalized[raw] = display;
    }

    return Object.freeze(normalized);
}

/**
 * Loads the two optional Verbose maps next to infrastructure.json.
 * One missing/bad map does not hide the other map or disable Traditional mode.
 */
export function createVerboseFolderMapsService({
    getInfrastructurePath = () => getStructureSourcePaths().infrastructure,
    getSdk = getFooSdk
} = {}) {
    let lastSnapshot = null;
    let lastErrors = Object.freeze({});

    async function load() {
        try {
            const infrastructurePath = String(getInfrastructurePath() || '').trim();
            const paths = getVerboseFolderMapPaths(infrastructurePath);
            const sdk = getSdk();
            const types = ['architecture', 'business'];
            const results = await Promise.all(types.map(async (type) => {
                try {
                    const text = await readTextFile(sdk, paths[type], VERBOSE_FOLDER_MAP_FILES[type]);
                    let parsed;
                    try {
                        parsed = JSON.parse(text);
                    } catch {
                        throw new TypeError(VERBOSE_FOLDER_MAP_FILES[type] + ' no contiene JSON válido.');
                    }
                    return { type, map: normalizeVerboseFolderMap(parsed, VERBOSE_FOLDER_MAP_FILES[type]), error: null };
                } catch (error) {
                    return {
                        type,
                        map: null,
                        error: error instanceof Error ? error.message : String(error)
                    };
                }
            }));

            const maps = Object.create(null);
            const errors = Object.create(null);
            results.forEach(({ type, map, error }) => {
                maps[type] = map;
                if (error) errors[type] = error;
            });

            if (!maps.architecture && !maps.business) {
                throw new Error(
                    'No se pudo cargar ningún mapa Verbose junto a infrastructure.json. '
                    + Object.values(errors).join(' · ')
                );
            }

            lastSnapshot = Object.freeze({
                infrastructurePath,
                paths,
                maps: Object.freeze(maps),
                errors: Object.freeze(errors)
            });
            lastErrors = Object.freeze(errors);
            return Object.freeze({
                success: true,
                stale: false,
                snapshot: lastSnapshot,
                errors: lastErrors
            });
        } catch (error) {
            return Object.freeze({
                success: false,
                stale: Boolean(lastSnapshot),
                snapshot: lastSnapshot,
                errors: lastErrors,
                error: error instanceof Error ? error.message : String(error)
            });
        }
    }

    return Object.freeze({
        load,
        getSnapshot: () => lastSnapshot,
        getErrors: () => lastErrors,
        clearCache() {
            lastSnapshot = null;
            lastErrors = Object.freeze({});
        }
    });
}
