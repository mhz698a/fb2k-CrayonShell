import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCueDocument } from './cueDocument.js';
import { buildEmbeddedCueSheet } from './cueEmbedding.js';

const flacInfo = {
    format: 'flac',
    status: 'no-cuesheet',
    isCd: null,
    isCdStream: true,
    sampleRate: 44100,
    channels: 2,
    bitsPerSample: 16,
    totalSamples: '10584000',
    leadInSamples: null
};

function makeDocument() {
    return parseCueDocument([
        'TITLE "Source album"',
        'PERFORMER "Album artist"',
        'CATALOG 0123456789012',
        'FILE "disc-a.flac" WAVE',
        '  TRACK 01 AUDIO',
        '    TITLE "Intro"',
        '    INDEX 01 00:00:00',
        '  TRACK 02 AUDIO',
        '    TITLE "Second"',
        '    ISRC ABC123456789',
        '    FLAGS DCP PRE',
        '    INDEX 00 02:00:00',
        '    INDEX 01 02:01:00',
        'FILE "disc-b.flac" WAVE',
        '  TRACK 03 AUDIO',
        '    TITLE "Other file"',
        '    INDEX 01 00:00:00'
    ].join('\r\n'));
}

test('embeds only the selected tracks, renumbers them and preserves native fields', () => {
    const document = makeDocument();
    const selected = document.tracks.slice(0, 2).map((track) => track.id);
    const result = buildEmbeddedCueSheet(document, selected, 'disc-a.flac', flacInfo);

    assert.match(result.text, /CATALOG 0123456789012/);
    assert.match(result.text, /FILE "disc-a\.flac" WAVE/);
    assert.match(result.text, /TRACK 01 AUDIO/);
    assert.match(result.text, /TRACK 02 AUDIO/);
    assert.match(result.text, /ISRC ABC123456789/);
    assert.match(result.text, /FLAGS PRE/);
    assert.doesNotMatch(result.text, /FLAGS DCP/);
    assert.doesNotMatch(result.text, /TITLE /);
    assert.doesNotMatch(result.text, /PERFORMER /);
    assert.doesNotMatch(result.text, /SONGWRITER /);
    assert.match(result.text, /REM FLAC__lead-in 88200/);
    assert.match(result.text, /REM FLAC__lead-out 170 10584000/);
    assert.equal(result.audioTrimmed, false);
    assert.deepEqual(result.selectedTrackNumbers, ['01', '02']);
});

test('selecting later tracks produces a first pregap marker without trimming audio', () => {
    const document = makeDocument();
    const selected = [document.tracks[1].id];
    const result = buildEmbeddedCueSheet(document, selected, 'disc-a.flac', flacInfo);

    assert.match(result.text, /TRACK 01 AUDIO\r\n    ISRC ABC123456789\r\n    FLAGS PRE\r\n    INDEX 00 00:00:00\r\n    INDEX 01 02:01:00/);
    assert.equal(result.audioTrimmed, false);
});

test('preserves an existing FLAC CUESHEET lead-in and accepts the replace state', () => {
    const document = makeDocument();
    const existing = {
        ...flacInfo,
        status: 'cuesheet',
        isCd: true,
        isCdStream: true,
        leadInSamples: '176400'
    };
    const result = buildEmbeddedCueSheet(
        document,
        [document.tracks[0].id],
        'disc-a.flac',
        existing
    );
    assert.match(result.text, /REM FLAC__lead-in 176400/);
});

test('rejects selections spanning multiple FILE sections or wrong file type', () => {
    const document = makeDocument();
    assert.throws(
        () => buildEmbeddedCueSheet(
            document,
            [document.tracks[0].id, document.tracks[2].id],
            'disc-a.flac',
            flacInfo
        ),
        { code: 'CUE_EMBED_MULTIPLE_FILES' }
    );

    const badType = parseCueDocument([
        'FILE "disc.flac" WAVE',
        'TRACK 01 MODE1/2352',
        'INDEX 01 00:00:00'
    ].join('\n'));
    assert.throws(
        () => buildEmbeddedCueSheet(badType, [badType.tracks[0].id], 'disc.flac', flacInfo),
        { code: 'CUE_EMBED_TRACK_TYPE_UNSUPPORTED' }
    );
});

test('rejects non-CD-DA streams, invalid indexes, and non-CUE track selections', () => {
    const document = makeDocument();
    assert.throws(
        () => buildEmbeddedCueSheet(document, [document.tracks[0].id], 'disc.flac', {
            ...flacInfo,
            channels: 6,
            isCdStream: false
        }),
        { code: 'FLAC_NON_CDDA_WRITE_UNSUPPORTED' }
    );
    assert.throws(
        () => buildEmbeddedCueSheet(document, ['not-a-track'], 'disc.flac', flacInfo),
        { code: 'CUE_EMBED_SELECTION_STALE' }
    );
});


test('rejects a chapter marker beyond the destination FLAC duration', () => {
    const document = parseCueDocument([
        'FILE "disc-a.flac" WAVE',
        'TRACK 01 AUDIO',
        'INDEX 01 00:04:00'
    ].join('\n'));
    assert.throws(
        () => buildEmbeddedCueSheet(
            document,
            [document.tracks[0].id],
            'disc-a.flac',
            { ...flacInfo, totalSamples: '352800' }
        ),
        { code: 'CUE_EMBED_INDEX_BEYOND_STREAM' }
    );
});

test('rejects a CUE document with structural errors before generating a native CUESHEET', () => {
    const invalid = parseCueDocument([
        'FILE "disc-a.flac" WAVE',
        'TRACK 01 AUDIO',
        'INDEX 01 00:00:00',
        'TRACK 01 AUDIO',
        'INDEX 01 01:00:00'
    ].join('\n'));
    assert.throws(
        () => buildEmbeddedCueSheet(invalid, [invalid.tracks[0].id], 'disc-a.flac', flacInfo),
        { code: 'CUE_EMBED_DOCUMENT_INVALID' }
    );
});
