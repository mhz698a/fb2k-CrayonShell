let backupSequence = 0;

function createCuePersistenceError(message, code, details = {}) {
    const error = new Error(message);
    error.code = code;
    if (details.backupPath) error.backupPath = details.backupPath;
    if (details.cause) error.cause = details.cause;
    return error;
}

function copyBytes(value, label) {
    if (value instanceof Uint8Array) return new Uint8Array(value);
    if (value instanceof ArrayBuffer) return new Uint8Array(value.slice(0));
    throw createCuePersistenceError(
        label + ' debe ser un Uint8Array o ArrayBuffer.',
        'CUE_BINARY_INVALID'
    );
}

export function areCueByteArraysEqual(left, right) {
    if (!(left instanceof Uint8Array) || !(right instanceof Uint8Array)) return false;
    if (left.byteLength !== right.byteLength) return false;
    for (let index = 0; index < left.byteLength; index += 1) {
        if (left[index] !== right[index]) return false;
    }
    return true;
}

function formatBackupTimestamp(date) {
    const value = date instanceof Date ? date : new Date(date);
    if (Number.isNaN(value.getTime())) {
        throw createCuePersistenceError(
            'No se pudo generar una fecha válida para el respaldo CUE.',
            'CUE_BACKUP_NAME_INVALID'
        );
    }
    return value.toISOString().replace(/[.:]/g, '-');
}

async function resolveBackupPath(fileApi, cuePath, now) {
    const timestamp = formatBackupTimestamp(now());
    for (let attempt = 0; attempt < 20; attempt += 1) {
        backupSequence = (backupSequence + 1) % Number.MAX_SAFE_INTEGER;
        const suffix = '.backup-' + timestamp + '-' + String(backupSequence);
        const candidate = cuePath + suffix;

        if (candidate.length + 24 > 259) {
            throw createCuePersistenceError(
                'La ruta es demasiado larga para crear un respaldo temporal seguro. No se modificó el CUE.',
                'CUE_BACKUP_PATH_TOO_LONG'
            );
        }

        if (typeof fileApi.exists !== 'function') {
            throw createCuePersistenceError(
                'El SDK no expone file.exists para reservar un nombre de respaldo sin sobrescribir otro archivo.',
                'CUE_BACKUP_CHECK_UNAVAILABLE'
            );
        }

        const response = await fileApi.exists(candidate);
        if (!response || response.success === false || typeof response.exists !== 'boolean') {
            throw createCuePersistenceError(
                response?.error || 'No se pudo comprobar si la ruta del respaldo ya existe.',
                response?.code || 'CUE_BACKUP_CHECK_FAILED'
            );
        }
        if (!response.exists) return candidate;
    }

    throw createCuePersistenceError(
        'No se encontró un nombre libre para el respaldo CUE.',
        'CUE_BACKUP_NAME_EXHAUSTED'
    );
}

async function writeBinaryAtomically(fileApi, path, bytes, backupPath) {
    const response = await fileApi.writeBinary(path, bytes, { atomic: true });
    if (response?.success === false) {
        throw createCuePersistenceError(
            response.error || 'El SDK rechazó la escritura binaria atómica.',
            response.code || 'CUE_ATOMIC_WRITE_FAILED',
            { backupPath }
        );
    }
}

async function readBinary(fileApi, path, backupPath) {
    try {
        const result = await fileApi.readBinary(path);
        return copyBytes(result, 'La lectura binaria');
    } catch (error) {
        throw createCuePersistenceError(
            error?.message || 'No se pudo volver a leer el archivo CUE.',
            error?.code || 'CUE_READBACK_FAILED',
            { backupPath, cause: error }
        );
    }
}

/**
 * Saves a CUE only when the on-disk bytes still match the bytes inspected by
 * the editor. A verified sibling backup is kept, and the target is replaced
 * with the SDK's native atomic binary write.
 */
export async function saveCueDocumentTransaction({
    sdk,
    cuePath,
    originalBytes,
    updatedBytes,
    now = () => new Date()
}) {
    const fileApi = sdk?.file;
    if (typeof fileApi?.readBinary !== 'function'
        || typeof fileApi?.writeBinary !== 'function') {
        throw createCuePersistenceError(
            'El SDK debe ofrecer file.readBinary y file.writeBinary para guardar CUE con seguridad.',
            'CUE_BINARY_WRITE_UNAVAILABLE'
        );
    }

    const path = String(cuePath || '').trim();
    if (!path) {
        throw createCuePersistenceError('La ruta CUE está vacía.', 'CUE_PATH_MISSING');
    }
    if (path.length + 24 > 259) {
        throw createCuePersistenceError(
            'La ruta CUE es demasiado larga para la sustitución atómica del SDK. No se modificó el archivo.',
            'CUE_ATOMIC_PATH_TOO_LONG'
        );
    }

    const original = copyBytes(originalBytes, 'Los bytes originales');
    const updated = copyBytes(updatedBytes, 'Los bytes propuestos');
    if (areCueByteArraysEqual(original, updated)) {
        throw createCuePersistenceError(
            'El CUE no contiene cambios para guardar.',
            'CUE_NO_CHANGES'
        );
    }

    const diskBeforeBackup = await readBinary(fileApi, path);
    if (!areCueByteArraysEqual(diskBeforeBackup, original)) {
        throw createCuePersistenceError(
            'El archivo CUE cambió desde que se abrió el editor. Se canceló el guardado para no sobrescribir cambios externos.',
            'CUE_EXTERNAL_MODIFICATION'
        );
    }

    const backupPath = await resolveBackupPath(fileApi, path, now);
    try {
        await writeBinaryAtomically(fileApi, backupPath, original);
    } catch (error) {
        throw createCuePersistenceError(
            'No se pudo crear el respaldo CUE. El archivo original no se modificó. ' + (error?.message || ''),
            error?.code || 'CUE_BACKUP_WRITE_FAILED',
            { backupPath, cause: error }
        );
    }

    const verifiedBackup = await readBinary(fileApi, backupPath, backupPath);
    if (!areCueByteArraysEqual(verifiedBackup, original)) {
        throw createCuePersistenceError(
            'El respaldo se creó, pero su lectura no coincide con el original. Se canceló la escritura.',
            'CUE_BACKUP_VERIFY_FAILED',
            { backupPath }
        );
    }

    const diskBeforeCommit = await readBinary(fileApi, path, backupPath);
    if (!areCueByteArraysEqual(diskBeforeCommit, original)) {
        throw createCuePersistenceError(
            'El CUE cambió durante la preparación del respaldo. Se canceló la escritura; el respaldo se conservó.',
            'CUE_EXTERNAL_MODIFICATION',
            { backupPath }
        );
    }

    try {
        await writeBinaryAtomically(fileApi, path, updated, backupPath);
    } catch (error) {
        let observed;
        try {
            observed = await readBinary(fileApi, path, backupPath);
        } catch (readError) {
            throw createCuePersistenceError(
                'La escritura devolvió un error y no se pudo determinar el estado del CUE. Conserva el respaldo para recuperación. ' + (readError?.message || ''),
                'CUE_RECOVERY_REQUIRED',
                { backupPath, cause: error }
            );
        }

        if (!areCueByteArraysEqual(observed, updated)) {
            const code = areCueByteArraysEqual(observed, original)
                ? (error?.code || 'CUE_ATOMIC_WRITE_FAILED')
                : 'CUE_EXTERNAL_MODIFICATION';
            throw createCuePersistenceError(
                areCueByteArraysEqual(observed, original)
                    ? 'La escritura atómica falló; el archivo original permanece intacto. Se conservó el respaldo. ' + (error?.message || '')
                    : 'El CUE tiene bytes distintos tanto del original como de la propuesta. No se intentó sobrescribir ese estado; conserva el respaldo para recuperación.',
                code,
                { backupPath, cause: error }
            );
        }
    }

    const verifiedTarget = await readBinary(fileApi, path, backupPath);
    if (!areCueByteArraysEqual(verifiedTarget, updated)) {
        if (areCueByteArraysEqual(verifiedTarget, original)) {
            throw createCuePersistenceError(
                'La escritura atómica no aplicó la propuesta. El archivo original permanece intacto y el respaldo se conservó.',
                'CUE_WRITE_NOT_APPLIED',
                { backupPath }
            );
        }
        throw createCuePersistenceError(
            'La verificación detectó un contenido distinto del original y de la propuesta. No se sobrescribió ese estado; conserva el respaldo para recuperación.',
            'CUE_RECOVERY_REQUIRED',
            { backupPath }
        );
    }

    return Object.freeze({
        path,
        backupPath,
        bytesWritten: updated.byteLength,
        verified: true,
        atomic: true
    });
}
