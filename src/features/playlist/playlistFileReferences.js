import {
    normalizeMediaPath,
    stripSubsongSuffix
} from '../fileOperations/fileName.js';

export function normalizePlaylistSubsong(value) {
    if (value === null || value === undefined || value === '') return 0;
    const normalized = Number(value);
    return Number.isSafeInteger(normalized) && normalized >= 0 ? normalized : 0;
}

export function getPlaylistPhysicalPaths(row) {
    return Array.from(new Set(
        [row?.absolutePath, row?.path]
            .filter((value) => typeof value === 'string' && value.trim())
            .map((value) => normalizeMediaPath(stripSubsongSuffix(value)))
            .filter(Boolean)
    ));
}

export function getPlaylistPhysicalPath(row) {
    return getPlaylistPhysicalPaths(row)[0] || '';
}

export function playlistRowReferencesPhysicalPath(row, physicalPath) {
    const targetPath = normalizeMediaPath(stripSubsongSuffix(physicalPath || ''));
    return Boolean(targetPath && getPlaylistPhysicalPaths(row).includes(targetPath));
}

/**
 * Collect all playlist rows pointing to one physical file. Each logical
 * subsong remains a separate row and its original playlist index is retained.
 */
export function collectPlaylistPhysicalFileRows(tracks, sourcePath) {
    const targetPath = normalizeMediaPath(stripSubsongSuffix(sourcePath || ''));
    if (!targetPath || !Array.isArray(tracks)) return [];

    return tracks
        .filter((row) => playlistRowReferencesPhysicalPath(row, targetPath))
        .map((row) => ({
            index: Number(row.index),
            handle: String(row.handle || ''),
            subsong: normalizePlaylistSubsong(row.subsong),
            sourcePath: targetPath
        }))
        .filter((row) => Number.isInteger(row.index) && row.index >= 0)
        .sort((left, right) => left.index - right.index);
}

/**
 * Resolves the exact playlist row that is playing a physical path/subsong.
 * When the host index is unavailable, only a unique path+subsong match is safe.
 */
/**
 * Return the native row index only when foobar2000 confirms that playback
 * belongs to the active playlist. Do not infer an index from a shared path:
 * duplicate references to one file/subsong must remain distinguishable.
 */
export function resolveActivePlaylistPlaybackIndex(location, {
    activePlaylistGuid = '',
    playlists = []
} = {}) {
    if (location?.found !== true || !activePlaylistGuid) return -1;

    const playlistIndex = location.playlist ?? location.playlistIndex;
    const playlist = playlistIndex !== null && playlistIndex !== undefined && playlistIndex !== ''
        ? playlists.find((entry) => Number(entry.index) === Number(playlistIndex))
        : null;
    const playbackPlaylistGuid = location.playlistGuid || playlist?.guid || '';

    if (playbackPlaylistGuid !== activePlaylistGuid) return -1;

    if (location.index === null || location.index === undefined || location.index === '') {
        return -1;
    }
    const index = Number(location.index);
    return Number.isSafeInteger(index) && index >= 0 ? index : -1;
}

export function resolvePlaylistPhysicalFilePlaybackRow(rows, {
    path,
    subsong = 0,
    preferredIndex = -1
} = {}) {
    const expectedPath = normalizeMediaPath(stripSubsongSuffix(path || ''));
    if (!expectedPath) return null;
    const expectedSubsong = normalizePlaylistSubsong(subsong);
    const matches = (Array.isArray(rows) ? rows : []).filter((row) => (
        normalizeMediaPath(stripSubsongSuffix(
            row?.sourcePath || row?.absolutePath || row?.path || ''
        )) === expectedPath
        && normalizePlaylistSubsong(row?.subsong) === expectedSubsong
    ));
    const preferred = matches.find((row) => Number(row.index) === Number(preferredIndex));
    if (preferred) return preferred;
    return matches.length === 1 ? matches[0] : null;
}

export function shouldHandlePlaylistRenameShortcut(event) {
    if (
        event?.key !== 'F2'
        || event.defaultPrevented
        || event.repeat
        || event.altKey
        || event.ctrlKey
        || event.metaKey
        || event.shiftKey
    ) return false;

    const editableTarget = event.target?.closest?.(
        'input, textarea, select, [contenteditable="true"], [role="textbox"], [role="dialog"], dialog[open]'
    );
    return !editableTarget;
}
