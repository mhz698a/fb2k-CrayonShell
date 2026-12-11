const RESERVED_WINDOWS_NAMES = /^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\..*)?$/i;

export function stripSubsongSuffix(value) {
    return String(value || '').replace(/\|subsong:\d+$/i, '');
}

export function toNativeWindowsPath(value) {
    let path = stripSubsongSuffix(value).trim();
    const isFileUrl = /^file:\/\//i.test(path);

    if (isFileUrl) {
        path = path.replace(/^file:\/\//i, '');

        // foobar2000 may expose a drive URL as file://E:_Internal\...
        // while playlist file paths use E:\_Internal\.... Treat the URL
        // form as an absolute drive path, not a drive-relative Windows path.
        path = path.replace(/^\/([a-z]:[\\/])/i, '$1');
        if (/^[a-z]:(?![\\/])/i.test(path)) {
            path = path.slice(0, 2) + '\\' + path.slice(2);
        } else if (!/^[a-z]:[\\/]/i.test(path) && !/^\\\\/.test(path)) {
            // file://server/share is the URI form of a UNC path.
            path = '\\\\' + path.replace(/^[\\/]+/, '');
        }
    }

    return path
        .replace(/\//g, '\\')
        .replace(/\\+/g, match => match.startsWith('\\\\') ? '\\\\' : '\\');
}

export function isLocalWindowsPath(value) {
    const path = toNativeWindowsPath(value);
    return /^[a-z]:[\\/]/i.test(path) || /^\\\\/.test(path);
}

export function normalizeMediaPath(value) {
    return toNativeWindowsPath(value).toLocaleLowerCase('en-US');
}

export function getNativeFileNameParts(path) {
    const nativePath = stripSubsongSuffix(path).trim();
    if (!(/^[a-z]:[\\/]/i.test(nativePath) || /^\\\\/.test(nativePath))) {
        throw new TypeError('La pista no tiene una ruta local de Windows válida.');
    }

    const fileName = nativePath.split(/[\\/]/).pop() || '';
    if (!fileName || fileName === '.' || fileName === '..') {
        throw new TypeError('No se pudo identificar el nombre del archivo.');
    }

    const extensionIndex = fileName.lastIndexOf('.');
    const hasExtension = extensionIndex > 0;
    const extension = hasExtension ? fileName.slice(extensionIndex) : '';
    const baseName = hasExtension ? fileName.slice(0, extensionIndex) : fileName;
    return { nativePath, fileName, baseName, extension };
}

export function buildRenameTarget(path, requestedBaseName) {
    const { nativePath, fileName, extension, baseName } = getNativeFileNameParts(path);
    const nextBaseName = String(requestedBaseName ?? '');

    if (!nextBaseName.trim()) {
        throw new TypeError('Escribe un nombre para el archivo.');
    }
    if (/[<>:"/\\|?*\u0000-\u001f]/.test(nextBaseName)) {
        throw new TypeError('El nombre contiene caracteres no permitidos por Windows.');
    }
    const reservedCandidate = nextBaseName.replace(/[. ]+$/, '');
    if (RESERVED_WINDOWS_NAMES.test(reservedCandidate)) {
        throw new TypeError('Ese nombre está reservado por Windows.');
    }
    if (/[.]$/.test(nextBaseName) || (!extension && / $/.test(nextBaseName))) {
        throw new TypeError('El nombre no puede terminar en punto o espacio.');
    }
    const newName = nextBaseName + extension;
    if (/[. ]$/.test(newName)) {
        throw new TypeError('El nombre no puede terminar en punto o espacio.');
    }
    if (newName.length > 255) {
        throw new RangeError('El nombre supera el límite de 255 caracteres.');
    }
    const parent = nativePath.slice(0, Math.max(nativePath.lastIndexOf('\\'), nativePath.lastIndexOf('/')) + 1);
    const targetPath = parent + newName;
    if (targetPath.length > 259) {
        throw new RangeError('La ruta resultante supera el límite de longitud admitido por foobar2000.');
    }

    if (newName.toLocaleLowerCase('en-US') === fileName.toLocaleLowerCase('en-US')) {
        throw new TypeError('El nombre no ha cambiado.');
    }

    return Object.freeze({
        sourcePath: nativePath,
        targetPath,
        currentName: fileName,
        currentBaseName: baseName,
        requestedBaseName: nextBaseName,
        extension,
        newName
    });
}
