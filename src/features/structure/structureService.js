import { getFooSdk } from '../../services/fooSdk.js';
import { loadExternalToolsConfig } from '../activitybar/config/externalTools.js';
import { normalizeStructureInfrastructure } from './structureInfrastructure.js';

export const STRUCTURE_DIRECTORY_NAME = '__structure__';
export const STRUCTURE_INFRASTRUCTURE_FILE = 'infrastructure.json';
export const STRUCTURE_TITLEBAR_FILE = 'foo_ui_cui_titlebar.txt';

export function normalizeStructureRepositoryPath(value) {
    const path = typeof value === 'string' ? value.trim().replace(/\//g, '\\') : '';
    if (!path) return '';
    if (/^[a-z]:$/i.test(path)) return path + '\\';
    return path.replace(/\\+$/, '');
}

export function getStructureSourcePaths(repositoryPath) {
    const root = normalizeStructureRepositoryPath(repositoryPath);
    if (!root) {
        throw new TypeError('Configura la ruta del repositorio AnuarySignature-Structure en Herramientas externas.');
    }

    const absoluteRoot = /^[a-z]:\\/i.test(root) || /^\\\\[^\\]+\\[^\\]+/.test(root);
    if (!absoluteRoot) {
        throw new TypeError('La ruta de AnuarySignature-Structure debe ser una ruta absoluta de Windows.');
    }

    const structureDirectory = root.replace(/\\+$/, '') + '\\' + STRUCTURE_DIRECTORY_NAME;
    return Object.freeze({
        infrastructure: structureDirectory + '\\' + STRUCTURE_INFRASTRUCTURE_FILE,
        titlebar: structureDirectory + '\\' + STRUCTURE_TITLEBAR_FILE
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
 * Creates an in-memory Structure reader. It always reads from the configured
 * checkout through the native file bridge; it never fetches GitHub at runtime.
 * A failed refresh keeps the last valid snapshot available to the caller.
 */
export function createStructureService({
    getRepositoryPath = () => loadExternalToolsConfig().structureRepositoryPath,
    getSdk = getFooSdk,
    now = () => new Date()
} = {}) {
    let lastValidSnapshot = null;
    let lastError = null;
    let lastAttemptAt = null;

    async function load() {
        lastAttemptAt = now().toISOString();

        try {
            const repositoryPath = normalizeStructureRepositoryPath(getRepositoryPath());
            const paths = getStructureSourcePaths(repositoryPath);
            const sdk = getSdk();
            const [infrastructureText, titlebarDefinition] = await Promise.all([
                readTextFile(sdk, paths.infrastructure, 'infrastructure.json'),
                readTextFile(sdk, paths.titlebar, 'foo_ui_cui_titlebar.txt')
            ]);

            let parsedInfrastructure;
            try {
                parsedInfrastructure = JSON.parse(infrastructureText);
            } catch {
                throw new TypeError('infrastructure.json no contiene JSON válido.');
            }

            const infrastructure = normalizeStructureInfrastructure(parsedInfrastructure);
            if (!titlebarDefinition.trim()) {
                throw new TypeError('foo_ui_cui_titlebar.txt está vacío.');
            }

            lastValidSnapshot = freezeTree({
                repositoryPath,
                loadedAt: now().toISOString(),
                infrastructure,
                titlebarDefinition
            });
            lastError = null;

            return Object.freeze({
                success: true,
                stale: false,
                snapshot: lastValidSnapshot,
                error: null
            });
        } catch (error) {
            lastError = error instanceof Error ? error.message : String(error);
            return Object.freeze({
                success: false,
                stale: Boolean(lastValidSnapshot),
                snapshot: lastValidSnapshot,
                error: lastError
            });
        }
    }

    return Object.freeze({
        load,
        getSnapshot: () => lastValidSnapshot,
        getStatus: () => Object.freeze({
            loaded: Boolean(lastValidSnapshot),
            stale: Boolean(lastValidSnapshot && lastError),
            lastAttemptAt,
            error: lastError
        }),
        clearCache() {
            lastValidSnapshot = null;
            lastError = null;
            lastAttemptAt = null;
        }
    });
}
