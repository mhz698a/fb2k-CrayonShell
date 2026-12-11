import { getFooSdk } from '../../services/fooSdk.js';

export const FOLDER_RENAME_RECOVERY_DIRECTORY = 'CrayonShell\\FolderRenameTransactions';
export const FOLDER_RENAME_RECOVERY_FORMAT = 'CrayonShellFolderRenameRecovery';
export const FOLDER_RENAME_RECOVERY_VERSION = 1;

function assertResponse(response, fallback) {
    if (!response || response.success === false) {
        const detail = response?.error?.message
            || response?.error
            || response?.message
            || fallback;
        const error = new Error(String(detail));
        if (response?.code) error.code = response.code;
        throw error;
    }
    return response;
}

function joinWindowsPath(parent, child) {
    const base = String(parent || '').replace(/[\\/]+$/, '');
    if (!/^[a-z]:\\/i.test(base) && !/^\\\\[^\\]+\\[^\\]+/i.test(base)) {
        throw new TypeError('El perfil de foobar2000 no devolvió una ruta absoluta de Windows.');
    }
    const result = base + '\\' + String(child || '').replace(/^[\\/]+/, '').replace(/[\\/]/g, '\\');
    if (result.length > 259) {
        throw new RangeError('La ruta del manifiesto de recuperación supera los 259 caracteres.');
    }
    return result;
}

function createTransactionId(now, random) {
    const suffix = String(random()).replace(/^0\./, '').slice(0, 8) || 'recovery';
    return 'folder-' + Number(now()).toString(36) + '-' + suffix;
}

export function createFolderRenameRecoveryService({
    getSdk = getFooSdk,
    now = () => Date.now(),
    random = () => Math.random()
} = {}) {
    async function create(details = {}) {
        const sdk = getSdk();
        if (
            typeof sdk?.misc?.getProfilePath !== 'function'
            || typeof sdk?.file?.mkdir !== 'function'
            || typeof sdk?.file?.getInfo !== 'function'
            || typeof sdk?.file?.write !== 'function'
        ) {
            throw new Error('foo-webview-sdk no ofrece almacenamiento persistente para la recuperación de carpetas.');
        }

        const profileResponse = assertResponse(
            await sdk.misc.getProfilePath(),
            'No se pudo consultar la carpeta de perfil de foobar2000.'
        );
        const profilePath = String(profileResponse.path || '');
        if (!profilePath) throw new Error('foobar2000 no devolvió la ruta del perfil.');

        const directoryPath = joinWindowsPath(profilePath, FOLDER_RENAME_RECOVERY_DIRECTORY);
        assertResponse(
            await sdk.file.mkdir(directoryPath),
            'No se pudo crear la carpeta de manifiestos de renombrado.'
        );

        let transactionId = '';
        let manifestPath = '';
        let manifestExists = true;
        for (let attempt = 0; attempt < 4 && manifestExists; attempt += 1) {
            transactionId = createTransactionId(now, random);
            manifestPath = joinWindowsPath(directoryPath, transactionId + '.json');
            const info = assertResponse(
                await sdk.file.getInfo(manifestPath),
                'No se pudo comprobar el nombre del manifiesto de recuperación.'
            );
            manifestExists = info.exists === true;
        }
        if (manifestExists) {
            throw new Error('No se pudo reservar un nombre único para el manifiesto de recuperación.');
        }

        const timestamp = Number(now());
        const manifest = {
            format: FOLDER_RENAME_RECOVERY_FORMAT,
            version: FOLDER_RENAME_RECOVERY_VERSION,
            transactionId,
            state: 'prepared',
            phase: 'prepared',
            createdAt: timestamp,
            updatedAt: timestamp,
            manifestPath,
            ...details
        };

        await persist(sdk, manifestPath, manifest);
        return Object.freeze({ manifestPath, manifest: Object.freeze(manifest) });
    }

    async function update(manifestPath, currentManifest, patch = {}) {
        if (!manifestPath || !currentManifest) {
            throw new TypeError('No existe un manifiesto de renombrado para actualizar.');
        }
        const sdk = getSdk();
        const manifest = {
            ...currentManifest,
            ...patch,
            updatedAt: Number(now()),
            manifestPath
        };
        await persist(sdk, manifestPath, manifest);
        return Object.freeze(manifest);
    }

    async function persist(sdk, manifestPath, manifest) {
        if (typeof sdk?.file?.write !== 'function') {
            throw new Error('foo-webview-sdk no ofrece file.write para guardar la recuperación.');
        }
        assertResponse(
            await sdk.file.write(manifestPath, JSON.stringify(manifest, null, 2), { atomic: true }),
            'No se pudo guardar el manifiesto de recuperación del renombrado.'
        );
    }

    return Object.freeze({ create, update });
}
