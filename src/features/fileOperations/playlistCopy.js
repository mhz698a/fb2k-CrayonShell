import { stripSubsongSuffix } from './fileName.js';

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
