const CP1252_SPECIAL = new Map([
    [0x20ac, 0x80], [0x201a, 0x82], [0x0192, 0x83], [0x201e, 0x84],
    [0x2026, 0x85], [0x2020, 0x86], [0x2021, 0x87], [0x02c6, 0x88],
    [0x2030, 0x89], [0x0160, 0x8a], [0x2039, 0x8b], [0x0152, 0x8c],
    [0x017d, 0x8e], [0x2018, 0x91], [0x2019, 0x92], [0x201c, 0x93],
    [0x201d, 0x94], [0x2022, 0x95], [0x2013, 0x96], [0x2014, 0x97],
    [0x02dc, 0x98], [0x2122, 0x99], [0x0161, 0x9a], [0x203a, 0x9b],
    [0x0153, 0x9c], [0x017e, 0x9e], [0x0178, 0x9f]
]);
const CP1252_BYTES = new Map(Array.from(CP1252_SPECIAL, ([codePoint, byte]) => [byte, codePoint]));

const STRING_DIRECTIVES = new Set([
    'TITLE', 'PERFORMER', 'SONGWRITER', 'ISRC', 'CATALOG'
]);
const TIME_DIRECTIVES = new Set(['PREGAP', 'POSTGAP']);
const KNOWN_DIRECTIVES = new Set([
    'FILE', 'TRACK', 'TITLE', 'PERFORMER', 'SONGWRITER', 'ISRC',
    'CATALOG', 'FLAGS', 'REM', 'INDEX', 'PREGAP', 'POSTGAP'
]);

function cueError(message, code = 'CUE_DOCUMENT_INVALID') {
    const error = new Error(message);
    error.code = code;
    return error;
}

function asByteArray(value) {
    if (value instanceof Uint8Array) return value;
    if (value instanceof ArrayBuffer) return new Uint8Array(value);
    if (ArrayBuffer.isView(value)) {
        return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
    }
    throw new TypeError('El contenido CUE debe ser un ArrayBuffer o Uint8Array.');
}

function decodeWindows1252(bytes) {
    let result = '';
    for (const byte of bytes) {
        const codePoint = CP1252_BYTES.get(byte) ?? byte;
        result += String.fromCodePoint(codePoint);
    }
    return result;
}

function encodeWindows1252(text) {
    const output = new Uint8Array(text.length * 2);
    let offset = 0;
    for (const character of text) {
        const codePoint = character.codePointAt(0);
        let byte;
        if (codePoint <= 0x7f || (codePoint >= 0xa0 && codePoint <= 0xff)) {
            byte = codePoint;
        } else {
            byte = CP1252_SPECIAL.get(codePoint);
        }
        if (byte === undefined) {
            throw cueError(
                'El texto contiene un carácter que no se puede representar en Windows-1252. No se modificó el archivo.',
                'CUE_ENCODING_UNMAPPABLE'
            );
        }
        output[offset++] = byte;
    }
    return output.slice(0, offset);
}

function decodeUtf16(bytes, littleEndian) {
    if (bytes.length % 2 !== 0) {
        throw cueError('El CUE UTF-16 tiene una cantidad impar de bytes.', 'CUE_ENCODING_MALFORMED');
    }
    let text = '';
    const chunkSize = 8192;
    for (let start = 0; start < bytes.length; start += chunkSize * 2) {
        const end = Math.min(bytes.length, start + chunkSize * 2);
        const units = [];
        for (let index = start; index < end; index += 2) {
            units.push(littleEndian
                ? bytes[index] | (bytes[index + 1] << 8)
                : (bytes[index] << 8) | bytes[index + 1]);
        }
        text += String.fromCharCode(...units);
    }
    return text;
}

function encodeUtf16(text, littleEndian) {
    const output = new Uint8Array(text.length * 2);
    for (let index = 0; index < text.length; index += 1) {
        const unit = text.charCodeAt(index);
        if (littleEndian) {
            output[index * 2] = unit & 0xff;
            output[index * 2 + 1] = unit >>> 8;
        } else {
            output[index * 2] = unit >>> 8;
            output[index * 2 + 1] = unit & 0xff;
        }
    }
    return output;
}

function prependBom(bytes, bom) {
    const prefix = bom === 'EF BB BF' ? [0xef, 0xbb, 0xbf]
        : bom === 'FF FE' ? [0xff, 0xfe]
            : bom === 'FE FF' ? [0xfe, 0xff] : [];
    if (!prefix.length) return bytes;
    const result = new Uint8Array(prefix.length + bytes.length);
    result.set(prefix, 0);
    result.set(bytes, prefix.length);
    return result;
}

/**
 * Decode bytes without discarding the original encoding information.
 * BOM-less invalid UTF-8 is displayed as Windows-1252 but requires explicit
 * user confirmation before a later write.
 */
export function decodeCueDocumentBytes(value) {
    const bytes = asByteArray(value);
    if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
        return Object.freeze({
            text: decodeUtf16(bytes.subarray(2), true),
            encoding: 'UTF-16LE',
            bom: 'FF FE',
            requiresEncodingConfirmation: false
        });
    }
    if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
        return Object.freeze({
            text: decodeUtf16(bytes.subarray(2), false),
            encoding: 'UTF-16BE',
            bom: 'FE FF',
            requiresEncodingConfirmation: false
        });
    }
    if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
        try {
            return Object.freeze({
                text: new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(3)),
                encoding: 'UTF-8',
                bom: 'EF BB BF',
                requiresEncodingConfirmation: false
            });
        } catch (error) {
            throw cueError('El CUE contiene un BOM UTF-8, pero sus bytes no son UTF-8 válidos.', 'CUE_ENCODING_MALFORMED');
        }
    }
    try {
        return Object.freeze({
            text: new TextDecoder('utf-8', { fatal: true }).decode(bytes),
            encoding: 'UTF-8',
            bom: '',
            requiresEncodingConfirmation: false
        });
    } catch {
        return Object.freeze({
            text: decodeWindows1252(bytes),
            encoding: 'Windows-1252',
            bom: '',
            requiresEncodingConfirmation: true
        });
    }
}

export function encodeCueDocumentText(text, {
    encoding = 'UTF-8',
    bom = '',
    confirmWindows1252 = false
} = {}) {
    const value = String(text ?? '');
    let bytes;
    switch (String(encoding).toLocaleUpperCase('en-US')) {
        case 'UTF-8':
            bytes = new TextEncoder().encode(value);
            break;
        case 'UTF-16LE':
            bytes = encodeUtf16(value, true);
            break;
        case 'UTF-16BE':
            bytes = encodeUtf16(value, false);
            break;
        case 'WINDOWS-1252':
            if (!confirmWindows1252) {
                throw cueError(
                    'Confirma explícitamente Windows-1252 antes de guardar este CUE.',
                    'CUE_ENCODING_CONFIRMATION_REQUIRED'
                );
            }
            bytes = encodeWindows1252(value);
            break;
        default:
            throw cueError('La codificación CUE no es compatible con el editor.', 'CUE_ENCODING_UNSUPPORTED');
    }
    return prependBom(bytes, bom);
}

function splitCueLines(text) {
    const lines = [];
    const expression = /(.*?)(\r\n|\n|\r|$)/gs;
    let match;
    let offset = 0;
    while ((match = expression.exec(text)) && offset < text.length) {
        const lineText = match[1];
        const ending = match[2];
        lines.push({ text: lineText, ending });
        offset = expression.lastIndex;
        if (!ending) break;
    }
    if (text.length === 0) return [];
    return lines;
}

function getDominantLineEnding(lines) {
    const counts = new Map([['\r\n', 0], ['\n', 0], ['\r', 0]]);
    lines.forEach((line) => {
        if (counts.has(line.ending)) counts.set(line.ending, counts.get(line.ending) + 1);
    });
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1])[0][0] || '\r\n';
}

function parseQuotedToken(source) {
    const value = String(source || '').trimStart();
    if (!value.startsWith('"')) {
        const match = value.match(/^(\S+)(?:\s+([\s\S]*))?$/);
        return match ? {
            value: match[1],
            remainder: String(match[2] || '').trim(),
            quoted: false,
            valid: true
        } : { value: '', remainder: '', quoted: false, valid: false };
    }

    let result = '';
    for (let index = 1; index < value.length; index += 1) {
        if (value[index] !== '"') {
            result += value[index];
            continue;
        }
        if (value[index + 1] === '"') {
            result += '"';
            index += 1;
            continue;
        }
        return {
            value: result,
            remainder: value.slice(index + 1).trim(),
            quoted: true,
            valid: true
        };
    }
    return { value: '', remainder: '', quoted: true, valid: false };
}

function parseStringValue(source) {
    const parsed = parseQuotedToken(source);
    if (parsed.quoted) {
        return parsed.valid && parsed.remainder === ''
            ? { value: parsed.value, valid: true, quoted: true }
            : { value: parsed.value, valid: false, quoted: true };
    }
    return { value: String(source || '').trim(), valid: true, quoted: false };
}

function parseCueLine(line, lineIndex) {
    const match = line.match(/^(\s*)([A-Za-z]+)(?:([ \t]+)([\s\S]*?))?(\s*)$/);
    if (!match) {
        return {
            lineIndex,
            command: '',
            commandOriginal: '',
            args: '',
            recognized: false,
            malformed: false
        };
    }

    const commandOriginal = match[2];
    const command = commandOriginal.toLocaleUpperCase('en-US');
    const args = match[4] || '';
    const node = {
        lineIndex,
        indent: match[1],
        command,
        commandOriginal,
        spacing: match[3] || ' ',
        args,
        trailing: match[5] || '',
        recognized: KNOWN_DIRECTIVES.has(command),
        malformed: false,
        parsed: null
    };

    if (command === 'FILE') {
        const name = parseQuotedToken(args);
        const type = name.valid ? name.remainder.match(/^(\S+)$/) : null;
        if (!name.valid || !name.value || !type) {
            node.malformed = true;
        } else {
            node.parsed = { fileName: name.value, fileType: type[1] };
        }
    } else if (command === 'TRACK') {
        const parsed = args.match(/^(\d{1,3})\s+(\S+)$/);
        if (!parsed || Number(parsed[1]) < 1 || Number(parsed[1]) > 999) {
            node.malformed = true;
        } else {
            node.parsed = { trackNumber: parsed[1], trackType: parsed[2].toLocaleUpperCase('en-US') };
        }
    } else if (STRING_DIRECTIVES.has(command) || command === 'CATALOG') {
        const parsed = parseStringValue(args);
        if (!parsed.valid) node.malformed = true;
        else node.parsed = { value: parsed.value, quoted: parsed.quoted };
    } else if (command === 'INDEX') {
        const parsed = args.match(/^(\d{2})\s+(\d+:\d{2}:\d{2})$/);
        const frames = parsed ? parseCueTimeToFrames(parsed[2]) : null;
        if (!parsed || frames === null || Number(parsed[1]) > 99) {
            node.malformed = true;
        } else {
            node.parsed = { number: parsed[1], time: parsed[2], frames };
        }
    } else if (TIME_DIRECTIVES.has(command)) {
        const parsed = parseCueTimeToFrames(args.trim());
        if (parsed === null) node.malformed = true;
        else node.parsed = { time: args.trim(), frames: parsed };
    } else if (command === 'REM') {
        node.parsed = { value: args };
    } else {
        node.parsed = { value: args };
    }
    return node;
}

export function parseCueTimeToFrames(value) {
    const match = String(value || '').trim().match(/^(\d+):(\d{2}):(\d{2})$/);
    if (!match) return null;
    const minutes = Number(match[1]);
    const seconds = Number(match[2]);
    const frames = Number(match[3]);
    if (!Number.isSafeInteger(minutes) || seconds > 59 || frames > 74) return null;
    const total = (minutes * 60 + seconds) * 75 + frames;
    return Number.isSafeInteger(total) ? total : null;
}

export function formatCueFrames(value) {
    if (value === null || value === undefined || value === '') return '—';
    const frames = Number(value);
    if (!Number.isSafeInteger(frames) || frames < 0) return '—';
    const secondsTotal = Math.floor(frames / 75);
    const minutes = Math.floor(secondsTotal / 60);
    const seconds = secondsTotal % 60;
    return String(minutes).padStart(2, '0') + ':'
        + String(seconds).padStart(2, '0') + ':'
        + String(frames % 75).padStart(2, '0');
}

function createFieldMap() {
    return {
        title: null,
        performer: null,
        songwriter: null,
        isrc: null,
        catalog: null,
        flags: null,
        pregapFrames: null,
        postgapFrames: null,
        indexes: []
    };
}

export function parseCueDocument(text, metadata = {}) {
    const sourceText = String(text ?? '');
    const lines = splitCueLines(sourceText);
    const nodes = lines.map((line, index) => ({
        ...line,
        ...parseCueLine(line.text, index),
        scope: 'unknown',
        trackId: null,
        fileId: null
    }));
    const tracks = [];
    const fileReferences = [];
    const sheet = createFieldMap();
    let currentTrack = null;
    let currentFile = null;

    nodes.forEach((node) => {
        if (!node.command) return;
        if (node.command === 'FILE') {
            node.scope = 'file';
            if (!node.malformed) {
                currentFile = {
                    id: 'cue-file-' + fileReferences.length,
                    fileName: node.parsed.fileName,
                    fileType: node.parsed.fileType,
                    line: node.lineIndex + 1,
                    lineIndex: node.lineIndex
                };
                fileReferences.push(currentFile);
                node.fileId = currentFile.id;
            } else {
                currentFile = null;
            }
            currentTrack = null;
            return;
        }
        if (node.command === 'TRACK') {
            node.scope = 'track-header';
            currentTrack = {
                id: 'cue-track-' + node.lineIndex,
                trackNumber: node.parsed?.trackNumber || '',
                trackType: node.parsed?.trackType || '',
                fileId: currentFile?.id || null,
                fileReference: currentFile?.fileName || '',
                startLine: node.lineIndex,
                endLine: nodes.length - 1,
                headerLineIndex: node.lineIndex,
                directives: [],
                ...createFieldMap()
            };
            tracks.push(currentTrack);
            node.trackId = currentTrack.id;
            node.fileId = currentFile?.id || null;
            return;
        }

        if (currentTrack) {
            node.scope = 'track';
            node.trackId = currentTrack.id;
            node.fileId = currentFile?.id || null;
            currentTrack.directives.push(node);
            if (STRING_DIRECTIVES.has(node.command) && node.parsed) {
                const key = node.command.toLocaleLowerCase('en-US');
                if (currentTrack[key] === null) currentTrack[key] = node.parsed.value;
            } else if (node.command === 'INDEX' && node.parsed) {
                currentTrack.indexes.push({
                    number: node.parsed.number,
                    time: node.parsed.time,
                    frames: node.parsed.frames,
                    line: node.lineIndex + 1,
                    lineIndex: node.lineIndex
                });
            } else if (node.command === 'PREGAP' && node.parsed) {
                currentTrack.pregapFrames = node.parsed.frames;
            } else if (node.command === 'POSTGAP' && node.parsed) {
                currentTrack.postgapFrames = node.parsed.frames;
            } else if (node.command === 'FLAGS' && node.parsed) {
                currentTrack.flags = node.parsed.value;
            }
            return;
        }

        node.scope = 'sheet';
        if (node.command === 'TITLE' && node.parsed && sheet.title === null) {
            sheet.title = node.parsed.value;
        } else if (node.command === 'PERFORMER' && node.parsed && sheet.performer === null) {
            sheet.performer = node.parsed.value;
        } else if (node.command === 'CATALOG' && node.parsed && sheet.catalog === null) {
            sheet.catalog = node.parsed.value;
        }
    });

    tracks.forEach((track, index) => {
        track.endLine = index + 1 < tracks.length
            ? tracks[index + 1].startLine - 1
            : nodes.length - 1;
        track.indexes = Object.freeze(track.indexes);
        track.directives = Object.freeze(track.directives);
        Object.freeze(track);
    });

    const validation = validateCueDocument({ tracks, fileReferences, nodes });
    return Object.freeze({
        cuePath: String(metadata.cuePath || ''),
        encoding: String(metadata.encoding || 'UTF-8'),
        bom: String(metadata.bom || ''),
        requiresEncodingConfirmation: metadata.requiresEncodingConfirmation === true,
        text: sourceText,
        lines: Object.freeze(lines.map((line) => Object.freeze({ ...line }))),
        nodes: Object.freeze(nodes.map((node) => Object.freeze(node))),
        lineEnding: getDominantLineEnding(lines),
        hasFinalNewline: /(?:\r\n|\n|\r)$/.test(sourceText),
        sheet: Object.freeze(sheet),
        fileReferences: Object.freeze(fileReferences.map((entry) => Object.freeze({ ...entry }))),
        tracks: Object.freeze(tracks),
        validation
    });
}

export function validateCueDocument(document) {
    const errors = [];
    const warnings = [];
    const nodes = Array.isArray(document?.nodes) ? document.nodes : [];
    const tracks = Array.isArray(document?.tracks) ? document.tracks : [];
    const fileReferences = Array.isArray(document?.fileReferences) ? document.fileReferences : [];

    nodes.forEach((node) => {
        if (node.malformed && node.recognized) {
            errors.push({
                code: 'CUE_DIRECTIVE_MALFORMED',
                line: node.lineIndex + 1,
                message: 'Directiva ' + node.command + ' malformada.'
            });
        }
    });

    if (tracks.length > 0 && fileReferences.length === 0) {
        errors.push({
            code: 'CUE_FILE_REFERENCE_MISSING',
            line: tracks[0].startLine + 1,
            message: 'Hay pistas TRACK, pero ninguna directiva FILE que identifique el audio.'
        });
    }

    const trackNumbers = new Map();
    const previousIndexByFile = new Map();
    tracks.forEach((track) => {
        if (!track.fileId) {
            errors.push({
                code: 'CUE_TRACK_WITHOUT_FILE',
                line: track.startLine + 1,
                message: 'La pista ' + track.trackNumber + ' no pertenece a una directiva FILE válida.'
            });
        }

        if (track.trackNumber) {
            const list = trackNumbers.get(track.trackNumber) || [];
            list.push(track.startLine + 1);
            trackNumbers.set(track.trackNumber, list);
        }

        const indexNumbers = new Set();
        let index00 = null;
        let index01 = null;
        track.indexes.forEach((entry) => {
            if (indexNumbers.has(entry.number)) {
                errors.push({
                    code: 'CUE_INDEX_DUPLICATE',
                    line: entry.line,
                    message: 'La pista ' + track.trackNumber + ' repite INDEX ' + entry.number + '.'
                });
            }
            indexNumbers.add(entry.number);
            if (entry.number === '00') index00 = entry;
            if (entry.number === '01') index01 = entry;
        });

        if (index00 && index01 && index00.frames > index01.frames) {
            errors.push({
                code: 'CUE_INDEX_ORDER_INVALID',
                line: index00.line,
                message: 'INDEX 00 no puede quedar después de INDEX 01 dentro de la misma pista.'
            });
        }

        if (track.indexes.length > 0 && !index01) {
            warnings.push({
                code: 'CUE_INDEX_01_MISSING',
                line: track.startLine + 1,
                message: 'La pista ' + track.trackNumber + ' no declara INDEX 01.'
            });
        }

        if (index01 && track.fileId) {
            const previous = previousIndexByFile.get(track.fileId);
            if (previous && index01.frames < previous.frames) {
                errors.push({
                    code: 'CUE_TIMELINE_NOT_MONOTONIC',
                    line: index01.line,
                    message: 'INDEX 01 retrocede respecto a una pista anterior del mismo FILE.'
                });
            }
            previousIndexByFile.set(track.fileId, index01);
        }
    });

    trackNumbers.forEach((lineNumbers, trackNumber) => {
        if (lineNumbers.length > 1) {
            errors.push({
                code: 'CUE_TRACK_NUMBER_DUPLICATE',
                line: lineNumbers[1],
                message: 'El número TRACK ' + trackNumber + ' está duplicado.'
            });
        }
    });

    return Object.freeze({
        valid: errors.length === 0,
        errors: Object.freeze(errors.map((entry) => Object.freeze(entry))),
        warnings: Object.freeze(warnings.map((entry) => Object.freeze(entry)))
    });
}

function findFirstNode(nodes, scope, trackId, command) {
    return nodes.find((node) => node.scope === scope
        && (scope !== 'track' || node.trackId === trackId)
        && node.command === command
        && !node.malformed);
}

function formatCueStringValue(value, quoted) {
    const text = String(value);
    const useQuotes = quoted || /\s/.test(text) || text.includes('"');
    if (!useQuotes) return text;
    return '"' + text.replace(/"/g, '""') + '"';
}

function replaceDirectiveValue(line, value, quoted) {
    const match = line.match(/^(\s*)([A-Za-z]+)([ \t]+)([\s\S]*?)(\s*)$/);
    if (!match) throw cueError('No se pudo conservar el formato de la directiva CUE.', 'CUE_SERIALIZE_FAILED');
    return match[1] + match[2] + match[3] + formatCueStringValue(value, quoted) + match[5];
}

function replaceRawDirectiveValue(line, value) {
    const match = line.match(/^(\s*)([A-Za-z]+)([ \t]+)([\s\S]*?)(\s*)$/);
    if (!match) throw cueError('No se pudo conservar el formato de la directiva CUE.', 'CUE_SERIALIZE_FAILED');
    return match[1] + match[2] + match[3] + String(value).trim() + match[5];
}

function replaceIndexTime(line, frames) {
    const match = line.match(/^(\s*)(INDEX)([ \t]+)(\d{2})([ \t]+)(\d+:\d{2}:\d{2})(\s*)$/i);
    if (!match) throw cueError('No se pudo conservar el formato de INDEX.', 'CUE_SERIALIZE_FAILED');
    return match[1] + match[2] + match[3] + match[4] + match[5] + formatCueFrames(frames) + match[7];
}

function applyEditsToLines(document, edits) {
    const lines = document.lines.map((line) => ({ ...line }));
    const replacements = new Map();
    const removals = new Set();
    const insertions = new Map();
    const nodes = document.nodes;

    const addAfter = (lineIndex, text) => {
        const values = insertions.get(lineIndex) || [];
        values.push(text);
        insertions.set(lineIndex, values);
    };

    const addBeforeIndexes = (lineIndex, text) => {
        const values = insertions.get(lineIndex) || [];
        const firstIndex = values.findIndex((value) => /^\s*INDEX\s/i.test(value));
        if (firstIndex >= 0) values.splice(firstIndex, 0, text);
        else values.push(text);
        insertions.set(lineIndex, values);
    };

    const updateString = (scope, trackId, command, value) => {
        const node = findFirstNode(nodes, scope, trackId, command);
        if (value === undefined) return;
        if (value === null || String(value) === '') {
            if (node) removals.add(node.lineIndex);
            return;
        }
        if (node) {
            if (command === 'FLAGS') {
                replacements.set(node.lineIndex, replaceRawDirectiveValue(lines[node.lineIndex].text, value));
            } else {
                const rawValue = node.args.trim();
                const quoted = rawValue.startsWith('"');
                replacements.set(node.lineIndex, replaceDirectiveValue(lines[node.lineIndex].text, value, quoted));
            }
            return;
        }

        let anchor = 0;
        if (scope === 'track') {
            const track = document.tracks.find((entry) => entry.id === trackId);
            if (!track) throw cueError('La pista CUE ya no existe en el documento.', 'CUE_TRACK_NOT_FOUND');
            anchor = track.headerLineIndex;
        } else {
            const firstTrack = document.tracks[0];
            anchor = firstTrack ? firstTrack.startLine - 1 : lines.length - 1;
            if (anchor < 0) anchor = 0;
        }
        const serializedValue = command === 'FLAGS'
            ? String(value).trim()
            : '"' + String(value).replace(/"/g, '""') + '"';
        addAfter(anchor, command + ' ' + serializedValue);
    };

    Object.entries(edits?.sheet || {}).forEach(([key, value]) => {
        const command = ({ title: 'TITLE', performer: 'PERFORMER', catalog: 'CATALOG' })[key];
        if (command) updateString('sheet', null, command, value);
    });

    const trackEdits = edits?.tracks || {};
    const entries = Array.isArray(trackEdits)
        ? trackEdits.map((entry) => [entry.id, entry])
        : Object.entries(trackEdits);

    entries.forEach(([trackId, patch]) => {
        const track = document.tracks.find((entry) => entry.id === trackId);
        if (!track) throw cueError('La pista seleccionada ya no coincide con el CUE leído.', 'CUE_TRACK_NOT_FOUND');

        ['title', 'performer', 'songwriter', 'isrc', 'flags'].forEach((key) => {
            const command = key.toLocaleUpperCase('en-US');
            updateString('track', trackId, command, patch?.[key]);
        });

        if (patch?.trackNumber !== undefined || patch?.trackType !== undefined) {
            const node = nodes[track.headerLineIndex];
            const number = patch.trackNumber === undefined ? track.trackNumber : String(patch.trackNumber);
            const type = patch.trackType === undefined ? track.trackType : String(patch.trackType);
            if (!/^\d{1,3}$/.test(number) || Number(number) < 1 || Number(number) > 999
                || !/^[A-Za-z0-9_/-]+$/.test(type)) {
                throw cueError('El número o tipo TRACK no es válido.', 'CUE_TRACK_HEADER_INVALID');
            }
            const lineMatch = lines[node.lineIndex].text.match(/^(\s*)(TRACK)([ \t]+)(\d{1,3})([ \t]+)(\S+)(\s*)$/i);
            if (!lineMatch) throw cueError('No se pudo conservar el encabezado TRACK.', 'CUE_SERIALIZE_FAILED');
            replacements.set(node.lineIndex,
                lineMatch[1] + lineMatch[2] + lineMatch[3] + number + lineMatch[5] + type + lineMatch[7]);
        }

        if (patch?.indexes && typeof patch.indexes === 'object') {
            Object.entries(patch.indexes).forEach(([indexNumber, frames]) => {
                if (!/^\d{2}$/.test(indexNumber) || Number(indexNumber) > 99) {
                    throw cueError('El número de INDEX debe tener dos dígitos entre 00 y 99.', 'CUE_INDEX_NUMBER_INVALID');
                }
                if (frames !== null && (!Number.isSafeInteger(frames) || frames < 0)) {
                    throw cueError('El tiempo de INDEX debe ser un entero no negativo de frames.', 'CUE_INDEX_TIME_INVALID');
                }
                const existing = track.indexes.find((entry) => entry.number === indexNumber);
                if (frames === null) {
                    if (existing) removals.add(existing.lineIndex);
                } else if (existing) {
                    replacements.set(existing.lineIndex, replaceIndexTime(lines[existing.lineIndex].text, frames));
                } else {
                    const followingIndex = track.indexes
                        .filter((entry) => Number(entry.number) > Number(indexNumber))
                        .sort((left, right) => Number(left.number) - Number(right.number))[0];
                    const candidates = track.indexes.map((entry) => entry.lineIndex);
                    const anchor = followingIndex
                        ? followingIndex.lineIndex - 1
                        : candidates.length
                            ? Math.max(...candidates)
                            : track.headerLineIndex;
                    addAfter(Math.max(track.headerLineIndex, anchor),
                        '    INDEX ' + indexNumber + ' ' + formatCueFrames(frames));
                }
            });
        }

        ['pregapFrames', 'postgapFrames'].forEach((key) => {
            if (patch?.[key] === undefined) return;
            const command = key === 'pregapFrames' ? 'PREGAP' : 'POSTGAP';
            const existing = findFirstNode(nodes, 'track', trackId, command);
            const frames = patch[key];
            if (frames !== null && (!Number.isSafeInteger(frames) || frames < 0)) {
                throw cueError(command + ' debe ser un entero no negativo de frames.', 'CUE_GAP_INVALID');
            }
            if (frames === null) {
                if (existing) removals.add(existing.lineIndex);
            } else if (existing) {
                replacements.set(existing.lineIndex,
                    replaceDirectiveValue(lines[existing.lineIndex].text, formatCueFrames(frames), false));
            } else {
                const indexNodes = track.indexes.map((entry) => entry.lineIndex);
                const pendingIndexAnchors = Array.from(insertions.entries())
                    .filter(([, values]) => values.some((value) => /^\s*INDEX\s/i.test(value)))
                    .map(([lineIndex]) => lineIndex);
                const anchorCandidates = [
                    ...indexNodes.map((lineIndex) => key === 'pregapFrames' ? lineIndex - 1 : lineIndex),
                    ...pendingIndexAnchors
                ];
                const anchor = anchorCandidates.length
                    ? key === 'pregapFrames'
                        ? Math.min(...anchorCandidates)
                        : Math.max(...anchorCandidates)
                    : track.headerLineIndex;
                const targetLine = Math.max(track.headerLineIndex, anchor);
                const directive = command + ' ' + formatCueFrames(frames);
                if (key === 'pregapFrames') addBeforeIndexes(targetLine, directive);
                else addAfter(targetLine, directive);
            }
        });
    });

    const addedTracks = Array.isArray(edits?.addedTracks) ? edits.addedTracks : [];
    const usedTrackNumbers = new Set(
        document.tracks.map((track) => String(track.trackNumber).padStart(2, '0'))
    );
    addedTracks.forEach((track) => {
        const trackNumber = String(track?.trackNumber || '').trim().padStart(2, '0');
        const numericTrackNumber = Number(trackNumber);
        if (!/^\\d{2}$/.test(trackNumber) || numericTrackNumber < 1 || numericTrackNumber > 99) {
            throw cueError('El nuevo capítulo necesita un número TRACK entre 01 y 99.', 'CUE_TRACK_HEADER_INVALID');
        }
        if (usedTrackNumbers.has(trackNumber)) {
            throw cueError('El número TRACK ' + trackNumber + ' ya existe.', 'CUE_TRACK_NUMBER_DUPLICATE');
        }
        usedTrackNumbers.add(trackNumber);

        const fileReference = document.fileReferences.find((entry) => entry.id === track.fileId);
        if (!fileReference) {
            throw cueError('El nuevo capítulo debe pertenecer a una directiva FILE válida.', 'CUE_FILE_REFERENCE_MISSING');
        }
        const fileNode = nodes.find((node) => node.command === 'FILE' && node.fileId === fileReference.id);
        if (!fileNode) {
            throw cueError('No se encontró la directiva FILE del nuevo capítulo.', 'CUE_FILE_REFERENCE_MISSING');
        }

        const nextFileNode = nodes.find((node) =>
            node.command === 'FILE' && node.lineIndex > fileNode.lineIndex
        );
        const anchor = nextFileNode
            ? Math.max(fileNode.lineIndex, nextFileNode.lineIndex - 1)
            : Math.max(fileNode.lineIndex, lines.length - 1);

        const templateTrack = document.tracks.find((entry) => entry.fileId === fileReference.id)
            || document.tracks[0]
            || null;
        const trackIndent = templateTrack
            ? (lines[templateTrack.headerLineIndex].text.match(/^\\s*/) || ['  '])[0]
            : '  ';
        const templateDirective = templateTrack?.directives?.[0];
        const directiveIndent = templateDirective
            ? (lines[templateDirective.lineIndex].text.match(/^\\s*/) || [trackIndent + '  '])[0]
            : trackIndent + '  ';
        const trackType = String(track.trackType || 'AUDIO').trim();
        if (!/^[A-Za-z0-9_/-]+$/.test(trackType)) {
            throw cueError('El tipo del nuevo TRACK no es válido.', 'CUE_TRACK_HEADER_INVALID');
        }

        const block = [
            trackIndent + 'TRACK ' + trackNumber + ' ' + trackType
        ];
        [
            ['title', 'TITLE'],
            ['performer', 'PERFORMER'],
            ['songwriter', 'SONGWRITER'],
            ['isrc', 'ISRC']
        ].forEach(([key, command]) => {
            const value = String(track[key] || '');
            if (value !== '') {
                block.push(directiveIndent + command + ' '
                    + formatCueStringValue(value, true));
            }
        });

        const indexes = Array.isArray(track.indexes) ? track.indexes : [];
        const seenIndexes = new Set();
        indexes.forEach((entry) => {
            const number = String(entry.number || '');
            if (!/^\\d{2}$/.test(number) || Number(number) > 99
                || seenIndexes.has(number)
                || !Number.isSafeInteger(entry.frames) || entry.frames < 0) {
                throw cueError('Los índices del nuevo capítulo no son válidos.', 'CUE_INDEX_INVALID');
            }
            seenIndexes.add(number);
        });
        if (!seenIndexes.has('01')) {
            throw cueError('El nuevo capítulo necesita INDEX 01 para definir su inicio.', 'CUE_INDEX_01_MISSING');
        }
        indexes
            .slice()
            .sort((left, right) => Number(left.number) - Number(right.number))
            .forEach((entry) => {
                block.push(directiveIndent + 'INDEX ' + entry.number + ' ' + formatCueFrames(entry.frames));
            });
        block.forEach((line) => addAfter(anchor, line));
    });

    const output = [];
    lines.forEach((line, index) => {
        if (!removals.has(index)) {
            output.push({
                text: replacements.has(index) ? replacements.get(index) : line.text,
                ending: line.ending
            });
        }
        (insertions.get(index) || []).forEach((text) => {
            output.push({ text, ending: document.lineEnding });
        });
    });

    if (output.length > 0) {
        for (let index = 0; index < output.length - 1; index += 1) {
            if (!output[index].ending) output[index].ending = document.lineEnding;
        }
        output[output.length - 1].ending = document.hasFinalNewline
            ? (output[output.length - 1].ending || document.lineEnding)
            : '';
    }

    return output.map((line) => line.text + line.ending).join('');
}

export function applyCueDocumentEdits(document, edits) {
    if (!document || !Array.isArray(document.lines) || !Array.isArray(document.nodes)) {
        throw new TypeError('Se requiere un documento CUE parseado.');
    }
    if (document.requiresEncodingConfirmation && edits?.confirmWindows1252 !== true) {
        throw cueError(
            'Confirma Windows-1252 antes de modificar un CUE sin BOM que no sea UTF-8 válido.',
            'CUE_ENCODING_CONFIRMATION_REQUIRED'
        );
    }

    const text = applyEditsToLines(document, edits || {});
    const nextDocument = parseCueDocument(text, {
        cuePath: document.cuePath,
        encoding: document.encoding,
        bom: document.bom,
        requiresEncodingConfirmation: false
    });
    if (!nextDocument.validation.valid) {
        const first = nextDocument.validation.errors[0];
        throw cueError(
            'Los cambios dejan el CUE en un estado no válido: ' + first.message,
            first.code
        );
    }
    return Object.freeze({
        text,
        document: nextDocument,
        validation: nextDocument.validation
    });
}

export function serializeCueDocument(document) {
    if (!document || typeof document.text !== 'string') {
        throw new TypeError('Se requiere un documento CUE parseado.');
    }
    return document.text;
}
