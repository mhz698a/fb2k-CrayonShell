export const TRACK_TAG_FIELDS = Object.freeze([
    ['Title', 'TITLE'],
    ['Artist', 'ARTIST'],
    ['Album', 'ALBUM'],
    ['Album Artist', 'ALBUM ARTIST'],
    ['Date / Year', 'DATE'],
    ['Track Number', 'TRACKNUMBER'],
    ['Total Tracks', 'TOTALTRACKS'],
    ['Disc Number', 'DISCNUMBER'],
    ['Total Discs', 'TOTALDISCS'],
    ['Genre', 'GENRE'],
    ['Composer', 'COMPOSER'],
    ['Comment', 'COMMENT']
]);

export const WRITABLE_WINDOWS_TIMESTAMP_FIELDS = Object.freeze([
    'creationTime',
    'lastAccessTime',
    'lastWriteTime'
]);

export function normalizeTrackTagValues(value) {
    const values = Array.isArray(value) ? value : [value];
    return values
        .filter((entry) => entry !== null && entry !== undefined)
        .map((entry) => String(entry))
        .filter((entry) => entry.trim() !== '');
}

export function normalizeTrackTagMetadata(source = {}) {
    const tags = source && typeof source === 'object' && !Array.isArray(source)
        ? source
        : {};
    const result = {};

    TRACK_TAG_FIELDS.forEach(([, key]) => {
        const entry = Object.entries(tags).find(
            ([name]) => String(name).toUpperCase() === key
        );
        result[key] = normalizeTrackTagValues(entry ? entry[1] : []);
    });

    return result;
}

/**
 * The editor uses one line per tag value. Commas and semicolons are ordinary
 * characters and are never treated as separators.
 */
export function parseTrackTagEditorValue(value) {
    if (Array.isArray(value)) return normalizeTrackTagValues(value);
    return String(value ?? '')
        .replace(/\r\n?/g, '\n')
        .split('\n')
        .filter((line) => line.trim() !== '');
}

function arraysEqual(left, right) {
    return left.length === right.length
        && left.every((value, index) => value === right[index]);
}

export function buildTrackTagWritePayload(drafts, original) {
    const nextDrafts = drafts && typeof drafts === 'object' ? drafts : {};
    const previous = original && typeof original === 'object' ? original : {};
    const updates = {};

    TRACK_TAG_FIELDS.forEach(([, key]) => {
        const nextValues = key === 'COMMENT'
            ? (() => {
                const raw = Array.isArray(nextDrafts[key])
                    ? nextDrafts[key].join('\n')
                    : String(nextDrafts[key] ?? '');
                return raw.trim() ? [raw] : [];
            })()
            : parseTrackTagEditorValue(nextDrafts[key] || []);
        const previousValues = key === 'COMMENT'
            ? (() => {
                const values = normalizeTrackTagValues(previous[key]);
                return values.length ? [values.join('\n')] : [];
            })()
            : normalizeTrackTagValues(previous[key]);

        if (arraysEqual(nextValues, previousValues)) return;
        updates[key] = nextValues.length > 0 ? nextValues : null;
    });

    return updates;
}

function normalizePathForEventMatch(value) {
    let path = String(value || '').trim();
    path = path.replace(/^file:\/\//i, '');
    path = path.replace(/^\/(?=[a-z]:[\\/])/i, '');
    path = path.replace(/\//g, '\\').replace(/[\\]+$/, '');
    const subsong = path.match(/\|subsong:\d+$/i);
    if (subsong) path = path.slice(0, subsong.index);
    return path.toLocaleLowerCase('en-US');
}

function readPathSubsong(value) {
    const match = String(value || '').match(/\|subsong:(\d+)$/i);
    return match ? Number(match[1]) : null;
}

export function matchesMetadataWriteComplete(event, path, subsong) {
    if (!event || event.operation !== 'write') return false;

    const expectedPath = normalizePathForEventMatch(path);
    const actualPath = normalizePathForEventMatch(event.path);
    if (!expectedPath || actualPath !== expectedPath) return false;

    const pathSubsong = readPathSubsong(path);
    const requestedSubsong = Number.isInteger(Number(subsong))
        ? Number(subsong)
        : (pathSubsong ?? 0);
    const eventSubsong = Number.isInteger(Number(event.subsong))
        ? Number(event.subsong)
        : 0;

    return eventSubsong === requestedSubsong;
}

export function createMetadataWriteCompletionWaiter(sdk, path, subsong, options = {}) {
    if (typeof sdk?.on !== 'function') {
        throw new Error('foo-webview-sdk no permite escuchar metadata:writeComplete.');
    }

    const timeoutMs = Number.isFinite(options.timeoutMs)
        ? Math.max(100, Number(options.timeoutMs))
        : 30_000;

    let unsubscribe = null;
    let timeoutId = null;
    let settled = false;
    let resolvePromise;
    let rejectPromise;

    const promise = new Promise((resolve, reject) => {
        resolvePromise = resolve;
        rejectPromise = reject;
    });

    function dispose() {
        if (timeoutId !== null) {
            clearTimeout(timeoutId);
            timeoutId = null;
        }
        if (typeof unsubscribe === 'function') {
            unsubscribe();
            unsubscribe = null;
        }
    }

    function onComplete(event) {
        if (settled || !matchesMetadataWriteComplete(event, path, subsong)) return;
        settled = true;
        dispose();
        resolvePromise(event);
    }

    try {
        unsubscribe = sdk.on('metadata:writeComplete', onComplete);
    } catch (failure) {
        throw new Error(
            'No se pudo registrar metadata:writeComplete: '
            + (failure?.message || String(failure))
        );
    }

    timeoutId = setTimeout(() => {
        if (settled) return;
        settled = true;
        dispose();
        const error = new Error(
            'foobar2000 no confirmó la escritura de las etiquetas dentro del tiempo permitido.'
        );
        error.code = 'METADATA_WRITE_TIMEOUT';
        rejectPromise(error);
    }, timeoutMs);

    return { promise, dispose };
}

function extractWritableWindowsTimestamps(snapshot) {
    const values = snapshot?.timestamps && typeof snapshot.timestamps === 'object'
        ? snapshot.timestamps
        : snapshot;
    const result = {};

    WRITABLE_WINDOWS_TIMESTAMP_FIELDS.forEach((field) => {
        const value = values?.[field];
        if (value?.readable !== true
            || !Number.isSafeInteger(value.unixMilliseconds)
            || value.unixMilliseconds < 0) {
            const error = new Error(
                'No se pueden preservar las fechas originales de Windows. '
                + 'La fecha ' + field + ' no está disponible.'
            );
            error.code = 'TIMESTAMP_SNAPSHOT_UNAVAILABLE';
            throw error;
        }
        result[field] = value.unixMilliseconds;
    });

    return result;
}

function createWriteError(response, fallback) {
    const error = new Error(response?.error?.message || response?.error || fallback);
    if (response?.code) error.code = response.code;
    return error;
}

/**
 * Writes one track's tags, waits for the host's final completion event, then
 * restores and verifies the original Windows timestamps through the Bridge.
 */
export async function writeTrackMetadataWithPreservedDates({
    sdk,
    path,
    tags,
    playlistIndex,
    itemIndex,
    subsong,
    readTimestamps,
    restoreTimestamps,
    timeoutMs = 30_000
}) {
    if (!path || typeof path !== 'string') {
        throw new TypeError('La ruta de la pista para escribir etiquetas está vacía.');
    }
    if (!tags || typeof tags !== 'object' || Array.isArray(tags) || Object.keys(tags).length === 0) {
        throw new TypeError('No hay cambios de etiquetas para aplicar.');
    }
    if (!Number.isInteger(playlistIndex) || playlistIndex < 0
        || !Number.isInteger(itemIndex) || itemIndex < 0) {
        const error = new TypeError('Se necesita una fila válida de playlist para preservar las fechas de Windows.');
        error.code = 'TIMESTAMP_COORDINATES_UNAVAILABLE';
        throw error;
    }
    if (typeof readTimestamps !== 'function' || typeof restoreTimestamps !== 'function') {
        const error = new TypeError('Se deben proporcionar las funciones de lectura y restauración de fechas de Windows.');
        error.code = 'TIMESTAMP_SERVICES_UNAVAILABLE';
        throw error;
    }

    // Capture the dates immediately before dispatching the native metadata write.
    const timestampSnapshot = await readTimestamps(playlistIndex, itemIndex);
    const timestamps = extractWritableWindowsTimestamps(timestampSnapshot);
    const waiter = createMetadataWriteCompletionWaiter(sdk, path, subsong, { timeoutMs });
    let tagsApplied = false;

    try {
        const dispatch = await sdk.metadata.write(path, tags);
        if (!dispatch || dispatch.success === false) {
            throw createWriteError(dispatch, 'foobar2000 no pudo iniciar la escritura de etiquetas.');
        }

        if (dispatch.note === 'No tags to update' || dispatch.dispatched === false) {
            return {
                tagsApplied: false,
                timestampsRestored: true,
                unchanged: true,
                timestamps
            };
        }

        const completion = await waiter.promise;
        if (completion.success !== true) {
            const error = new Error(
                'foobar2000 no pudo escribir las etiquetas. Estado: '
                + String(completion.status || completion.code || 'error') + '.'
            );
            error.code = completion.code || 'METADATA_WRITE_FAILED';
            error.completion = completion;
            throw error;
        }

        tagsApplied = true;
        try {
            await restoreTimestamps(playlistIndex, itemIndex, timestamps);
        } catch (failure) {
            const error = new Error(
                'Las etiquetas se guardaron, pero no se pudieron restaurar y verificar '
                + 'las fechas originales de Windows. '
                + (failure?.message || String(failure))
            );
            error.code = failure?.code || 'TIMESTAMP_RESTORE_FAILED';
            error.tagsApplied = true;
            error.timestampsRestored = false;
            error.cause = failure;
            throw error;
        }

        return {
            tagsApplied: true,
            timestampsRestored: true,
            unchanged: false,
            timestamps
        };
    } catch (failure) {
        if (tagsApplied && failure.tagsApplied !== true) {
            failure.tagsApplied = true;
            failure.timestampsRestored = false;
        }
        throw failure;
    } finally {
        waiter.dispose();
    }
}
