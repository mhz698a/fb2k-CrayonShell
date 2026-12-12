import {
    formatCueFrames,
    parseCueTimeToFrames
} from './cueDocument.js';

export function createCueDraft(document) {
    if (!document || !Array.isArray(document.tracks)) {
        throw new TypeError('Se requiere un documento CUE para crear el borrador.');
    }
    return {
        sheet: {
            title: document.sheet?.title || '',
            performer: document.sheet?.performer || '',
            catalog: document.sheet?.catalog || ''
        },
        newTracks: [],
        tracks: Object.fromEntries(document.tracks.map((track) => [
            track.id,
            {
                trackNumber: track.trackNumber || '',
                trackType: track.trackType || 'AUDIO',
                title: track.title || '',
                performer: track.performer || '',
                songwriter: track.songwriter || '',
                isrc: track.isrc || '',
                flags: track.flags || '',
                indexes: track.indexes.map((entry) => ({
                    number: entry.number,
                    time: formatCueFrames(entry.frames)
                })),
                pregap: track.pregapFrames === null
                    ? '' : formatCueFrames(track.pregapFrames),
                postgap: track.postgapFrames === null
                    ? '' : formatCueFrames(track.postgapFrames)
            }
        ]))
    };
}

export function firstAvailableCueIndex(indexes) {
    const used = new Set(indexes.map((entry) => entry.number));
    for (let number = 0; number <= 99; number += 1) {
        const candidate = String(number).padStart(2, '0');
        if (!used.has(candidate)) return candidate;
    }
    return '';
}

export function nextCueTrackNumber(document, pendingTracks = []) {
    const numbers = [
        ...(Array.isArray(document?.tracks) ? document.tracks : [])
            .map((track) => Number(track.trackNumber)),
        ...(Array.isArray(pendingTracks) ? pendingTracks : [])
            .map((track) => Number(track.trackNumber))
    ].filter((number) => Number.isSafeInteger(number) && number >= 1 && number <= 99);
    const next = (numbers.length ? Math.max(...numbers) : 0) + 1;
    return next <= 99 ? String(next).padStart(2, '0') : '';
}

export function createCueEditPayload(document, draft) {
    if (!document || !Array.isArray(document.tracks) || !draft?.sheet || !draft?.tracks) {
        throw new TypeError('El borrador CUE no tiene una estructura válida.');
    }

    const tracks = {};
    document.tracks.forEach((track) => {
        const trackDraft = draft.tracks[track.id];
        if (!trackDraft) {
            throw new Error('No se encontró el borrador de la pista ' + track.trackNumber + '.');
        }

        const seenIndexes = new Set();
        const indexes = {};
        track.indexes.forEach((entry) => {
            indexes[entry.number] = null;
        });
        trackDraft.indexes.forEach((entry) => {
            const number = String(entry.number || '').trim();
            if (!/^\d{2}$/.test(number) || Number(number) > 99) {
                throw new Error('Cada índice debe tener un número entre 00 y 99.');
            }
            if (seenIndexes.has(number)) {
                throw new Error('La pista ' + track.trackNumber + ' repite INDEX ' + number + '.');
            }
            seenIndexes.add(number);
            const frames = parseCueTimeToFrames(entry.time);
            if (frames === null) {
                throw new Error('El tiempo de INDEX ' + number + ' debe usar MM:SS:FF y frames de 00 a 74.');
            }
            indexes[number] = frames;
        });

        const parseOptionalGap = (value, label) => {
            if (String(value || '').trim() === '') return null;
            const frames = parseCueTimeToFrames(value);
            if (frames === null) {
                throw new Error(label + ' debe usar MM:SS:FF y frames de 00 a 74.');
            }
            return frames;
        };

        tracks[track.id] = {
            trackNumber: trackDraft.trackNumber,
            trackType: trackDraft.trackType,
            title: trackDraft.title,
            performer: trackDraft.performer,
            songwriter: trackDraft.songwriter,
            isrc: trackDraft.isrc,
            flags: trackDraft.flags,
            indexes,
            pregapFrames: parseOptionalGap(trackDraft.pregap, 'PREGAP'),
            postgapFrames: parseOptionalGap(trackDraft.postgap, 'POSTGAP')
        };
    });

    const usedTrackNumbers = new Set(
        document.tracks
            .map((track) => Number(track.trackNumber))
            .filter((number) => Number.isSafeInteger(number))
    );
    const addedTracks = (Array.isArray(draft.newTracks) ? draft.newTracks : [])
        .map((trackDraft) => {
            const rawNumber = String(trackDraft.trackNumber || '').trim();
            const numericNumber = Number(rawNumber);
            if (!/^\d{1,2}$/.test(rawNumber)
                || !Number.isSafeInteger(numericNumber)
                || numericNumber < 1 || numericNumber > 99) {
                throw new Error('El nuevo capítulo necesita un número TRACK entre 01 y 99.');
            }
            if (usedTrackNumbers.has(numericNumber)) {
                throw new Error('El número TRACK ' + String(numericNumber).padStart(2, '0') + ' ya existe.');
            }
            usedTrackNumbers.add(numericNumber);

            const finalFileReference = document.fileReferences.at(-1);
            const fileId = String(trackDraft.fileId || '');
            if (!finalFileReference || fileId !== finalFileReference.id) {
                throw new Error('El nuevo capítulo debe añadirse al último archivo FILE para conservar el orden del CUE.');
            }
            const trackType = String(trackDraft.trackType || 'AUDIO').trim();
            if (!/^[A-Za-z0-9_/-]+$/.test(trackType)) {
                throw new Error('El tipo del nuevo TRACK no es válido.');
            }

            const seenIndexes = new Set();
            const indexes = (Array.isArray(trackDraft.indexes) ? trackDraft.indexes : [])
                .map((entry) => {
                    const number = String(entry.number || '').trim();
                    if (!/^\d{2}$/.test(number) || Number(number) > 99) {
                        throw new Error('Cada índice del nuevo capítulo debe tener dos dígitos entre 00 y 99.');
                    }
                    if (seenIndexes.has(number)) {
                        throw new Error('El nuevo capítulo repite INDEX ' + number + '.');
                    }
                    seenIndexes.add(number);
                    const frames = parseCueTimeToFrames(entry.time);
                    if (frames === null) {
                        throw new Error('El nuevo capítulo necesita un tiempo válido para INDEX ' + number + ' en formato MM:SS:FF.');
                    }
                    return { number, frames };
                });
            if (!seenIndexes.has('01')) {
                throw new Error('El nuevo capítulo necesita INDEX 01 para definir su inicio.');
            }

            return {
                trackNumber: String(numericNumber).padStart(2, '0'),
                trackType,
                fileId,
                title: String(trackDraft.title || ''),
                performer: String(trackDraft.performer || ''),
                songwriter: String(trackDraft.songwriter || ''),
                isrc: String(trackDraft.isrc || ''),
                indexes
            };
        });

    return {
        sheet: {
            title: draft.sheet.title,
            performer: draft.sheet.performer,
            catalog: draft.sheet.catalog
        },
        tracks,
        addedTracks
    };
}
