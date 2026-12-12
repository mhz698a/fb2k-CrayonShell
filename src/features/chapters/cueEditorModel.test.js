import test from 'node:test';
import assert from 'node:assert/strict';
import {
    applyCueDocumentEdits,
    parseCueDocument
} from './cueDocument.js';
import {
    createCueDraft,
    createCueEditPayload,
    firstAvailableCueIndex
} from './cueEditorModel.js';

const source = [
    'REM DATE 1997',
    'TITLE "Original album"',
    'PERFORMER "Original artist"',
    'FILE "album.flac" WAVE',
    '  TRACK 01 AUDIO',
    '    TITLE "Opening"',
    '    PERFORMER "Singer"',
    '    INDEX 00 00:00:00',
    '    INDEX 01 00:00:10',
    '    REM CUSTOM keep-me',
    '  TRACK 02 AUDIO',
    '    TITLE "Finale"',
    '    INDEX 01 03:00:00'
].join('\r\n');

test('creates a complete editable draft from the parsed sheet and tracks', () => {
    const document = parseCueDocument(source);
    const draft = createCueDraft(document);
    const first = draft.tracks[document.tracks[0].id];

    assert.equal(draft.sheet.title, 'Original album');
    assert.equal(draft.sheet.performer, 'Original artist');
    assert.equal(first.title, 'Opening');
    assert.equal(first.performer, 'Singer');
    assert.deepEqual(first.indexes, [
        { number: '00', time: '00:00:00' },
        { number: '01', time: '00:00:10' }
    ]);
});

test('converts a modified sheet, track, index and gap draft into exact CUE edits', () => {
    const document = parseCueDocument(source);
    const draft = createCueDraft(document);
    draft.sheet.title = 'Revised album';
    const first = draft.tracks[document.tracks[0].id];
    first.title = 'Opening revised';
    first.trackNumber = '03';
    first.indexes[1].time = '00:01:00';
    first.indexes.push({ number: '02', time: '00:01:10' });
    first.pregap = '00:00:05';
    first.postgap = '00:00:02';

    const edits = createCueEditPayload(document, draft);
    const result = applyCueDocumentEdits(document, edits);

    assert.match(result.text, /TITLE "Revised album"/);
    assert.match(result.text, /TRACK 03 AUDIO/);
    assert.match(result.text, /TITLE "Opening revised"/);
    assert.match(result.text, /INDEX 01 00:01:00/);
    assert.match(result.text, /INDEX 02 00:01:10/);
    assert.match(result.text, /PREGAP 00:00:05/);
    assert.match(result.text, /POSTGAP 00:00:02/);
    assert.ok(result.text.indexOf('PREGAP 00:00:05') < result.text.indexOf('INDEX 00'));
    assert.ok(result.text.indexOf('INDEX 02 00:01:10') < result.text.indexOf('POSTGAP 00:00:02'));
    assert.match(result.text, /REM CUSTOM keep-me/);
    assert.equal(result.validation.valid, true);
});

test('inserts a newly added INDEX 00 before an existing INDEX 01', () => {
    const document = parseCueDocument([
        'FILE a.flac WAVE',
        'TRACK 01 AUDIO',
        'TITLE "Only index one"',
        'INDEX 01 00:00:12'
    ].join('\n'));
    const draft = createCueDraft(document);
    draft.tracks[document.tracks[0].id].indexes.unshift({
        number: '00',
        time: '00:00:00'
    });

    const result = applyCueDocumentEdits(document, createCueEditPayload(document, draft));
    assert.match(result.text, /TRACK 01 AUDIO\nTITLE "Only index one"\n    INDEX 00 00:00:00\nINDEX 01 00:00:12/);
});

test('keeps PREGAP before newly added indexes and POSTGAP after them', () => {
    const document = parseCueDocument([
        'FILE a.flac WAVE',
        'TRACK 01 AUDIO',
        'TITLE "Opening"',
        'INDEX 01 00:00:12'
    ].join('\n'));
    const draft = createCueDraft(document);
    const track = draft.tracks[document.tracks[0].id];
    track.indexes.unshift({ number: '00', time: '00:00:00' });
    track.pregap = '00:00:05';
    track.postgap = '00:00:02';

    const result = applyCueDocumentEdits(document, createCueEditPayload(document, draft));
    const pregapAt = result.text.indexOf('PREGAP 00:00:05');
    const index00At = result.text.indexOf('INDEX 00 00:00:00');
    const index01At = result.text.indexOf('INDEX 01 00:00:12');
    const postgapAt = result.text.indexOf('POSTGAP 00:00:02');
    assert.ok(pregapAt >= 0 && pregapAt < index00At);
    assert.ok(index00At < index01At && index01At < postgapAt);
});

test('removes an index from the draft without altering other indexes', () => {
    const document = parseCueDocument(source);
    const draft = createCueDraft(document);
    const track = draft.tracks[document.tracks[0].id];
    track.indexes = track.indexes.filter((entry) => entry.number !== '00');

    const result = applyCueDocumentEdits(document, createCueEditPayload(document, draft));
    assert.doesNotMatch(result.text, /INDEX 00/);
    assert.match(result.text, /INDEX 01 00:00:10/);
});

test('preserves FLAGS as unquoted space-separated tokens', () => {
    const document = parseCueDocument([
        'FILE a.flac WAVE',
        'TRACK 01 AUDIO',
        'TITLE "Opening"',
        'FLAGS DCP PRE',
        'INDEX 01 00:00:00'
    ].join('\n'));
    const draft = createCueDraft(document);
    const track = draft.tracks[document.tracks[0].id];
    assert.equal(track.flags, 'DCP PRE');
    track.title = 'Revised opening';

    const result = applyCueDocumentEdits(document, createCueEditPayload(document, draft));
    assert.match(result.text, /FLAGS DCP PRE/);
    assert.doesNotMatch(result.text, /FLAGS "DCP PRE"/);
    assert.equal(result.validation.valid, true);
});

test('preserves slash-based CUE track types while editing another field', () => {
    const document = parseCueDocument([
        'FILE data.bin BINARY',
        'TRACK 01 MODE1/2352',
        'TITLE "Data track"',
        'INDEX 01 00:00:00'
    ].join('\n'));
    const draft = createCueDraft(document);
    draft.tracks[document.tracks[0].id].title = 'Updated data track';

    const result = applyCueDocumentEdits(document, createCueEditPayload(document, draft));
    assert.match(result.text, /TRACK 01 MODE1\/2352/);
    assert.match(result.text, /TITLE "Updated data track"/);
    assert.equal(result.validation.valid, true);
});

test('rejects invalid time notation and duplicate index numbers before serialization', () => {
    const document = parseCueDocument(source);
    const invalidTime = createCueDraft(document);
    const first = invalidTime.tracks[document.tracks[0].id];
    first.indexes[0].time = '00:75:00';
    assert.throws(
        () => createCueEditPayload(document, invalidTime),
        /MM:SS:FF/
    );

    const duplicate = createCueDraft(document);
    const duplicateTrack = duplicate.tracks[document.tracks[0].id];
    duplicateTrack.indexes.push({ number: '01', time: '00:02:00' });
    assert.throws(
        () => createCueEditPayload(document, duplicate),
        /repite INDEX 01/
    );
});

test('chooses the first unused two-digit index identifier', () => {
    assert.equal(firstAvailableCueIndex([{ number: '00' }, { number: '01' }]), '02');
    assert.equal(firstAvailableCueIndex(Array.from({ length: 100 }, (_, index) => ({
        number: String(index).padStart(2, '0')
    }))), '');
});
