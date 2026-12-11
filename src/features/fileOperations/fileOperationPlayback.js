import { normalizeMediaPath } from './fileName.js';

function defaultWait(milliseconds) {
    return new Promise(resolve => setTimeout(resolve, milliseconds));
}

function toOperationError(response, fallback) {
    const error = new Error(
        response?.error?.message
        || response?.error
        || response?.message
        || fallback
    );
    const code = response?.code || response?.error?.code || response?.details?.code;
    if (code) error.code = code;
    const reason = response?.details?.reason || response?.reason;
    if (reason) error.reason = reason;
    return error;
}

function normalizePlaybackSubsong(value) {
    if (value === null || value === undefined || value === '') return null;
    const subsong = Number(value);
    return Number.isSafeInteger(subsong) && subsong >= 0 ? subsong : null;
}

/**
 * Prefer the subsong reported by getCurrentTrack, then the position clock,
 * and finally the verified playlist row. Missing values must not be coerced
 * to zero because that would misidentify CUE/subsong entries.
 */
export function resolvePlaybackSubsong(positionResponse = {}, playbackSnapshot = {}, playlistRow = null) {
    return normalizePlaybackSubsong(playbackSnapshot.currentTrackSubsong)
        ?? normalizePlaybackSubsong(positionResponse.subsong)
        ?? normalizePlaybackSubsong(playlistRow?.subsong)
        ?? 0;
}

/**
 * Combine the media identity reported by the playback clock and current-track
 * query. getPosition() may expose the time without repeating path/subsong;
 * retain the stronger current-track or verified playlist-row identity then.
 */
export function resolvePlaybackTrackIdentity(
    positionResponse = {},
    playbackSnapshot = {},
    playlistRow = null
) {
    const path = String(
        positionResponse.path
        || playbackSnapshot.currentTrackPath
        || playlistRow?.absolutePath
        || playlistRow?.path
        || playlistRow?.sourcePath
        || ''
    );

    return Object.freeze({
        path,
        subsong: resolvePlaybackSubsong(positionResponse, playbackSnapshot, playlistRow)
    });
}

export async function readFileOperationPlaybackSnapshot(sdk, fallback = {}) {
    if (typeof sdk?.player?.getState !== 'function'
        || typeof sdk?.player?.getCurrentTrack !== 'function') {
        throw new Error('foo-webview-sdk no permite consultar el estado y la pista actual del reproductor.');
    }

    const [stateResponse, trackResponse] = await Promise.all([
        sdk.player.getState(),
        sdk.player.getCurrentTrack()
    ]);

    if (!stateResponse || stateResponse.success === false || !stateResponse.state) {
        throw toOperationError(stateResponse, 'No se pudo consultar el estado real del reproductor.');
    }
    if (!trackResponse || trackResponse.success === false) {
        throw toOperationError(trackResponse, 'No se pudo identificar la pista actual del reproductor.');
    }

    const track = trackResponse.track || fallback.currentTrack || null;
    const currentTrackPath = String(
        track?.absolutePath
        || track?.path
        || fallback.currentTrackPath
        || fallback.currentTrack?.absolutePath
        || fallback.currentTrack?.path
        || ''
    );
    const rawSubsong = track?.subsong
        ?? fallback.currentTrack?.subsong
        ?? fallback.currentTrackSubsong;
    const currentTrackSubsong = rawSubsong !== null && rawSubsong !== undefined
        && rawSubsong !== '' && Number.isSafeInteger(Number(rawSubsong))
        && Number(rawSubsong) >= 0
        ? Number(rawSubsong)
        : null;

    return Object.freeze({
        state: stateResponse.state,
        currentTrackPath,
        currentTrackHandle: String(track?.handle || fallback.currentTrack?.handle || ''),
        currentTrackSubsong
    });
}

export function findPlaybackPlaylistRow(
    items,
    path,
    subsong = 0,
    preferredIndex = -1,
    preferredHandle = ''
) {
    const expectedPath = normalizeMediaPath(path);
    if (!expectedPath) return null;

    const expectedSubsong = normalizePlaybackSubsong(subsong);
    const matches = (Array.isArray(items) ? items : []).filter((item) => {
        const itemSubsong = normalizePlaybackSubsong(item?.subsong) ?? 0;
        return normalizeMediaPath(item?.absolutePath || item?.path || '') === expectedPath
            && (expectedSubsong === null || itemSubsong === expectedSubsong);
    });

    const preferred = matches.find((item) => Number(item.index) === Number(preferredIndex));
    if (preferred) return preferred;

    const handle = String(preferredHandle || '');
    if (handle) {
        const handleMatches = matches.filter((item) => String(item?.handle || '') === handle);
        if (handleMatches.length === 1) return handleMatches[0];
    }

    return matches.length === 1 ? matches[0] : null;
}

export async function stopPlaybackAndWaitForRelease(sdk, options = {}) {
    if (typeof sdk?.player?.stop !== 'function'
        || typeof sdk?.player?.getState !== 'function') {
        throw new Error('foo-webview-sdk no permite detener y verificar la liberación de la pista.');
    }

    const attempts = Number.isInteger(options.attempts) && options.attempts > 0
        ? options.attempts
        : 30;
    const intervalMs = Number.isFinite(options.intervalMs) ? Math.max(0, options.intervalMs) : 50;
    const releaseDelayMs = Number.isFinite(options.releaseDelayMs)
        ? Math.max(0, options.releaseDelayMs)
        : 120;
    const wait = typeof options.wait === 'function' ? options.wait : defaultWait;

    const stopResponse = await sdk.player.stop();
    if (!stopResponse || stopResponse.success === false) {
        throw toOperationError(stopResponse, 'foobar2000 no pudo detener temporalmente la reproducción.');
    }

    for (let attempt = 0; attempt < attempts; attempt += 1) {
        const stateResponse = await sdk.player.getState();
        if (!stateResponse || stateResponse.success === false || !stateResponse.state) {
            throw toOperationError(stateResponse, 'No se pudo verificar que foobar2000 detuviera la reproducción.');
        }
        if (stateResponse.state === 'stopped') {
            // The transport state can change before the media handle is released.
            await wait(releaseDelayMs);
            return;
        }
        await wait(intervalMs);
    }

    throw new Error('foobar2000 no confirmó que la pista se detuviera; no se modificó el archivo.');
}

export async function waitForSeekablePlaybackTrack(sdk, targetPath, subsong = 0, options = {}) {
    if (typeof sdk?.player?.getState !== 'function'
        || typeof sdk?.player?.getPosition !== 'function') {
        throw new Error('foo-webview-sdk no permite verificar que la pista renombrada esté lista para seek.');
    }

    const expectedPath = normalizeMediaPath(targetPath);
    if (!expectedPath) throw new TypeError('La ruta de destino para restaurar seek está vacía.');

    const expectedSubsong = Number.isInteger(Number(subsong)) ? Number(subsong) : 0;
    const attempts = Number.isInteger(options.attempts) && options.attempts > 0
        ? options.attempts
        : 80;
    const intervalMs = Number.isFinite(options.intervalMs) ? Math.max(0, options.intervalMs) : 100;
    const wait = typeof options.wait === 'function' ? options.wait : defaultWait;
    let lastState = null;
    let lastPosition = null;

    for (let attempt = 0; attempt < attempts; attempt += 1) {
        const [stateResponse, positionResponse] = await Promise.all([
            sdk.player.getState(),
            sdk.player.getPosition()
        ]);

        if (!stateResponse || stateResponse.success === false) {
            throw toOperationError(stateResponse, 'No se pudo consultar si la pista renombrada admite seek.');
        }
        if (!positionResponse || positionResponse.success === false) {
            throw toOperationError(positionResponse, 'No se pudo consultar la pista activa después del renombrado.');
        }

        lastState = stateResponse;
        lastPosition = positionResponse;
        const actualPath = normalizeMediaPath(positionResponse.path);
        const actualSubsong = Number.isInteger(Number(positionResponse.subsong))
            ? Number(positionResponse.subsong)
            : 0;

        if (stateResponse.state !== 'stopped'
            && stateResponse.canSeek === true
            && actualPath === expectedPath
            && actualSubsong === expectedSubsong) {
            return Object.freeze({
                state: stateResponse.state,
                path: positionResponse.path,
                subsong: actualSubsong,
                position: Number(positionResponse.position) || 0
            });
        }

        if (attempt < attempts - 1) await wait(intervalMs);
    }

    const error = new Error(
        'foobar2000 no terminó de cargar la pista renombrada o todavía no permite seek. '
        + 'Estado: ' + String(lastState?.state || 'desconocido')
        + '; pista activa: ' + String(lastPosition?.path || 'ninguna')
        + '; destino esperado: ' + String(targetPath) + '.'
    );
    error.code = lastState?.canSeek === false ? 'TRACK_NOT_SEEKABLE' : 'PLAYBACK_TRACK_NOT_READY';
    throw error;
}

export function buildPlaybackPath(path, subsong = 0) {
    const value = String(path || '');
    const index = Number(subsong);
    return index > 0 ? value + '|subsong:' + Math.trunc(index) : value;
}

export function formatFileOperationError(error, fallback = 'La operación no se pudo completar.') {
    const message = String(
        error?.message
        || error?.error?.message
        || error?.error
        || fallback
    ).trim() || fallback;
    const code = String(error?.code || error?.details?.code || error?.cause?.code || '').trim();
    const reason = String(error?.reason || error?.details?.reason || '').trim();
    const codeSuffix = code && !message.toLowerCase().includes(code.toLowerCase())
        ? ' · Código: ' + code
        : '';
    const reasonSuffix = reason && !message.toLowerCase().includes(reason.toLowerCase())
        ? ' · Motivo: ' + reason
        : '';
    return message + codeSuffix + reasonSuffix;
}
