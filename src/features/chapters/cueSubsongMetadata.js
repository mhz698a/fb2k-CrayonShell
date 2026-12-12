import {
    TRACK_TAG_FIELDS,
    buildTrackTagWritePayload,
    normalizeTrackTagMetadata,
    writeTrackMetadataWithPreservedDates
} from '../../services/trackMetadataEditor.js';

const LOCAL_MEDIA_PATH = /^(?:[a-z]:[\\/]|\\\\)/i;

/**
 * A CUE track number is also the 1-based subsong index used by the
 * foo-webview-sdk metadata namespace.
 */
export function createCueSubsongMetadataTarget({
    mediaPath,
    trackNumber,
    playlistIndex,
    playlistItemIndex
}) {
    const path = String(mediaPath || '').trim();
    const subsong = Number(trackNumber);

    if (!LOCAL_MEDIA_PATH.test(path) || /\|subsong:\d+$/i.test(path)) {
        const error = new Error('La pista CUE no tiene una ruta física local inequívoca.');
        error.code = 'CUE_SUBSONG_PATH_INVALID';
        throw error;
    }
    if (/\.cue$/i.test(path)) {
        const error = new Error('Selecciona el archivo multimedia referenciado por el CUE, no el propio archivo .cue.');
        error.code = 'CUE_SUBSONG_MEDIA_PATH_REQUIRED';
        throw error;
    }
    if (!Number.isSafeInteger(subsong) || subsong < 1 || subsong > 999) {
        const error = new Error('El número TRACK no se puede convertir en un índice de subsong válido.');
        error.code = 'CUE_SUBSONG_INDEX_INVALID';
        throw error;
    }
    if (!Number.isSafeInteger(playlistIndex) || playlistIndex < 0
        || !Number.isSafeInteger(playlistItemIndex) || playlistItemIndex < 0) {
        const error = new Error('Se necesita una fila válida de playlist para preservar las fechas del archivo.');
        error.code = 'TIMESTAMP_COORDINATES_UNAVAILABLE';
        throw error;
    }

    return Object.freeze({
        mediaPath: path,
        path: path + '|subsong:' + String(subsong),
        subsong,
        playlistIndex,
        playlistItemIndex
    });
}

export async function readCueSubsongMetadata(sdk, target) {
    if (typeof sdk?.metadata?.read !== 'function') {
        const error = new Error('El SDK no ofrece metadata.read para consultar las etiquetas resueltas del subsong CUE.');
        error.code = 'CUE_SUBSONG_READ_UNAVAILABLE';
        throw error;
    }
    // External CUE track tags are supplied by foobar2000's resolved subsong
    // metadata. readRaw bypasses that cache and attempts to read the media
    // file as though it contained an embedded CUESHEET, which is not true for
    // an external .cue sidecar.
    const response = await sdk.metadata.read(target.path);
    if (!response || response.success !== true) {
        const error = new Error(
            response?.error || 'foobar2000 no pudo resolver las etiquetas del subsong CUE seleccionado.'
        );
        error.code = response?.code || 'CUE_SUBSONG_READ_FAILED';
        throw error;
    }
    return normalizeTrackTagMetadata(response.tags);
}

export function buildCueSubsongTagUpdates(draft, original) {
    const updates = buildTrackTagWritePayload(draft, original);
    const allowedFields = new Set(TRACK_TAG_FIELDS.map(([, key]) => key));
    const unexpected = Object.keys(updates).filter((key) => !allowedFields.has(key));
    if (unexpected.length > 0) {
        const error = new Error('El editor intentó modificar campos fuera de la lista de etiquetas compatible.');
        error.code = 'CUE_SUBSONG_FIELD_UNSUPPORTED';
        throw error;
    }
    return updates;
}

/**
 * Metadata writes change the physical media file behind a CUE subsong. The
 * date snapshot therefore uses the selected playlist row for that same file,
 * and the operation resolves only after the Bridge has restored and verified
 * CreationTime, LastAccessTime and LastWriteTime.
 */
export async function writeCueSubsongMetadata({
    sdk,
    target,
    tags,
    readTimestamps,
    restoreTimestamps,
    timeoutMs = 60_000
}) {
    if (!tags || typeof tags !== 'object' || Array.isArray(tags)
        || Object.keys(tags).length === 0) {
        const error = new Error('No hay cambios de etiquetas para aplicar.');
        error.code = 'CUE_SUBSONG_NO_CHANGES';
        throw error;
    }

    const allowedFields = new Set(TRACK_TAG_FIELDS.map(([, key]) => key));
    const unsupported = Object.keys(tags).filter((key) => !allowedFields.has(key));
    if (unsupported.length > 0) {
        const error = new Error('Solo se pueden modificar las etiquetas estándar admitidas por CrayonShell.');
        error.code = 'CUE_SUBSONG_FIELD_UNSUPPORTED';
        throw error;
    }

    return writeTrackMetadataWithPreservedDates({
        sdk,
        path: target.path,
        tags,
        playlistIndex: target.playlistIndex,
        itemIndex: target.playlistItemIndex,
        subsong: target.subsong,
        readTimestamps,
        restoreTimestamps,
        timeoutMs
    });
}
