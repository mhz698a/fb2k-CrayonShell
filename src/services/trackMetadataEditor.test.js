import test from 'node:test';
import assert from 'node:assert/strict';
import {
    buildTrackMetadataReadPath,
    buildTrackTagWritePayload,
    createMetadataChangedWaiter,
    createMetadataWriteCompletionWaiter,
    matchesMetadataChanged,
    matchesMetadataWriteComplete,
    normalizeTrackTagMetadata,
    readTrackTagMetadata,
    readTrackTagMetadataForDisplay,
    parseTrackTagEditorValue,
    verifyTrackTagWritePayload,
    writeTrackMetadataWithPreservedDates
} from './trackMetadataEditor.js';

const MP4_PATH = ['E:', 'Music', 'Album.m4a'].join(String.fromCharCode(92));

const TIMESTAMPS = {
    timestamps: {
        creationTime: { readable: true, unixMilliseconds: 1700000000000 },
        lastAccessTime: { readable: true, unixMilliseconds: 1700000001000 },
        lastWriteTime: { readable: true, unixMilliseconds: 1700000002000 },
        changeTime: { readable: true, unixMilliseconds: 1700000003000 }
    }
};

test('normalizes file URIs to native metadata paths and preserves the subsong selector', () => {
    assert.equal(buildTrackMetadataReadPath('', 0), '');
    assert.equal(buildTrackMetadataReadPath('file://E:/Music/Album.m4a', 0), 'E:\\Music\\Album.m4a');
    assert.equal(buildTrackMetadataReadPath('file://E:/Music/Album.m4a', 3), 'E:\\Music\\Album.m4a|subsong:3');
    assert.equal(buildTrackMetadataReadPath('file:///E:/Music/Album.m4a|subsong:3', 3), 'E:\\Music\\Album.m4a|subsong:3');
    assert.equal(buildTrackMetadataReadPath('file://localhost/E:/Music/Album.m4a', 0), 'E:\\Music\\Album.m4a');
});

test('reads MP4 chapter tags directly from the file and preserves the selected subsong', async () => {
    const subsongPath = buildTrackMetadataReadPath(MP4_PATH, 4);
    let rawReadPath = '';
    let cachedReadCalled = false;

    const sdk = {
        metadata: {
            async read() {
                cachedReadCalled = true;
                return { success: true, tags: { ALBUM: 'Stale cached album' } };
            },
            async readRaw(path) {
                rawReadPath = path;
                return {
                    success: true,
                    source: 'file',
                    tags: {
                        TITLE: 'Actual chapter title',
                        ARTIST: ['Video artist'],
                        TRACKNUMBER: '4'
                    }
                };
            }
        }
    };

    const result = await readTrackTagMetadataForDisplay(sdk, subsongPath);

    assert.equal(rawReadPath, subsongPath);
    assert.equal(cachedReadCalled, false);
    assert.equal(result.source, 'file');
    assert.equal(result.verificationSource, 'metadata.readRaw');
    assert.deepEqual(result.tags.TITLE, ['Actual chapter title']);
    assert.deepEqual(result.tags.ARTIST, ['Video artist']);
    assert.deepEqual(result.tags.ALBUM, []);
    assert.deepEqual(result.verificationTags.TITLE, 'Actual chapter title');
    assert.equal(result.rawReadError, null);
});

test('recovers MP4 tags from metadata.readByPath when successful raw read returns no tags', async () => {
    const calls = [];
    const sdk = {
        metadata: {
            async readRaw(path) {
                calls.push(['raw', path]);
                return { success: true, source: 'file', tags: {}, info: { codec: 'H.264' } };
            },
            async readByPath(path) {
                calls.push(['flat', path]);
                return {
                    success: true,
                    path,
                    TITLE: 'The Rite of Spring',
                    ARTIST: 'Igor Stravinsky',
                    ALBUM: 'Fantasia',
                    DURATION: '32.100'
                };
            },
            async read() {
                throw new Error('Structured cache must not run after flat recovery succeeds');
            }
        }
    };

    const result = await readTrackTagMetadataForDisplay(sdk, MP4_PATH);

    assert.deepEqual(calls.map(([kind]) => kind), ['raw', 'flat']);
    assert.equal(result.source, 'host-flat');
    assert.equal(result.displayFallback, true);
    assert.equal(result.verificationTags, null);
    assert.equal(result.verificationSource, '');
    assert.deepEqual(result.tags.TITLE, ['The Rite of Spring']);
    assert.deepEqual(result.tags.ARTIST, ['Igor Stravinsky']);
    assert.deepEqual(result.tags.ALBUM, ['Fantasia']);
    assert.equal(result.cachedTagNames.includes('DURATION'), true);
    assert.equal(result.rawReadError, null);
});

test('accepts a successful empty metadata read without raising a read failure', async () => {
    const sdk = {
        metadata: {
            async readRaw() {
                return { success: true, source: 'file', tags: {} };
            },
            async read() {
                return { success: true, tags: {} };
            }
        }
    };

    const result = await readTrackTagMetadataForDisplay(sdk, MP4_PATH);

    assert.equal(result.source, 'file');
    assert.equal(result.displayFallback, true);
    assert.deepEqual(result.tags.TITLE, []);
    assert.deepEqual(result.verificationTags, {});
    assert.deepEqual(result.rawTagNames, []);
    assert.deepEqual(result.cachedTagNames, []);
    assert.equal(result.rawReadError, null);
    assert.equal(result.cachedReadError, null);
});

test('preserves an existing native subsong suffix when the row omits its subsong index', () => {
    const chapterPath = MP4_PATH + '|subsong:4';
    assert.equal(buildTrackMetadataReadPath(chapterPath), chapterPath);
    assert.equal(buildTrackMetadataReadPath(chapterPath, null), chapterPath);
    assert.equal(buildTrackMetadataReadPath(chapterPath, undefined), chapterPath);
    assert.equal(buildTrackMetadataReadPath(chapterPath, 0), chapterPath);
    assert.equal(
        buildTrackMetadataReadPath(MP4_PATH + '#3'),
        MP4_PATH + '|subsong:3'
    );
});

test('normalizes single and multivalue tags without changing value order', () => {
    assert.deepEqual(normalizeTrackTagMetadata({
        title: 'Song',
        ARTIST: ['First', 'Second'],
        GENRE: ['Ambient', 'Electronic']
    }), {
        TITLE: ['Song'],
        ARTIST: ['First', 'Second'],
        ALBUM: [],
        'ALBUM ARTIST': [],
        DATE: [],
        TRACKNUMBER: [],
        TOTALTRACKS: [],
        DISCNUMBER: [],
        TOTALDISCS: [],
        GENRE: ['Ambient', 'Electronic'],
        COMPOSER: [],
        COMMENT: []
    });
});

test('reads initial tag metadata directly from the file and normalizes MP4 atoms', async () => {
    let cachedReadCalled = false;
    const sdk = {
        metadata: {
            async read() {
                cachedReadCalled = true;
                throw new Error('The cached metadb read must not be used');
            },
            async readRaw(path) {
                assert.equal(path, MP4_PATH);
                return {
                    success: true,
                    source: 'file',
                    tags: {
                        '©nam': 'Raw MP4 title',
                        '©ART': ['Artist A', 'Artist B'],
                        trkn: '2/9',
                        disk: '1/2'
                    }
                };
            }
        }
    };

    const result = await readTrackTagMetadata(sdk, MP4_PATH);

    assert.equal(cachedReadCalled, false);
    assert.equal(result.source, 'file');
    assert.equal(result.tags.TITLE[0], 'Raw MP4 title');
    assert.deepEqual(result.tags.ARTIST, ['Artist A', 'Artist B']);
    assert.deepEqual(result.tags.TRACKNUMBER, ['2']);
    assert.deepEqual(result.tags.TOTALTRACKS, ['9']);
    assert.deepEqual(result.tags.DISCNUMBER, ['1']);
    assert.deepEqual(result.tags.TOTALDISCS, ['2']);
    assert.equal(result.rawTags.trkn, '2/9');
});

test('does not fill missing file tags with stale cached MP4 metadata after a direct read', async () => {
    let cachedReadCalled = false;
    const sdk = {
        metadata: {
            async read() {
                cachedReadCalled = true;
                return {
                    success: true,
                    tags: {
                        TITLE: 'Cached title',
                        ARTIST: ['Cached artist'],
                        ALBUM: 'Cached album'
                    }
                };
            },
            async readRaw() {
                return {
                    success: true,
                    source: 'file',
                    tags: {
                        '©nam': 'Direct MP4 title'
                    }
                };
            }
        }
    };

    const result = await readTrackTagMetadataForDisplay(sdk, MP4_PATH);

    assert.equal(cachedReadCalled, false);
    assert.equal(result.source, 'file');
    assert.equal(result.verificationSource, 'metadata.readRaw');
    assert.deepEqual(result.verificationTags['©nam'], 'Direct MP4 title');
    assert.deepEqual(result.tags.TITLE, ['Direct MP4 title']);
    assert.deepEqual(result.tags.ARTIST, []);
    assert.deepEqual(result.tags.ALBUM, []);
    assert.equal(result.rawReadError, null);
});

test('verifies an MP4 chapter from direct file metadata without consulting the host cache', async () => {
    const chapterPath = buildTrackMetadataReadPath(MP4_PATH, 2);
    const sdk = {
        metadata: {
            async read() {
                throw new Error('The host cache must not be consulted after a successful raw read');
            },
            async readRaw(path) {
                assert.equal(path, chapterPath);
                return {
                    success: true,
                    source: 'file',
                    tags: {
                        TITLE: 'Updated chapter title',
                        ARTIST: 'Updated chapter artist'
                    }
                };
            }
        }
    };

    const result = await readTrackTagMetadataForDisplay(sdk, chapterPath);
    assert.equal(result.verificationSource, 'metadata.readRaw');
    assert.deepEqual(result.tags.TITLE, ['Updated chapter title']);
    assert.deepEqual(
        verifyTrackTagWritePayload(result.verificationTags, {
            TITLE: ['Updated chapter title']
        }),
        []
    );
});

test('uses cached subsong tags only as a display fallback when direct file reading fails', async () => {
    const chapterPath = buildTrackMetadataReadPath(MP4_PATH, 3);
    const calls = [];
    const sdk = {
        metadata: {
            async read(path) {
                calls.push(['cached', path]);
                return { success: true, tags: { TITLE: 'Cached chapter title' } };
            },
            async readRaw(path) {
                calls.push(['raw', path]);
                return { success: false, code: 'OPERATION_FAILED', error: 'Direct MP4 read failed' };
            }
        }
    };

    const result = await readTrackTagMetadataForDisplay(sdk, chapterPath);
    assert.deepEqual(calls.map(([kind]) => kind), ['raw', 'cached']);
    assert.equal(result.source, 'host-cache');
    assert.equal(result.verificationTags, null);
    assert.deepEqual(result.tags.TITLE, ['Cached chapter title']);
    assert.match(result.rawReadError.message, /Direct MP4 read failed/);
});

test('shows cached tags when direct raw file reading fails', async () => {
    const sdk = {
        metadata: {
            async read() {
                return {
                    success: true,
                    tags: {
                        TITLE: 'Cached MP4 title',
                        ARTIST: 'Cached artist'
                    }
                };
            },
            async readRaw() {
                return { success: false, error: 'Raw file read failed' };
            }
        }
    };

    const result = await readTrackTagMetadataForDisplay(sdk, MP4_PATH);

    assert.equal(result.source, 'host-cache');
    assert.equal(result.verificationTags, null);
    assert.deepEqual(result.tags.TITLE, ['Cached MP4 title']);
    assert.deepEqual(result.tags.ARTIST, ['Cached artist']);
    assert.match(result.rawReadError.message, /Raw file read failed/);
});

test('does not fall back to cached metadata when direct file read fails', async () => {
    let cachedReadCalled = false;
    const sdk = {
        metadata: {
            async read() {
                cachedReadCalled = true;
                return { success: true, tags: { TITLE: 'stale value' } };
            },
            async readRaw() {
                return { success: false, error: 'Raw file read failed' };
            }
        }
    };

    await assert.rejects(
        readTrackTagMetadata(sdk, MP4_PATH),
        (error) => error.code === 'METADATA_RAW_READ_FAILED'
            && /Raw file read failed/.test(error.message)
    );
    assert.equal(cachedReadCalled, false);
});

test('normalizes MP4 atom aliases into the canonical tag editor fields', () => {
    const normalized = normalizeTrackTagMetadata({
        '©nam': 'MP4 title',
        '©ART': ['Primary artist'],
        '©alb': 'MP4 album',
        aART: 'Album artist',
        '©day': '2024-05-12',
        trkn: '3/12',
        disk: '2/4',
        '©gen': ['Ambient', 'Electronic'],
        '©wrt': 'Composer',
        '©cmt': 'MP4 comment'
    });

    assert.deepEqual(normalized, {
        TITLE: ['MP4 title'],
        ARTIST: ['Primary artist'],
        ALBUM: ['MP4 album'],
        'ALBUM ARTIST': ['Album artist'],
        DATE: ['2024-05-12'],
        TRACKNUMBER: ['3'],
        TOTALTRACKS: ['12'],
        DISCNUMBER: ['2'],
        TOTALDISCS: ['4'],
        GENRE: ['Ambient', 'Electronic'],
        COMPOSER: ['Composer'],
        COMMENT: ['MP4 comment']
    });
});

test('normalizes no-space and iTunes freeform aliases, preferring canonical fields', () => {
    const normalized = normalizeTrackTagMetadata({
        ALBUMARTIST: 'Alias artist',
        '----:com.apple.iTunes:ALBUMARTIST': 'Freeform artist',
        'ALBUM ARTIST': 'Canonical artist',
        YEAR: '2023'
    });

    assert.deepEqual(normalized['ALBUM ARTIST'], ['Canonical artist']);
    assert.deepEqual(normalized.DATE, ['2023']);
});

test('MP4 aliases produce only real tag changes and pass direct-read verification', () => {
    const original = normalizeTrackTagMetadata({
        '©nam': 'Old title',
        '©ART': 'Artist',
        '©alb': 'Album',
        aART: 'Album artist'
    });
    const drafts = {
        ...original,
        TITLE: ['New title']
    };
    const updates = buildTrackTagWritePayload(drafts, original);

    assert.deepEqual(updates, { TITLE: ['New title'] });
    assert.deepEqual(
        verifyTrackTagWritePayload({ '©nam': 'New title' }, updates),
        []
    );
    assert.deepEqual(
        verifyTrackTagWritePayload({ '©nam': 'Old title' }, updates),
        [{ key: 'TITLE', expected: ['New title'], actual: ['Old title'] }]
    );
});

test('lee y escribe los campos TOTALTRACKS y TOTALDISCS', () => {
    const normalized = normalizeTrackTagMetadata({
        totaltracks: '12',
        TOTALDISCS: ['2']
    });
    assert.deepEqual(normalized.TOTALTRACKS, ['12']);
    assert.deepEqual(normalized.TOTALDISCS, ['2']);

    const updates = buildTrackTagWritePayload({
        TOTALTRACKS: ['13'],
        TOTALDISCS: ['3']
    }, {
        TOTALTRACKS: ['12'],
        TOTALDISCS: ['2']
    });
    assert.deepEqual(updates, {
        TOTALTRACKS: ['13'],
        TOTALDISCS: ['3']
    });
});

test('uses one editor line per value and never splits commas or semicolons', () => {
    assert.deepEqual(
        parseTrackTagEditorValue('Artist, with comma\nArtist; with semicolon\nSecond'),
        ['Artist, with comma', 'Artist; with semicolon', 'Second']
    );
});

test('builds only changed tag fields and uses null to remove an empty tag', () => {
    const updates = buildTrackTagWritePayload({
        TITLE: ['New title'],
        ARTIST: ['Artist A', 'Artist B'],
        ALBUM: [],
        GENRE: ['Ambient']
    }, {
        TITLE: ['Old title'],
        ARTIST: ['Artist A', 'Artist B'],
        ALBUM: ['Album'],
        GENRE: ['Ambient']
    });

    assert.deepEqual(updates, {
        TITLE: ['New title'],
        ALBUM: null
    });
});

test('matches write completion only for the requested file and subsong', () => {
    const path = 'E:\\Music\\Album.cue|subsong:2';
    assert.equal(matchesMetadataWriteComplete({
        operation: 'write',
        path: 'e:/music/album.cue|subsong:2',
        subsong: 2
    }, path, 2), true);
    assert.equal(matchesMetadataWriteComplete({
        operation: 'removeTag',
        path,
        subsong: 2
    }, path, 2), false);
    assert.equal(matchesMetadataWriteComplete({
        operation: 'write',
        path,
        subsong: 1
    }, path, 2), false);
    const chapterPath = MP4_PATH + '|subsong:4';
    assert.equal(matchesMetadataWriteComplete({
        operation: 'write',
        path: chapterPath,
        subsong: 4
    }, chapterPath, null), true);
    assert.equal(matchesMetadataWriteComplete({
        operation: 'write',
        path: chapterPath,
        subsong: 4
    }, chapterPath, 0), true);
    assert.equal(matchesMetadataWriteComplete({
        operation: 'write',
        path: 'E:\\Music\\Other.cue|subsong:2',
        subsong: 2
    }, path, 2), false);
});

test('matches metadb:changed only for the exact file and subsong handle', () => {
    const chapterPath = MP4_PATH + '|subsong:4';
    assert.equal(matchesMetadataChanged({
        handles: ['e:/music/album.m4a|subsong:4']
    }, chapterPath), true);
    assert.equal(matchesMetadataChanged({
        handles: ['E:\\Music\\Album.m4a|subsong:3']
    }, chapterPath), false);
    assert.equal(matchesMetadataChanged({
        handles: [],
        tracks: [{ handle: 'E:\\Music\\Album.m4a|subsong:4' }]
    }, chapterPath), true);
    assert.equal(matchesMetadataChanged({
        handles: ['E:\\Music\\Other.m4a|subsong:4']
    }, chapterPath), false);
});

test('metadb:changed waiter resolves for the selected handle and unsubscribes', async () => {
    let handler;
    let removed = false;
    const waiter = createMetadataChangedWaiter({
        on(eventName, callback) {
            assert.equal(eventName, 'metadb:changed');
            handler = callback;
            return () => { removed = true; };
        }
    }, MP4_PATH + '|subsong:2', { timeoutMs: 1_000 });

    handler({ handles: [MP4_PATH + '|subsong:1'] });
    handler({ handles: [MP4_PATH + '|subsong:2'] });

    const result = await waiter.promise;
    assert.equal(result.handles[0], MP4_PATH + '|subsong:2');
    assert.equal(removed, true);
    waiter.dispose();
});

test('waiter ignores unrelated completion events and resolves the matching write', async () => {
    let handler;
    let removed = false;
    const waiter = createMetadataWriteCompletionWaiter({
        on(eventName, callback) {
            assert.equal(eventName, 'metadata:writeComplete');
            handler = callback;
            return () => { removed = true; };
        }
    }, 'E:\\Music\\Track.flac', 0, { timeoutMs: 1000 });

    handler({ operation: 'write', path: 'E:\\Music\\Other.flac', subsong: 0, success: true });
    handler({ operation: 'write', path: 'E:\\Music\\Track.flac', subsong: 0, success: true });

    const result = await waiter.promise;
    assert.equal(result.success, true);
    assert.equal(removed, true);
    waiter.dispose();
});

test('waiter resolves a chapter write when the path suffix supplies the missing subsong', async () => {
    const chapterPath = MP4_PATH + '|subsong:4';
    let handler;
    const waiter = createMetadataWriteCompletionWaiter({
        on(_eventName, callback) {
            handler = callback;
            return () => {};
        }
    }, chapterPath, null, { timeoutMs: 1000 });

    handler({
        operation: 'write',
        path: chapterPath,
        subsong: 4,
        success: true,
        status: 'success'
    });

    const result = await waiter.promise;
    assert.equal(result.subsong, 4);
    waiter.dispose();
});

test('blocks tag writes when any original writable Windows timestamp is unavailable', async () => {
    let writeCalled = false;
    await assert.rejects(
        writeTrackMetadataWithPreservedDates({
            sdk: {
                on: () => () => {},
                metadata: {
                    write: async () => {
                        writeCalled = true;
                        return { success: true, dispatched: true };
                    }
                }
            },
            path: 'E:\\Music\\Track.flac',
            tags: { TITLE: ['Changed'] },
            playlistIndex: 0,
            itemIndex: 1,
            readTimestamps: async () => ({
                timestamps: {
                    ...TIMESTAMPS.timestamps,
                    lastAccessTime: { readable: false, unixMilliseconds: null }
                }
            }),
            restoreTimestamps: async () => {}
        }),
        (error) => error.code === 'TIMESTAMP_SNAPSHOT_UNAVAILABLE'
    );
    assert.equal(writeCalled, false);
});

test('waits for both metadata cache invalidation and native write completion before restoring Windows timestamps', async () => {
    const calls = [];
    const handlers = new Map();
    const sdk = {
        on(eventName, callback) {
            calls.push(['subscribe', eventName]);
            handlers.set(eventName, callback);
            return () => {
                calls.push(['unsubscribe', eventName]);
                if (handlers.get(eventName) === callback) handlers.delete(eventName);
            };
        },
        metadata: {
            async write(path, tags) {
                calls.push(['write', path, tags]);
                queueMicrotask(() => handlers.get('metadb:changed')?.({
                    handles: [path],
                    count: 1,
                    tracks: []
                }));
                queueMicrotask(() => handlers.get('metadata:writeComplete')?.({
                    operation: 'write',
                    path,
                    subsong: 0,
                    success: true,
                    status: 'success',
                    code: 0
                }));
                return { success: true, dispatched: true };
            }
        }
    };

    const result = await writeTrackMetadataWithPreservedDates({
        sdk,
        path: 'E:\\Music\\Track.flac',
        tags: { TITLE: ['New title'] },
        playlistIndex: 2,
        itemIndex: 5,
        metadbChangedTimeoutMs: 100,
        readTimestamps: async (...args) => {
            calls.push(['read-timestamps', ...args]);
            return TIMESTAMPS;
        },
        restoreTimestamps: async (...args) => {
            calls.push(['restore-timestamps', ...args]);
        }
    });

    assert.equal(result.tagsApplied, true);
    assert.equal(result.timestampsRestored, true);
    assert.equal(result.metadbChanged, true);
    assert.deepEqual(calls.map((call) => call[0]), [
        'read-timestamps',
        'subscribe',
        'subscribe',
        'write',
        'unsubscribe',
        'unsubscribe',
        'restore-timestamps'
    ]);
    assert.deepEqual(calls.find((call) => call[0] === 'restore-timestamps'), [
        'restore-timestamps',
        2,
        5,
        {
            creationTime: 1700000000000,
            lastAccessTime: 1700000001000,
            lastWriteTime: 1700000002000
        }
    ]);
});

test('reports when tags were written but timestamp restoration failed', async () => {
    const handlers = new Map();
    const sdk = {
        on(eventName, callback) {
            handlers.set(eventName, callback);
            return () => {
                if (handlers.get(eventName) === callback) handlers.delete(eventName);
            };
        },
        metadata: {
            async write(path) {
                queueMicrotask(() => handlers.get('metadb:changed')?.({
                    handles: [path],
                    count: 1,
                    tracks: []
                }));
                queueMicrotask(() => handlers.get('metadata:writeComplete')?.({
                    operation: 'write',
                    path,
                    subsong: 0,
                    success: true,
                    status: 'success',
                    code: 0
                }));
                return { success: true, dispatched: true };
            }
        }
    };

    await assert.rejects(
        writeTrackMetadataWithPreservedDates({
            sdk,
            path: 'E:\\Music\\Track.flac',
            tags: { TITLE: ['New title'] },
            playlistIndex: 0,
            itemIndex: 0,
            metadbChangedTimeoutMs: 100,
            readTimestamps: async () => TIMESTAMPS,
            restoreTimestamps: async () => {
                const error = new Error('Bridge offline');
                error.code = 'LOCAL_HTTP_FETCH_FAILED';
                throw error;
            }
        }),
        (error) => error.tagsApplied === true
            && error.timestampsRestored === false
            && error.metadbChanged === true
            && /Bridge offline/.test(error.message)
    );
});

test('does not restore timestamps when foobar2000 rejects the tag write', async () => {
    let restoreCalled = false;
    const sdk = {
        on: () => () => {},
        metadata: {
            write: async () => ({ success: false, code: 'NOT_SUPPORTED', error: 'Unsupported format' })
        }
    };

    await assert.rejects(
        writeTrackMetadataWithPreservedDates({
            sdk,
            path: 'E:\\Music\\Track.mkv',
            tags: { TITLE: ['New title'] },
            playlistIndex: 0,
            itemIndex: 0,
            readTimestamps: async () => TIMESTAMPS,
            restoreTimestamps: async () => { restoreCalled = true; }
        }),
        /Unsupported format/
    );
    assert.equal(restoreCalled, false);
});

test('returns without waiting when the SDK reports no tag changes', async () => {
    let restoreCalled = false;
    const sdk = {
        on: () => () => {},
        metadata: {
            write: async () => ({
                success: true,
                dispatched: false,
                note: 'No tags to update'
            })
        }
    };
    const result = await writeTrackMetadataWithPreservedDates({
        sdk,
        path: 'E:\\Music\\Track.flac',
        tags: { TITLE: ['Same title'] },
        playlistIndex: 0,
        itemIndex: 0,
        readTimestamps: async () => TIMESTAMPS,
        restoreTimestamps: async () => { restoreCalled = true; }
    });
    assert.equal(result.unchanged, true);
    assert.equal(restoreCalled, false);
});


test('preserves multiline Comment text as one tag value', () => {
    const comment = 'Title: A song\nArtist: An artist\nID: 12345';
    const updates = buildTrackTagWritePayload({
        COMMENT: comment
    }, {
        COMMENT: ['Existing comment']
    });
    assert.deepEqual(updates, { COMMENT: [comment] });
});
