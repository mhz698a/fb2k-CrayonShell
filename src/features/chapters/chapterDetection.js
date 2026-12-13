import {
    normalizeMediaPath,
    stripSubsongSuffix,
    toNativeWindowsPath
} from '../fileOperations/fileName.js';
import {
    readMp3Id3Chapters,
    readWindowsBridgeFlacCuesheet
} from '../../services/windowsFileMetadata.js';
import { decodeCueDocumentBytes, parseCueDocument } from './cueDocument.js';

export const CHAPTER_CONTAINER_EXTENSIONS = Object.freeze([
    '.mp4', '.m4v', '.m4a', '.m4b', '.mov', '.mkv', '.mka', '.webm'
]);
export const MAX_CUE_CANDIDATES = 128;

const CONTAINER_STAGE_BY_KIND = Object.freeze({
    mp4: '5.10',
    mov: '5.10',
    matroska: '5.9',
    webm: null
});

function createError(message, code = 'CHAPTER_INSPECTION_FAILED') {
    const error = new Error(message);
    error.code = code;
    return error;
}

function getPathParts(path) {
    const separator = Math.max(path.lastIndexOf('\\'), path.lastIndexOf('/'));
    const directory = separator >= 0 ? path.slice(0, separator + 1) : '';
    const fileName = separator >= 0 ? path.slice(separator + 1) : path;
    const extensionIndex = fileName.lastIndexOf('.');
    return {
        directory,
        fileName,
        baseName: extensionIndex > 0 ? fileName.slice(0, extensionIndex) : fileName,
        extension: extensionIndex > 0 ? fileName.slice(extensionIndex).toLocaleLowerCase('en-US') : ''
    };
}

function isLocalWindowsPath(path) {
    return /^[a-z]:[\\/]/i.test(path) || /^\\\\/.test(path);
}

function toFiniteNumber(value) {
    if (value === undefined || value === null || value === '') return null;
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
}

function toNonNegativeSafeInteger(value) {
    if (value === undefined || value === null || value === '') return null;
    const number = Number(value);
    return Number.isSafeInteger(number) && number >= 0 ? number : null;
}

function buildFilePath(directory, name) {
    const separator = directory.includes('/') && !directory.includes('\\') ? '/' : '\\';
    return directory.endsWith('\\') || directory.endsWith('/')
        ? directory + name
        : directory + separator + name;
}

function normalizeForComparison(path) {
    return normalizeMediaPath(path || '');
}

function resolveCueReferencePath(cuePath, reference) {
    const value = String(reference || '').trim().replace(/\//g, '\\');
    if (!value) return '';
    if (isLocalWindowsPath(value)) return toNativeWindowsPath(value);
    const cueDirectory = getPathParts(cuePath).directory;
    return buildFilePath(cueDirectory, value);
}

function matchCueFileReference(cuePath, reference, targetPath) {
    const resolved = resolveCueReferencePath(cuePath, reference);
    if (!resolved) return null;

    const normalizedResolved = normalizeForComparison(resolved);
    const normalizedTarget = normalizeForComparison(targetPath);
    if (normalizedResolved && normalizedResolved === normalizedTarget) return 'exact';

    const referenceHasDirectory = /[\\/]/.test(String(reference || ''));
    if (referenceHasDirectory) return null;

    const referenceName = String(reference || '').split(/[\\/]/).pop().toLocaleLowerCase('en-US');
    const targetName = getPathParts(targetPath).fileName.toLocaleLowerCase('en-US');
    return referenceName && referenceName === targetName ? 'basename' : null;
}

export function resolvePlaylistMediaIdentity(item) {
    const rawPath = String(item?.absolutePath || item?.path || '').trim();
    if (!rawPath) {
        throw createError('La fila seleccionada no contiene una ruta de archivo.', 'CHAPTER_PATH_MISSING');
    }

    const suffixMatch = rawPath.match(/\|subsong:(\d+)$/i);
    const itemSubsong = toNonNegativeSafeInteger(item?.subsong);
    const suffixSubsong = suffixMatch ? toNonNegativeSafeInteger(suffixMatch[1]) : null;
    const subsong = itemSubsong ?? suffixSubsong ?? 0;
    const path = toNativeWindowsPath(stripSubsongSuffix(rawPath));

    if (!isLocalWindowsPath(path)) {
        throw createError(
            'La inspección de capítulos requiere una ruta local de Windows o UNC.',
            'CHAPTER_PATH_UNSUPPORTED'
        );
    }

    const parts = getPathParts(path);
    if (!parts.fileName) {
        throw createError('No se pudo identificar el archivo físico de la fila.', 'CHAPTER_PATH_INVALID');
    }

    return Object.freeze({
        playlistIndex: toNonNegativeSafeInteger(item?.playlistIndex),
        playlistItemIndex: toNonNegativeSafeInteger(item?.index),
        handle: String(item?.handle || ''),
        rawPath,
        path,
        normalizedPath: normalizeForComparison(path),
        subsong,
        ...parts
    });
}

export function decodeCueFileContent(base64Content) {
    if (typeof base64Content !== 'string') {
        throw createError('file.read no devolvió contenido Base64 para el CUE.', 'CUE_READ_INVALID');
    }
    if (typeof globalThis.atob !== 'function' || typeof TextDecoder !== 'function') {
        throw createError('Este entorno no permite decodificar el contenido binario del CUE.', 'CUE_DECODER_UNAVAILABLE');
    }

    let binary;
    try {
        binary = globalThis.atob(base64Content.replace(/\s/g, ''));
    } catch {
        throw createError('El contenido binario del CUE no es Base64 válido.', 'CUE_BASE64_INVALID');
    }

    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) {
        bytes[index] = binary.charCodeAt(index);
    }

    if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
        return Object.freeze({
            text: new TextDecoder('utf-16le', { fatal: false }).decode(bytes.subarray(2)),
            encoding: 'UTF-16LE',
            bom: 'FF FE'
        });
    }

    if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
        const bigEndian = bytes.subarray(2);
        const littleEndian = new Uint8Array(bigEndian.length);
        for (let index = 0; index + 1 < bigEndian.length; index += 2) {
            littleEndian[index] = bigEndian[index + 1];
            littleEndian[index + 1] = bigEndian[index];
        }
        return Object.freeze({
            text: new TextDecoder('utf-16le', { fatal: false }).decode(littleEndian),
            encoding: 'UTF-16BE',
            bom: 'FE FF'
        });
    }

    if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
        return Object.freeze({
            text: new TextDecoder('utf-8', { fatal: false }).decode(bytes.subarray(3)),
            encoding: 'UTF-8',
            bom: 'EF BB BF'
        });
    }

    try {
        return Object.freeze({
            text: new TextDecoder('utf-8', { fatal: true }).decode(bytes),
            encoding: 'UTF-8',
            bom: ''
        });
    } catch {
        return Object.freeze({
            text: new TextDecoder('windows-1252', { fatal: false }).decode(bytes),
            encoding: 'Windows-1252',
            bom: ''
        });
    }
}

export function parseCueFileReferences(text) {
    const references = [];
    const lines = String(text || '').replace(/^\uFEFF/, '').split(/\r\n|\n|\r/);

    lines.forEach((line, index) => {
        const match = line.match(/^\s*FILE\s+(?:"((?:[^"]|"")*)"|(\S+))\s+(\S+)\s*$/i);
        if (!match) return;
        const fileName = String(match[1] ?? match[2] ?? '').replace(/""/g, '"').trim();
        if (!fileName) return;
        references.push(Object.freeze({
            fileName,
            fileType: match[3],
            line: index + 1,
            raw: line
        }));
    });

    return references;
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
    const totalSeconds = Math.floor(frames / 75);
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    const framePart = frames % 75;
    return String(minutes).padStart(2, '0')
        + ':' + String(seconds).padStart(2, '0')
        + ':' + String(framePart).padStart(2, '0');
}

/**
 * Read-only preview parser for Stage 5.6. Stage 5.7 will replace this with
 * the lossless parser/serializer while keeping the same chapter model.
 */
export function parseCueChapterPreview(text, cuePath = '') {
    const lines = String(text || '').replace(/^\uFEFF/, '').split(/\r\n|\n|\r/);
    const chapters = [];
    const fileReferences = [];
    let currentFile = '';
    let currentTrack = null;
    let sheetTitle = '';
    let sheetPerformer = '';

    const finishTrack = () => {
        if (!currentTrack) return;
        chapters.push(currentTrack);
        currentTrack = null;
    };

    lines.forEach((line, lineIndex) => {
        const fileMatch = line.match(/^\s*FILE\s+(?:"((?:[^"]|"")*)"|(\S+))\s+(\S+)\s*$/i);
        if (fileMatch) {
            currentFile = String(fileMatch[1] ?? fileMatch[2] ?? '').replace(/""/g, '"').trim();
            if (currentFile) {
                fileReferences.push(Object.freeze({
                    fileName: currentFile,
                    fileType: fileMatch[3],
                    line: lineIndex + 1
                }));
            }
            return;
        }

        const trackMatch = line.match(/^\s*TRACK\s+(\d{1,3})\s+(\S+)\s*$/i);
        if (trackMatch) {
            finishTrack();
            currentTrack = {
                id: 'cue-track-' + String(chapters.length + 1),
                order: chapters.length,
                trackNumber: trackMatch[1],
                trackType: trackMatch[2].toLocaleUpperCase('en-US'),
                title: '',
                performer: '',
                fileReference: currentFile,
                indexes: [],
                pregapFrames: null,
                postgapFrames: null,
                line: lineIndex + 1
            };
            return;
        }

        const titleMatch = line.match(/^\s*TITLE\s+(?:"((?:[^"]|"")*)"|(.*?))\s*$/i);
        if (titleMatch) {
            const value = String(titleMatch[1] ?? titleMatch[2] ?? '').replace(/""/g, '"').trim();
            if (currentTrack) currentTrack.title = value;
            else sheetTitle = value;
            return;
        }

        const performerMatch = line.match(/^\s*PERFORMER\s+(?:"((?:[^"]|"")*)"|(.*?))\s*$/i);
        if (performerMatch) {
            const value = String(performerMatch[1] ?? performerMatch[2] ?? '').replace(/""/g, '"').trim();
            if (currentTrack) currentTrack.performer = value;
            else sheetPerformer = value;
            return;
        }

        if (!currentTrack) return;

        const indexMatch = line.match(/^\s*INDEX\s+(\d{2})\s+(\d{2}:\d{2}:\d{2})\s*$/i);
        if (indexMatch) {
            currentTrack.indexes.push(Object.freeze({
                number: indexMatch[1],
                time: indexMatch[2],
                frames: parseCueTimeToFrames(indexMatch[2]),
                line: lineIndex + 1
            }));
            return;
        }

        const pregapMatch = line.match(/^\s*PREGAP\s+(\d{2}:\d{2}:\d{2})\s*$/i);
        if (pregapMatch) {
            currentTrack.pregapFrames = parseCueTimeToFrames(pregapMatch[1]);
            return;
        }

        const postgapMatch = line.match(/^\s*POSTGAP\s+(\d{2}:\d{2}:\d{2})\s*$/i);
        if (postgapMatch) currentTrack.postgapFrames = parseCueTimeToFrames(postgapMatch[1]);
    });

    finishTrack();

    const preview = chapters.map((chapter, index) => {
        const index00 = chapter.indexes.find((entry) => entry.number === '00') || null;
        const index01 = chapter.indexes.find((entry) => entry.number === '01') || null;
        const startFrames = index01?.frames ?? null;
        const next = chapters.slice(index + 1).find((candidate) =>
            candidate.fileReference === chapter.fileReference
            && candidate.indexes.some((entry) => entry.number === '01' && entry.frames !== null)
        );
        const endFrames = next
            ? next.indexes.find((entry) => entry.number === '01')?.frames ?? null
            : null;

        return Object.freeze({
            id: chapter.id,
            order: chapter.order,
            title: chapter.title || ('Track ' + chapter.trackNumber),
            language: '',
            startSeconds: startFrames === null ? null : startFrames / 75,
            endSeconds: endFrames === null ? null : endFrames / 75,
            durationSeconds: startFrames === null || endFrames === null || endFrames < startFrames
                ? null
                : (endFrames - startFrames) / 75,
            timeBase: 'cd-frames',
            startFrames,
            endFrames,
            startTime: index01?.time || '',
            endTime: endFrames === null ? '' : formatCueFrames(endFrames),
            trackNumber: chapter.trackNumber,
            trackType: chapter.trackType,
            performer: chapter.performer || sheetPerformer,
            fileReference: chapter.fileReference,
            index00,
            index01,
            indexes: chapter.indexes,
            pregapFrames: chapter.pregapFrames,
            postgapFrames: chapter.postgapFrames,
            line: chapter.line
        });
    });

    return Object.freeze({
        cuePath,
        title: sheetTitle,
        performer: sheetPerformer,
        fileReferences: Object.freeze(fileReferences),
        chapters: Object.freeze(preview)
    });
}

function decodeCueBase64Bytes(base64Content) {
    if (typeof base64Content !== 'string'
        || typeof globalThis.atob !== 'function') {
        throw createError('file.read no devolvió Base64 binario válido para el CUE.', 'CUE_READ_INVALID');
    }
    let binary;
    try {
        binary = globalThis.atob(base64Content.replace(/\s/g, ''));
    } catch {
        throw createError('El contenido binario del CUE no es Base64 válido.', 'CUE_BASE64_INVALID');
    }
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) {
        bytes[index] = binary.charCodeAt(index);
    }
    return bytes;
}

async function readCueFile(sdk, cuePath) {
    if (!sdk?.file) {
        throw createError('El SDK no expone el sistema de archivos para leer el CUE.', 'CUE_READ_UNAVAILABLE');
    }

    let bytes;
    if (typeof sdk.file.readBinary === 'function') {
        bytes = await sdk.file.readBinary(cuePath);
    } else if (typeof sdk.file.read === 'function') {
        const response = await sdk.file.read(cuePath, { encoding: 'binary' });
        if (!response || response.success === false || typeof response.content !== 'string') {
            throw createError(
                response?.error || 'No se pudo leer el archivo CUE.',
                response?.code || 'CUE_READ_FAILED'
            );
        }
        bytes = decodeCueBase64Bytes(response.content);
    } else {
        throw createError('El SDK no expone file.readBinary para leer el CUE.', 'CUE_READ_UNAVAILABLE');
    }

    const decoded = decodeCueDocumentBytes(bytes);
    const document = parseCueDocument(decoded.text, {
        cuePath,
        encoding: decoded.encoding,
        bom: decoded.bom,
        requiresEncodingConfirmation: decoded.requiresEncodingConfirmation
    });
    return {
        ...decoded,
        bytes: bytes.slice(),
        document,
        preview: parseCueChapterPreview(decoded.text, cuePath)
    };
}

async function inspectExternalCueFiles(identity, sdk) {
    const directCue = identity.extension === '.cue';
    let paths = [];
    let truncated = false;

    if (directCue) {
        paths = [identity.path];
    } else {
        if (!sdk?.file || typeof sdk.file.list !== 'function' || !identity.directory) {
            return {
                sources: [],
                warnings: ['No está disponible file.list para buscar archivos CUE externos.']
            };
        }

        try {
            const response = await sdk.file.list(identity.directory, { pattern: '*.cue' });
            if (!response || response.success === false) {
                throw createError(
                    response?.error || 'No se pudo listar la carpeta para buscar CUE.',
                    response?.code || 'CUE_LIST_FAILED'
                );
            }
            const files = Array.isArray(response.files)
                ? response.files
                : Array.isArray(response.items) ? response.items : [];
            truncated = files.length > MAX_CUE_CANDIDATES;
            paths = files.slice(0, MAX_CUE_CANDIDATES).map((name) =>
                isLocalWindowsPath(String(name))
                    ? String(name)
                    : buildFilePath(identity.directory, String(name))
            );
        } catch (error) {
            return {
                sources: [],
                warnings: [error.message || String(error)]
            };
        }
    }

    const sources = [];
    const warnings = truncated
        ? ['La carpeta contiene más de ' + MAX_CUE_CANDIDATES + ' archivos CUE; la búsqueda se limitó para evitar una lectura excesiva.']
        : [];
    for (const cuePath of paths) {
        try {
            const read = await readCueFile(sdk, cuePath);
            const references = read.preview.fileReferences;
            const matchLevels = directCue
                ? ['direct']
                : references
                    .map((reference) => matchCueFileReference(cuePath, reference.fileName, identity.path))
                    .filter(Boolean);
            if (!directCue && matchLevels.length === 0) continue;

            const match = matchLevels.includes('exact') ? 'exact'
                : matchLevels.includes('basename') ? 'basename'
                    : 'direct';
            const chapters = read.preview.chapters.map((chapter) => {
                const referencedPath = chapter.fileReference
                    ? resolveCueReferencePath(cuePath, chapter.fileReference)
                    : '';
                const referencesSelectedMedia = !directCue
                    && Boolean(referencedPath)
                    && normalizeForComparison(referencedPath) === identity.normalizedPath;
                const cueTrack = read.document.tracks.find(
                    (track) => track.startLine + 1 === chapter.line
                );
                const validPlaylistCoordinates =
                    Number.isSafeInteger(identity.playlistIndex)
                    && identity.playlistIndex >= 0
                    && Number.isSafeInteger(identity.playlistItemIndex)
                    && identity.playlistItemIndex >= 0;
                return Object.freeze({
                    ...chapter,
                    mediaPath: referencedPath,
                    cueTrackId: cueTrack?.id || '',
                    cueFileId: cueTrack?.fileId || '',
                    canEmbedCuesheet: identity.extension === '.flac'
                        && read.document.validation?.valid === true
                        && referencesSelectedMedia
                        && validPlaylistCoordinates
                        && Boolean(cueTrack?.fileId)
                        && String(cueTrack?.trackType || '').toUpperCase() === 'AUDIO'
                        && cueTrack.indexes.some((entry) => entry.number === '01'),
                    canEditSubsongTags: referencesSelectedMedia
                        && validPlaylistCoordinates
                        && Number.isSafeInteger(Number(chapter.trackNumber))
                        && Number(chapter.trackNumber) > 0
                });
            });
            sources.push(Object.freeze({
                id: 'external-cue:' + normalizeForComparison(cuePath),
                kind: 'external-cue',
                label: 'CUE externo',
                path: cuePath,
                status: read.preview.chapters.length ? 'chapters' : 'empty',
                confirmed: true,
                encoding: read.encoding,
                bom: read.bom,
                encodingRequiresConfirmation: read.requiresEncodingConfirmation === true,
                cueDocument: read.document,
                originalBytes: read.bytes,
                validation: read.document.validation,
                match,
                ambiguous: false,
                sheetTitle: read.preview.title,
                sheetPerformer: read.preview.performer,
                fileReferences: references,
                mediaPath: identity.path,
                playlistIndex: identity.playlistIndex,
                playlistItemIndex: identity.playlistItemIndex,
                chapters: Object.freeze(chapters),
                editableInStage: '5.7.4',
                readOnly: false,
                readOnlyReason: null
            }));
        } catch (error) {
            warnings.push(cuePath + ': ' + (error.message || String(error)));
        }
    }

    const ambiguous = sources.length > 1;
    return {
        sources: sources.map((source) => Object.freeze({
            ...source,
            ambiguous
        })),
        warnings
    };
}

function normalizeContainerChapter(chapter, index) {
    const startSeconds = toFiniteNumber(chapter?.start);
    const endSeconds = toFiniteNumber(chapter?.end);
    const edition = toNonNegativeSafeInteger(chapter?.edition);
    const subsong = toNonNegativeSafeInteger(chapter?.subsong);

    return Object.freeze({
        id: 'container-chapter-' + (edition === null ? 'single' : edition) + '-' + index,
        order: index,
        title: String(chapter?.title || ''),
        language: String(chapter?.language || ''),
        startSeconds,
        endSeconds,
        durationSeconds: startSeconds === null || endSeconds === null || endSeconds < startSeconds
            ? null
            : endSeconds - startSeconds,
        timeBase: 'seconds',
        edition,
        subsong,
        raw: chapter
    });
}

async function inspectMediaContainer(identity, sdk) {
    if (!CHAPTER_CONTAINER_EXTENSIONS.includes(identity.extension)) return null;

    if (!sdk?.media || typeof sdk.media.getContainerInfo !== 'function') {
        return Object.freeze({
            id: 'container:' + identity.normalizedPath,
            kind: 'container',
            label: 'Contenedor multimedia',
            path: identity.path,
            status: 'api-unavailable',
            confirmed: false,
            container: '',
            chapters: [],
            readOnly: true,
            readOnlyReason: 'La versión activa del SDK no expone media.getContainerInfo().'
        });
    }

    try {
        const response = await sdk.media.getContainerInfo(identity.path);
        if (!response || response.success === false) {
            throw createError(
                response?.error || 'No se pudo inspeccionar el contenedor multimedia.',
                response?.code || 'CONTAINER_READ_FAILED'
            );
        }

        if (response.recognized !== true) {
            return Object.freeze({
                id: 'container:' + identity.normalizedPath,
                kind: 'container',
                label: 'Contenedor multimedia',
                path: identity.path,
                status: 'unrecognized',
                confirmed: false,
                container: String(response.container || ''),
                chapters: [],
                readOnly: true,
                readOnlyReason: 'El SDK no reconoció la estructura como un contenedor compatible.'
            });
        }

        const chaptersDeclared = Object.prototype.hasOwnProperty.call(response, 'chapters')
            && Array.isArray(response.chapters);
        const chapters = chaptersDeclared
            ? response.chapters.map(normalizeContainerChapter)
            : [];
        const container = String(response.container || '').toLocaleLowerCase('en-US');
        const editableInStage = CONTAINER_STAGE_BY_KIND[container] || null;

        let status = 'structure-omitted';
        let reason = 'El SDK omitió chapters; puede tratarse de una estructura malformada o de capítulos que enlazan otros archivos.';
        if (identity.subsong > 0 && chapters.length === 0) {
            status = 'subsong-mismatch';
            reason = chaptersDeclared
                ? 'foobar2000 identifica esta pista como subsong ' + identity.subsong
                    + ', pero el contenedor no declara capítulos. La identidad del decodificador y la estructura leída no coinciden.'
                : 'foobar2000 identifica esta pista como subsong ' + identity.subsong
                    + ', pero el lector omitió la estructura de capítulos. Puede estar malformada o usar referencias externas.';
        } else if (chaptersDeclared && chapters.length === 0) {
            status = 'empty';
            reason = 'El contenedor fue reconocido y no declara capítulos.';
        } else if (chapters.length > 0) {
            status = 'chapters';
            reason = editableInStage
                ? 'La lectura está disponible; la escritura se planifica para la etapa ' + editableInStage + '.'
                : 'La lectura está disponible, pero no se ha definido un escritor seguro para este formato.';
        }

        return Object.freeze({
            id: 'container:' + identity.normalizedPath,
            kind: 'container',
            label: container === 'matroska'
                ? 'Capítulos Matroska'
                : container === 'mp4' || container === 'mov'
                    ? 'Capítulos MP4/QuickTime'
                    : container === 'webm'
                        ? 'Capítulos WebM'
                        : 'Capítulos del contenedor',
            path: identity.path,
            status,
            confirmed: true,
            container,
            subsong: identity.subsong,
            mimeType: String(response.mimeType || ''),
            durationSeconds: toFiniteNumber(response.duration),
            trackCount: Array.isArray(response.tracks) ? response.tracks.length : 0,
            attachmentCount: Array.isArray(response.attachments) ? response.attachments.length : 0,
            chapters,
            editableInStage,
            readOnly: true,
            readOnlyReason: reason
        });
    } catch (error) {
        return Object.freeze({
            id: 'container:' + identity.normalizedPath,
            kind: 'container',
            label: 'Contenedor multimedia',
            path: identity.path,
            status: 'read-error',
            confirmed: false,
            container: '',
            chapters: [],
            error: error.message || String(error),
            errorCode: error.code || 'CONTAINER_READ_FAILED',
            readOnly: true,
            readOnlyReason: 'No se pudo confirmar la estructura del contenedor.'
        });
    }
}

/**
 * Inspects the selected playlist row, not the currently playing track.
 * This stage is read-only: it discovers CUE files and reads SDK container
 * chapters, while marking embedded FLAC CUESHEET as awaiting the native reader.
 */
export async function inspectPlaylistChapterSource(item, {
    getSdk = () => {
        throw new Error('No se configuró el SDK de foobar2000.');
    },
    readMp3Chapters = readMp3Id3Chapters,
    readFlacCuesheet = readWindowsBridgeFlacCuesheet
} = {}) {
    const identity = resolvePlaylistMediaIdentity(item);
    const sdk = getSdk();
    const externalCue = await inspectExternalCueFiles(identity, sdk);
    const sources = [...externalCue.sources];
    const warnings = [...externalCue.warnings];



    if (identity.extension === '.flac') {
        const sourceId = 'flac-cuesheet:' + identity.normalizedPath;
        const sourceCoordinates = Object.freeze({
            playlistIndex: identity.playlistIndex,
            playlistItemIndex: identity.playlistItemIndex
        });
        if (!Number.isSafeInteger(identity.playlistIndex)
            || !Number.isSafeInteger(identity.playlistItemIndex)) {
            sources.push(Object.freeze({
                id: sourceId,
                ...sourceCoordinates,
                kind: 'flac-embedded-cuesheet',
                label: 'CUESHEET embebido en FLAC',
                path: identity.path,
                status: 'bridge-unavailable',
                confirmed: false,
                chapters: [],
                editableInStage: '5.8',
                readOnly: true,
                readOnlyReason: 'La inspección FLAC requiere el índice real de playlist y fila para consultar el Bridge.'
            }));
        } else {
            try {
                const response = await readFlacCuesheet(
                    identity.playlistIndex,
                    identity.playlistItemIndex
                );
                if (response?.status === 'no-cuesheet') {
                    sources.push(Object.freeze({
                        id: sourceId,
                ...sourceCoordinates,
                        kind: 'flac-embedded-cuesheet',
                        label: 'CUESHEET embebido en FLAC',
                        path: identity.path,
                        status: 'no-cuesheet',
                        confirmed: true,
                        chapters: [],
                        nativeCuesheet: null,
                        editableInStage: '5.8',
                        readOnly: true,
                        readOnlyReason: 'La lectura del bloque FLAC confirmó que este archivo no contiene un CUESHEET embebido.'
                    }));
                } else {
                    const nativeTracks = Array.isArray(response?.tracks)
                        ? response.tracks
                        : [];
                    const isCd = response?.isCd === true;
                    const leadOutNumber = isCd ? 170 : 255;
                    const regularNativeTracks = nativeTracks.filter(
                        (track) => track.number !== leadOutNumber
                    );
                    let chapters = [];
                    let cueDocument = null;
                    let preview = null;
                    let status = 'chapters';
                    let error = '';
                    let errorCode = '';

                    if (isCd) {
                        const cuesheetText = String(response?.cuesheetText || '');
                        cueDocument = parseCueDocument(cuesheetText, {
                            cuePath: identity.path,
                            encoding: 'UTF-8',
                            bom: '',
                            requiresEncodingConfirmation: false
                        });
                        preview = parseCueChapterPreview(cuesheetText, identity.path);
                        if (!cueDocument.validation.valid) {
                            status = 'malformed-cuesheet';
                            const firstError = cueDocument.validation.errors?.[0];
                            error = firstError?.message || 'El CUESHEET exportado no superó la validación.';
                            errorCode = firstError?.code || 'FLAC_CUESHEET_MALFORMED';
                        } else {
                            const cueChapters = preview.chapters.filter(
                                (chapter) => chapter.trackNumber !== '170'
                                    && chapter.trackNumber !== '255'
                            );
                            if (cueChapters.length !== regularNativeTracks.length
                                || cueChapters.length === 0) {
                                status = 'malformed-cuesheet';
                                error = 'La exportación CUE no coincide con las pistas del bloque CUESHEET nativo.';
                                errorCode = 'FLAC_CUESHEET_EXPORT_MISMATCH';
                            } else {
                                chapters = cueChapters.map((chapter) => {
                                    const native = regularNativeTracks.find(
                                        (track) => track.number === Number(chapter.trackNumber)
                                    );
                                    if (!native) {
                                        status = 'malformed-cuesheet';
                                        error = 'La exportación CUE no coincide con los números de pista nativos.';
                                        errorCode = 'FLAC_CUESHEET_TRACK_MISMATCH';
                                    }
                                    return Object.freeze({
                                        ...chapter,
                                        isrc: native?.isrc || '',
                                        nonAudio: native?.nonAudio === true,
                                        preEmphasis: native?.preEmphasis === true,
                                        trackOffsetSamples: String(native?.offsetSamples || '0'),
                                        indexesSamples: Object.freeze(
                                            (native?.indexes || []).map((entry) => Object.freeze({
                                                number: entry.number,
                                                offsetSamples: String(entry.offsetSamples)
                                            }))
                                        )
                                    });
                                });
                            }
                        }
                    } else {
                        // Non-CD-DA FLAC CUESHEET offsets are stored as samples.
                        // Do not convert them into 75 Hz CUE frames.
                        chapters = regularNativeTracks.map((track, index) => Object.freeze({
                            id: 'flac-sample-track-' + String(track.number),
                            order: index,
                            trackNumber: String(track.number),
                            title: '',
                            language: '',
                            timeBase: 'samples',
                            trackOffsetSamples: String(track.offsetSamples),
                            isrc: String(track.isrc || ''),
                            nonAudio: track.nonAudio === true,
                            preEmphasis: track.preEmphasis === true,
                            indexesSamples: Object.freeze(
                                (track.indexes || []).map((entry) => Object.freeze({
                                    number: entry.number,
                                    offsetSamples: String(entry.offsetSamples)
                                }))
                            )
                        }));
                        if (chapters.length === 0) {
                            status = 'malformed-cuesheet';
                            error = 'El CUESHEET no contiene pistas reproducibles.';
                            errorCode = 'FLAC_CUESHEET_TRACKS_EMPTY';
                        }
                    }

                    const malformed = status === 'malformed-cuesheet';
                    sources.push(Object.freeze({
                        id: sourceId,
                ...sourceCoordinates,
                        kind: 'flac-embedded-cuesheet',
                        label: 'CUESHEET embebido en FLAC',
                        path: identity.path,
                        status,
                        confirmed: !malformed,
                        chapters: Object.freeze(malformed ? [] : chapters),
                        cueDocument: isCd && !malformed ? cueDocument : null,
                        originalText: isCd && !malformed ? response.cuesheetText : '',
                        encoding: isCd ? 'UTF-8' : '',
                        bom: '',
                        sheetTitle: preview?.title || '',
                        sheetPerformer: preview?.performer || '',
                        nativeCuesheet: Object.freeze({
                            isCd,
                            leadInSamples: String(response.leadInSamples),
                            sampleRate: response.sampleRate,
                            totalSamples: String(response.totalSamples),
                            mediaCatalogNumber: String(response.mediaCatalogNumber || ''),
                            tracks: Object.freeze(nativeTracks)
                        }),
                        error,
                        errorCode,
                        editableInStage: '5.8',
                        readOnly: true,
                        readOnlyReason: malformed
                            ? 'No se habilita ninguna operación de escritura cuando el bloque CUESHEET y su exportación no coinciden.'
                            : isCd
                                ? 'La lectura del bloque nativo se confirmó. La escritura sigue deshabilitada hasta validar preservación de metadata, SEEKTABLE, audio, fechas y rollback.'
                                : 'Los offsets no CD-DA se conservan en muestras. La conversión a frames CUE no sería exacta; la edición permanece deshabilitada.'
                    }));
                }
            } catch (error) {
                const unavailable = error?.code === 'FLAC_CUESHEET_READER_UNAVAILABLE'
                    || error?.code === 'LOCAL_HTTP_FETCH_FAILED'
                    || error?.code === 'TOOL_NOT_VERIFIED';
                sources.push(Object.freeze({
                    id: sourceId,
                ...sourceCoordinates,
                    kind: 'flac-embedded-cuesheet',
                    label: 'CUESHEET embebido en FLAC',
                    path: identity.path,
                    status: unavailable ? 'bridge-unavailable' : 'read-error',
                    confirmed: false,
                    chapters: [],
                    error: error instanceof Error ? error.message : String(error),
                    errorCode: typeof error?.code === 'string'
                        ? error.code
                        : 'FLAC_CUESHEET_READ_FAILED',
                    editableInStage: '5.8',
                    readOnly: true,
                    readOnlyReason: 'No se confirmó la lectura del CUESHEET. El error no se interpreta como ausencia de capítulos.'
                }));
            }
        }
    }

    const container = await inspectMediaContainer(identity, sdk);
    if (container) sources.push(container);

    if (identity.extension === '.mp3') {
        if (!Number.isSafeInteger(identity.playlistIndex)
            || !Number.isSafeInteger(identity.playlistItemIndex)) {
            sources.push(Object.freeze({
                id: 'mp3-id3v2:' + identity.normalizedPath,
                kind: 'mp3-id3v2',
                label: 'Capítulos ID3v2 del MP3',
                path: identity.path,
                status: 'bridge-unavailable',
                confirmed: false,
                chapters: [],
                tablesOfContents: [],
                readOnly: true,
                readOnlyReason: 'La inspección MP3 requiere el índice real de playlist y fila para consultar el Bridge.'
            }));
        } else {
            try {
                const response = await readMp3Chapters(
                    identity.playlistIndex,
                    identity.playlistItemIndex
                );
                const rawChapters = Array.isArray(response?.chapters)
                    ? response.chapters
                    : [];
                const chapters = rawChapters.map((chapter, index) => {
                    const startMs = toFiniteNumber(chapter?.startTimeMs);
                    const endMs = toFiniteNumber(chapter?.endTimeMs);
                    const startSeconds = startMs === null ? null : startMs / 1000;
                    const endSeconds = endMs === null ? null : endMs / 1000;
                    return Object.freeze({
                        id: 'mp3-chapter-' + String(chapter?.elementId || index),
                        elementId: String(chapter?.elementId || ''),
                        order: index,
                        title: String(chapter?.title || ''),
                        description: String(chapter?.description || ''),
                        language: '',
                        startSeconds,
                        endSeconds,
                        durationSeconds: startSeconds === null || endSeconds === null
                            || endSeconds < startSeconds
                            ? null
                            : endSeconds - startSeconds,
                        timeBase: 'seconds',
                        startOffsetBytes: toFiniteNumber(chapter?.startOffsetBytes),
                        endOffsetBytes: toFiniteNumber(chapter?.endOffsetBytes)
                    });
                });
                const tablesOfContents = Array.isArray(response?.tablesOfContents)
                    ? response.tablesOfContents.map((toc, index) => Object.freeze({
                        id: 'mp3-toc-' + String(toc?.elementId || index),
                        elementId: String(toc?.elementId || ''),
                        title: String(toc?.title || ''),
                        description: String(toc?.description || ''),
                        topLevel: toc?.topLevel === true,
                        ordered: toc?.ordered === true,
                        childElementIds: Object.freeze(
                            Array.isArray(toc?.childElementIds)
                                ? toc.childElementIds.map(String)
                                : []
                        )
                    }))
                    : [];
                const status = String(response?.status || 'read-error');
                const confirmed = status === 'chapters' || status === 'no-chapter-frames';
                sources.push(Object.freeze({
                    id: 'mp3-id3v2:' + identity.normalizedPath,
                    kind: 'mp3-id3v2',
                    label: 'Capítulos ID3v2 del MP3',
                    path: identity.path,
                    status,
                    confirmed,
                    id3MajorVersion: toNonNegativeSafeInteger(response?.id3MajorVersion),
                    tagSizeBytes: toFiniteNumber(response?.tagSizeBytes),
                    maximumTagSizeBytes: toFiniteNumber(response?.maximumTagSizeBytes),
                    truncated: response?.truncated === true,
                    chapters: Object.freeze(chapters),
                    tablesOfContents: Object.freeze(tablesOfContents),
                    readOnly: true,
                    readOnlyReason: 'Los capítulos ID3v2 se muestran en modo solo lectura. La edición de CHAP/CTOC todavía no está habilitada.'
                }));
            } catch (error) {
                sources.push(Object.freeze({
                    id: 'mp3-id3v2:' + identity.normalizedPath,
                    kind: 'mp3-id3v2',
                    label: 'Capítulos ID3v2 del MP3',
                    path: identity.path,
                    status: 'bridge-unavailable',
                    confirmed: false,
                    chapters: [],
                    tablesOfContents: [],
                    error: error instanceof Error ? error.message : String(error),
                    errorCode: typeof error?.code === 'string' ? error.code : 'MP3_CHAPTER_READ_FAILED',
                    readOnly: true,
                    readOnlyReason: 'No se confirmó la lectura ID3v2. El error no se interpreta como ausencia de capítulos.'
                }));
            }
        }
    }

    return Object.freeze({
        identity,
        file: Object.freeze({
            name: identity.fileName,
            extension: identity.extension,
            directory: identity.directory
        }),
        status: sources.some((source) => source.confirmed === true)
            ? 'detected'
            : sources.length ? 'candidate-only' : 'no-structure-found',
        sources: Object.freeze(sources),
        warnings: Object.freeze(warnings)
    });
}
