import { stripSubsongSuffix } from './fileName.js';

const DRIVE_PATH = /^[a-z]:[\\/]/i;
const UNC_PATH = /^\\\\[^\\/]+[\\/][^\\/]+/;

export function getNativeWindowsFilePath(value) {
    const path = stripSubsongSuffix(typeof value === 'string' ? value.trim() : '').trim();
    return DRIVE_PATH.test(path) || UNC_PATH.test(path) ? path : '';
}

/** Canonical comparison key for native Windows paths only. URI schemes are rejected. */
export function normalizeNativeWindowsFilePath(value) {
    const path = getNativeWindowsFilePath(value);
    if (!path) return '';

    const withWindowsSeparators = path.replace(/\//g, '\\');
    const isUnc = withWindowsSeparators.startsWith('\\\\');
    const remainder = isUnc
        ? withWindowsSeparators.slice(2).replace(/\\+/g, '\\')
        : withWindowsSeparators.replace(/\\+/g, '\\');

    return (isUnc ? '\\\\' : '') + remainder.toLocaleLowerCase('en-US');
}

export function buildCutSelectionSnapshot(rows, {
    playlistGuid,
    playlistIndex,
    playlistName = ''
} = {}) {
    if (!Array.isArray(rows) || rows.length === 0) {
        throw new TypeError('Selecciona al menos una pista para Cut Selection.');
    }
    if (typeof playlistGuid !== 'string' || !playlistGuid.trim()
        || !Number.isInteger(playlistIndex) || playlistIndex < 0) {
        throw new TypeError('No se pudo identificar la playlist de origen.');
    }

    const files = new Map();
    for (const row of rows) {
        const path = getNativeWindowsFilePath(row?.absolutePath)
            || getNativeWindowsFilePath(row?.path || '');
        const pathKey = normalizeNativeWindowsFilePath(path);
        if (!pathKey) {
            throw new TypeError('Cut Selection solo admite archivos con rutas nativas de Windows. No se modificó la selección.');
        }

        const itemIndex = Number(row?.index);
        if (!Number.isSafeInteger(itemIndex) || itemIndex < 0) {
            throw new TypeError('Una de las pistas seleccionadas no tiene un índice de playlist válido.');
        }

        let file = files.get(pathKey);
        if (!file) {
            file = {
                handle: String(row?.handle || ''),
                path,
                absolutePath: path,
                pathKey,
                title: String(row?.title || ''),
                subsong: Number.isInteger(row?.subsong) ? row.subsong : 0,
                playlistGuid,
                playlistIndex,
                playlistName,
                itemIndex,
                volumeIdentity: '',
                volumeError: '',
                rows: []
            };
            files.set(pathKey, file);
        }

        file.rows.push({
            handle: String(row?.handle || ''),
            itemIndex,
            subsong: Number.isInteger(row?.subsong) ? row.subsong : 0
        });
    }

    return Array.from(files.values());
}

export function isCutSelectionSource(cutItems, row) {
    const rowPath = normalizeNativeWindowsFilePath(row?.absolutePath)
        || normalizeNativeWindowsFilePath(row?.path || '');
    return Boolean(rowPath && Array.isArray(cutItems)
        && cutItems.some((entry) => entry?.pathKey === rowPath));
}

export function isSameCutSelection(left, right) {
    if (!Array.isArray(left) || !Array.isArray(right)
        || left.length === 0 || left.length !== right.length) {
        return false;
    }
    const leftKeys = left.map((entry) => (
        String(entry?.playlistGuid || '') + String.fromCharCode(31) + (entry?.pathKey || '')
    )).sort();
    const rightKeys = right.map((entry) => (
        String(entry?.playlistGuid || '') + String.fromCharCode(31) + (entry?.pathKey || '')
    )).sort();
    return leftKeys.every((key, index) => Boolean(key) && key === rightKeys[index]);
}
