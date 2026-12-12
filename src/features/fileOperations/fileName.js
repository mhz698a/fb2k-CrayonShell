const RESERVED_WINDOWS_NAMES = /^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\..*)?$/i;

export function stripSubsongSuffix(value) {
    return String(value || '').replace(/\|subsong:\d+$/i, '');
}

/**
 * Convert the local file URI shapes emitted by foobar2000/WebView2 into
 * native Windows paths. Other URI schemes remain unsupported.
 */
export function toNativeWindowsPath(value) {
    const input = stripSubsongSuffix(value).trim();
    if (!/^file:\/\//i.test(input)) return input;

    let remainder = input.replace(/^file:\/\//i, '');
    if (!remainder) return '';

    // file:///E:/folder and file:/E:/folder.
    if (/^\/[a-z]:(?:[\\/]|$)/i.test(remainder)) {
        remainder = remainder.slice(1);
    }

    // file://E:\folder, file://E:/folder and foobar's file://E:folder form.
    const driveMatch = remainder.match(/^([a-z]):(.*)$/i);
    if (driveMatch) {
        const tail = driveMatch[2].replace(/\//g, '\\');
        return driveMatch[1].toUpperCase() + ':'
            + (tail && !tail.startsWith('\\') ? '\\' : '')
            + tail;
    }

    // file://localhost/E:/folder is another local-drive representation.
    if (/^localhost[\\/]/i.test(remainder)) {
        const localRemainder = remainder.replace(/^localhost[\\/]+/i, '');
        const localDriveMatch = localRemainder.match(/^([a-z]):[\\/](.*)$/i);
        if (localDriveMatch) {
            return localDriveMatch[1].toUpperCase() + ':\\'
                + localDriveMatch[2].replace(/\//g, '\\');
        }
    }

    // A file URI with a host/share pair maps to a UNC path.
    const uncRemainder = remainder.replace(/[\\/]+/g, '\\').replace(/^\\+/, '');
    if (/^[^\\]+\\[^\\]+/.test(uncRemainder)) {
        return '\\\\' + uncRemainder;
    }

    return '';
}

export function normalizeMediaPath(value) {
    const path = toNativeWindowsPath(value);
    if (!path || /^[a-z][a-z0-9+.-]*:\/\//i.test(path)) return '';

    return path
        .replace(/\//g, '\\')
        .replace(/\\+/g, match => match.startsWith('\\\\') ? '\\\\' : '\\')
        .toLocaleLowerCase('en-US');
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
