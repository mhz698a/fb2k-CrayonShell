import { getNativeFileNameParts, normalizeMediaPath } from './fileName.js';
import { getFileNameWithoutEnumerationPrefix, hasExpectedEnumerationPrefix } from './enumeration.js';

function parentDirectory(path) {
    const value = String(path || '');
    const separator = Math.max(value.lastIndexOf('\\\\'), value.lastIndexOf('/'));
    return separator < 0 ? '' : value.slice(0, separator + 1);
}

function joinDirectory(directory, fileName) {
    const base = String(directory || '').replace(/[\\\\/]+$/, '');
    const separator = /\\\\/.test(directory) ? '\\\\' : '/';
    return base + separator + fileName;
}

function getTargetName(file, numberingDecision) {
    if (numberingDecision === 'remove' && hasExpectedEnumerationPrefix({ path: file.path })) {
        return getFileNameWithoutEnumerationPrefix(file.path);
    }
    return getNativeFileNameParts(file.path).fileName;
}

function validateDestinationName(fileName, path) {
    if (!fileName || fileName.length > 255) {
        return 'El nombre destino está vacío o supera 255 caracteres.';
    }
    if (/[<>:"/\\\\|?*\\u0000-\\u001f]/.test(fileName)) {
        return 'El nombre destino contiene caracteres no válidos en Windows.';
    }
    if (/[. ]$/.test(fileName)) {
        return 'El nombre destino termina en punto o espacio.';
    }
    const reservedName = fileName.replace(/[. ]+$/, '').split('.')[0];
    if (/^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/i.test(reservedName)) {
        return 'El nombre destino está reservado por Windows.';
    }
    if (path.length > 259) {
        return 'La ruta destino supera el límite de longitud admitido por foobar2000.';
    }
    return '';
}

/**
 * Produces candidate paths for both enumeration choices so all possible
 * destinations can be checked before the preview lets the user choose.
 */
export function getBulkCutPasteDestinationCandidates(files, targetDirectory) {
    if (!Array.isArray(files) || !targetDirectory) return [];
    const candidates = new Map();
    for (const file of files) {
        for (const decision of ['keep', 'remove']) {
            let name;
            try {
                name = getTargetName(file, decision);
            } catch {
                continue;
            }
            const path = joinDirectory(targetDirectory, name);
            candidates.set(normalizeMediaPath(path), path);
        }
    }
    return Array.from(candidates.values());
}

/**
 * Builds a read-only bulk move preview from freshly verified source/destination
 * facts. Invalid rows stay visible and are excluded from the executable subset.
 */
export function buildBulkCutPastePreview({
    files = [],
    targetDirectory = '',
    targetPath = '',
    targetVolumeIdentity = '',
    sourceStates = {},
    destinationStates = {}
} = {}, numberingDecision = 'keep') {
    const validDecision = numberingDecision === 'remove' ? 'remove' : 'keep';
    const hasNumberedFiles = files.some((file) => hasExpectedEnumerationPrefix({ path: file.path }));
    const rows = files.map((file) => {
        const sourceKey = file.normalizedPath || normalizeMediaPath(file.path);
        const sourceState = sourceStates[sourceKey] || null;
        let fileName = '';
        let destinationPath = '';
        const reasons = [];

        try {
            fileName = getTargetName(file, validDecision);
            destinationPath = joinDirectory(targetDirectory, fileName);
        } catch (failure) {
            reasons.push(failure?.message || 'No se pudo generar el nombre destino.');
        }

        const sourceParent = parentDirectory(file.path);
        if (!targetDirectory) reasons.push('No se pudo resolver la carpeta de destino.');
        if (!targetVolumeIdentity) reasons.push('No se pudo verificar el volumen de destino.');
        if (!sourceState) {
            reasons.push('No se volvió a verificar el archivo de origen.');
        } else {
            if (sourceState.error) reasons.push(sourceState.error);
            if (sourceState.exists !== true || sourceState.isFile !== true) {
                reasons.push('El archivo de origen ya no existe o no es un archivo regular.');
            }
            if (!sourceState.volumeIdentity) {
                reasons.push('No se pudo volver a verificar el volumen de origen.');
            } else if (targetVolumeIdentity
                && sourceState.volumeIdentity.toLowerCase() !== targetVolumeIdentity.toLowerCase()) {
                reasons.push('El origen y el destino pertenecen a volúmenes diferentes.');
            }
        }
        if (sourceParent && targetDirectory
            && normalizeMediaPath(sourceParent) === normalizeMediaPath(targetDirectory)) {
            reasons.push('El archivo ya está en la carpeta de destino.');
        }
        const nameError = destinationPath ? validateDestinationName(fileName, destinationPath) : '';
        if (nameError) reasons.push(nameError);

        const destinationKey = destinationPath ? normalizeMediaPath(destinationPath) : '';
        const destinationState = destinationStates[destinationKey];
        if (destinationPath) {
            if (!destinationState) {
                reasons.push('No se pudo comprobar si el destino ya existe.');
            } else if (destinationState.error) {
                reasons.push('No se pudo comprobar el destino: ' + destinationState.error);
            } else if (destinationState.exists === true) {
                reasons.push('Ya existe un archivo con ese nombre en la carpeta destino.');
            } else if (destinationState.exists !== false) {
                reasons.push('La respuesta de verificación del destino no es válida.');
            }
        }

        return {
            key: sourceKey,
            sourcePath: file.path,
            sourceName: file.fileName || getNativeFileNameParts(file.path).fileName,
            destinationName: fileName,
            destinationPath,
            status: reasons.length ? 'blocked' : 'ready',
            reasons
        };
    });

    const rowsByDestination = new Map();
    rows.forEach((row) => {
        if (!row.destinationPath) return;
        const key = normalizeMediaPath(row.destinationPath);
        const matches = rowsByDestination.get(key) || [];
        matches.push(row);
        rowsByDestination.set(key, matches);
    });
    rowsByDestination.forEach((matches) => {
        if (matches.length < 2) return;
        matches.forEach((row) => {
            row.status = 'blocked';
            row.reasons.push('Colisión: más de un archivo del lote produciría el mismo destino.');
        });
    });

    const readyRows = rows.filter((row) => row.status === 'ready');
    const blockedRows = rows.filter((row) => row.status !== 'ready');
    return Object.freeze({
        targetDirectory,
        targetPath,
        numberingDecision: validDecision,
        hasNumberedFiles,
        files: Object.freeze(rows.map((row) => Object.freeze({
            ...row,
            reasons: Object.freeze(row.reasons.slice())
        }))),
        readyRows: Object.freeze(readyRows),
        blockedRows: Object.freeze(blockedRows),
        readyCount: readyRows.length,
        blockedCount: blockedRows.length,
        canProceed: readyRows.length > 0
    });
}
