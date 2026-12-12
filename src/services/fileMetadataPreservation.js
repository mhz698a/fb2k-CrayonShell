const WRITABLE_TIMESTAMP_FIELDS = Object.freeze([
    'creationTime',
    'lastAccessTime',
    'lastWriteTime'
]);

function extractWritableTimestamps(snapshot) {
    const values = snapshot?.timestamps && typeof snapshot.timestamps === 'object'
        ? snapshot.timestamps
        : snapshot;
    const result = {};

    WRITABLE_TIMESTAMP_FIELDS.forEach((field) => {
        const entry = values?.[field];
        if (entry?.readable !== true
            || !Number.isSafeInteger(entry.unixMilliseconds)
            || entry.unixMilliseconds < 0) {
            const error = new Error(
                'No se pueden preservar las fechas originales de Windows. '
                + 'La fecha ' + field + ' no está disponible.'
            );
            error.code = 'TIMESTAMP_SNAPSHOT_UNAVAILABLE';
            throw error;
        }
        result[field] = entry.unixMilliseconds;
    });

    return result;
}

/**
 * Runs a file mutation only after reading all three writable Windows timestamps.
 * When shouldRestore returns true, resolves only after the Bridge verifies them.
 */
export async function runWithPreservedWindowsTimestamps({
    playlistIndex,
    itemIndex,
    readTimestamps,
    restoreTimestamps,
    operation,
    shouldRestore = (result) => result?.success === true
}) {
    if (!Number.isInteger(playlistIndex) || playlistIndex < 0
        || !Number.isInteger(itemIndex) || itemIndex < 0) {
        const error = new TypeError('Se necesita una fila válida de playlist para preservar las fechas de Windows.');
        error.code = 'TIMESTAMP_COORDINATES_UNAVAILABLE';
        throw error;
    }
    if (typeof readTimestamps !== 'function'
        || typeof restoreTimestamps !== 'function'
        || typeof operation !== 'function') {
        const error = new TypeError('Faltan las funciones necesarias para preservar las fechas de Windows.');
        error.code = 'TIMESTAMP_SERVICES_UNAVAILABLE';
        throw error;
    }

    const snapshot = await readTimestamps(playlistIndex, itemIndex);
    const timestamps = extractWritableTimestamps(snapshot);
    const result = await operation();

    if (!result || result.success === false) {
        const error = new Error(
            result?.error?.message
            || result?.error
            || 'La operación de metadatos no pudo modificar el archivo.'
        );
        error.code = result?.code || result?.error?.code || 'FILE_METADATA_OPERATION_FAILED';
        error.operationResult = result;
        throw error;
    }

    if (!shouldRestore(result)) {
        return {
            result,
            timestampsRestored: true,
            timestampsUnchanged: true,
            timestamps
        };
    }

    try {
        await restoreTimestamps(playlistIndex, itemIndex, timestamps);
    } catch (failure) {
        const error = new Error(
            'La operación de metadatos se aplicó, pero no se pudieron restaurar y verificar '
            + 'las fechas originales de Windows. '
            + (failure?.message || String(failure))
        );
        error.code = failure?.code || 'TIMESTAMP_RESTORE_FAILED';
        error.operationApplied = true;
        error.operationResult = result;
        error.cause = failure;
        throw error;
    }

    return {
        result,
        timestampsRestored: true,
        timestampsUnchanged: false,
        timestamps
    };
}
