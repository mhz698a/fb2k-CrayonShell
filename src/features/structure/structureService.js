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
