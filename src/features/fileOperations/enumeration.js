import { buildRenameTarget, getNativeFileNameParts, normalizeMediaPath, stripSubsongSuffix } from './fileName.js';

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
        const baseName = match[2];
        if (number > 0 && baseName.trim()) {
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
    const clickedRowIdentity = [
        Number.isInteger(Number(clickedItem?.index)) ? Number(clickedItem.index) : '',
        String(clickedItem?.handle || ''),
        normalizeMediaPath(clickedPath),
        getSubsong(clickedItem)
    ].join('|');
    const clickedAlreadyIncluded = sourceItems.some((item) => [
        Number.isInteger(Number(item?.index)) ? Number(item.index) : '',
        String(item?.handle || ''),
        normalizeMediaPath(getLocalPath(item)),
        getSubsong(item)
    ].join('|') === clickedRowIdentity);
    const rowsByPath = new Map();
    const skipped = [];

    (clickedAlreadyIncluded ? sourceItems : [...sourceItems, clickedItem]).forEach((item) => {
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
        prefix: classifyFileName(file.baseName)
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
    const orderMismatch = uniformNumbering && state.parsed.some((file, index) => file.prefix.number !== index + 1);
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
        create: blockedReason || (files.length > 999
            ? 'Crear enumeración admite un máximo de 999 archivos por carpeta en esta versión.'
            : state.status === 'unnumbered'
                ? ''
                : 'Crear solo está disponible cuando ningún archivo tiene una enumeración reconocible.'),
        apply: blockedReason || (!orderModified
            ? 'Primero modifica el orden de la playlist con Drag and Drop.'
            : !uniformNumbering
                ? 'Aplicar requiere que todos los archivos tengan una enumeración uniforme.'
                : !orderMismatch
                    ? 'El orden de esta carpeta ya coincide con su numeración.'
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
        orderMismatch,
        files: state.parsed || [],
        skipped,
        actions: Object.freeze({
            create: Object.freeze({ enabled: !hasUnsupportedFiles && files.length <= 999 && state.status === 'unnumbered', reason: reasons.create }),
            apply: Object.freeze({ enabled: !hasUnsupportedFiles && orderModified && uniformNumbering && orderMismatch, reason: reasons.apply }),
            regenerate: Object.freeze({ enabled: !hasUnsupportedFiles && uniformNumbering && state.hasGaps, reason: reasons.regenerate }),
            remove: Object.freeze({ enabled: !hasUnsupportedFiles && uniformNumbering, reason: reasons.remove })
        })
    });
}


const ENUMERATION_ACTION_LABELS = Object.freeze({
    create: 'Crear enumeración',
    apply: 'Aplicar enumeración',
    regenerate: 'Regenerar enumeración',
    remove: 'Quitar enumeración'
});

/**
 * Builds a read-only rename preview. This function never touches the filesystem.
 * The transaction engine must revalidate every source and destination immediately
 * before performing any rename.
 */
export function buildEnumerationPreview(analysis, action) {
    const availability = analysis?.actions?.[action];
    if (!availability) {
        throw new TypeError('La operación de enumeración solicitada no es válida.');
    }
    if (!availability.enabled) {
        throw new Error(availability.reason || 'La operación no está disponible para esta carpeta.');
    }

    const files = Array.isArray(analysis.files) ? analysis.files : [];
    if (files.length === 0) {
        throw new Error('No hay archivos elegibles para previsualizar.');
    }

    if (action === 'create' && files.length > 999) {
        throw new RangeError('Crear enumeración admite hasta 999 archivos por carpeta en esta versión.');
    }

    const width = action === 'create'
        ? Math.max(1, String(files.length).length)
        : Number(analysis.width) || 0;
    const entries = files.map((file, index) => {
        let nextBaseName = file.prefix?.baseName || file.baseName || '';

        if (action === 'create' || action === 'apply' || action === 'regenerate') {
            nextBaseName = String(index + 1).padStart(width, '0') + '. ' + nextBaseName;
        } else if (action === 'remove') {
            nextBaseName = file.prefix?.baseName || '';
        }

        const proposedName = nextBaseName + (file.extension || '');
        let targetPath = file.path;
        let newName = file.fileName;
        let validationError = '';

        if (proposedName.toLocaleLowerCase('en-US') !== String(file.fileName).toLocaleLowerCase('en-US')) {
            try {
                const target = buildRenameTarget(file.path, nextBaseName);
                targetPath = target.targetPath;
                newName = target.newName;
            } catch (error) {
                validationError = error?.message || String(error);
            }
        }

        return {
            path: file.path,
            normalizedPath: file.normalizedPath,
            rows: Array.isArray(file.rows) ? file.rows.map((row) => ({
                index: Number(row.index),
                subsong: Number.isInteger(Number(row.subsong)) ? Number(row.subsong) : 0,
                handle: String(row.handle || '')
            })).filter((row) => Number.isInteger(row.index) && row.index >= 0) : [],
            oldName: file.fileName,
            newName,
            targetPath,
            changed: newName !== file.fileName,
            validationError
        };
    });

    const destinationGroups = new Map();
    entries.filter((entry) => entry.changed && !entry.validationError).forEach((entry) => {
        const key = normalizeMediaPath(entry.targetPath);
        const group = destinationGroups.get(key) || [];
        group.push(entry);
        destinationGroups.set(key, group);
    });

    for (const group of destinationGroups.values()) {
        if (group.length < 2) continue;
        group.forEach((entry) => {
            entry.validationError = 'Dos archivos generarían el mismo nombre de destino.';
        });
    }

    const changes = entries.filter((entry) => entry.changed);
    const errors = entries
        .filter((entry) => entry.validationError)
        .map((entry) => ({ path: entry.path, name: entry.oldName, reason: entry.validationError }));

    return Object.freeze({
        action,
        actionLabel: ENUMERATION_ACTION_LABELS[action],
        folderPath: analysis.folderPath,
        width,
        entries,
        changes,
        errors,
        count: changes.length,
        unchangedCount: entries.length - changes.length,
        canExecute: changes.length > 0 && errors.length === 0,
        warnings: [
            'Los archivos solo se renombrarán después de confirmar esta vista previa.',
            'El motor volverá a comprobar los archivos de origen, los destinos y los nombres temporales.',
            'Se guardará un manifiesto de recuperación antes del primer renombrado.'
        ]
    });
}
