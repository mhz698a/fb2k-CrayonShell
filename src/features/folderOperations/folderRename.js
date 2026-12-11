import {
    normalizeMediaPath,
    stripSubsongSuffix
} from '../fileOperations/fileName.js';

export function isPathWithinDirectory(candidatePath, directoryPath) {
    const candidate = normalizeMediaPath(stripSubsongSuffix(candidatePath || ''));
    const directory = normalizeMediaPath(stripSubsongSuffix(directoryPath || ''));
    return Boolean(
        candidate
        && directory
        && (candidate === directory || candidate.startsWith(directory + '\\'))
    );
}

function getFirstPathInsideDirectory(row, directoryPath) {
    const candidates = [row?.absolutePath, row?.path]
        .filter((value) => typeof value === 'string' && value.trim());
    return candidates.find((value) => isPathWithinDirectory(value, directoryPath)) || '';
}

function getRelativePath(path, directoryPath) {
    const normalizedPath = normalizeMediaPath(stripSubsongSuffix(path || ''));
    const normalizedDirectory = normalizeMediaPath(stripSubsongSuffix(directoryPath || ''));
    if (!isPathWithinDirectory(normalizedPath, normalizedDirectory)) return '';
    if (normalizedPath === normalizedDirectory) return '';
    return normalizedPath.slice(normalizedDirectory.length).replace(/^[\\]+/, '');
}

export function classifyFolderPlaylistRowPath(row, sourceDirectory, targetDirectory) {
    const paths = [row?.absolutePath, row?.path]
        .filter((value) => typeof value === 'string' && value.trim());
    if (paths.some((path) => isPathWithinDirectory(path, targetDirectory))) return 'target';
    if (paths.some((path) => isPathWithinDirectory(path, sourceDirectory))) return 'source';
    return 'other';
}

export function mapFolderDescendantPath(path, sourceDirectory, targetDirectory) {
    const relativePath = getRelativePath(path, sourceDirectory);
    if (!relativePath) return '';
    const target = String(targetDirectory || '').replace(/[\\/]+$/, '');
    if (!target) return '';
    return target + '\\' + relativePath;
}

/**
 * Captures logical playlist rows affected by a physical directory rename.
 * Rows sharing a container remain separate and retain their original indices.
 */
export function collectFolderPlaylistRows(tracks, sourceDirectory, targetDirectory) {
    if (!Array.isArray(tracks)) return [];
    return tracks
        .map((row) => {
            const sourcePath = getFirstPathInsideDirectory(row, sourceDirectory);
            if (!sourcePath) return null;
            const targetPath = mapFolderDescendantPath(sourcePath, sourceDirectory, targetDirectory);
            if (!targetPath) return null;
            const subsongValue = row?.subsong;
            const subsong = subsongValue === null || subsongValue === undefined || subsongValue === ''
                ? 0
                : Number(subsongValue);
            return {
                index: Number(row?.index),
                handle: String(row?.handle || ''),
                subsong: Number.isSafeInteger(subsong) && subsong >= 0 ? subsong : 0,
                sourcePath: stripSubsongSuffix(sourcePath),
                targetPath
            };
        })
        .filter((row) => row && Number.isInteger(row.index) && row.index >= 0)
        .sort((left, right) => left.index - right.index);
}

export function buildFolderRenameTarget(sourceDirectory, newName) {
    const source = String(sourceDirectory || '').replace(/[\\/]+$/, '');
    const name = String(newName || '');
    if (!source || !name || /[<>:"/\\|?*\u0000-\u001f]/.test(name) || name === '.' || name === '..') {
        throw new TypeError('El destino de la subcarpeta no es válido.');
    }
    const separatorIndex = Math.max(source.lastIndexOf('\\'), source.lastIndexOf('/'));
    if (separatorIndex < 0) throw new TypeError('La ruta de origen no contiene un directorio padre.');
    const separator = source.includes('\\') ? '\\' : '/';
    const parent = source.slice(0, separatorIndex);
    const targetDirectory = parent + separator + name;
    if (name.length > 255) {
        throw new RangeError('El nombre de la subcarpeta supera los 255 caracteres.');
    }
    if (targetDirectory.length > 259) {
        throw new RangeError('La ruta de destino supera los 259 caracteres admitidos por foobar2000.');
    }
    if (normalizeMediaPath(source) === normalizeMediaPath(targetDirectory)) {
        throw new TypeError('El nombre de la subcarpeta no ha cambiado.');
    }
    return Object.freeze({ sourceDirectory: source, targetDirectory, newName: name, parentDirectory: parent });
}
