import { getFooSdk } from '../../services/fooSdk.js';
import { loadExternalToolsConfig } from '../activitybar/config/externalTools.js';
import { normalizeStructureInfrastructure } from './structureInfrastructure.js';

export const STRUCTURE_DIRECTORY_NAME = '__structure__';
export const STRUCTURE_INFRASTRUCTURE_FILE = 'infrastructure.json';

export function normalizeStructureRepositoryPath(value) {
    const path = typeof value === 'string' ? value.trim().replace(/\//g, '\\') : '';
    if (!path) return '';
    if (/^[a-z]:\\?$/i.test(path)) return path.slice(0, 2) + '\\';
    return path.replace(/\\+$/, '');
}

export function getStructureSourcePaths(repositoryPath) {
    const root = normalizeStructureRepositoryPath(repositoryPath);
    if (!root) {
        throw new TypeError('Configura la ruta del repositorio AnuarySignature-Structure en Herramientas externas.');
    }

    const absoluteRoot = /^[a-z]:\\/i.test(root) || /^\\\\[^\\]+\\[^\\]+/.test(root) || /^%profile%(?:\\\\|$)/i.test(root);
    if (!absoluteRoot) {
        throw new TypeError('La ruta de AnuarySignature-Structure debe ser una ruta absoluta de Windows.');
    }

    const structureDirectory = root.replace(/\\+$/, '') + '\\' + STRUCTURE_DIRECTORY_NAME;
    return Object.freeze({
        infrastructure: structureDirectory + '\\' + STRUCTURE_INFRASTRUCTURE_FILE
    });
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

/**
 * Creates an in-memory Structure reader. infrastructure.json is the only
 * runtime data source. foo_ui_cui_titlebar.txt is a visual reference and is
 * intentionally not loaded or evaluated by CrayonShell.
 */
export function createStructureService({
    getRepositoryPath = () => loadExternalToolsConfig().structureRepositoryPath,
    getSdk = getFooSdk,
    now = () => new Date()
} = {}) {
    let lastValidSnapshot = null;
    let lastError = null;
    let lastErrorCode = null;
    let lastAttemptAt = null;
    let lastAttemptedRepositoryPath = null;
    let lastAttemptedSourcePath = null;

    async function load() {
        lastAttemptAt = now().toISOString();

        try {
            const repositoryPath = normalizeStructureRepositoryPath(getRepositoryPath());
            lastAttemptedRepositoryPath = repositoryPath || null;
            const paths = getStructureSourcePaths(repositoryPath);
            lastAttemptedSourcePath = paths.infrastructure;
            const infrastructureText = await readTextFile(
                getSdk(),
                paths.infrastructure,
                'infrastructure.json'
            );

            let parsedInfrastructure;
            try {
                parsedInfrastructure = JSON.parse(infrastructureText);
            } catch {
                throw new TypeError('infrastructure.json no contiene JSON válido.');
            }

            const infrastructure = normalizeStructureInfrastructure(parsedInfrastructure);
            lastValidSnapshot = freezeTree({
                repositoryPath,
                sourcePath: paths.infrastructure,
                loadedAt: now().toISOString(),
                infrastructure
            });
            lastError = null;
            lastErrorCode = null;

            return Object.freeze({
                success: true,
                stale: false,
                snapshot: lastValidSnapshot,
                error: null,
                code: null
            });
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
            repositoryPath: lastAttemptedRepositoryPath,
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
            lastAttemptedRepositoryPath = null;
            lastAttemptedSourcePath = null;
        }
    });
}
