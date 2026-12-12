import test from 'node:test';
import assert from 'node:assert/strict';
import {
    buildTrackTagWritePayload,
    createMetadataWriteCompletionWaiter,
    matchesMetadataWriteComplete,
    normalizeTrackTagMetadata,
    parseTrackTagEditorValue,
    writeTrackMetadataWithPreservedDates
} from './trackMetadataEditor.js';

const TIMESTAMPS = {
    timestamps: {
        creationTime: { readable: true, unixMilliseconds: 1700000000000 },
        lastAccessTime: { readable: true, unixMilliseconds: 1700000001000 },
        lastWriteTime: { readable: true, unixMilliseconds: 1700000002000 },
        changeTime: { readable: true, unixMilliseconds: 1700000003000 }
    }
};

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
    assert.equal(matchesMetadataWriteComplete({
        operation: 'write',
        path: 'E:\\Music\\Other.cue|subsong:2',
        subsong: 2
    }, path, 2), false);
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

test('waits for native write completion before restoring all three Windows timestamps', async () => {
    const calls = [];
    const sdk = {
        on(eventName, callback) {
            calls.push(['subscribe', eventName]);
            sdk.handler = callback;
            return () => calls.push(['unsubscribe']);
        },
        handler: null,
        metadata: {
            async write(path, tags) {
                calls.push(['write', path, tags]);
                queueMicrotask(() => sdk.handler({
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
    assert.deepEqual(calls.map((call) => call[0]), [
        'read-timestamps',
        'subscribe',
        'write',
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
    const sdk = {
        on(eventName, callback) {
            sdk.handler = callback;
            return () => {};
        },
        metadata: {
            async write(path) {
                queueMicrotask(() => sdk.handler({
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
            readTimestamps: async () => TIMESTAMPS,
            restoreTimestamps: async () => {
                const error = new Error('Bridge offline');
                error.code = 'LOCAL_HTTP_FETCH_FAILED';
                throw error;
            }
        }),
        (error) => error.tagsApplied === true
            && error.timestampsRestored === false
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
