import { toNativeWindowsPath } from '../features/fileOperations/fileName.js';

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

const TRACK_TAG_NAME_ALIASES = Object.freeze({
    TITLE: ['TITLE', '©nam'],
    ARTIST: ['ARTIST', '©ART'],
    ALBUM: ['ALBUM', '©alb'],
    'ALBUM ARTIST': ['ALBUM ARTIST', 'ALBUMARTIST', 'aART'],
    DATE: ['DATE', 'YEAR', '©day'],
    TRACKNUMBER: ['TRACKNUMBER', 'TRACK NUMBER', 'trkn'],
    TOTALTRACKS: ['TOTALTRACKS', 'TRACKTOTAL'],
    DISCNUMBER: ['DISCNUMBER', 'DISC NUMBER', 'disk'],
    TOTALDISCS: ['TOTALDISCS', 'DISCTOTAL'],
    GENRE: ['GENRE', '©gen'],
    COMPOSER: ['COMPOSER', '©wrt'],
    COMMENT: ['COMMENT', '©cmt']
});

function compactTrackTagName(value) {
    let name = String(value || '').normalize('NFC').trim().toUpperCase();
    if (name.startsWith('----:') && name.includes(':')) {
        name = name.slice(name.lastIndexOf(':') + 1);
    }
    return name.replace(/[\s_-]+/g, '');
}

const TRACK_TAG_KEY_BY_NAME = new Map();
TRACK_TAG_FIELDS.forEach(([, key]) => {
    const aliases = TRACK_TAG_NAME_ALIASES[key] || [key];
    [key, ...aliases].forEach((alias) => {
        TRACK_TAG_KEY_BY_NAME.set(compactTrackTagName(alias), key);
    });
});

function parseMp4IndexTotal(value) {
    const values = normalizeTrackTagValues(value);
    if (values.length !== 1) return null;
    const match = values[0].match(/^\s*(\d+)\s*\/\s*(\d+)\s*$/);
    return match ? [match[1], match[2]] : null;
}

export function normalizeTrackTagMetadata(source = {}) {
    const tags = source && typeof source === 'object' && !Array.isArray(source)
        ? source
        : {};
    const result = Object.fromEntries(
        TRACK_TAG_FIELDS.map(([, key]) => [key, []])
    );
    const priorities = Object.fromEntries(
        TRACK_TAG_FIELDS.map(([, key]) => [key, 0])
    );

    Object.entries(tags).forEach(([name, value]) => {
        const normalizedName = compactTrackTagName(name);
        const key = TRACK_TAG_KEY_BY_NAME.get(normalizedName);
        if (!key) return;

        // Prefer the canonical foobar2000 field when both it and a format alias
        // are present, so an old MP4 atom alias cannot hide a newer tag value.
        const priority = String(name).trim().toUpperCase() === key ? 2 : 1;
        const values = normalizeTrackTagValues(value);
        const mp4Pair = normalizedName === 'TRKN' || normalizedName === 'DISK'
            ? parseMp4IndexTotal(value)
            : null;
        const fieldValues = mp4Pair ? [mp4Pair[0]] : values;
        if (priority > priorities[key] || (mp4Pair && priority === priorities[key])) {
            result[key] = fieldValues;
            priorities[key] = priority;
        }

        // MP4 stores track/disc number and their totals in paired atoms.
        // The read facade may expose these pairs as "3/12"; split them only
        // when the source key is the native MP4 atom and no canonical total
        // field takes precedence.
        if (mp4Pair) {
            const totalKey = normalizedName === 'TRKN' ? 'TOTALTRACKS' : 'TOTALDISCS';
            if (priority > priorities[totalKey]) {
                result[totalKey] = [mp4Pair[1]];
                priorities[totalKey] = priority;
            }
        }
    });

    return result;
}

export function verifyTrackTagWritePayload(source, updates) {
    const actual = normalizeTrackTagMetadata(source);
    const expectedUpdates = updates && typeof updates === 'object' && !Array.isArray(updates)
        ? updates
        : {};

    return Object.entries(expectedUpdates).flatMap(([key, value]) => {
        if (!TRACK_TAG_FIELDS.some(([, field]) => field === key)) return [];
        const expected = value === null ? [] : normalizeTrackTagValues(value);
        const received = actual[key] || [];
        return arraysEqual(expected, received)
            ? []
            : [{ key, expected, actual: received }];
    });
}

/**
 * Builds a metadata API path while preserving the logical identity of a
 * container subsong. The suffix is authoritative when the separate subsong
 * field was omitted or normalized to zero by a playlist caller.
 */
export function buildTrackMetadataReadPath(path, subsong) {
    const rawPath = String(path || '').trim();
    if (!rawPath) return '';

    const suffixMatch = rawPath.match(/(?:\|subsong:|#)(\d+)$/i);
    const rawBasePath = rawPath.replace(/(?:\|subsong:|#)\d+$/i, '');
    // The SDK's path property is a file:// URI. Metadata endpoints expect
    // the native Windows/UNC path used by the track handle.
    const basePath = toNativeWindowsPath(rawBasePath) || rawBasePath;
    const pathSubsong = suffixMatch ? Number(suffixMatch[1]) : null;
    const hasExplicitSubsong = subsong !== undefined && subsong !== null && subsong !== '';
    const explicitSubsong = hasExplicitSubsong ? Number(subsong) : null;
    const validExplicitSubsong = Number.isSafeInteger(explicitSubsong) && explicitSubsong >= 0
        ? explicitSubsong
        : null;

    const resolvedSubsong = pathSubsong > 0
        ? pathSubsong
        : (validExplicitSubsong ?? pathSubsong ?? 0);

    return resolvedSubsong > 0
        ? basePath + '|subsong:' + resolvedSubsong
        : basePath;
}

export async function readTrackTagMetadata(sdk, path) {
    if (typeof path !== 'string' || !path.trim()) {
        throw new TypeError('La ruta del archivo para leer etiquetas está vacía.');
    }
    if (typeof sdk?.metadata?.readRaw !== 'function') {
        const error = new Error('El SDK no expone metadata.readRaw(); no se pueden leer las etiquetas directamente desde el archivo.');
        error.code = 'METADATA_RAW_READ_UNAVAILABLE';
        throw error;
    }

    const response = await sdk.metadata.readRaw(path);
    if (!response || response.success !== true) {
        const error = new Error(
            response?.error?.message
                || response?.error
                || 'No se pudieron leer las etiquetas directamente desde el archivo.'
        );
        error.code = response?.code || 'METADATA_RAW_READ_FAILED';
        error.response = response || null;
        error.details = { path, response: response || null };
        throw error;
    }

    const rawTags = response.tags && typeof response.tags === 'object' && !Array.isArray(response.tags)
        ? response.tags
        : {};

    return {
        rawTags,
        tags: normalizeTrackTagMetadata(rawTags),
        info: response.info || null,
        source: response.source || 'file'
    };
}

/**
 * Reads actual on-disk tags first for every track, including MP4/CUE/container
 * subsongs. metadata.readRaw accepts the same |subsong:N selector as
 * metadata.read, but bypasses foobar2000's metadb cache.
 *
 * metadata.read is only a supplement for fields omitted by the direct reader,
 * or a display-only fallback when direct file reading fails. Cached values
 * are never considered post-write verification.
 */
/**
 * Reads actual on-disk tags first for every track, including MP4/CUE/container
 * subsongs. metadata.readRaw accepts the same |subsong:N selector as
 * metadata.read, but bypasses foobar2000's metadb cache.
 *
 * A successful direct read is authoritative and is never supplemented with
 * cached values. metadata.read is only a display fallback when direct reading
 * fails; fallback data is never accepted as post-write verification.
 */
function hasRecognizedTrackTagValues(tags) {
    return TRACK_TAG_FIELDS.some(([, key]) => (
        Array.isArray(tags?.[key]) && tags[key].length > 0
    ));
}

function extractFlatMetadataTags(response) {
    if (!response || response.success !== true || typeof response !== 'object') return {};
    return Object.fromEntries(
        Object.entries(response).filter(([name, value]) => (
            !['success', 'path', 'info'].includes(String(name).toLowerCase())
            && value !== undefined
            && value !== null
        ))
    );
}

/**
 * Reads the raw file tags first. If the nested raw response is successful but
 * empty/unrecognized, try metadata.readByPath (flat host response), then the
 * structured host read. These fallbacks are display-only and must never be
 * accepted as proof that a metadata write reached disk.
 */
export async function readTrackTagMetadataForDisplay(sdk, path) {
    if (typeof path !== 'string' || !path.trim()) {
        throw new TypeError('La ruta del archivo para leer etiquetas está vacía.');
    }

    const metadataPath = buildTrackMetadataReadPath(path);
    if (!metadataPath) {
        throw new TypeError('No se pudo resolver una ruta válida para leer las etiquetas.');
    }

    let direct = null;
    let directFailure = null;
    try {
        direct = await readTrackTagMetadata(sdk, metadataPath);
        if (hasRecognizedTrackTagValues(direct.tags)) {
            return {
                tags: direct.tags,
                source: 'file',
                rawTags: direct.rawTags,
                verificationTags: direct.rawTags,
                verificationSource: 'metadata.readRaw',
                rawTagNames: Object.keys(direct.rawTags || {}),
                cachedTagNames: [],
                rawReadError: null,
                cachedReadError: null,
                info: direct.info || null,
                displayFallback: false
            };
        }
    } catch (failure) {
        directFailure = failure;
    }

    // readByPath returns tag names as top-level fields rather than under
    // response.tags. It can recover values that the structured reader did not
    // expose, but it is not a raw-disk verification source.
    let flatResponse = null;
    let flatFailure = null;
    let flatRawTags = {};
    if (typeof sdk?.metadata?.readByPath === 'function') {
        try {
            flatResponse = await sdk.metadata.readByPath(metadataPath);
            if (!flatResponse || flatResponse.success !== true) {
                const failure = new Error(
                    flatResponse?.error?.message
                        || flatResponse?.error
                        || 'No se pudieron leer los campos planos de metadata.'
                );
                failure.code = flatResponse?.code || 'METADATA_READ_BY_PATH_FAILED';
                failure.response = flatResponse || null;
                throw failure;
            }

            flatRawTags = extractFlatMetadataTags(flatResponse);
            const flatTags = normalizeTrackTagMetadata(flatRawTags);
            if (hasRecognizedTrackTagValues(flatTags)) {
                return {
                    tags: flatTags,
                    source: 'host-flat',
                    rawTags: direct?.rawTags || null,
                    verificationTags: null,
                    verificationSource: '',
                    rawTagNames: Object.keys(direct?.rawTags || {}),
                    cachedTagNames: Object.keys(flatRawTags),
                    rawReadError: directFailure,
                    cachedReadError: null,
                    info: direct?.info || null,
                    displayFallback: true
                };
            }
        } catch (failure) {
            flatFailure = failure;
        }
    }

    let cachedResponse = null;
    let cachedFailure = null;
    let cachedRawTags = {};
    if (typeof sdk?.metadata?.read === 'function') {
        try {
            cachedResponse = await sdk.metadata.read(metadataPath);
            if (!cachedResponse || cachedResponse.success !== true) {
                const failure = new Error(
                    cachedResponse?.error?.message
                        || cachedResponse?.error
                        || 'No se pudieron leer las etiquetas resueltas por foobar2000.'
                );
                failure.code = cachedResponse?.code || 'METADATA_READ_FAILED';
                failure.response = cachedResponse || null;
                throw failure;
            }

            cachedRawTags = cachedResponse.tags && typeof cachedResponse.tags === 'object'
                && !Array.isArray(cachedResponse.tags)
                ? cachedResponse.tags
                : {};
            const cachedTags = normalizeTrackTagMetadata(cachedRawTags);
            if (hasRecognizedTrackTagValues(cachedTags)) {
                return {
                    tags: cachedTags,
                    source: 'host-cache',
                    rawTags: direct?.rawTags || null,
                    verificationTags: null,
                    verificationSource: '',
                    rawTagNames: Object.keys(direct?.rawTags || {}),
                    cachedTagNames: Object.keys(cachedRawTags),
                    rawReadError: directFailure,
                    cachedReadError: null,
                    info: direct?.info || cachedResponse.info || null,
                    displayFallback: true
                };
            }
        } catch (failure) {
            cachedFailure = failure;
        }
    } else {
        cachedFailure = new Error('El SDK no expone metadata.read().');
    }

    // An empty successful read is not an operational failure. Keep the editor
    // usable with empty fields so the user can add tags to a previously
    // untagged or unsupported container.
    const emptyRawTags = direct?.rawTags || {};
    const emptyCachedTags = Object.keys(cachedRawTags).length
        ? cachedRawTags
        : flatRawTags;
    const displayTags = direct
        ? direct.tags
        : normalizeTrackTagMetadata(emptyCachedTags);

    return {
        tags: displayTags,
        source: direct ? 'file' : (cachedResponse ? 'host-cache' : (flatResponse ? 'host-flat' : 'none')),
        rawTags: direct ? direct.rawTags : null,
        verificationTags: direct ? emptyRawTags : null,
        verificationSource: direct ? 'metadata.readRaw' : '',
        rawTagNames: Object.keys(emptyRawTags),
        cachedTagNames: [...new Set([
            ...Object.keys(flatRawTags),
            ...Object.keys(cachedRawTags)
        ])],
        rawReadError: directFailure,
        cachedReadError: cachedFailure || flatFailure,
        info: direct?.info || cachedResponse?.info || null,
        displayFallback: !direct || !hasRecognizedTrackTagValues(direct.tags)
    };
}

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
    const subsong = path.match(/(?:\|subsong:|#)\d+$/i);
    if (subsong) path = path.slice(0, subsong.index);
    return path.toLocaleLowerCase('en-US');
}

function readPathSubsong(value) {
    const match = String(value || '').match(/(?:\|subsong:|#)(\d+)$/i);
    return match ? Number(match[1]) : null;
}

export function matchesMetadataWriteComplete(event, path, subsong) {
    if (!event || event.operation !== 'write') return false;

    const expectedPath = normalizePathForEventMatch(path);
    const actualPath = normalizePathForEventMatch(event.path);
    if (!expectedPath || actualPath !== expectedPath) return false;

    const pathSubsong = readPathSubsong(path);
    const hasExplicitSubsong = subsong !== undefined && subsong !== null && subsong !== '';
    const explicitSubsong = hasExplicitSubsong ? Number(subsong) : null;
    const validExplicitSubsong = Number.isSafeInteger(explicitSubsong) && explicitSubsong >= 0
        ? explicitSubsong
        : null;
    const requestedSubsong = pathSubsong ?? validExplicitSubsong ?? 0;
    const eventSubsong = Number.isInteger(Number(event.subsong))
        ? Number(event.subsong)
        : 0;

    return eventSubsong === requestedSubsong;
}

function normalizeTrackHandleForEventMatch(value) {
    const source = String(value || '').trim();
    if (!source) return '';

    const suffix = source.match(/(?:\|subsong:|#)(\d+)$/i);
    const subsong = suffix ? Number(suffix[1]) : 0;
    const basePath = suffix ? source.slice(0, suffix.index) : source;
    const normalizedPath = normalizePathForEventMatch(basePath);
    if (!normalizedPath) return '';

    return normalizedPath + (subsong > 0 ? '|subsong:' + subsong : '');
}

export function matchesMetadataChanged(event, path) {
    if (!event) return false;

    const expectedHandle = normalizeTrackHandleForEventMatch(path);
    if (!expectedHandle) return false;

    const handles = Array.isArray(event.handles) ? event.handles : [];
    const trackHandles = Array.isArray(event.tracks)
        ? event.tracks.map((track) => track?.handle).filter(Boolean)
        : [];

    return [...handles, ...trackHandles].some((handle) => (
        normalizeTrackHandleForEventMatch(handle) === expectedHandle
    ));
}

/**
 * Waits briefly for foobar2000 to invalidate the metadata cache for this exact
 * track identity. A timeout is non-fatal: the file write may have succeeded
 * even when a host build does not emit the event.
 */
export function createMetadataChangedWaiter(sdk, path, options = {}) {
    const timeoutMs = Number.isFinite(options.timeoutMs)
        ? Math.max(0, Number(options.timeoutMs))
        : 2_000;

    let unsubscribe = null;
    let timeoutId = null;
    let settled = false;
    let resolvePromise;

    const promise = new Promise((resolve) => {
        resolvePromise = resolve;
    });

    function dispose() {
        if (timeoutId !== null) {
            clearTimeout(timeoutId);
            timeoutId = null;
        }
        if (typeof unsubscribe === 'function') {
            try {
                unsubscribe();
            } catch {
                // An already-disposed SDK subscription is harmless.
            }
            unsubscribe = null;
        }
    }

    function settle(event) {
        if (settled) return;
        settled = true;
        dispose();
        resolvePromise(event || null);
    }

    if (typeof sdk?.on !== 'function') {
        settle(null);
        return { promise, dispose };
    }

    try {
        const subscription = sdk.on('metadb:changed', (event) => {
            if (matchesMetadataChanged(event, path)) settle(event);
        });
        unsubscribe = typeof subscription === 'function' ? subscription : null;
        if (settled && unsubscribe) {
            unsubscribe();
            unsubscribe = null;
        }
    } catch {
        settle(null);
    }

    if (!settled) {
        timeoutId = setTimeout(() => settle(null), timeoutMs);
    }

    return { promise, dispose };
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
        error.details = { path, subsong: readPathSubsong(path) ?? subsong ?? 0, timeoutMs };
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
    error.response = response || null;
    error.details = {
        code: response?.code,
        details: response?.details,
        response: response || null
    };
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
    timeoutMs = 30_000,
    metadbChangedTimeoutMs = 2_000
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
    const metadbWaiter = createMetadataChangedWaiter(sdk, path, {
        timeoutMs: metadbChangedTimeoutMs
    });
    let waiter;
    try {
        waiter = createMetadataWriteCompletionWaiter(sdk, path, subsong, { timeoutMs });
    } catch (failure) {
        metadbWaiter.dispose();
        throw failure;
    }
    let metadbChangedEvent = null;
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
            error.details = { path, subsong: completion.subsong, completion };
            throw error;
        }

        tagsApplied = true;
        // metadata:writeComplete confirms the disk write; metadb:changed confirms
        // the matching cached track has been invalidated before playlist readback.
        metadbChangedEvent = await metadbWaiter.promise;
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
            error.metadbChanged = Boolean(metadbChangedEvent);
            error.cause = failure;
            throw error;
        }

        return {
            tagsApplied: true,
            timestampsRestored: true,
            unchanged: false,
            metadbChanged: Boolean(metadbChangedEvent),
            timestamps
        };
    } catch (failure) {
        if (tagsApplied && failure.tagsApplied !== true) {
            failure.tagsApplied = true;
            failure.timestampsRestored = false;
            failure.metadbChanged = Boolean(metadbChangedEvent);
        }
        throw failure;
    } finally {
        waiter.dispose();
        metadbWaiter.dispose();
    }
}
