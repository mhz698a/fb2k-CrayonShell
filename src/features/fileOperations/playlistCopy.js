import { stripSubsongSuffix } from './fileName.js';
import { getFileNameWithoutEnumerationPrefix } from './enumeration.js';

export function getPlaylistItemCopyValue(item, kind) {
    const path = stripSubsongSuffix(item?.absolutePath || item?.path || '').trim();
    if (!path) return '';

    if (kind === 'path') return path;
    if (kind !== 'filename') {
        throw new TypeError('El tipo de copia de playlist no es válido.');
    }

    const fileName = path.split(/[\\/]/).pop() || '';
    const extensionIndex = fileName.lastIndexOf('.');
    return extensionIndex > 0 ? fileName.slice(0, extensionIndex) : fileName;
}

export function buildPlaylistCopyText(items, kind) {
    if (!Array.isArray(items)) return '';

    // Preserve the current playlist order and repeated rows exactly as displayed.
    return items
        .map((item) => getPlaylistItemCopyValue(item, kind))
        .filter(Boolean)
        .join('\n');
}


/** Returns selected rows in their current playlist order, retaining repeated tracks. */
export function getSelectedPlaylistItems(items, selectedIndices) {
    if (!Array.isArray(items) || !Array.isArray(selectedIndices)) return [];
    const selected = new Set(
        selectedIndices.map(Number).filter((index) => Number.isSafeInteger(index) && index >= 0)
    );
    return items.filter((item) => selected.has(Number(item?.index)));
}

/**
 * Copies basenames with a fresh textual sequence. This never renames files or
 * changes the actual folder enumeration.
 */
export function buildEnumeratedPlaylistCopyText(items) {
    if (!Array.isArray(items)) return '';
    const filenames = items.map((item) => {
        const path = stripSubsongSuffix(item?.absolutePath || item?.path || '').trim();
        if (!path) return '';

        let filename = getPlaylistItemCopyValue(item, 'filename');
        try {
            const unnumberedPath = getFileNameWithoutEnumerationPrefix(path);
            filename = getPlaylistItemCopyValue({ path: unnumberedPath }, 'filename');
        } catch {
            // Files without a recognized number keep their original basename.
        }
        return filename;
    }).filter(Boolean);

    if (filenames.length > 999) {
        throw new RangeError('La copia enumerada admite un máximo de 999 pistas.');
    }
    const width = filenames.length >= 100 ? 3 : filenames.length >= 10 ? 2 : 1;
    return filenames.map((filename, index) => (
        String(index + 1).padStart(width, '0') + '. ' + filename
    )).join('\n');
}
