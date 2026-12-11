import { getTrackIdentity } from '../../utils/playlistReconciliation.js';
import { normalizeMediaPath } from '../fileOperations/fileName.js';
import { hasExpectedEnumerationPrefix } from '../fileOperations/enumeration.js';

/**
 * Identity used only for comparing playlist order over time.
 *
 * A file rename changes its path but does not change the track's playlist
 * identity when foobar2000 exposes a handle. Use the handle first so
 * enumeration operations cannot be mistaken for a manual drag-and-drop.
 * Paths remain the fallback for rows without a handle.
 */
export function getPlaylistOrderIdentity(item) {
    const trackIdentity = getTrackIdentity(item);
    const subsong = Number.isInteger(Number(item?.subsong)) ? Number(item.subsong) : 0;
    return JSON.stringify([trackIdentity, subsong]);
}

export function buildPlaylistOrderEntries(items, getFolderPath) {
    const rows = (Array.isArray(items) ? items : []).map((item) => ({
        item,
        folderPath: typeof getFolderPath === 'function' ? getFolderPath(item) : ''
    }));
    const enumeratedFolders = new Set(
        rows
            .filter(({ item, folderPath }) => folderPath && hasExpectedEnumerationPrefix(item))
            .map(({ folderPath }) => folderPath)
    );

    return rows.map(({ item, folderPath }) => ({
        identity: getPlaylistOrderIdentity(item),
        path: normalizeMediaPath(item?.absolutePath || item?.path || ''),
        folderPath,
        enumerated: enumeratedFolders.has(folderPath)
    }));
}

/**
 * Reports order changes only inside folders that were or still are numbered.
 * A rename can remove the last numeric prefix, so the baseline marker is kept
 * alongside each row rather than inferred only from the current filenames.
 */
export function findModifiedEnumeratedFolderPaths(
    baselineEntries,
    currentItems,
    getFolderPath
) {
    const baseline = Array.isArray(baselineEntries) ? baselineEntries : [];
    const current = (Array.isArray(currentItems) ? currentItems : []).map((item) => ({
        item,
        folderPath: typeof getFolderPath === 'function' ? getFolderPath(item) : '',
        identity: getPlaylistOrderIdentity(item),
        path: normalizeMediaPath(item?.absolutePath || item?.path || '')
    }));
    const folders = new Set([
        ...baseline.map((entry) => entry.folderPath).filter(Boolean),
        ...current.map((entry) => entry.folderPath).filter(Boolean)
    ]);
    const modified = new Set();

    for (const folderPath of folders) {
        const previousRows = baseline.filter((entry) => entry.folderPath === folderPath);
        const currentRows = current.filter((entry) => entry.folderPath === folderPath);
        const wasOrIsEnumerated = previousRows.some((entry) => entry.enumerated === true)
            || currentRows.some((entry) => hasExpectedEnumerationPrefix(entry.item));
        if (!wasOrIsEnumerated) continue;

        if (previousRows.length !== currentRows.length
            || previousRows.some((entry, index) => (
                entry.identity !== currentRows[index]?.identity
                || entry.path !== currentRows[index]?.path
            ))) {
            modified.add(folderPath);
        }
    }

    return modified;
}
