import {
    getNativeFileNameParts,
    stripSubsongSuffix
} from './fileName.js';
import {
    getFileNameWithoutEnumerationPrefix,
    hasExpectedEnumerationPrefix
} from './enumeration.js';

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

/**
 * Library Viewer Selection is a dynamic playlist: navigating to another
 * folder replaces its rows while retaining the same playlist GUID.
 */
export function isLibraryViewerSelectionSource(playlistName, libraryViewerName) {
    return Boolean(libraryViewerName)
        && String(playlistName || '') === String(libraryViewerName);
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


function getParentDirectory(path) {
    const value = stripSubsongSuffix(path);
    const index = Math.max(value.lastIndexOf('\\'), value.lastIndexOf('/'));
    return index < 0 ? '' : value.slice(0, index + 1);
}

/**
 * Builds a complete same-volume move plan without touching the filesystem.
 * A numbering decision, when needed, is applied to every numbered file in the batch.
 */
export function buildCutPasteBatchPlan(cutItems, {
    targetPath,
    targetDirectory: requestedTargetDirectory = '',
    targetVolumeIdentity,
    numberingDecision = ''
} = {}) {
    if (!Array.isArray(cutItems) || cutItems.length === 0) {
        throw new TypeError('Cut Selection está vacío.');
    }

    const nativeTargetPath = getNativeWindowsFilePath(targetPath);
    const nativeRequestedDirectory = getNativeWindowsFilePath(requestedTargetDirectory);
    const targetDirectory = nativeRequestedDirectory
        ? nativeRequestedDirectory.replace(/\//g, '\\').replace(/[\\]+$/, '') + '\\'
        : nativeTargetPath ? getParentDirectory(nativeTargetPath) : '';
    if (!targetDirectory) {
        throw new TypeError('No se pudo resolver la carpeta destino mediante una ruta nativa de Windows.');
    }
    if (targetDirectory.length > 259) {
        throw new RangeError('La ruta de la carpeta destino supera los 259 caracteres.');
    }
    if (!targetVolumeIdentity) {
        throw new Error('Windows no pudo verificar el GUID de volumen del destino.');
    }

    const requiresNumberingDecision = cutItems.some((source) => (
        hasExpectedEnumerationPrefix({ path: source?.path || '' })
    ));
    if (requiresNumberingDecision && numberingDecision !== 'keep' && numberingDecision !== 'remove') {
        return Object.freeze({
            requiresNumberingDecision: true,
            targetPath: nativeTargetPath || targetDirectory,
            targetDirectory,
            files: []
        });
    }

    const destinations = new Set();
    const sources = new Set();
    const files = [];

    for (const source of cutItems) {
        const nativeSourcePath = getNativeWindowsFilePath(source?.path || '');
        const sourceKey = normalizeNativeWindowsFilePath(nativeSourcePath);
        if (!sourceKey) {
            throw new TypeError('Uno de los orígenes ya no tiene una ruta nativa de Windows válida.');
        }
        if (sources.has(sourceKey)) {
            throw new Error('Cut Selection contiene el mismo archivo físico más de una vez.');
        }
        sources.add(sourceKey);

        if (!source.volumeIdentity || source.volumeIdentity !== targetVolumeIdentity) {
            throw new Error('El archivo ' + nativeSourcePath
                + ' no tiene el mismo GUID de volumen verificado que el destino.');
        }

        const sourceDirectory = getParentDirectory(nativeSourcePath);
        if (!sourceDirectory || normalizeNativeWindowsFilePath(sourceDirectory)
            === normalizeNativeWindowsFilePath(targetDirectory)) {
            throw new Error('El archivo ya está en la carpeta destino: ' + nativeSourcePath);
        }

        if (!Array.isArray(source.playlistRows) || source.playlistRows.length === 0) {
            throw new Error('No hay referencias de playlist verificadas para ' + nativeSourcePath + '.');
        }

        let fileName = getNativeFileNameParts(nativeSourcePath).fileName;
        const numbered = hasExpectedEnumerationPrefix({ path: nativeSourcePath });
        if (numbered && numberingDecision === 'remove') {
            fileName = getFileNameWithoutEnumerationPrefix(nativeSourcePath);
        }

        const destinationPath = targetDirectory + fileName;
        const destinationKey = normalizeNativeWindowsFilePath(destinationPath);
        if (!destinationKey) {
            throw new TypeError('No se pudo construir una ruta nativa de destino para ' + nativeSourcePath + '.');
        }
        if (destinations.has(destinationKey)) {
            throw new Error('Dos archivos del lote producirían el mismo destino: ' + destinationPath);
        }
        destinations.add(destinationKey);

        files.push(Object.freeze({
            source,
            sourcePath: nativeSourcePath,
            sourceKey,
            destinationPath,
            destinationKey,
            fileName,
            numbered,
            playlistRows: source.playlistRows.slice().sort((left, right) => left.index - right.index)
        }));
    }

    return Object.freeze({
        requiresNumberingDecision: false,
        targetPath: nativeTargetPath || targetDirectory,
        targetDirectory,
        numberingDecision: numberingDecision || 'keep',
        files: Object.freeze(files)
    });
}
