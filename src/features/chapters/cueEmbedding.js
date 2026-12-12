import { formatCueFrames } from './cueDocument.js';

const CDDA_SAMPLE_RATE = 44100;
const CDDA_CHANNELS = new Set([1, 2]);
const CDDA_BITS_PER_SAMPLE = 16;
const CDDA_SAMPLES_PER_FRAME = 588n;
const DEFAULT_CDDA_LEAD_IN_SAMPLES = 88200n;
const MAX_CDDA_TRACKS = 99;

function cueEmbedError(message, code = 'CUE_EMBED_INVALID') {
    const error = new Error(message);
    error.code = code;
    return error;
}

function parseUnsignedBigInt(value, label) {
    const text = String(value ?? '').trim();
    if (!/^\d+$/.test(text)) {
        throw cueEmbedError(label + ' no contiene un entero decimal válido.', 'CUE_EMBED_STREAMINFO_INVALID');
    }
    try {
        return BigInt(text);
    } catch {
        throw cueEmbedError(label + ' está fuera del rango admitido.', 'CUE_EMBED_STREAMINFO_INVALID');
    }
}

function validateCddaStream(flacInfo) {
    if (!flacInfo || flacInfo.format !== 'flac'
        || !Number.isInteger(flacInfo.sampleRate)
        || !Number.isInteger(flacInfo.channels)
        || !Number.isInteger(flacInfo.bitsPerSample)) {
        throw cueEmbedError('El Bridge no devolvió STREAMINFO suficiente para validar el FLAC.', 'CUE_EMBED_STREAMINFO_INVALID');
    }
    if (flacInfo.sampleRate !== CDDA_SAMPLE_RATE
        || !CDDA_CHANNELS.has(flacInfo.channels)
        || flacInfo.bitsPerSample !== CDDA_BITS_PER_SAMPLE) {
        throw cueEmbedError(
            'Solo se pueden embeber capítulos en FLAC CD-DA de 44,1 kHz, 16 bits y uno o dos canales.',
            'FLAC_NON_CDDA_WRITE_UNSUPPORTED'
        );
    }

    const totalSamples = parseUnsignedBigInt(flacInfo.totalSamples, 'La duración del FLAC');
    if (totalSamples <= 0n || totalSamples % CDDA_SAMPLES_PER_FRAME !== 0n) {
        throw cueEmbedError(
            'La duración del FLAC no está alineada a frames CD de 588 muestras.',
            'CUE_EMBED_STREAM_NOT_FRAME_ALIGNED'
        );
    }

    if (flacInfo.status === 'no-cuesheet') {
        if (flacInfo.isCdStream !== true) {
            throw cueEmbedError('El Bridge no confirmó que el FLAC sin CUESHEET sea CD-DA.', 'FLAC_NON_CDDA_WRITE_UNSUPPORTED');
        }
        return {
            totalSamples,
            leadInSamples: DEFAULT_CDDA_LEAD_IN_SAMPLES
        };
    }

    if (flacInfo.status !== 'cuesheet' || flacInfo.isCd !== true) {
        throw cueEmbedError(
            'El FLAC ya contiene un CUESHEET no CD-DA o un estado que no se puede reemplazar con CUE de 75 Hz.',
            'FLAC_NON_CDDA_WRITE_UNSUPPORTED'
        );
    }

    const leadInSamples = parseUnsignedBigInt(flacInfo.leadInSamples, 'El lead-in nativo');
    return { totalSamples, leadInSamples };
}

function quoteCueValue(value) {
    return '"' + String(value).replace(/"/g, '""') + '"';
}

function getIndexes(track) {
    const indexes = Array.isArray(track?.indexes) ? track.indexes : [];
    if (indexes.length === 0) {
        throw cueEmbedError(
            'TRACK ' + track.trackNumber + ' no contiene índices que se puedan embeber.',
            'CUE_EMBED_TRACK_INDEX_MISSING'
        );
    }

    const normalized = indexes.map((entry) => {
        const number = String(entry?.number ?? '').trim();
        if (!/^\d{2}$/.test(number) || Number(number) > 99
            || !Number.isSafeInteger(entry?.frames) || entry.frames < 0) {
            throw cueEmbedError(
                'TRACK ' + track.trackNumber + ' contiene un índice inválido.',
                'CUE_EMBED_INDEX_INVALID'
            );
        }
        return { number, frames: entry.frames };
    }).sort((left, right) => Number(left.number) - Number(right.number));

    const firstNumber = Number(normalized[0].number);
    if (firstNumber !== 0 && firstNumber !== 1) {
        throw cueEmbedError(
            'Los índices de TRACK ' + track.trackNumber + ' deben comenzar en INDEX 00 o INDEX 01.',
            'CUE_EMBED_INDEX_SEQUENCE_INVALID'
        );
    }
    const seen = new Set();
    normalized.forEach((entry, index) => {
        const expected = firstNumber + index;
        if (seen.has(entry.number) || Number(entry.number) !== expected) {
            throw cueEmbedError(
                'TRACK ' + track.trackNumber + ' tiene números de INDEX duplicados o no consecutivos.',
                'CUE_EMBED_INDEX_SEQUENCE_INVALID'
            );
        }
        seen.add(entry.number);
        if (index > 0 && entry.frames < normalized[index - 1].frames) {
            throw cueEmbedError(
                'Los tiempos INDEX de TRACK ' + track.trackNumber + ' no están en orden.',
                'CUE_EMBED_INDEX_TIME_INVALID'
            );
        }
    });

    const index01 = normalized.find((entry) => entry.number === '01');
    if (!index01) {
        throw cueEmbedError(
            'TRACK ' + track.trackNumber + ' necesita INDEX 01.',
            'CUE_EMBED_INDEX_01_REQUIRED'
        );
    }
    return { indexes: normalized, index01 };
}

/**
 * Creates a temporary, single-FILE CD-DA CUE containing only the selected
 * CUE tracks. It embeds chapter markers; it never trims, splits or re-encodes
 * the underlying FLAC audio stream.
 */
export function buildEmbeddedCueSheet(document, selectedTrackIds, targetFileName, flacInfo) {
    if (!document || !Array.isArray(document.tracks)
        || !Array.isArray(document.fileReferences)) {
        throw cueEmbedError('No se dispone de un documento CUE estructural válido.');
    }
    if (document.validation?.valid !== true) {
        throw cueEmbedError(
            'El CUE externo contiene errores estructurales. Corrígelos antes de embeber pistas.',
            'CUE_EMBED_DOCUMENT_INVALID'
        );
    }

    const selected = Array.from(new Set(
        Array.isArray(selectedTrackIds) ? selectedTrackIds.map(String) : []
    ));
    if (selected.length === 0 || selected.length > MAX_CDDA_TRACKS) {
        throw cueEmbedError(
            'Selecciona entre una y 99 pistas CUE para embeber.',
            'CUE_EMBED_SELECTION_INVALID'
        );
    }

    const selectedSet = new Set(selected);
    const tracks = document.tracks.filter((track) => selectedSet.has(String(track.id)));
    if (tracks.length !== selectedSet.size) {
        throw cueEmbedError('La selección ya no coincide con las pistas del CUE leído.', 'CUE_EMBED_SELECTION_STALE');
    }
    if (tracks.length === 0) {
        throw cueEmbedError('No hay pistas CUE seleccionadas.', 'CUE_EMBED_SELECTION_EMPTY');
    }

    const fileId = tracks[0].fileId;
    if (!fileId || tracks.some((track) => track.fileId !== fileId)) {
        throw cueEmbedError(
            'Todas las pistas seleccionadas deben pertenecer al mismo bloque FILE del CUE.',
            'CUE_EMBED_MULTIPLE_FILES'
        );
    }
    const fileReference = document.fileReferences.find((reference) => reference.id === fileId);
    if (!fileReference) {
        throw cueEmbedError('No se encontró el bloque FILE de las pistas seleccionadas.', 'CUE_EMBED_FILE_REFERENCE_MISSING');
    }

    const fileName = String(targetFileName || '').trim();
    if (!fileName || /[\\/\r\n\0]/.test(fileName) || !/\.flac$/i.test(fileName)) {
        throw cueEmbedError('El destino debe ser el nombre de un archivo FLAC local.', 'CUE_EMBED_TARGET_INVALID');
    }

    const { totalSamples, leadInSamples } = validateCddaStream(flacInfo);
    if (!fileReference.fileName) {
        throw cueEmbedError('La directiva FILE seleccionada no tiene un nombre válido.', 'CUE_EMBED_FILE_REFERENCE_MISSING');
    }
    const referencedBaseName = String(fileReference.fileName).split(/[\\/]/).pop();
    if (referencedBaseName.toLocaleLowerCase('en-US') !== fileName.toLocaleLowerCase('en-US')) {
        throw cueEmbedError(
            'La referencia FILE seleccionada no coincide con el nombre del FLAC destino.',
            'CUE_EMBED_TARGET_MISMATCH'
        );
    }

    const normalized = tracks.map((track) => {
        if (String(track.trackType || '').toUpperCase() !== 'AUDIO') {
            throw cueEmbedError(
                'Solo se pueden embeber pistas de tipo AUDIO. TRACK ' + track.trackNumber + ' no es AUDIO.',
                'CUE_EMBED_TRACK_TYPE_UNSUPPORTED'
            );
        }
        const { indexes, index01 } = getIndexes(track);
        const isrc = String(track.isrc || '').trim();
        if (isrc && !/^[A-Za-z0-9]{12}$/.test(isrc)) {
            throw cueEmbedError(
                'El ISRC de TRACK ' + track.trackNumber + ' no tiene 12 caracteres alfanuméricos.',
                'CUE_EMBED_ISRC_INVALID'
            );
        }
        return {
            track,
            indexes,
            index01,
            isrc,
            preEmphasis: String(track.flags || '').split(/[\s,]+/)
                .some((flag) => flag.toUpperCase() === 'PRE')
        };
    });

    const totalFrames = totalSamples / CDDA_SAMPLES_PER_FRAME;
    normalized.forEach((entry) => {
        entry.indexes.forEach((index) => {
            if (BigInt(index.frames) >= totalFrames) {
                throw cueEmbedError(
                    'Un índice de la pista ' + entry.track.trackNumber
                    + ' queda fuera de la duración real del FLAC.',
                    'CUE_EMBED_INDEX_BEYOND_STREAM'
                );
            }
        });
    });

    for (let index = 1; index < normalized.length; index += 1) {
        const previous = normalized[index - 1];
        const current = normalized[index];
        const currentFirstIndex = current.indexes[0].frames;
        if (currentFirstIndex <= previous.indexes[previous.indexes.length - 1].frames) {
            throw cueEmbedError(
                'Las pistas seleccionadas no conservan un orden temporal estricto.',
                'CUE_EMBED_TIMELINE_INVALID'
            );
        }
    }

    const catalog = String(document.sheet?.catalog || '').trim();
    if (catalog && !/^\d{13}$/.test(catalog)) {
        throw cueEmbedError(
            'CATALOG solo se puede embeber como un código de 13 dígitos. Corrige o vacía ese campo antes de continuar.',
            'CUE_EMBED_CATALOG_INVALID'
        );
    }

    const lines = [];
    if (catalog) lines.push('CATALOG ' + catalog);
    lines.push('FILE ' + quoteCueValue(fileName) + ' WAVE');

    normalized.forEach((entry, position) => {
        const number = String(position + 1).padStart(2, '0');
        lines.push('  TRACK ' + number + ' AUDIO');

        if (entry.isrc) lines.push('    ISRC ' + entry.isrc);
        if (entry.preEmphasis) lines.push('    FLAGS PRE');

        let indexes = entry.indexes;
        if (position === 0 && indexes[0].frames !== 0) {
            // The FLAC CD-DA importer requires the first index point to begin
            // at the start of the stream. Preserve INDEX 01 as the programme
            // start and model the preceding source audio as the opening pregap.
            indexes = [
                { number: '00', frames: 0 },
                ...indexes.filter((index) => index.number !== '00')
            ];
        }

        indexes.forEach((index) => {
            lines.push(
                '    INDEX ' + index.number + ' ' + formatCueFrames(index.frames)
            );
        });
    });

    // metaflac uses these REM values to reconstruct the FLAC-native lead-in
    // and lead-out. The lead-out is always the real end of the FLAC stream.
    lines.push('REM FLAC__lead-in ' + leadInSamples.toString());
    lines.push('REM FLAC__lead-out 170 ' + totalSamples.toString());

    return Object.freeze({
        text: lines.join('\r\n') + '\r\n',
        selectedTrackIds: Object.freeze(tracks.map((track) => String(track.id))),
        selectedTrackNumbers: Object.freeze(tracks.map((track) => String(track.trackNumber))),
        selectedFileReference: fileReference.fileName,
        outputTrackCount: tracks.length,
        audioTrimmed: false,
        limitations: Object.freeze([
            'El CUESHEET nativo FLAC no almacena TITLE, PERFORMER ni SONGWRITER.',
            'PREGAP, POSTGAP y las banderas distintas de PRE tampoco se conservan en el bloque nativo.',
            'El audio no se corta: el contenido de pistas omitidas queda dentro del intervalo de la pista seleccionada anterior.',
            'Cuando la primera pista seleccionada comienza después del inicio del archivo, el tramo anterior se representa como pregap desde 00:00:00.'
        ])
    });
}
