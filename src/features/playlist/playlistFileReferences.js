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
            subsong: normalizePlaylistSubsong(row.subsong)
        }))
        .filter((row) => Number.isInteger(row.index) && row.index >= 0)
        .sort((left, right) => left.index - right.index);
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
