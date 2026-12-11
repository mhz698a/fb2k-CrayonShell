import { getNativeFileNameParts, normalizeMediaPath } from './fileName.js';

const MANIFEST_FORMAT = 'CrayonShellBulkCutPasteTransaction';
const MANIFEST_VERSION = 1;
const TRANSACTION_DIRECTORY = 'CrayonShell\\BulkCutPasteTransactions';

function fail(message, code) {
    const error = new Error(message);
    if (code) error.code = code;
    return error;
}

function assertResponse(response, fallback) {
    if (!response || response.success === false) {
        throw fail(response?.error?.message || response?.error || fallback, response?.code);
    }
    return response;
}

function joinWindowsPath(parent, child) {
    const base = String(parent || '').replace(/[\\/]+$/, '');
    if (!/^[a-z]:\\/i.test(base) && !/^\\\\[^\\]+\\[^\\]+/i.test(base)) {
        throw new TypeError('El perfil de foobar2000 no devolvió una ruta absoluta de Windows.');
    }
    const result = base + '\\' + String(child || '').replace(/^[\\/]+/, '').replace(/[\\/]/g, '\\');
    if (result.length > 259) throw new RangeError('La ruta de transacción supera los 259 caracteres admitidos.');
    return result;
}

function parentDirectory(path) {
    const value = String(path || '');
    const index = Math.max(value.lastIndexOf('\\'), value.lastIndexOf('/'));
    return index < 0 ? '' : value.slice(0, index + 1);
}

function baseName(path) {
    return String(path || '').split(/[\\/]/).pop() || '';
}

function transactionId() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 12);
}

function stagingPath(directory, id, index, sourcePath) {
    const extension = getNativeFileNameParts(sourcePath).extension;
    const name = '.~csbulk-' + id.slice(0, 10) + '-' + index.toString(36) + extension;
    if (name.length > 255) throw new RangeError('El nombre temporal de transacción supera 255 caracteres.');
    return joinWindowsPath(directory, name);
}

function notify(callback, data) {
    if (typeof callback !== 'function') return;
    try { callback(Object.freeze({ ...data })); } catch { /* UI callbacks cannot interrupt a transaction. */ }
}

async function getInfo(sdk, path, fallback) {
    if (typeof sdk?.file?.getInfo !== 'function') {
        throw new Error('foo-webview-sdk no ofrece file.getInfo para validar el movimiento masivo.');
    }
    const info = assertResponse(await sdk.file.getInfo(path), fallback || 'No se pudo consultar un archivo.');
    if (typeof info.exists !== 'boolean') {
        throw new Error('El host no devolvió un estado de existencia verificable para: ' + path);
    }
    return info;
}

async function persist(sdk, path, manifest) {
    assertResponse(
        await sdk.file.write(path, JSON.stringify(manifest, null, 2), { atomic: true }),
        'No se pudo guardar el manifiesto de Cut/Paste masivo.'
    );
}

async function manifestStorage(sdk, id) {
    if (typeof sdk?.misc?.getProfilePath !== 'function'
        || typeof sdk?.file?.mkdir !== 'function'
        || typeof sdk?.file?.write !== 'function') {
        throw new Error('foo-webview-sdk no ofrece almacenamiento persistente para recuperar Cut/Paste masivo.');
    }
    const profile = assertResponse(await sdk.misc.getProfilePath(), 'No se pudo consultar la carpeta de perfil.');
    const root = joinWindowsPath(profile.path, TRANSACTION_DIRECTORY);
    assertResponse(await sdk.file.mkdir(root), 'No se pudo crear la carpeta de transacciones Cut/Paste.');
    return { root, path: joinWindowsPath(root, id + '.json') };
}

function sourceForRow(preview, row) {
    const key = normalizeMediaPath(row.sourcePath);
    return (Array.isArray(preview.files) ? preview.files : [])
        .find(file => normalizeMediaPath(file?.path) === key) || null;
}

function fingerprint(file) {
    const value = file?.sourceFingerprint;
    if (!value || !Number.isFinite(Number(value.size)) || !Number.isFinite(Number(value.modified))) {
        throw new Error('Falta la huella de tamaño y fecha de modificación para: ' + file?.path);
    }
    return {
        size: Number(value.size),
        modified: Number(value.modified),
        fileId: value.fileId === undefined || value.fileId === null ? null : String(value.fileId)
    };
}

function assertFingerprint(info, expected, path) {
    if (info.exists !== true || info.isFile !== true) {
        throw new Error('El archivo esperado no existe o dejó de ser un archivo regular: ' + path);
    }
    if (Number(info.size) !== expected.size || Number(info.modified) !== expected.modified) {
        throw new Error('La huella de "' + path + '" cambió desde la prevalidación.');
    }
}

function snapshotRows(rows) {
    return (Array.isArray(rows) ? rows : []).map(row => ({
        index: Number(row.index),
        handle: String(row.handle || ''),
        path: String(row.path || ''),
        absolutePath: String(row.absolutePath || ''),
        subsong: Number.isInteger(Number(row.subsong)) ? Number(row.subsong) : 0
    })).filter(row => Number.isSafeInteger(row.index) && row.index >= 0);
}

function buildItems(preview, result, id) {
    const ready = Array.isArray(result?.readyRows) ? result.readyRows : [];
    if (!ready.length) throw new Error('La vista previa no contiene archivos válidos para mover.');
    const sources = new Set(), destinations = new Set();
    return ready.map((row, index) => {
        if (row.status !== 'ready') throw new Error('El lote contiene una fila que no está marcada como Listo.');
        const file = sourceForRow(preview, row);
        if (!file) throw new Error('No se encontró la instantánea física para: ' + row.sourcePath);
        const sourcePath = String(file.path || '');
        const destinationPath = String(row.destinationPath || '');
        const sourceKey = normalizeMediaPath(sourcePath), destinationKey = normalizeMediaPath(destinationPath);
        if (!sourceKey || !destinationKey || sourceKey === destinationKey) {
            throw new Error('El movimiento contiene una ruta vacía o idéntica: ' + sourcePath);
        }
        if (sources.has(sourceKey) || destinations.has(destinationKey)) {
            throw new Error('El lote contiene archivos o destinos duplicados.');
        }
        sources.add(sourceKey);
        destinations.add(destinationKey);
        if (normalizeMediaPath(parentDirectory(sourcePath)) === normalizeMediaPath(preview.targetDirectory)) {
            throw new Error('El lote intenta mover un archivo dentro de su misma carpeta.');
        }
        const volume = String(preview.sourceStates?.[file.normalizedPath]?.volumeIdentity
            || file.volumeIdentity || '').trim().toLowerCase();
        if (!volume || volume !== String(preview.targetVolumeIdentity || '').trim().toLowerCase()) {
            throw new Error('No se puede confirmar que el origen y el destino estén en el mismo volumen: ' + sourcePath);
        }
        const temp = stagingPath(preview.targetDirectory, id, index, sourcePath);
        if (temp.length > 259 || destinationPath.length > 259) {
            throw new RangeError('Una ruta del lote supera los 259 caracteres admitidos.');
        }
        return {
            key: sourceKey, sourcePath, destinationPath, destinationName: baseName(destinationPath),
            stagingPath: temp, volumeIdentity: volume, sourceFingerprint: fingerprint(file),
            representativeIndex: Number.isInteger(Number(file.representativeIndex)) ? Number(file.representativeIndex) : -1,
            playlistRows: snapshotRows(file.playlistRows), selectedRows: snapshotRows(file.selectedRows),
            status: 'pending', currentLocation: 'source', error: ''
        };
    });
}

async function readSourceVolume(options, item, phase) {
    const value = typeof options.readSourceVolumeIdentity === 'function'
        ? await options.readSourceVolumeIdentity(item, phase)
        : item.volumeIdentity;
    return String(value?.volumeIdentity || value || '').trim().toLowerCase();
}

async function readTargetVolume(options, preview, item, phase) {
    const value = typeof options.readTargetVolumeIdentity === 'function'
        ? await options.readTargetVolumeIdentity(preview, item, phase)
        : preview.targetVolumeIdentity;
    return String(value?.volumeIdentity || value || '').trim().toLowerCase();
}

async function verifySource(sdk, item, options, preview, phase) {
    const info = await getInfo(sdk, item.sourcePath, 'No se pudo verificar el archivo de origen.');
    assertFingerprint(info, item.sourceFingerprint, item.sourcePath);
    const destination = await getInfo(sdk, item.destinationPath, 'No se pudo verificar el destino.');
    if (destination.exists !== false) throw new Error('El destino ya existe; no se sobrescribirá: ' + item.destinationPath);
    const temp = await getInfo(sdk, item.stagingPath, 'No se pudo comprobar el nombre temporal.');
    if (temp.exists !== false) throw new Error('El nombre temporal de transacción ya existe: ' + item.stagingPath);

    const sourceVolume = await readSourceVolume(options, item, phase);
    const targetVolume = await readTargetVolume(options, preview, item, phase);
    if (!sourceVolume || !targetVolume || sourceVolume !== targetVolume || sourceVolume !== item.volumeIdentity) {
        throw new Error('La identidad de volumen cambió o no se pudo verificar para: ' + item.sourcePath);
    }
    if (typeof options.validatePlaylistRows === 'function') await options.validatePlaylistRows(item, phase);
    if (typeof options.validateTarget === 'function') await options.validateTarget(preview, item, phase);
}

async function verifyAt(sdk, path, expected, shouldExist) {
    const info = await getInfo(sdk, path, 'No se pudo verificar el estado de "' + path + '".');
    if (shouldExist) assertFingerprint(info, expected, path);
    else if (info.exists !== false) throw new Error('Se esperaba que la ruta estuviera libre: ' + path);
    return info;
}

/** Find the one location containing the captured file. An occupied unrelated destination is never adopted. */
async function inferLocation(sdk, item) {
    const entries = await Promise.all([
        getInfo(sdk, item.sourcePath, 'No se pudo inspeccionar el origen durante la recuperación.'),
        getInfo(sdk, item.stagingPath, 'No se pudo inspeccionar el temporal durante la recuperación.'),
        getInfo(sdk, item.destinationPath, 'No se pudo inspeccionar el destino durante la recuperación.')
    ]);
    const names = ['source', 'staging', 'destination'];
    const matches = [];
    const occupied = [];
    entries.forEach((info, index) => {
        if (info.exists !== true) return;
        if (info.isFile === true
            && Number(info.size) === item.sourceFingerprint.size
            && Number(info.modified) === item.sourceFingerprint.modified) matches.push(names[index]);
        else occupied.push(names[index] + ': ' + [item.sourcePath, item.stagingPath, item.destinationPath][index]);
    });
    if (matches.length !== 1) {
        throw fail(
            'El estado físico de "' + item.sourcePath + '" es ambiguo; requiere recuperación manual. Coincidencias: '
            + (matches.join(', ') || 'ninguna') + (occupied.length ? '. Otras rutas ocupadas: ' + occupied.join('; ') : '') + '.',
            'BULK_CUT_PASTE_AMBIGUOUS_FILE_STATE'
        );
    }
    return matches[0];
}

async function rollbackItems(sdk, manifest, onProgress) {
    manifest.state = 'rolling-back';
    manifest.phase = 'rollback';
    manifest.updatedAt = Date.now();
    await persist(sdk, manifest.manifestPath, manifest);

    for (let index = manifest.items.length - 1; index >= 0; index -= 1) {
        const item = manifest.items[index];
        item.currentLocation = await inferLocation(sdk, item);
        if (item.currentLocation === 'source') {
            item.status = 'rolled-back';
            manifest.updatedAt = Date.now();
            await persist(sdk, manifest.manifestPath, manifest);
            continue;
        }
        notify(onProgress, {
            phase: 'rollback', completed: manifest.items.length - index, total: manifest.items.length,
            currentFile: baseName(item.sourcePath), message: 'Restaurando archivo de origen'
        });
        if (item.currentLocation === 'destination') {
            await verifyAt(sdk, item.stagingPath, item.sourceFingerprint, false);
            item.status = 'rollback-staging';
            manifest.updatedAt = Date.now();
            await persist(sdk, manifest.manifestPath, manifest);
            assertResponse(await sdk.file.rename(item.destinationPath, baseName(item.stagingPath)),
                'No se pudo devolver el archivo al temporal durante rollback.');
            item.currentLocation = 'staging';
            item.status = 'staging';
            manifest.updatedAt = Date.now();
            await persist(sdk, manifest.manifestPath, manifest);
        }
        if (item.currentLocation === 'staging') {
            await verifyAt(sdk, item.sourcePath, item.sourceFingerprint, false);
            item.status = 'rollback-source';
            manifest.updatedAt = Date.now();
            await persist(sdk, manifest.manifestPath, manifest);
            assertResponse(await sdk.file.move(item.stagingPath, item.sourcePath),
                'No se pudo devolver el archivo a su ruta original.');
            await verifyAt(sdk, item.sourcePath, item.sourceFingerprint, true);
            await verifyAt(sdk, item.stagingPath, item.sourceFingerprint, false);
            item.currentLocation = 'source';
            item.status = 'rolled-back';
            manifest.updatedAt = Date.now();
            await persist(sdk, manifest.manifestPath, manifest);
        }
    }
    manifest.state = 'rolled-back';
    manifest.phase = 'complete';
    manifest.updatedAt = Date.now();
    await persist(sdk, manifest.manifestPath, manifest);
}

function validateManifest(value) {
    return Boolean(value && value.format === MANIFEST_FORMAT && value.version === MANIFEST_VERSION
        && typeof value.transactionId === 'string' && Array.isArray(value.items)
        && typeof value.state === 'string' && typeof value.manifestPath === 'string');
}

async function readManifest(sdk, path) {
    const response = assertResponse(await sdk.file.read(path), 'No se pudo leer el manifiesto Cut/Paste.');
    let value;
    try { value = JSON.parse(response.content || ''); }
    catch { throw new Error('El manifiesto Cut/Paste contiene JSON inválido.'); }
    if (!validateManifest(value)) throw new Error('El archivo no es un manifiesto Cut/Paste válido.');
    return value;
}

/**
 * Runs the physical-file phase only. It leaves the transaction at files-moved
 * so the caller can synchronize playlist and Media Library before completion.
 * Moves are same-volume only; file.move is used only to a private staging path,
 * and file.rename refuses to replace the final name.
 */
export async function executeBulkCutPasteTransaction(sdk, preview, result, options = {}) {
    if (!preview || !result || result.canProceed !== true) throw new Error('La vista previa no permite ejecutar este lote.');
    if (!['keep', 'remove'].includes(result.numberingDecision)) throw new Error('La decisión de enumeración del lote no es válida.');
    const id = transactionId();
    const items = buildItems(preview, result, id);
    const storage = await manifestStorage(sdk, id);
    const existing = await getInfo(sdk, storage.path, 'No se pudo comprobar el identificador de transacción.');
    if (existing.exists) throw new Error('Ya existe el manifiesto de esta transacción.');

    const targetDirectory = await getInfo(sdk, preview.targetDirectory, 'No se pudo verificar la carpeta destino.');
    if (targetDirectory.exists !== true || targetDirectory.isDirectory !== true) {
        throw new Error('La carpeta de destino ya no existe o no es un directorio.');
    }
    notify(options.onProgress, {
        phase: 'validating', completed: 0, total: items.length,
        message: 'Revalidando orígenes, destinos y volúmenes antes de mover'
    });
    for (const item of items) await verifySource(sdk, item, options, preview, 'preflight');

    const now = Date.now();
    const manifest = {
        format: MANIFEST_FORMAT, version: MANIFEST_VERSION, transactionId: id,
        action: 'bulk-cut-paste', state: 'prepared', phase: 'prepared',
        createdAt: now, updatedAt: now, manifestPath: storage.path,
        targetDirectory: preview.targetDirectory, targetPath: preview.targetPath || '',
        targetPlaylistGuid: String(preview.targetPlaylistGuid || ''),
        targetVolumeIdentity: String(preview.targetVolumeIdentity || '').toLowerCase(),
        sourcePlaylistGuid: String(options.sourcePlaylistGuid || ''),
        sourcePlaylistIndex: Number.isInteger(Number(options.sourcePlaylistIndex)) ? Number(options.sourcePlaylistIndex) : -1,
        sourcePlaylistName: String(options.sourcePlaylistName || ''),
        sourceIsLibraryViewer: options.sourceIsLibraryViewer === true,
        sourcePlaylistTrackCount: Number.isInteger(Number(options.sourcePlaylistTrackCount))
            && Number(options.sourcePlaylistTrackCount) >= 0 ? Number(options.sourcePlaylistTrackCount) : null,
        sourceFocusedIndex: Number.isInteger(Number(options.sourceFocusedIndex))
            ? Number(options.sourceFocusedIndex) : -1,
        sourceSelectedIndices: (Array.isArray(options.sourceSelectedIndices) ? options.sourceSelectedIndices : [])
            .map(Number).filter(index => Number.isInteger(index) && index >= 0),
        numberingDecision: result.numberingDecision,
        readyCount: items.length,
        blockedCount: Array.isArray(result.blockedRows) ? result.blockedRows.length : 0,
        items
    };
    await persist(sdk, storage.path, manifest);

    try {
        manifest.state = 'running';
        manifest.phase = 'staging';
        manifest.updatedAt = Date.now();
        await persist(sdk, storage.path, manifest);
        for (let index = 0; index < items.length; index += 1) {
            const item = manifest.items[index];
            await verifySource(sdk, item, options, preview, 'before-stage');
            item.status = 'staging';
            manifest.updatedAt = Date.now();
            await persist(sdk, storage.path, manifest);
            assertResponse(await sdk.file.move(item.sourcePath, item.stagingPath),
                'No se pudo llevar el archivo a su nombre temporal de transacción.');
            await verifyAt(sdk, item.stagingPath, item.sourceFingerprint, true);
            await verifyAt(sdk, item.sourcePath, item.sourceFingerprint, false);
            item.currentLocation = 'staging';
            item.status = 'staged';
            manifest.updatedAt = Date.now();
            await persist(sdk, storage.path, manifest);
            notify(options.onProgress, {
                phase: 'staging', completed: index + 1, total: items.length,
                currentFile: baseName(item.sourcePath), message: 'Archivo preparado en destino temporal'
            });
        }

        manifest.phase = 'finalizing';
        manifest.updatedAt = Date.now();
        await persist(sdk, storage.path, manifest);
        for (let index = 0; index < items.length; index += 1) {
            const item = manifest.items[index];
            await verifyAt(sdk, item.stagingPath, item.sourceFingerprint, true);
            await verifyAt(sdk, item.destinationPath, item.sourceFingerprint, false);
            item.status = 'finalizing';
            manifest.updatedAt = Date.now();
            await persist(sdk, storage.path, manifest);
            assertResponse(await sdk.file.rename(item.stagingPath, item.destinationName),
                'No se pudo asignar el nombre definitivo sin sobrescribir archivos existentes.');
            await verifyAt(sdk, item.destinationPath, item.sourceFingerprint, true);
            await verifyAt(sdk, item.stagingPath, item.sourceFingerprint, false);
            item.currentLocation = 'destination';
            item.status = 'moved';
            manifest.updatedAt = Date.now();
            await persist(sdk, storage.path, manifest);
            notify(options.onProgress, {
                phase: 'finalizing', completed: index + 1, total: items.length,
                currentFile: baseName(item.destinationPath), message: 'Archivo movido'
            });
        }
        manifest.state = 'files-moved';
        manifest.phase = 'files-moved';
        manifest.updatedAt = Date.now();
        await persist(sdk, storage.path, manifest);
        return Object.freeze({
            transactionId: id, manifestPath: storage.path, state: manifest.state,
            movedFiles: items.length, blockedFiles: manifest.blockedCount, manifest
        });
    } catch (error) {
        try {
            for (const item of manifest.items) item.currentLocation = await inferLocation(sdk, item);
            await rollbackItems(sdk, manifest, options.onProgress);
        } catch (rollbackError) {
            manifest.state = 'recovery-required';
            manifest.phase = 'recovery-required';
            manifest.error = error?.message || String(error);
            manifest.rollbackError = rollbackError?.message || String(rollbackError);
            manifest.updatedAt = Date.now();
            try { await persist(sdk, storage.path, manifest); } catch { /* keep last durable manifest */ }
            const failure = fail(
                'Cut/Paste masivo falló y el rollback no pudo completarse. El manifiesto quedó en '
                    + storage.path + '. Error original: ' + manifest.error
                    + '. Error de rollback: ' + manifest.rollbackError,
                'BULK_CUT_PASTE_RECOVERY_REQUIRED'
            );
            failure.manifestPath = storage.path;
            failure.cause = error;
            throw failure;
        }
        const failure = fail(
            'Cut/Paste masivo fue revertido; los archivos regresaron a sus rutas originales. '
                + (error?.message || String(error)),
            'BULK_CUT_PASTE_ROLLED_BACK'
        );
        failure.manifestPath = storage.path;
        failure.cause = error;
        throw failure;
    }
}

export async function recoverBulkCutPasteTransaction(sdk, path, options = {}) {
    const manifest = await readManifest(sdk, path);
    if (['completed', 'rolled-back'].includes(manifest.state)) {
        return { transactionId: manifest.transactionId, state: manifest.state, alreadySettled: true, manifestPath: path };
    }
    for (const item of manifest.items) item.currentLocation = await inferLocation(sdk, item);
    await rollbackItems(sdk, manifest, options.onProgress);
    return { transactionId: manifest.transactionId, state: manifest.state, manifestPath: path, recoveredFiles: manifest.items.length };
}

export async function listBulkCutPasteRecoveryTransactions(sdk) {
    const profile = assertResponse(await sdk.misc.getProfilePath(), 'No se pudo consultar la carpeta de perfil.');
    const root = joinWindowsPath(profile.path, TRANSACTION_DIRECTORY);
    const info = await getInfo(sdk, root, 'No se pudo consultar la carpeta de recuperación Cut/Paste.');
    if (info.exists !== true) return [];
    const listing = assertResponse(await sdk.file.list(root, { pattern: '*.json' }), 'No se pudieron listar los manifiestos Cut/Paste.');
    const names = Array.isArray(listing.files) ? listing.files : Array.isArray(listing.items) ? listing.items : [];
    const entries = [];
    for (const raw of names) {
        const name = typeof raw === 'string' ? raw : String(raw?.name || raw?.path || '');
        if (!name || /[\\/]/.test(name) || !name.toLowerCase().endsWith('.json')) continue;
        const path = joinWindowsPath(root, name);
        try {
            const manifest = await readManifest(sdk, path);
            if (['completed', 'rolled-back'].includes(manifest.state)) continue;
            entries.push({
                transactionId: manifest.transactionId, manifestPath: path, state: manifest.state,
                phase: manifest.phase || 'unknown', createdAt: manifest.createdAt, updatedAt: manifest.updatedAt,
                movedFiles: manifest.items.filter(item => item.currentLocation !== 'source').length,
                totalFiles: manifest.items.length, error: manifest.error || '', rollbackError: manifest.rollbackError || ''
            });
        } catch (error) {
            entries.push({
                transactionId: name.slice(0, -5), manifestPath: path, state: 'invalid-manifest',
                phase: 'unknown', movedFiles: 0, totalFiles: 0, error: error?.message || String(error)
            });
        }
    }
    return entries;
}

/** Call only after playlist and Media Library synchronization has succeeded. */
export async function markBulkCutPasteTransactionCompleted(sdk, path) {
    const manifest = await readManifest(sdk, path);
    if (manifest.state !== 'files-moved') throw new Error('La transacción no está en estado files-moved y no puede confirmarse.');
    for (const item of manifest.items) {
        if (item.currentLocation !== 'destination') throw new Error('El archivo no llegó a su destino: ' + item.sourcePath);
        await verifyAt(sdk, item.destinationPath, item.sourceFingerprint, true);
        await verifyAt(sdk, item.sourcePath, item.sourceFingerprint, false);
    }
    manifest.state = 'completed';
    manifest.phase = 'complete';
    manifest.updatedAt = Date.now();
    await persist(sdk, path, manifest);
    return { transactionId: manifest.transactionId, state: manifest.state, manifestPath: path };
}

export async function markBulkCutPasteTransactionRecoveryRequired(sdk, path, error, rollbackError = '') {
    const manifest = await readManifest(sdk, path);
    manifest.state = 'recovery-required';
    manifest.phase = 'recovery-required';
    manifest.error = String(error?.message || error || manifest.error || '');
    manifest.rollbackError = String(rollbackError?.message || rollbackError || manifest.rollbackError || '');
    manifest.updatedAt = Date.now();
    await persist(sdk, path, manifest);
    return { transactionId: manifest.transactionId, state: manifest.state, manifestPath: path };
}

export async function rollbackBulkCutPasteTransaction(sdk, path, options = {}) {
    const manifest = await readManifest(sdk, path);
    if (!['files-moved', 'recovery-required', 'running', 'rolling-back'].includes(manifest.state)) {
        throw new Error('La transacción no está en un estado que admita rollback.');
    }
    try {
        for (const item of manifest.items) item.currentLocation = await inferLocation(sdk, item);
        await rollbackItems(sdk, manifest, options.onProgress);
        return { transactionId: manifest.transactionId, state: manifest.state, manifestPath: path };
    } catch (error) {
        manifest.state = 'recovery-required';
        manifest.phase = 'recovery-required';
        manifest.rollbackError = error?.message || String(error);
        manifest.updatedAt = Date.now();
        try { await persist(sdk, path, manifest); } catch { /* preserve the last durable manifest if storage is unavailable */ }
        const failure = fail(
            'No se pudo completar el rollback de Cut/Paste masivo. La transacción requiere recuperación: '
                + manifest.rollbackError,
            'BULK_CUT_PASTE_RECOVERY_REQUIRED'
        );
        failure.manifestPath = path;
        failure.cause = error;
        throw failure;
    }
}
