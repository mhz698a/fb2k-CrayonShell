const NUMERIC_FOLDER_PREFIX = /^(\\d+\\.\\s*)(.*)$/;
const RESERVED_WINDOWS_DIRECTORY_NAMES = /^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\\..*)?$/i;

export function splitNumericFolderPrefix(value) {
    const name = String(value || '');
    const match = name.match(NUMERIC_FOLDER_PREFIX);
    return Object.freeze({
        prefix: match ? match[1] : '',
        body: match ? match[2] : name
    });
}

/**
 * Parses a NumHand Verbose folder name without ever replacing an unrecognized
 * identifier with the first item in the descriptor map.
 */
export function splitVerboseSubfolderName(folderName, descriptorMap) {
    const { prefix, body } = splitNumericFolderPrefix(folderName);
    const map = descriptorMap && typeof descriptorMap === 'object' && !Array.isArray(descriptorMap)
        ? descriptorMap
        : {};
    const rawKeys = Object.keys(map).sort((left, right) => right.length - left.length);

    for (const raw of rawKeys) {
        if (body === raw) {
            return Object.freeze({
                prefix,
                raw,
                display: String(map[raw]),
                suffix: '',
                recognized: true
            });
        }
        if (body.startsWith(raw + '.')) {
            return Object.freeze({
                prefix,
                raw,
                display: String(map[raw]),
                suffix: body.slice(raw.length + 1),
                recognized: true
            });
        }
    }

    return Object.freeze({
        prefix,
        raw: '',
        display: '',
        suffix: body,
        recognized: false
    });
}

export function buildVerboseSubfolderName({ prefix = '', raw = '', suffix = '' } = {}) {
    const identifier = String(raw || '').trim();
    const freeSuffix = String(suffix || '').trim();
    if (!identifier) throw new TypeError('Selecciona un identificador descriptivo para Verbose.');
    return String(prefix || '') + identifier + (freeSuffix ? '.' + freeSuffix : '');
}

export function buildTraditionalSubfolderName(currentFolderName, requestedBody) {
    const { prefix } = splitNumericFolderPrefix(currentFolderName);
    const body = String(requestedBody || '').trim();
    if (!body) throw new TypeError('Escribe el nuevo nombre de la subcarpeta.');
    return prefix + body;
}

export function validateSubfolderName(value) {
    const name = String(value || '');
    if (!name.trim()) throw new TypeError('El nombre de la subcarpeta no puede estar vacío.');
    if (name === '.' || name === '..') throw new TypeError('El nombre de la subcarpeta no es válido.');
    if (/[<>:"/\\\\|?*\\u0000-\\u001f]/.test(name)) {
        throw new TypeError('El nombre contiene caracteres no permitidos por Windows.');
    }
    if (/[. ]$/.test(name)) {
        throw new TypeError('El nombre no puede terminar en punto o espacio.');
    }
    const reservedCandidate = name.replace(/[. ]+$/, '');
    if (RESERVED_WINDOWS_DIRECTORY_NAMES.test(reservedCandidate)) {
        throw new TypeError('Ese nombre está reservado por Windows.');
    }
    if (name.length > 255) {
        throw new RangeError('El nombre supera el límite de 255 caracteres.');
    }
    return name;
}
