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

    return {
        sheet: {
            title: draft.sheet.title,
            performer: draft.sheet.performer,
            catalog: draft.sheet.catalog
        },
        tracks
    };
}
