import test from 'node:test';
import assert from 'node:assert/strict';
import {
    applyCueDocumentEdits,
    decodeCueDocumentBytes,
    encodeCueDocumentText,
    formatCueFrames,
    parseCueDocument,
    parseCueTimeToFrames,
    serializeCueDocument,
    validateCueDocument
} from './cueDocument.js';

function toBytes(text, encoding = 'utf-8') {
    if (encoding === 'utf-8') return new TextEncoder().encode(text);
    if (encoding === 'utf-16le') {
        const bytes = new Uint8Array(text.length * 2);
        for (let index = 0; index < text.length; index += 1) {
            const value = text.charCodeAt(index);
            bytes[index * 2] = value & 0xff;
            bytes[index * 2 + 1] = value >>> 8;
        }
        return bytes;
    }
    throw new Error('Unsupported test encoding');
}

const cueText = [
    'REM DATE 1998',
    'TITLE "Album title"',
    'PERFORMER "Album artist"',
    'CATALOG 0123456789012',
    'FILE "disc one.flac" WAVE',
    '  TRACK 01 AUDIO',
    '    TITLE "Opening"',
    '    PERFORMER "Lead artist"',
    '    INDEX 00 00:00:00',
    '    INDEX 01 00:00:12',
    '    REM CUSTOM "keep this"',
    '    UNKNOWN_DIRECTIVE preserve-me',
    '  TRACK 02 AUDIO',
    '    TITLE "Second"',
    '    INDEX 01 03:10:00',
    'FILE disc-two.wav WAVE',
    '  TRACK 03 AUDIO',
    '    TITLE "Closing"',
    '    INDEX 01 00:00:00'
].join('\r\n');

test('round-trips every original line, comment, unknown directive and CRLF ending', () => {
    const document = parseCueDocument(cueText, {
        cuePath: 'E:\\Music\\album.cue',
        encoding: 'UTF-8'
    });
    assert.equal(serializeCueDocument(document), cueText);
    assert.equal(document.lines[0].ending, '\r\n');
    assert.equal(document.lineEnding, '\r\n');
    assert.equal(document.tracks.length, 3);
    assert.equal(document.fileReferences.length, 2);
    assert.equal(document.tracks[2].fileReference, 'disc-two.wav');
    assert.equal(document.tracks[0].title, 'Opening');
    assert.equal(document.tracks[0].performer, 'Lead artist');
    assert.equal(document.tracks[0].indexes[0].frames, 0);
    assert.equal(document.tracks[0].indexes[1].frames, 12);
});

test('parses exact CD frame times and rejects invalid second/frame ranges', () => {
    assert.equal(parseCueTimeToFrames('00:01:01'), 76);
    assert.equal(parseCueTimeToFrames('12:34:74'), (12 * 60 + 34) * 75 + 74);
    assert.equal(parseCueTimeToFrames('00:60:00'), null);
    assert.equal(parseCueTimeToFrames('00:00:75'), null);
    assert.equal(formatCueFrames(76), '00:01:01');
    assert.equal(formatCueFrames(null), '—');
    assert.equal(formatCueFrames(undefined), '—');
});

test('preserves no-final-newline and mixed line endings when no edit is made', () => {
    const source = 'FILE a.flac WAVE\r\n TRACK 01 AUDIO\n INDEX 01 00:00:00';
    const document = parseCueDocument(source);
    assert.equal(serializeCueDocument(document), source);
    assert.equal(document.hasFinalNewline, false);
});

test('keeps exactly one final newline after applying an edit', () => {
    const source = [
        'FILE a.flac WAVE',
        'TRACK 01 AUDIO',
        'TITLE "Old title"',
        'INDEX 01 00:00:00'
    ].join('\n') + '\n';
    const document = parseCueDocument(source);
    const result = applyCueDocumentEdits(document, {
        tracks: { [document.tracks[0].id]: { title: 'New title' } }
    });
    assert.equal(result.text, source.replace('Old title', 'New title'));
    assert.equal(result.text.endsWith('\n'), true);
    assert.equal(result.text.endsWith('\n\n'), false);
});

test('edits a title and INDEX timestamp without rewriting unrelated directives', () => {
    const document = parseCueDocument(cueText);
    const track = document.tracks[0];
    const result = applyCueDocumentEdits(document, {
        tracks: {
            [track.id]: {
                title: 'Opening "Revised"',
                indexes: { '01': 90 }
            }
        }
    });
    assert.match(result.text, /TITLE "Opening ""Revised"""/);
    assert.match(result.text, /INDEX 01 00:01:15/);
    assert.match(result.text, /UNKNOWN_DIRECTIVE preserve-me/);
    assert.match(result.text, /REM CUSTOM "keep this"/);
    assert.match(result.text, /FILE disc-two\.wav WAVE/);
    assert.equal(result.document.tracks[0].indexes[1].frames, 90);
});

test('inserts a missing title directive while retaining the original track header', () => {
    const source = [
        'FILE a.flac WAVE',
        'TRACK 01 AUDIO',
        'INDEX 01 00:00:00'
    ].join('\n');
    const document = parseCueDocument(source);
    const result = applyCueDocumentEdits(document, {
        tracks: { [document.tracks[0].id]: { title: 'New title' } }
    });
    assert.match(result.text, /TRACK 01 AUDIO\nTITLE "New title"\nINDEX 01/);
});

test('removes a title directive when the user explicitly clears its value', () => {
    const document = parseCueDocument(cueText);
    const result = applyCueDocumentEdits(document, {
        tracks: { [document.tracks[0].id]: { title: null } }
    });
    assert.doesNotMatch(result.text, /TITLE "Opening"/);
    assert.match(result.text, /INDEX 00 00:00:00/);
});

test('rejects duplicate track numbers, duplicate indexes and malformed known directives', () => {
    const duplicate = parseCueDocument([
        'FILE a.flac WAVE',
        'TRACK 01 AUDIO',
        'INDEX 01 00:00:00',
        'TRACK 01 AUDIO',
        'INDEX 01 00:01:00',
        'TRACK 03 AUDIO',
        'INDEX 01 00:02:00',
        'INDEX 01 00:03:00',
        'PREGAP 00:99:00'
    ].join('\n'));
    const validation = validateCueDocument(duplicate);
    assert.equal(validation.valid, false);
    assert.ok(validation.errors.some((entry) => entry.code === 'CUE_TRACK_NUMBER_DUPLICATE'));
    assert.ok(validation.errors.some((entry) => entry.code === 'CUE_INDEX_DUPLICATE'));
    assert.ok(validation.errors.some((entry) => entry.code === 'CUE_DIRECTIVE_MALFORMED'));
});

test('decodes UTF-8 and UTF-16LE BOMs and writes them back unchanged', () => {
    const utf8Text = 'TITLE "Música"';
    const utf8Bytes = new Uint8Array([0xef, 0xbb, 0xbf, ...toBytes(utf8Text)]);
    const decodedUtf8 = decodeCueDocumentBytes(utf8Bytes);
    assert.equal(decodedUtf8.encoding, 'UTF-8');
    assert.equal(decodedUtf8.bom, 'EF BB BF');
    assert.equal(decodedUtf8.text, utf8Text);
    assert.deepEqual(
        encodeCueDocumentText(decodedUtf8.text, decodedUtf8),
        utf8Bytes
    );

    const utf16Text = 'TITLE "日本語"';
    const utf16Bytes = new Uint8Array([0xff, 0xfe, ...toBytes(utf16Text, 'utf-16le')]);
    const decodedUtf16 = decodeCueDocumentBytes(utf16Bytes);
    assert.equal(decodedUtf16.encoding, 'UTF-16LE');
    assert.equal(decodedUtf16.text, utf16Text);
    assert.deepEqual(
        encodeCueDocumentText(decodedUtf16.text, decodedUtf16),
        utf16Bytes
    );
});

test('decodes BOM-less Windows-1252 but requires explicit confirmation before writing', () => {
    const bytes = new Uint8Array([0x54, 0x49, 0x54, 0x4c, 0x45, 0x20, 0x22, 0x43, 0x61, 0x66, 0xe9, 0x22]);
    const decoded = decodeCueDocumentBytes(bytes);
    assert.equal(decoded.encoding, 'Windows-1252');
    assert.equal(decoded.requiresEncodingConfirmation, true);
    assert.equal(decoded.text, 'TITLE "Café"');
    assert.throws(
        () => encodeCueDocumentText(decoded.text, decoded),
        { code: 'CUE_ENCODING_CONFIRMATION_REQUIRED' }
    );
    assert.deepEqual(
        encodeCueDocumentText(decoded.text, { ...decoded, confirmWindows1252: true }, true),
        bytes
    );
});

test('rejects unrepresentable characters instead of replacing them in Windows-1252', () => {
    assert.throws(
        () => encodeCueDocumentText('TITLE "漢字"', {
            encoding: 'Windows-1252',
            confirmWindows1252: true
        }),
        { code: 'CUE_ENCODING_UNMAPPABLE' }
    );
});

test('preserves unknown lines and reports non-monotonic indexes as a structural error', () => {
    const document = parseCueDocument([
        'FILE a.flac WAVE',
        'TRACK 01 AUDIO',
        'INDEX 01 00:02:00',
        'MYSTERY preserve exactly',
        'TRACK 02 AUDIO',
        'INDEX 01 00:01:00'
    ].join('\r\n'));
    assert.equal(document.nodes.find((node) => node.command === 'MYSTERY').recognized, false);
    assert.ok(document.validation.errors.some((entry) => entry.code === 'CUE_TIMELINE_NOT_MONOTONIC'));
});


test('appends a new TRACK to the final FILE section and maintains CUE track order', () => {
    const source = [
        'FILE first.flac WAVE',
        '  TRACK 01 AUDIO',
        '    INDEX 01 00:00:00',
        'FILE second.flac WAVE',
        '  TRACK 02 AUDIO',
        '    INDEX 01 00:00:00'
    ].join('\r\n');
    const document = parseCueDocument(source);
    const result = applyCueDocumentEdits(document, {
        addedTracks: [{
            trackNumber: '03',
            trackType: 'AUDIO',
            fileId: document.fileReferences.at(-1).id,
            title: 'Added chapter',
            indexes: [{ number: '01', frames: 75 }]
        }]
    });
    assert.match(result.text, /FILE second.flac WAVE\r\n  TRACK 02 AUDIO\r\n    INDEX 01 00:00:00\r\n  TRACK 03 AUDIO\r\n    TITLE "Added chapter"\r\n    INDEX 01 00:01:00/);
    assert.equal(result.validation.valid, true);
});

test('rejects adding a new TRACK to an earlier FILE section', () => {
    const source = [
        'FILE first.flac WAVE',
        'TRACK 01 AUDIO',
        'INDEX 01 00:00:00',
        'FILE second.flac WAVE',
        'TRACK 02 AUDIO',
        'INDEX 01 00:00:00'
    ].join('\n');
    const document = parseCueDocument(source);
    assert.throws(() => applyCueDocumentEdits(document, {
        addedTracks: [{
            trackNumber: '03',
            trackType: 'AUDIO',
            fileId: document.fileReferences[0].id,
            indexes: [{ number: '01', frames: 75 }]
        }]
    }), { code: 'CUE_FILE_REFERENCE_ORDER_INVALID' });
});
