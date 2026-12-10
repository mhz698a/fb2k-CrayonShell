import { getNativeFileNameParts, normalizeMediaPath, stripSubsongSuffix } from './fileName.js';

const NUMBERED_PREFIX = /^(\d{1,3})\. (.+)$/;
const NUMBERED_LIKE_PREFIX = /^(?:\d+\s*[.)-]\s*|\[\d+\]\s*)/;

function getLocalPath(item) {
    const path = stripSubsongSuffix(item?.absolutePath || item?.path || '').trim();
    return /^[a-z]:[\\/]/i.test(path) || /^\\\\/.test(path) ? path : '';
}

function getParentPath(path) {
    const value = stripSubsongSuffix(path);
    const separator = Math.max(value.lastIndexOf('\\'), value.lastIndexOf('/'));
    return separator > 0 ? value.slice(0, separator) : '';
}

function getSubsong(item) {
    const value = Number(item?.subsong);
    return Number.isInteger(value) && value > 0 ? value : 0;
}

function classifyFileName(fileName) {
    const match = fileName.match(NUMBERED_PREFIX);
    if (match) {
        const number = Number(match[1]);
        const baseName = match[2].trim();
        if (number > 0 && baseName) {
            return {
                kind: 'numbered',
                number,
                width: match[1].length,
                baseName
            };
        }
        return { kind: 'malformed', reason: 'El prefijo numérico no contiene un número o nombre válido.' };
    }

    if (NUMBERED_LIKE_PREFIX.test(fileName)) {
        return {
            kind: 'malformed',
            reason: 'El prefijo parece una enumeración, pero no utiliza el formato esperado (número + punto + espacio).'
        };
    }

    return { kind: 'plain', baseName: fileName };
}

function collectFolderFiles(clickedItem, playlistItems) {
    const clickedPath = getLocalPath(clickedItem);
    if (!clickedPath) {
        return {
            folderPath: '',
            files: [],
            skipped: [{ path: '', reason: 'La pista seleccionada no tiene una ruta local de Windows.' }]
        };
    }

    const folderPath = getParentPath(clickedPath);
    const normalizedFolder = normalizeMediaPath(folderPath);
    const sourceItems = Array.isArray(playlistItems) ? playlistItems : [];
    const rowsByPath = new Map();
    const skipped = [];

    [...sourceItems, clickedItem].forEach((item) => {
        const path = getLocalPath(item);
        if (!path) return;
        if (normalizeMediaPath(getParentPath(path)) !== normalizedFolder) return;

        const normalizedPath = normalizeMediaPath(path);
        const rows = rowsByPath.get(normalizedPath) || [];
        rows.push({ item, path });
        rowsByPath.set(normalizedPath, rows);
    });

    const files = [];
    for (const rows of rowsByPath.values()) {
        const path = rows[0].path;
        let parts;
        try {
            parts = getNativeFileNameParts(path);
        } catch (error) {
            skipped.push({ path, reason: error.message || String(error) });
            continue;
        }

        const subsongs = new Set(rows.map(({ item }) => getSubsong(item)));
        if (parts.extension.toLowerCase() === '.cue'
            || Array.from(subsongs).some((value) => value > 0)) {
            skipped.push({
                path,
                reason: 'La pista utiliza CUE/subsong; se excluye hasta definir el tratamiento de sus referencias.'
            });
            continue;
        }

        files.push({
            path: parts.nativePath,
            normalizedPath: normalizeMediaPath(parts.nativePath),
            fileName: parts.fileName,
            baseName: parts.baseName,
            extension: parts.extension,
            item: rows[0].item,
            rows: rows.map(({ item }) => item)
        });
    }

    return { folderPath, files, skipped };
}

function getEnumerationState(files) {
    if (files.length === 0) return { status: 'empty', width: 0, hasGaps: false };

    const parsed = files.map((file) => ({
        ...file,
        prefix: classifyFileName(file.fileName)
    }));
    const numbered = parsed.filter((file) => file.prefix.kind === 'numbered');
    const malformed = parsed.filter((file) => file.prefix.kind === 'malformed');
    const plain = parsed.filter((file) => file.prefix.kind === 'plain');

    if (numbered.length === 0 && malformed.length === 0) {
        return { status: 'unnumbered', width: 0, hasGaps: false, parsed };
    }

    if (malformed.length > 0 || plain.length > 0 || numbered.length !== parsed.length) {
        return { status: 'mixed-or-malformed', width: 0, hasGaps: false, parsed };
    }

    const widths = new Set(numbered.map((file) => file.prefix.width));
    if (widths.size !== 1) {
        return { status: 'mixed-width', width: 0, hasGaps: false, parsed };
    }

    const numbers = numbered.map((file) => file.prefix.number);
    if (new Set(numbers).size !== numbers.length) {
        return { status: 'duplicate-numbers', width: numbered[0].prefix.width, hasGaps: false, parsed };
    }

    const sortedNumbers = numbers.slice().sort((left, right) => left - right);
    const hasGaps = sortedNumbers.some((number, index) => number !== index + 1);
    return {
        status: hasGaps ? 'numbered-with-gaps' : 'numbered',
        width: numbered[0].prefix.width,
        hasGaps,
        parsed
    };
}

export function analyzeFolderEnumeration(clickedItem, playlistItems, options = {}) {
    const { folderPath, files, skipped } = collectFolderFiles(clickedItem, playlistItems);
    const state = getEnumerationState(files);
    const orderModified = options.orderModified === true;
    const uniformNumbering = state.status === 'numbered' || state.status === 'numbered-with-gaps';
    const hasUnsupportedFiles = skipped.length > 0;
    const invalidTarget = !folderPath;
    const status = invalidTarget
        ? 'unsupported-target'
        : hasUnsupportedFiles
            ? 'contains-unsupported'
            : state.status;
    const blockedReason = invalidTarget
        ? 'La pista seleccionada no tiene una ruta local de Windows. La enumeración requiere archivos locales.'
        : hasUnsupportedFiles
            ? 'La carpeta contiene archivos CUE/subsong o rutas no compatibles. Se bloquea la enumeración para evitar renombrados incompletos.'
            : '';

    const reasons = {
        create: blockedReason || (state.status === 'unnumbered'
            ? ''
            : 'Crear solo está disponible cuando ningún archivo tiene una enumeración reconocible.'),
        apply: blockedReason || (!orderModified
            ? 'Primero modifica el orden de la playlist con Drag and Drop.'
            : !uniformNumbering
                ? 'Aplicar requiere que todos los archivos tengan una enumeración uniforme.'
                : ''),
        regenerate: blockedReason || (!uniformNumbering
            ? 'Regenerar requiere que todos los archivos tengan el mismo formato y ancho de enumeración.'
            : !state.hasGaps
                ? 'No se detectaron saltos en la secuencia.'
                : ''),
        remove: blockedReason || (uniformNumbering
            ? ''
            : 'Quitar requiere que todos los archivos tengan el mismo formato y ancho de enumeración.')
    };

    return Object.freeze({
        folderPath,
        status,
        width: state.width,
        hasGaps: state.hasGaps,
        orderModified,
        files: state.parsed || [],
        skipped,
        actions: Object.freeze({
            create: Object.freeze({ enabled: !hasUnsupportedFiles && state.status === 'unnumbered', reason: reasons.create }),
            apply: Object.freeze({ enabled: !hasUnsupportedFiles && orderModified && uniformNumbering, reason: reasons.apply }),
            regenerate: Object.freeze({ enabled: !hasUnsupportedFiles && uniformNumbering && state.hasGaps, reason: reasons.regenerate }),
            remove: Object.freeze({ enabled: !hasUnsupportedFiles && uniformNumbering, reason: reasons.remove })
        })
    });
}
