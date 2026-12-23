import {
    buildRenameTarget,
    getNativeFileNameParts,
    normalizeMediaPath,
    stripSubsongSuffix
} from './fileName.js';
import { yieldToUi } from '../../utils/backgroundTasks.js';

const MANIFEST_FORMAT = 'CrayonShellEnumerationTransaction';
const MANIFEST_VERSION = 1;
const TRANSACTION_DIRECTORY = 'CrayonShell\\EnumerationTransactions';

function toError(response, fallback) {
    const error = new Error(
        response?.error?.message
        || response?.error
        || response?.message
        || fallback
    );
    const code = response?.code || response?.error?.code || response?.details?.code;
    if (code) error.code = code;
    return error;
}

function assertResponse(response, fallback) {
    if (!response || response.success === false) {
        throw toError(response, fallback);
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
        throw new RangeError('La ruta del manifiesto supera el límite admitido por foobar2000.');
    }
    return result;
}

function getParentPath(path) {
    const value = String(path || '');
    const separator = Math.max(value.lastIndexOf('\\'), value.lastIndexOf('/'));
    if (separator < 0) return '';
    return value.slice(0, separator + 1);
}

function normalizeFolderPath(path) {
    const value = String(path || '').replace(/[\\/]+$/, '');
    return normalizeMediaPath(value);
}

function createTransactionId(value) {
    const candidate = String(value || '').toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 32);
    if (candidate) return candidate;
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
}

function createTemporaryName(transactionId, index, extension) {
    return '_cs' + transactionId.slice(0, 6) + index.toString(36) + extension;
}

function notify(onProgress, payload) {
    if (typeof onProgress !== 'function') return;
    try {
        onProgress(Object.freeze({ ...payload }));
    } catch {
        // A UI progress callback must never interrupt a file transaction.
    }
}

async function getInfo(sdk, path, label) {
    if (typeof sdk?.file?.getInfo !== 'function') {
        throw new Error('foo-webview-sdk no ofrece file.getInfo para validar los archivos.');
    }
    return assertResponse(
        await sdk.file.getInfo(path),
        label || 'No se pudo consultar el archivo.'
    );
}

async function renameFile(sdk, sourcePath, newName) {
    if (typeof sdk?.file?.rename !== 'function') {
        throw new Error('foo-webview-sdk no ofrece file.rename para ejecutar la transacción.');
    }
    return assertResponse(
        await sdk.file.rename(sourcePath, newName),
        'foobar2000 no pudo renombrar "' + sourcePath + '".'
    );
}

function validatePreview(preview) {
    if (!preview || !['create', 'apply', 'regenerate', 'remove'].includes(preview.action)) {
        throw new TypeError('La vista previa no contiene una acción de enumeración válida.');
    }
    if (Array.isArray(preview.errors) && preview.errors.length > 0) {
        throw new Error('La vista previa contiene nombres inválidos; corrige los errores antes de renombrar.');
    }
    const changes = Array.isArray(preview.changes) ? preview.changes : [];
    if (changes.length === 0) {
        throw new Error('La vista previa no contiene archivos que necesiten renombrarse.');
    }
    return changes;
}

function prepareTransactionItems(changes, transactionId, expectedFolderPath) {
    const sourcePaths = new Set();
    const expectedFolder = normalizeFolderPath(expectedFolderPath);
    if (!expectedFolder) {
        throw new Error('La vista previa no identifica una carpeta válida para la transacción.');
    }
    const targetPaths = new Set();
    const items = changes.map((entry, index) => {
        const sourcePath = stripSubsongSuffix(entry.path || '');
        const source = getNativeFileNameParts(sourcePath);
        const targetName = String(entry.newName || '');
        if (entry.changed !== true || entry.validationError) {
            throw new Error('La vista previa incluye una fila que no es un cambio válido: ' + source.fileName);
        }
        if (source.extension && !targetName.toLowerCase().endsWith(source.extension.toLowerCase())) {
            throw new Error('La extensión del archivo cambiaría durante la enumeración: ' + source.fileName);
        }
        const requestedBaseName = source.extension
            ? targetName.slice(0, -source.extension.length)
            : targetName;
        const validated = buildRenameTarget(sourcePath, requestedBaseName);
        if (validated.newName !== targetName
            || normalizeMediaPath(validated.targetPath) !== normalizeMediaPath(entry.targetPath)) {
            throw new Error('El destino de "' + source.fileName + '" ya no coincide con la vista previa.');
        }
        const sourceParent = getParentPath(sourcePath);
        const targetParent = getParentPath(entry.targetPath);
        if (entry.targetPath.length > 259) {
            throw new RangeError('La ruta de destino supera los 259 caracteres: "' + targetName + '".');
        }
        if (normalizeFolderPath(sourceParent) !== expectedFolder
            || normalizeFolderPath(targetParent) !== expectedFolder) {
            throw new Error('La transacción contiene archivos fuera de la carpeta seleccionada.');
        }
        if (normalizeMediaPath(sourcePath) === normalizeMediaPath(entry.targetPath)) {
            throw new Error('La vista previa contiene un archivo cuyo nombre no cambia.');
        }

        const normalizedSource = normalizeMediaPath(sourcePath);
        const normalizedTarget = normalizeMediaPath(entry.targetPath);
        if (sourcePaths.has(normalizedSource)) {
            throw new Error('La vista previa contiene dos filas para el mismo archivo físico.');
        }
        if (targetPaths.has(normalizedTarget)) {
            throw new Error('Dos archivos generarían el mismo destino.');
        }
        sourcePaths.add(normalizedSource);
        targetPaths.add(normalizedTarget);

        const temporaryName = createTemporaryName(transactionId, index, source.extension);
        const temporaryPath = sourceParent + temporaryName;
        if (temporaryName.length > 255 || temporaryPath.length > 259) {
            throw new RangeError('No se puede crear un nombre temporal válido para "' + source.fileName + '".');
        }

        return {
            sourcePath,
            originalName: source.fileName,
            targetPath: entry.targetPath,
            targetName,
            temporaryPath,
            temporaryName,
            rows: Array.isArray(entry.rows)
                ? entry.rows.map((row) => ({
                    index: Number(row.index),
                    subsong: Number.isInteger(Number(row.subsong)) ? Number(row.subsong) : 0,
                    handle: String(row.handle || '')
                })).filter((row) => Number.isInteger(row.index) && row.index >= 0)
                : [],
            status: 'pending',
            currentLocation: 'source'
        };
    });

    return { items, sourcePaths };
}

async function prepareManifestStorage(sdk, transactionId) {
    if (typeof sdk?.misc?.getProfilePath !== 'function'
        || typeof sdk?.file?.mkdir !== 'function'
        || typeof sdk?.file?.write !== 'function') {
        throw new Error('foo-webview-sdk no ofrece almacenamiento persistente para el manifiesto de recuperación.');
    }
    const profile = assertResponse(
        await sdk.misc.getProfilePath(),
        'No se pudo consultar la carpeta de perfil de foobar2000.'
    );
    const rootPath = joinWindowsPath(profile.path, TRANSACTION_DIRECTORY);
    assertResponse(
        await sdk.file.mkdir(rootPath),
        'No se pudo crear la carpeta de manifiestos de enumeración.'
    );
    return {
        rootPath,
        manifestPath: joinWindowsPath(rootPath, transactionId + '.json')
    };
}

async function persistManifest(sdk, manifestPath, manifest) {
    assertResponse(
        await sdk.file.write(manifestPath, JSON.stringify(manifest, null, 2), { atomic: true }),
        'No se pudo guardar el manifiesto de recuperación.'
    );
}

async function rollbackTransaction(sdk, manifest, manifestPath, onProgress) {
    let manifestPersisted = true;
    let persistenceError = null;
    const persistDuringRollback = async () => {
        try {
            await persistManifest(sdk, manifestPath, manifest);
            manifestPersisted = true;
            persistenceError = null;
        } catch (error) {
            manifestPersisted = false;
            persistenceError = error;
        }
    };

    manifest.state = 'rolling-back';
    manifest.phase = 'rollback';
    manifest.updatedAt = Date.now();
    await persistDuringRollback();

    // Return finalized targets to their temporary names first. This recreates
    // the all-temporary state and prevents cycles from colliding during restore.
    for (let index = manifest.items.length - 1; index >= 0; index -= 1) {
        const item = manifest.items[index];
        if (item.currentLocation !== 'target') continue;
        notify(onProgress, {
            phase: 'rollback',
            completed: manifest.items.length - index,
            total: manifest.items.length * 2,
            currentFile: item.originalName,
            message: 'Revirtiendo destino temporal'
        });
        item.status = 'rollback-staging';
        manifest.updatedAt = Date.now();
        await persistManifest(sdk, manifestPath, manifest);
        await renameFile(sdk, item.targetPath, item.temporaryName);
        item.currentLocation = 'temporary';
        item.status = 'temporary';
        manifest.updatedAt = Date.now();
        await persistDuringRollback();
        await yieldToUi();
    }

    // Restore every staged file to its original name.
    for (let index = manifest.items.length - 1; index >= 0; index -= 1) {
        const item = manifest.items[index];
        if (item.currentLocation !== 'temporary') continue;
        notify(onProgress, {
            phase: 'rollback',
            completed: manifest.items.length + (manifest.items.length - index),
            total: manifest.items.length * 2,
            currentFile: item.originalName,
            message: 'Restaurando nombre original'
        });
        item.status = 'rollback-finalizing';
        manifest.updatedAt = Date.now();
        await persistManifest(sdk, manifestPath, manifest);
        await renameFile(sdk, item.temporaryPath, item.originalName);
        item.currentLocation = 'source';
        item.status = 'rolled-back';
        manifest.updatedAt = Date.now();
        await persistDuringRollback();
        await yieldToUi();
    }

    manifest.state = 'files-rolled-back';
    manifest.phase = 'files-rolled-back';
    manifest.updatedAt = Date.now();
    await persistDuringRollback();
    return { manifestPersisted, persistenceError };
}

async function inferUnrecordedMove(sdk, manifest, onProgress) {
    // Inspect only the path relevant to the persisted subphase. Temporary
    // names are unique, so they disambiguate interrupted moves in name cycles.
    for (const item of manifest.items) {
        if (item.status === 'staging') {
            const temporary = await getInfo(sdk, item.temporaryPath, 'No se pudo comprobar un nombre temporal durante la recuperación.');
            if (temporary.exists === true && temporary.isFile === true) {
                item.currentLocation = 'temporary';
                item.status = 'temporary';
            } else {
                const source = await getInfo(sdk, item.sourcePath, 'No se pudo comprobar el origen durante la recuperación.');
                if (source.exists !== true || source.isFile !== true) {
                    throw new Error('No se pudo identificar el archivo durante la fase de preparación: ' + item.originalName);
                }
                item.currentLocation = 'source';
                item.status = 'pending';
            }
        } else if (item.status === 'finalizing') {
            const [temporary, target] = await Promise.all([
                getInfo(sdk, item.temporaryPath, 'No se pudo consultar el nombre temporal durante la recuperación.'),
                getInfo(sdk, item.targetPath, 'No se pudo consultar el destino durante la recuperación.')
            ]);
            if (temporary.exists !== true && target.exists === true && target.isFile === true) {
                item.currentLocation = 'target';
                item.status = 'renamed';
            } else if (temporary.exists === true && temporary.isFile === true) {
                item.currentLocation = 'temporary';
            }
        } else if (item.status === 'rollback-staging') {
            const temporary = await getInfo(sdk, item.temporaryPath, 'No se pudo comprobar el temporal durante la restauración.');
            if (temporary.exists === true && temporary.isFile === true) {
                item.currentLocation = 'temporary';
                item.status = 'temporary';
            } else {
                const target = await getInfo(sdk, item.targetPath, 'No se pudo comprobar el destino durante la restauración.');
                if (target.exists !== true || target.isFile !== true) {
                    throw new Error('No se pudo identificar el archivo durante el rollback: ' + item.originalName);
                }
                item.currentLocation = 'target';
                item.status = 'renamed';
            }
        } else if (item.status === 'rollback-finalizing') {
            const temporary = await getInfo(sdk, item.temporaryPath, 'No se pudo comprobar el temporal durante la restauración final.');
            if (temporary.exists === true && temporary.isFile === true) {
                item.currentLocation = 'temporary';
                item.status = 'temporary';
            } else {
                const source = await getInfo(sdk, item.sourcePath, 'No se pudo comprobar el origen durante la restauración final.');
                if (source.exists !== true || source.isFile !== true) {
                    throw new Error('No se pudo identificar el archivo restaurado: ' + item.originalName);
                }
                item.currentLocation = 'source';
                item.status = 'rolled-back';
            }
        }
    }
    notify(onProgress, {
        phase: 'rollback',
        completed: 0,
        total: manifest.items.length * 2,
        message: 'Verificando el último movimiento'
    });
}


function isValidTransactionManifest(value) {
    return Boolean(
        value
        && value.format === MANIFEST_FORMAT
        && value.version === MANIFEST_VERSION
        && typeof value.transactionId === 'string'
        && Array.isArray(value.items)
        && typeof value.state === 'string'
    );
}

async function inspectPhysicalRecoveryPending(sdk, manifest) {
    const snapshot = JSON.parse(JSON.stringify(manifest));
    await inferUnrecordedMove(sdk, snapshot);

    return snapshot.items.some((item) => (
        item.currentLocation !== 'source'
        || !['pending', 'rolled-back'].includes(item.status)
    ));
}

export async function listEnumerationRecoveryTransactions(sdk) {
    const profile = assertResponse(
        await sdk.misc.getProfilePath(),
        'No se pudo consultar la carpeta de perfil de foobar2000.'
    );
    const rootPath = joinWindowsPath(profile.path, TRANSACTION_DIRECTORY);
    const rootInfo = await getInfo(sdk, rootPath, 'No se pudo consultar la carpeta de recuperación.');
    if (rootInfo.exists !== true) return [];

    const listResponse = assertResponse(
        await sdk.file.list(rootPath, { pattern: '*.json' }),
        'No se pudieron enumerar los manifiestos de enumeración.'
    );
    const names = Array.isArray(listResponse.files)
        ? listResponse.files
        : Array.isArray(listResponse.items)
            ? listResponse.items
            : [];
    const recoverable = [];

    for (const rawName of names) {
        const name = String(rawName || '');
        if (!name || /[\\/]/.test(name) || !name.toLowerCase().endsWith('.json')) continue;
        const manifestPath = joinWindowsPath(rootPath, name);
        let manifest;
        try {
            const response = assertResponse(
                await sdk.file.read(manifestPath),
                'No se pudo leer un manifiesto de enumeración.'
            );
            manifest = JSON.parse(response.content || '');
        } catch {
            recoverable.push({
                manifestPath,
                transactionId: name.slice(0, -5),
                state: 'invalid-manifest',
                action: 'unknown',
                changedFiles: 0,
                requiresPhysicalRecovery: true,
                requiresPlaylistReconciliation: false,
                error: 'El manifiesto no se pudo leer o no contiene JSON válido.'
            });
            continue;
        }

        if (!isValidTransactionManifest(manifest)) {
            recoverable.push({
                manifestPath,
                transactionId: manifest?.transactionId || name.slice(0, -5),
                state: 'invalid-manifest',
                action: manifest?.action || 'unknown',
                changedFiles: Array.isArray(manifest?.items) ? manifest.items.length : 0,
                requiresPhysicalRecovery: true,
                requiresPlaylistReconciliation: false,
                error: 'El archivo no es un manifiesto válido de CrayonShell Enumeration.'
            });
            continue;
        }

        // These states have no unfinished physical or playlist work.
        if (['prepared', 'completed', 'rolled-back'].includes(manifest.state)) continue;

        let requiresPhysicalRecovery = manifest.state === 'files-renamed';
        let requiresPlaylistReconciliation = manifest.state === 'files-rolled-back';
        let inspectionError = '';

        if (!requiresPhysicalRecovery && !requiresPlaylistReconciliation
            && ['running', 'rolling-back', 'recovery-required'].includes(manifest.state)) {
            try {
                requiresPhysicalRecovery = await inspectPhysicalRecoveryPending(sdk, manifest);
                // A rollback that already restored every file still needs its playlist
                // references reconciled, but does not need the recovery dialog.
                if (!requiresPhysicalRecovery && ['rolling-back', 'recovery-required'].includes(manifest.state)) {
                    requiresPlaylistReconciliation = true;
                }
            } catch (error) {
                // If physical state cannot be proven, keep the manifest visible.
                requiresPhysicalRecovery = true;
                inspectionError = error?.message || String(error);
            }
        } else if (!requiresPhysicalRecovery && !requiresPlaylistReconciliation) {
            // Unknown valid states are surfaced rather than silently ignored.
            requiresPhysicalRecovery = true;
        }

        if (!requiresPhysicalRecovery && !requiresPlaylistReconciliation) continue;

        recoverable.push({
            manifestPath,
            transactionId: manifest.transactionId,
            state: manifest.state,
            phase: manifest.phase || 'unknown',
            action: manifest.action,
            changedFiles: manifest.items.length,
            playlistGuid: manifest.playlistGuid || '',
            playlistIndex: Number.isInteger(Number(manifest.playlistIndex)) ? Number(manifest.playlistIndex) : -1,
            playlistName: manifest.playlistName || '',
            createdAt: manifest.createdAt,
            updatedAt: manifest.updatedAt,
            error: inspectionError || manifest.error || '',
            rollbackError: manifest.rollbackError || '',
            requiresPhysicalRecovery,
            requiresPlaylistReconciliation
        });
    }

    return recoverable;
}

export async function deleteEnumerationRecoveryManifest(sdk, manifestPath) {
    if (typeof sdk?.file?.delete !== 'function') {
        throw new Error('foo-webview-sdk no ofrece file.delete para enviar el manifiesto a la Papelera.');
    }
    const profile = assertResponse(
        await sdk.misc.getProfilePath(),
        'No se pudo consultar la carpeta de perfil de foobar2000.'
    );
    const rootPath = joinWindowsPath(profile.path, TRANSACTION_DIRECTORY);
    const targetPath = String(manifestPath || '').trim();
    const targetName = targetPath.slice(Math.max(targetPath.lastIndexOf('\\'), targetPath.lastIndexOf('/')) + 1);

    if (!targetName.toLowerCase().endsWith('.json')
        || /[\\/]/.test(targetName)
        || normalizeFolderPath(getParentPath(targetPath)) !== normalizeFolderPath(rootPath)) {
        throw new Error('Solo se pueden eliminar manifiestos JSON ubicados en la carpeta de transacciones de enumeración.');
    }

    const info = await getInfo(sdk, targetPath, 'No se pudo verificar el manifiesto antes de eliminarlo.');
    if (info.exists !== true || info.isFile !== true) {
        throw new Error('El manifiesto seleccionado ya no existe o no es un archivo.');
    }

    assertResponse(
        await sdk.file.delete(targetPath, { moveToTrash: true }),
        'No se pudo enviar el manifiesto a la Papelera de reciclaje.'
    );
    return { manifestPath: targetPath, movedToTrash: true };
}

export async function recoverEnumerationTransaction(sdk, manifestPath, options = {}) {
    if (typeof sdk?.file?.read !== 'function') {
        throw new Error('foo-webview-sdk no ofrece file.read para recuperar una transacción.');
    }
    const response = assertResponse(
        await sdk.file.read(manifestPath),
        'No se pudo leer el manifiesto de recuperación.'
    );
    let manifest;
    try {
        manifest = JSON.parse(response.content || '');
    } catch {
        throw new Error('El manifiesto de recuperación contiene JSON inválido.');
    }
    if (!isValidTransactionManifest(manifest)) {
        throw new Error('El archivo seleccionado no es un manifiesto de enumeración válido.');
    }
    if (['completed', 'rolled-back'].includes(manifest.state)) {
        return {
            transactionId: manifest.transactionId,
            state: manifest.state,
            changedFiles: manifest.items.length,
            manifestPath,
            alreadySettled: true
        };
    }
    if (manifest.state === 'files-rolled-back') {
        return {
            transactionId: manifest.transactionId,
            state: manifest.state,
            changedFiles: manifest.items.length,
            manifestPath,
            playlistGuid: manifest.playlistGuid || '',
            playlistIndex: Number.isInteger(Number(manifest.playlistIndex)) ? Number(manifest.playlistIndex) : -1,
            items: manifest.items,
            alreadyRestored: true
        };
    }

    await inferUnrecordedMove(sdk, manifest, options.onProgress);
    const result = await rollbackTransaction(sdk, manifest, manifestPath, options.onProgress);
    return {
        transactionId: manifest.transactionId,
        state: manifest.state,
        changedFiles: manifest.items.length,
        manifestPath,
        manifestPersisted: result.manifestPersisted,
        persistenceError: result.persistenceError?.message || '',
        playlistGuid: manifest.playlistGuid || '',
        playlistIndex: Number.isInteger(Number(manifest.playlistIndex)) ? Number(manifest.playlistIndex) : -1,
        items: manifest.items
    };
}

export async function markEnumerationRecoveryCommitted(sdk, manifestPath) {
    const response = assertResponse(
        await sdk.file.read(manifestPath),
        'No se pudo leer el manifiesto para confirmar la recuperación.'
    );
    let manifest;
    try {
        manifest = JSON.parse(response.content || '');
    } catch {
        throw new Error('El manifiesto de recuperación contiene JSON inválido.');
    }
    if (!isValidTransactionManifest(manifest) || manifest.state !== 'files-rolled-back') {
        throw new Error('La recuperación no está en el estado esperado para confirmar la restauración.');
    }

    for (const item of manifest.items) {
        if (item.currentLocation !== 'source' && item.status !== 'rolled-back') {
            throw new Error('No se ha restaurado el origen de "' + item.originalName + '".');
        }
        const source = await getInfo(sdk, item.sourcePath, 'No se pudo verificar un archivo original después del rollback.');
        const temporary = await getInfo(sdk, item.temporaryPath, 'No se pudo verificar el temporal después del rollback.');
        if (source.exists !== true || source.isFile !== true || temporary.exists === true) {
            throw new Error('No se pudo verificar la restauración física de "' + item.originalName + '".');
        }
    }

    manifest.state = 'rolled-back';
    manifest.phase = 'complete';
    manifest.updatedAt = Date.now();
    await persistManifest(sdk, manifestPath, manifest);
    return {
        transactionId: manifest.transactionId,
        state: manifest.state,
        manifestPath,
        changedFiles: manifest.items.length
    };
}

export async function markEnumerationTransactionCommitted(sdk, manifestPath) {
    const response = assertResponse(
        await sdk.file.read(manifestPath),
        'No se pudo leer el manifiesto para confirmar la enumeración.'
    );
    let manifest;
    try {
        manifest = JSON.parse(response.content || '');
    } catch {
        throw new Error('El manifiesto para confirmar la enumeración contiene JSON inválido.');
    }
    if (!isValidTransactionManifest(manifest) || manifest.state !== 'files-renamed') {
        throw new Error('La transacción no está en el estado esperado para confirmar la sincronización.');
    }

    for (const item of manifest.items) {
        const target = await getInfo(sdk, item.targetPath, 'No se pudo verificar un archivo antes de confirmar la transacción.');
        if (target.exists !== true || target.isFile !== true) {
            throw new Error('No se puede confirmar la transacción porque falta el destino: ' + item.targetPath);
        }
        if (item.currentLocation !== 'target') {
            throw new Error('El manifiesto indica un archivo que no llegó a su destino: ' + item.originalName);
        }
    }

    manifest.state = 'completed';
    manifest.phase = 'complete';
    manifest.updatedAt = Date.now();
    await persistManifest(sdk, manifestPath, manifest);
    return {
        transactionId: manifest.transactionId,
        state: manifest.state,
        manifestPath,
        changedFiles: manifest.items.length
    };
}

export async function rollbackCompletedEnumerationTransaction(sdk, manifestOrPath, options = {}) {
    let manifest;
    let manifestPath = '';

    if (typeof manifestOrPath === 'string') {
        manifestPath = manifestOrPath;
        const response = assertResponse(
            await sdk.file.read(manifestPath),
            'No se pudo leer el manifiesto para revertir la enumeración.'
        );
        try {
            manifest = JSON.parse(response.content || '');
        } catch {
            throw new Error('El manifiesto para revertir la enumeración contiene JSON inválido.');
        }
    } else {
        manifest = manifestOrPath;
        manifestPath = String(manifest?.manifestPath || '');
    }

    if (!isValidTransactionManifest(manifest)
        || !['files-renamed', 'completed'].includes(manifest.state)
        || !manifestPath) {
        throw new Error('Solo se puede revertir una transacción con archivos renombrados y un manifiesto válido.');
    }

    for (const item of manifest.items) {
        const target = await getInfo(sdk, item.targetPath, 'No se pudo verificar un destino antes del rollback.');
        if (target.exists !== true || target.isFile !== true) {
            throw new Error('No se puede revertir la transacción porque falta el archivo renombrado: ' + item.targetPath);
        }
        item.currentLocation = 'target';
        item.status = 'renamed';
    }

    const result = await rollbackTransaction(sdk, manifest, manifestPath, options.onProgress);
    if (!result.manifestPersisted) {
        const error = new Error(
            'Los archivos se restauraron, pero no se pudo guardar el estado final del manifiesto: '
            + (result.persistenceError?.message || 'error de escritura')
        );
        error.code = 'ENUMERATION_ROLLBACK_MANIFEST_WRITE_FAILED';
        error.manifestPath = manifestPath;
        throw error;
    }

    return {
        transactionId: manifest.transactionId,
        state: manifest.state,
        manifestPath,
        changedFiles: manifest.items.length
    };
}

export async function executeEnumerationTransaction(sdk, preview, options = {}) {
    const changes = validatePreview(preview);
    const transactionId = createTransactionId(options.transactionId);
    const { items, sourcePaths } = prepareTransactionItems(changes, transactionId, preview.folderPath);
    const onProgress = options.onProgress;
    const { manifestPath, rootPath } = await prepareManifestStorage(sdk, transactionId);
    const existingManifest = await getInfo(sdk, manifestPath, 'No se pudo consultar el manifiesto de transacción.');
    if (existingManifest.exists === true) {
        throw new Error('Ya existe un manifiesto para esta transacción. No se iniciaron cambios.');
    }

    notify(onProgress, {
        phase: 'validating',
        completed: 0,
        total: items.length,
        message: 'Validando archivos y destinos'
    });

    const temporaryPaths = new Set();
    const targetPaths = new Set();
    for (const item of items) {
        const sourceInfo = await getInfo(sdk, item.sourcePath, 'No se pudo verificar el archivo de origen.');
        if (sourceInfo.exists !== true || sourceInfo.isFile !== true) {
            throw new Error('El archivo de origen ya no existe o no es un archivo: ' + item.sourcePath);
        }
        item.sourceSnapshot = {
            size: Number.isFinite(Number(sourceInfo.size)) ? Number(sourceInfo.size) : null,
            modified: Number.isFinite(Number(sourceInfo.modified)) ? Number(sourceInfo.modified) : null,
            fileId: sourceInfo.fileId === undefined ? null : String(sourceInfo.fileId)
        };

        const targetKey = normalizeMediaPath(item.targetPath);
        if (!targetPaths.has(targetKey)) targetPaths.add(targetKey);
        const targetInfo = await getInfo(sdk, item.targetPath, 'No se pudo verificar el destino del archivo.');
        if (targetInfo.exists === true && !sourcePaths.has(targetKey)) {
            throw new Error('El destino ya existe y no forma parte de esta transacción: ' + item.targetPath);
        }

        const temporaryKey = normalizeMediaPath(item.temporaryPath);
        if (temporaryPaths.has(temporaryKey)) {
            throw new Error('La transacción generó nombres temporales duplicados.');
        }
        temporaryPaths.add(temporaryKey);
        const temporaryInfo = await getInfo(sdk, item.temporaryPath, 'No se pudo verificar el nombre temporal.');
        if (temporaryInfo.exists === true) {
            throw new Error('El nombre temporal ya existe: ' + item.temporaryPath);
        }
    }

    const now = Date.now();
    const manifest = {
        format: MANIFEST_FORMAT,
        version: MANIFEST_VERSION,
        transactionId,
        action: preview.action,
        actionLabel: preview.actionLabel || preview.action,
        folderPath: preview.folderPath || rootPath,
        playlistGuid: String(options.playlistGuid || ''),
        playlistIndex: Number.isInteger(Number(options.playlistIndex)) ? Number(options.playlistIndex) : -1,
        playlistName: String(options.playlistName || ''),
        playlistTrackCount: Number.isInteger(Number(options.playlistTrackCount))
            && Number(options.playlistTrackCount) >= 0
            ? Number(options.playlistTrackCount)
            : null,
        state: 'prepared',
        phase: 'prepared',
        createdAt: now,
        updatedAt: now,
        manifestPath,
        items
    };

    // The manifest is durable before the first rename. It retains original
    // paths and names even after the files have moved to temporary names.
    await persistManifest(sdk, manifestPath, manifest);

    try {
        manifest.state = 'running';
        manifest.phase = 'staging';
        manifest.updatedAt = Date.now();
        await persistManifest(sdk, manifestPath, manifest);

        for (let index = 0; index < manifest.items.length; index += 1) {
            const item = manifest.items[index];
            const latestSource = await getInfo(
                sdk,
                item.sourcePath,
                'No se pudo volver a verificar el origen antes del renombrado.'
            );
            if (latestSource.exists !== true || latestSource.isFile !== true) {
                throw new Error('El archivo de origen desapareció antes de ser renombrado: ' + item.originalName);
            }
            for (const [field, label] of [
                ['size', 'tamaño'],
                ['modified', 'fecha de modificación'],
                ['fileId', 'identidad del archivo']
            ]) {
                const expectedValue = item.sourceSnapshot?.[field];
                const actualValue = field === 'fileId'
                    ? latestSource.fileId === undefined ? null : String(latestSource.fileId)
                    : Number.isFinite(Number(latestSource[field])) ? Number(latestSource[field]) : null;
                if (expectedValue !== null && expectedValue !== undefined
                    && actualValue !== null && actualValue !== expectedValue) {
                    throw new Error('El archivo "' + item.originalName + '" cambió de ' + label + ' desde la validación inicial.');
                }
            }
            notify(onProgress, {
                phase: 'staging',
                completed: index,
                total: manifest.items.length,
                currentFile: item.originalName,
                message: 'Preparando nombre temporal'
            });
            item.status = 'staging';
            manifest.updatedAt = Date.now();
            await persistManifest(sdk, manifestPath, manifest);
            await renameFile(sdk, item.sourcePath, item.temporaryName);
            item.currentLocation = 'temporary';
            item.status = 'temporary';
            manifest.updatedAt = Date.now();
            await persistManifest(sdk, manifestPath, manifest);
            notify(onProgress, {
                phase: 'staging',
                completed: index + 1,
                total: manifest.items.length,
                currentFile: item.originalName,
                message: 'Archivo preparado'
            });
            await yieldToUi();
        }

        manifest.phase = 'finalizing';
        manifest.updatedAt = Date.now();
        await persistManifest(sdk, manifestPath, manifest);

        for (let index = 0; index < manifest.items.length; index += 1) {
            const item = manifest.items[index];
            notify(onProgress, {
                phase: 'finalizing',
                completed: index,
                total: manifest.items.length,
                currentFile: item.originalName,
                message: 'Aplicando nombre definitivo'
            });
            item.status = 'finalizing';
            manifest.updatedAt = Date.now();
            await persistManifest(sdk, manifestPath, manifest);
            await renameFile(sdk, item.temporaryPath, item.targetName);
            item.currentLocation = 'target';
            item.status = 'renamed';
            manifest.updatedAt = Date.now();
            await persistManifest(sdk, manifestPath, manifest);
            notify(onProgress, {
                phase: 'finalizing',
                completed: index + 1,
                total: manifest.items.length,
                currentFile: item.targetName,
                message: 'Nombre definitivo aplicado'
            });
            await yieldToUi();
        }

        manifest.state = 'files-renamed';
        manifest.phase = 'files-renamed';
        manifest.updatedAt = Date.now();
        await persistManifest(sdk, manifestPath, manifest);
        notify(onProgress, {
            phase: 'files-renamed',
            completed: manifest.items.length,
            total: manifest.items.length,
            message: 'Los nombres se actualizaron; pendiente sincronizar la playlist y Media Library'
        });

        return Object.freeze({
            transactionId,
            manifestPath,
            state: manifest.state,
            action: manifest.action,
            changedFiles: manifest.items.length,
            manifest
        });
    } catch (error) {
        try {
            await inferUnrecordedMove(sdk, manifest, onProgress);
            var rollbackResult = await rollbackTransaction(sdk, manifest, manifestPath, onProgress);
            if (rollbackResult.manifestPersisted) {
                await markEnumerationRecoveryCommitted(sdk, manifestPath);
            }
        } catch (rollbackError) {
            manifest.state = 'recovery-required';
            manifest.phase = 'recovery-required';
            manifest.error = error?.message || String(error);
            manifest.rollbackError = rollbackError?.message || String(rollbackError);
            manifest.updatedAt = Date.now();
            try {
                await persistManifest(sdk, manifestPath, manifest);
            } catch {
                // Keep the last successfully persisted manifest as the recovery source.
            }
            const failure = new Error(
                'La enumeración falló y el rollback no pudo completarse. '
                + 'Los nombres originales y el estado parcial quedaron registrados en '
                + manifestPath + '. Error original: '
                + (error?.message || String(error))
                + '. Error de rollback: '
                + (rollbackError?.message || String(rollbackError))
            );
            failure.code = 'ENUMERATION_RECOVERY_REQUIRED';
            failure.manifestPath = manifestPath;
            failure.cause = error;
            throw failure;
        }

        const failure = new Error(
            'La enumeración fue revertida. Ningún archivo quedó con el nombre nuevo. '
            + (error?.message || String(error))
        );
        failure.code = rollbackResult?.manifestPersisted === false
            ? 'ENUMERATION_RECOVERY_REQUIRED'
            : 'ENUMERATION_ROLLED_BACK';
        failure.manifestPath = manifestPath;
        failure.manifestPersisted = rollbackResult?.manifestPersisted !== false;
        if (!failure.manifestPersisted) {
            failure.message += ' Los archivos se restauraron, pero no se pudo actualizar el manifiesto final: '
                + (rollbackResult?.persistenceError?.message || 'error de escritura')
                + '. El manifiesto anterior conserva los nombres originales.';
        }
        failure.cause = error;
        throw failure;
    }
}
