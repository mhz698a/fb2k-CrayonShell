import test from 'node:test';
import assert from 'node:assert/strict';
import {
    decodeCueFileContent,
    formatCueFrames,
    inspectPlaylistChapterSource,
    parseCueChapterPreview,
    parseCueFileReferences,
    parseCueTimeToFrames,
    resolvePlaylistMediaIdentity
} from './chapterDetection.js';

function toBase64(text) {
    const bytes = new TextEncoder().encode(text);
    let binary = '';
    bytes.forEach((byte) => { binary += String.fromCharCode(byte); });
    return btoa(binary);
}

function createSdk({
    cueFiles = [],
    cueContents = {},
    containerInfo = null
} = {}) {
    const calls = {
        listedPaths: [],
        readPaths: [],
        containerPaths: []
    };
    return {
        calls,
        sdk: {
            file: {
                async list(path, options) {
                    calls.listedPaths.push({ path, options });
                    return { success: true, files: cueFiles };
                },
                async read(path, options) {
                    calls.readPaths.push({ path, options });
                    const text = cueContents[path];
                    if (typeof text !== 'string') {
                        return { success: false, code: 'NOT_FOUND', error: 'Missing CUE' };
                    }
                    return { success: true, encoding: 'base64', content: toBase64(text) };
                }
            },
            media: {
                async getContainerInfo(path) {
                    calls.containerPaths.push(path);
                    return containerInfo || {
                        success: true,
                        recognized: false,
                        tracks: []
                    };
                }
            }
        }
    };
}

test('resolves local file URI to physical path and keeps the playlist subsong identity', () => {
    const identity = resolvePlaylistMediaIdentity({
        index: 7,
        handle: 'handle-7',
        path: 'file://E:\\Music\\Album.flac|subsong:3'
    });

    assert.equal(identity.path, 'E:\\Music\\Album.flac');
    assert.equal(identity.subsong, 3);
    assert.equal(identity.playlistIndex, null);
    assert.equal(identity.playlistItemIndex, 7);
    assert.equal(identity.handle, 'handle-7');
    assert.equal(identity.extension, '.flac');
});


test('reads embedded FLAC CUESHEET only for the selected playlist row', async () => {
    const { sdk } = createSdk();
    const calls = [];
    const result = await inspectPlaylistChapterSource({
        playlistIndex: 2,
        index: 9,
        path: 'E:\\Music\\Album.flac'
    }, {
        getSdk: () => sdk,
        readFlacCuesheet: async (playlistIndex, itemIndex) => {
            calls.push({ playlistIndex, itemIndex });
            return {
                format: 'flac',
                status: 'cuesheet',
                isCd: true,
                leadInSamples: '88200',
                sampleRate: 44100,
                totalSamples: '8820000',
                mediaCatalogNumber: '',
                tracks: [
                    {
                        number: 1,
                        offsetSamples: '0',
                        isrc: '',
                        nonAudio: false,
                        preEmphasis: false,
                        indexes: [{ number: 1, offsetSamples: '0' }]
                    },
                    {
                        number: 170,
                        offsetSamples: '8820000',
                        isrc: '',
                        nonAudio: false,
                        preEmphasis: false,
                        indexes: []
                    }
                ],
                cuesheetText: [
                    'FILE "Album.flac" WAVE',
                    '  TRACK 01 AUDIO',
                    '    TITLE "Opening"',
                    '    INDEX 01 00:00:00',
                    '  TRACK 02 AUDIO',
                    '    TITLE "Second"',
                    '    INDEX 01 03:00:00',
                    '  TRACK 170 AUDIO',
                    '    INDEX 01 42:00:00'
                ].join('\\n')
            };
        }
    });

    assert.deepEqual(calls, [{ playlistIndex: 2, itemIndex: 9 }]);
    const source = result.sources.find((entry) => entry.kind === 'flac-embedded-cuesheet');
    assert.ok(source);
    assert.equal(source.confirmed, true);
    assert.equal(source.readOnly, true);
    assert.equal(source.encoding, 'UTF-8');
    assert.equal(source.chapters.length, 2);
    assert.equal(source.chapters[0].title, 'Opening');
    assert.equal(source.chapters[1].trackNumber, '02');
    assert.equal(source.cueDocument.text, source.originalText);
});


test('keeps non-CDDA FLAC CUESHEET offsets in native samples and excludes lead-out 255', async () => {
    const { sdk } = createSdk();
    const result = await inspectPlaylistChapterSource({
        playlistIndex: 1,
        index: 8,
        path: 'E:\\Music\\NonCd.flac'
    }, {
        getSdk: () => sdk,
        readFlacCuesheet: async () => ({
            format: 'flac',
            status: 'cuesheet',
            isCd: false,
            leadInSamples: '0',
            sampleRate: 48000,
            totalSamples: '4800000',
            mediaCatalogNumber: '',
            tracks: [
                {
                    number: 1,
                    offsetSamples: '12345',
                    isrc: 'USABC1234567',
                    nonAudio: false,
                    preEmphasis: true,
                    indexes: [{ number: 1, offsetSamples: '123' }]
                },
                {
                    number: 255,
                    offsetSamples: '4800000',
                    isrc: '',
                    nonAudio: false,
                    preEmphasis: false,
                    indexes: []
                }
            ],
            cuesheetText: null
        })
    });

    const source = result.sources.find((entry) => entry.kind === 'flac-embedded-cuesheet');
    assert.ok(source);
    assert.equal(source.status, 'chapters');
    assert.equal(source.readOnly, true);
    assert.equal(source.nativeCuesheet.isCd, false);
    assert.equal(source.chapters.length, 1);
    assert.equal(source.chapters[0].trackOffsetSamples, '12345');
    assert.equal(source.chapters[0].indexesSamples[0].offsetSamples, '123');
    assert.equal(source.chapters[0].isrc, 'USABC1234567');
    assert.equal(source.chapters[0].preEmphasis, true);
    assert.match(source.readOnlyReason, /muestras/);
});

test('reports a native FLAC file without an embedded CUESHEET', async () => {
    const { sdk } = createSdk();
    const result = await inspectPlaylistChapterSource({
        playlistIndex: 1,
        index: 9,
        path: 'E:\\Music\\NoCue.flac'
    }, {
        getSdk: () => sdk,
        readFlacCuesheet: async () => ({
            format: 'flac',
            status: 'no-cuesheet',
            tracks: []
        })
    });

    const source = result.sources.find((entry) => entry.kind === 'flac-embedded-cuesheet');
    assert.ok(source);
    assert.equal(source.status, 'no-cuesheet');
    assert.equal(source.confirmed, true);
    assert.equal(source.chapters.length, 0);
});


test('does not convert FLAC CUESHEET read failures into an empty chapter list', async () => {
    const { sdk } = createSdk();
    const result = await inspectPlaylistChapterSource({
        playlistIndex: 0,
        index: 4,
        path: 'E:\\Music\\Unavailable.flac'
    }, {
        getSdk: () => sdk,
        readFlacCuesheet: async () => {
            const error = new Error('metaflac no está verificado.');
            error.code = 'TOOL_NOT_VERIFIED';
            throw error;
        }
    });

    const source = result.sources.find((entry) => entry.kind === 'flac-embedded-cuesheet');
    assert.ok(source);
    assert.equal(source.status, 'bridge-unavailable');
    assert.equal(source.confirmed, false);
    assert.equal(source.chapters.length, 0);
    assert.equal(source.errorCode, 'TOOL_NOT_VERIFIED');
});

test('keeps the FLAC CUESHEET source unavailable when playlist coordinates are missing', async () => {
    const { sdk } = createSdk();
    let called = false;
    const result = await inspectPlaylistChapterSource({
        path: 'E:\\Music\\NoPlaylistIdentity.flac'
    }, {
        getSdk: () => sdk,
        readFlacCuesheet: async () => {
            called = true;
            throw new Error('Unexpected Bridge invocation');
        }
    });

    const source = result.sources.find((entry) => entry.kind === 'flac-embedded-cuesheet');
    assert.equal(called, false);
    assert.equal(source.status, 'bridge-unavailable');
    assert.equal(source.confirmed, false);
});


test('does not coerce omitted playlist identity or chapter fields to zero', async () => {
    const identity = resolvePlaylistMediaIdentity({
        index: null,
        path: 'E:\\Video\\movie.mkv|subsong:4',
        subsong: null
    });
    assert.equal(identity.playlistIndex, null);
    assert.equal(identity.subsong, 4);

    const { sdk } = createSdk({
        containerInfo: {
            success: true,
            recognized: true,
            container: 'matroska',
            tracks: [],
            attachments: [],
            chapters: [{ start: 0, title: 'Opening' }]
        }
    });
    const result = await inspectPlaylistChapterSource({
        path: 'E:\\Video\\movie.mkv'
    }, { getSdk: () => sdk });
    const chapter = result.sources.find((source) => source.kind === 'container').chapters[0];
    assert.equal(chapter.edition, null);
    assert.equal(chapter.subsong, null);
});

test('rejects network and virtual paths instead of passing them to local file APIs', () => {
    assert.throws(
        () => resolvePlaylistMediaIdentity({ path: 'https://example.test/video.mp4' }),
        { code: 'CHAPTER_PATH_UNSUPPORTED' }
    );
    assert.throws(
        () => resolvePlaylistMediaIdentity({ path: 'foobar://library/item' }),
        { code: 'CHAPTER_PATH_UNSUPPORTED' }
    );
});

test('parses CUE FILE references with quoted names and exact line numbers', () => {
    const references = parseCueFileReferences([
        'REM COMMENT "header"',
        'FILE "Disc One.flac" WAVE',
        'FILE Disc02.wav WAVE'
    ].join('\r\n'));

    assert.deepEqual(references.map((entry) => ({
        fileName: entry.fileName,
        fileType: entry.fileType,
        line: entry.line
    })), [
        { fileName: 'Disc One.flac', fileType: 'WAVE', line: 2 },
        { fileName: 'Disc02.wav', fileType: 'WAVE', line: 3 }
    ]);
});

test('parses CUE times as exact 75 Hz frames without millisecond rounding', () => {
    assert.equal(parseCueTimeToFrames('00:01:01'), 76);
    assert.equal(parseCueTimeToFrames('12:34:74'), (12 * 60 + 34) * 75 + 74);
    assert.equal(parseCueTimeToFrames('00:60:00'), null);
    assert.equal(parseCueTimeToFrames('00:00:75'), null);
    assert.equal(formatCueFrames(76), '00:01:01');
    assert.equal(formatCueFrames(null), '—');
});

test('creates a read-only CUE chapter preview grouped by source file', () => {
    const cue = [
        'TITLE "Album"',
        'PERFORMER "Artist"',
        'FILE "disc-a.flac" WAVE',
        '  TRACK 01 AUDIO',
        '    TITLE "Opening"',
        '    INDEX 00 00:00:00',
        '    INDEX 01 00:00:12',
        '  TRACK 02 AUDIO',
        '    TITLE "Second"',
        '    INDEX 01 03:10:00',
        'FILE "disc-b.flac" WAVE',
        '  TRACK 03 AUDIO',
        '    TITLE "Closing"',
        '    INDEX 01 00:00:00'
    ].join('\n');

    const preview = parseCueChapterPreview(cue, 'E:\\Music\\album.cue');
    assert.equal(preview.title, 'Album');
    assert.equal(preview.performer, 'Artist');
    assert.equal(preview.chapters.length, 3);
    assert.equal(preview.chapters[0].title, 'Opening');
    assert.equal(preview.chapters[0].startFrames, 12);
    assert.equal(preview.chapters[0].index00.frames, 0);
    assert.equal(preview.chapters[0].endFrames, 14250);
    assert.equal(preview.chapters[1].endFrames, null);
    assert.equal(preview.chapters[2].fileReference, 'disc-b.flac');
});

test('decodes UTF-8 binary CUE data returned as Base64', () => {
    const decoded = decodeCueFileContent(toBase64('TITLE "Música"'));
    assert.equal(decoded.text, 'TITLE "Música"');
    assert.equal(decoded.encoding, 'UTF-8');
    assert.equal(decoded.bom, '');
});

test('detects a sibling CUE by its FILE reference and reads its chapter preview', async () => {
    const cuePath = 'E:\\Music\\album.cue';
    const cue = [
        'FILE "album.flac" WAVE',
        '  TRACK 01 AUDIO',
        '    TITLE "Intro"',
        '    INDEX 01 00:00:00',
        '  TRACK 02 AUDIO',
        '    TITLE "Main"',
        '    INDEX 01 01:00:00'
    ].join('\n');
    const { sdk, calls } = createSdk({
        cueFiles: ['album.cue'],
        cueContents: { [cuePath]: cue }
    });

    const result = await inspectPlaylistChapterSource({
        playlistIndex: 0,
        index: 4,
        handle: 'flac-handle',
        path: 'E:\\Music\\album.flac|subsong:1',
        subsong: 1
    }, { getSdk: () => sdk });

    assert.equal(result.status, 'detected');
    assert.equal(result.identity.subsong, 1);
    assert.equal(result.sources.length, 1);
    assert.equal(result.sources[0].kind, 'external-cue');
    assert.equal(result.sources[0].match, 'exact');
    assert.equal(result.sources[0].readOnly, false);
    assert.equal(result.sources[0].originalBytes instanceof Uint8Array, true);
    assert.equal(result.sources[0].mediaPath, 'E:\\Music\\album.flac');
    assert.equal(result.sources[0].playlistIndex, 0);
    assert.equal(result.sources[0].playlistItemIndex, 4);
    assert.equal(result.sources[0].chapters.length, 2);
    assert.equal(result.sources[0].chapters[1].title, 'Main');
    assert.equal(result.sources[0].chapters.every((chapter) => chapter.canEditSubsongTags), true);
    assert.equal(result.sources[0].chapters[0].mediaPath, 'E:\\Music\\album.flac');
    assert.equal(result.sources[0].editableInStage, '5.7.4');
    assert.equal(calls.listedPaths.length, 1);
    assert.equal(calls.readPaths[0].options.encoding, 'binary');
});

test('uses the SDK binary reader and attaches the lossless CUE document model', async () => {
    const cuePath = 'E:\\Music\\binary.cue';
    const cue = [
        'FILE "binary.flac" WAVE',
        '  TRACK 01 AUDIO',
        '    TITLE "Binary source"',
        '    INDEX 01 00:00:00',
        '    REM KEEP untouched'
    ].join('\r\n');
    const { sdk } = createSdk({ cueFiles: ['binary.cue'] });
    sdk.file.readBinary = async (path) => {
        assert.equal(path, cuePath);
        return new TextEncoder().encode(cue);
    };

    const result = await inspectPlaylistChapterSource({
        path: 'E:\\Music\\binary.flac'
    }, { getSdk: () => sdk });

    const source = result.sources.find((entry) => entry.kind === 'external-cue');
    assert.ok(source.cueDocument);
    assert.equal(source.cueDocument.encoding, 'UTF-8');
    assert.equal(source.cueDocument.tracks[0].title, 'Binary source');
    assert.equal(source.cueDocument.fileReferences[0].fileName, 'binary.flac');
    assert.equal(source.cueDocument.validation.valid, true);
    assert.equal(source.readOnly, true);
});

test('keeps multiple matching CUE files marked as ambiguous', async () => {
    const first = 'E:\\Music\\first.cue';
    const second = 'E:\\Music\\second.cue';
    const cue = 'FILE "track.flac" WAVE\n TRACK 01 AUDIO\n INDEX 01 00:00:00';
    const { sdk } = createSdk({
        cueFiles: ['first.cue', 'second.cue'],
        cueContents: { [first]: cue, [second]: cue }
    });

    const result = await inspectPlaylistChapterSource({
        path: 'E:\\Music\\track.flac'
    }, { getSdk: () => sdk });

    assert.equal(result.sources.length, 2);
    assert.ok(result.sources.every((source) => source.ambiguous));
});

test('marks embedded FLAC CUESHEET as unconfirmed until the native reader exists', async () => {
    const { sdk } = createSdk();
    const result = await inspectPlaylistChapterSource({
        path: 'E:\\Music\\album.flac'
    }, { getSdk: () => sdk });

    const source = result.sources.find((entry) => entry.kind === 'flac-embedded-cuesheet');
    assert.ok(source);
    assert.equal(source.status, 'reader-pending');
    assert.equal(source.confirmed, false);
    assert.equal(result.status, 'candidate-only');
    assert.equal(source.editableInStage, '5.8');
});

test('reads ID3v2 MP3 CHAP and CTOC through the Bridge using playlist coordinates', async () => {
    const { sdk, calls } = createSdk();
    const bridgeCalls = [];
    const result = await inspectPlaylistChapterSource({
        playlistIndex: 3,
        index: 14,
        handle: 'mp3-handle',
        path: 'E:\\Audio\\audiobook.mp3'
    }, {
        getSdk: () => sdk,
        readMp3Chapters: async (playlistIndex, itemIndex) => {
            bridgeCalls.push({ playlistIndex, itemIndex });
            return {
                format: 'mp3',
                status: 'chapters',
                id3MajorVersion: 4,
                tagSizeBytes: 4096,
                maximumTagSizeBytes: 16 * 1024 * 1024,
                truncated: false,
                chapters: [{
                    elementId: 'ch1',
                    startTimeMs: 1250,
                    endTimeMs: 60000,
                    startOffsetBytes: 4000,
                    endOffsetBytes: 9000,
                    title: 'Opening chapter',
                    description: 'Opening description'
                }],
                tablesOfContents: [{
                    elementId: 'root',
                    title: 'Contents',
                    topLevel: true,
                    ordered: true,
                    childElementIds: ['ch1']
                }]
            };
        }
    });

    const source = result.sources.find((entry) => entry.kind === 'mp3-id3v2');
    assert.deepEqual(bridgeCalls, [{ playlistIndex: 3, itemIndex: 14 }]);
    assert.equal(source.status, 'chapters');
    assert.equal(source.confirmed, true);
    assert.equal(source.id3MajorVersion, 4);
    assert.equal(source.tagSizeBytes, 4096);
    assert.equal(source.chapters[0].startSeconds, 1.25);
    assert.equal(source.chapters[0].endSeconds, 60);
    assert.equal(source.chapters[0].title, 'Opening chapter');
    assert.equal(source.chapters[0].description, 'Opening description');
    assert.equal(source.tablesOfContents[0].ordered, true);
    assert.deepEqual(source.tablesOfContents[0].childElementIds, ['ch1']);
    assert.equal(source.readOnly, true);
});

test('does not report an unavailable MP3 Bridge endpoint as an MP3 without chapters', async () => {
    const { sdk } = createSdk();
    const result = await inspectPlaylistChapterSource({
        playlistIndex: 1,
        index: 8,
        path: 'E:\\Audio\\book.mp3'
    }, {
        getSdk: () => sdk,
        readMp3Chapters: async () => {
            const error = new Error('Bridge endpoint is not available.');
            error.code = 'ROUTE_NOT_FOUND';
            throw error;
        }
    });

    const source = result.sources.find((entry) => entry.kind === 'mp3-id3v2');
    assert.equal(source.status, 'bridge-unavailable');
    assert.equal(source.confirmed, false);
    assert.equal(source.errorCode, 'ROUTE_NOT_FOUND');
    assert.match(source.error, /not available/i);
    assert.equal(result.status, 'candidate-only');
});

test('reads MP4/MKV chapters from the selected path, preserving source order and editions', async () => {
    const { sdk, calls } = createSdk({
        containerInfo: {
            success: true,
            recognized: true,
            container: 'matroska',
            duration: 180,
            tracks: [{ id: '1', type: 'video' }],
            chapters: [
                { title: 'Second in timeline order', start: 90, end: 120, edition: 1, subsong: 2 },
                { title: 'First in timeline order', start: 0, end: 90, edition: 0, subsong: 1 }
            ]
        }
    });

    const result = await inspectPlaylistChapterSource({
        index: 2,
        path: 'E:\\Video\\movie.mkv|subsong:1',
        subsong: 1
    }, { getSdk: () => sdk });

    const source = result.sources.find((entry) => entry.kind === 'container');
    assert.equal(calls.containerPaths[0], 'E:\\Video\\movie.mkv');
    assert.equal(source.container, 'matroska');
    assert.equal(source.status, 'chapters');
    assert.deepEqual(source.chapters.map((chapter) => chapter.title), [
        'Second in timeline order',
        'First in timeline order'
    ]);
    assert.equal(source.chapters[0].edition, 1);
    assert.equal(source.chapters[0].subsong, 2);
    assert.equal(source.editableInStage, '5.9');
});

test('distinguishes a valid container with no chapters from an omitted chapter structure', async () => {
    const emptySdk = createSdk({
        containerInfo: { success: true, recognized: true, container: 'mp4', chapters: [], tracks: [] }
    }).sdk;
    const omittedSdk = createSdk({
        containerInfo: { success: true, recognized: true, container: 'mp4', tracks: [] }
    }).sdk;

    const empty = await inspectPlaylistChapterSource({
        path: 'E:\\Video\\empty.mp4'
    }, { getSdk: () => emptySdk });
    const omitted = await inspectPlaylistChapterSource({
        path: 'E:\\Video\\omitted.mp4'
    }, { getSdk: () => omittedSdk });

    assert.equal(empty.sources[0].status, 'empty');
    assert.equal(omitted.sources[0].status, 'structure-omitted');
});

test('does not treat a malformed container response as a container without chapters', async () => {
    const { sdk } = createSdk({
        containerInfo: {
            success: false,
            recognized: true,
            code: 'OPERATION_FAILED',
            error: 'Malformed chapter structure'
        }
    });

    const result = await inspectPlaylistChapterSource({
        path: 'E:\\Video\\broken.mp4'
    }, { getSdk: () => sdk });

    assert.equal(result.sources[0].status, 'read-error');
    assert.equal(result.sources[0].errorCode, 'OPERATION_FAILED');
});

test('enables CUE subsong tags only for TRACK entries that reference the selected physical file', async () => {
    const cuePath = 'E:\\Music\\multi.cue';
    const cue = [
        'FILE "disc-a.flac" WAVE',
        '  TRACK 01 AUDIO',
        '    TITLE "A" ',
        '    INDEX 01 00:00:00',
        'FILE "disc-b.flac" WAVE',
        '  TRACK 02 AUDIO',
        '    TITLE "B"',
        '    INDEX 01 00:00:00'
    ].join('\n');
    const { sdk } = createSdk({
        cueFiles: ['multi.cue'],
        cueContents: { [cuePath]: cue }
    });

    const result = await inspectPlaylistChapterSource({
        playlistIndex: 2,
        index: 5,
        handle: 'disc-a-handle',
        path: 'E:\\Music\\disc-a.flac|subsong:1',
        subsong: 1
    }, { getSdk: () => sdk });

    const source = result.sources.find((entry) => entry.kind === 'external-cue');
    assert.equal(source.chapters.length, 2);
    assert.equal(source.chapters[0].canEditSubsongTags, true);
    assert.equal(source.chapters[0].canEmbedCuesheet, true);
    assert.equal(source.chapters[0].cueTrackId, source.cueDocument.tracks[0].id);
    assert.equal(source.chapters[0].cueFileId, source.cueDocument.tracks[0].fileId);
    assert.equal(source.chapters[0].mediaPath, 'E:\\Music\\disc-a.flac');
    assert.equal(source.chapters[1].canEditSubsongTags, false);
    assert.equal(source.chapters[1].canEmbedCuesheet, false);
    assert.equal(source.chapters[1].mediaPath, 'E:\\Music\\disc-b.flac');
});

test('flags an MP4 subsong when the container reader declares no chapters', async () => {
    const { sdk, calls } = createSdk({
        containerInfo: {
            success: true,
            recognized: true,
            container: 'mp4',
            chapters: [],
            tracks: [{ id: '1', type: 'video' }]
        }
    });

    const result = await inspectPlaylistChapterSource({
        index: 2,
        path: 'file://E:/Video/movie.mp4',
        absolutePath: 'E:\\Video\\movie.mp4',
        handle: 'E:\\Video\\movie.mp4|subsong:2',
        subsong: 2
    }, { getSdk: () => sdk });

    const source = result.sources.find((entry) => entry.kind === 'container');
    assert.equal(calls.containerPaths[0], 'E:\\Video\\movie.mp4');
    assert.equal(source.status, 'subsong-mismatch');
    assert.equal(source.subsong, 2);
    assert.match(source.readOnlyReason, /identifica esta pista como subsong 2/i);
});
