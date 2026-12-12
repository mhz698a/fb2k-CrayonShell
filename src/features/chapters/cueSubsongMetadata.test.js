import test from 'node:test';
import assert from 'node:assert/strict';
import {
    buildCueSubsongTagUpdates,
    createCueSubsongMetadataTarget,
    readCueSubsongMetadata,
    writeCueSubsongMetadata
} from './cueSubsongMetadata.js';

const TIMESTAMPS = {
    timestamps: {
        creationTime: { readable: true, unixMilliseconds: 1700000000000 },
        lastAccessTime: { readable: true, unixMilliseconds: 1700000001000 },
        lastWriteTime: { readable: true, unixMilliseconds: 1700000002000 }
    }
};

test('maps a CUE TRACK number to the SDK 1-based subsong path and playlist date coordinates', () => {
    assert.deepEqual(createCueSubsongMetadataTarget({
        mediaPath: 'E:\\Music\\album.flac',
        trackNumber: '02',
        playlistIndex: 1,
        playlistItemIndex: 7
    }), {
        mediaPath: 'E:\\Music\\album.flac',
        path: 'E:\\Music\\album.flac|subsong:2',
        subsong: 2,
        playlistIndex: 1,
        playlistItemIndex: 7
    });
});

test('refuses a CUE file path, virtual path, invalid track index or missing playlist row', () => {
    assert.throws(
        () => createCueSubsongMetadataTarget({
            mediaPath: 'E:\\Music\\album.cue',
            trackNumber: 1,
            playlistIndex: 0,
            playlistItemIndex: 0
        }),
        { code: 'CUE_SUBSONG_MEDIA_PATH_REQUIRED' }
    );
    assert.throws(
        () => createCueSubsongMetadataTarget({
            mediaPath: 'https://example.test/album.flac',
            trackNumber: 1,
            playlistIndex: 0,
            playlistItemIndex: 0
        }),
        { code: 'CUE_SUBSONG_PATH_INVALID' }
    );
    assert.throws(
        () => createCueSubsongMetadataTarget({
            mediaPath: 'E:\\Music\\album.flac',
            trackNumber: 0,
            playlistIndex: 0,
            playlistItemIndex: 0
        }),
        { code: 'CUE_SUBSONG_INDEX_INVALID' }
    );
    assert.throws(
        () => createCueSubsongMetadataTarget({
            mediaPath: 'E:\\Music\\album.flac',
            trackNumber: 1,
            playlistIndex: null,
            playlistItemIndex: 0
        }),
        { code: 'TIMESTAMP_COORDINATES_UNAVAILABLE' }
    );
});

test('reads foobar2000-resolved external CUE subsong tags and normalizes only supported editor fields', async () => {
    let requestedPath = '';
    const tags = await readCueSubsongMetadata({
        metadata: {
            async read(path) {
                requestedPath = path;
                return {
                    success: true,
                    tags: {
                        title: 'Opening',
                        ARTIST: ['Artist A', 'Artist B'],
                        GENRE: 'Ambient',
                        UNSUPPORTED_VENDOR_TAG: 'kept out of editor'
                    }
                };
            }
        }
    }, {
        path: 'E:\\Music\\album.flac|subsong:1'
    });

    assert.equal(requestedPath, 'E:\\Music\\album.flac|subsong:1');
    assert.deepEqual(tags.TITLE, ['Opening']);
    assert.deepEqual(tags.ARTIST, ['Artist A', 'Artist B']);
    assert.deepEqual(tags.GENRE, ['Ambient']);
    assert.equal(Object.hasOwn(tags, 'UNSUPPORTED_VENDOR_TAG'), false);
});

test('builds only changed standard tag fields and preserves multivalue order', () => {
    const updates = buildCueSubsongTagUpdates({
        TITLE: 'New title',
        ARTIST: 'First artist\nSecond artist',
        GENRE: 'Ambient, Electronic'
    }, {
        TITLE: ['Old title'],
        ARTIST: ['First artist', 'Second artist'],
        GENRE: ['Ambient']
    });

    assert.deepEqual(updates, {
        TITLE: ['New title'],
        GENRE: ['Ambient, Electronic']
    });
});

test('waits for metadata:writeComplete before restoring and verifying the three Windows dates', async () => {
    const calls = [];
    const target = {
        mediaPath: 'E:\\Music\\album.flac',
        path: 'E:\\Music\\album.flac|subsong:2',
        subsong: 2,
        playlistIndex: 1,
        playlistItemIndex: 7
    };
    const sdk = {
        handler: null,
        on(eventName, callback) {
            calls.push(['subscribe', eventName]);
            sdk.handler = callback;
            return () => calls.push(['unsubscribe']);
        },
        metadata: {
            async write(path, tags) {
                calls.push(['write', path, tags]);
                queueMicrotask(() => sdk.handler({
                    operation: 'write',
                    path,
                    subsong: 2,
                    success: true,
                    status: 'success',
                    code: 0
                }));
                return { success: true, dispatched: true };
            }
        }
    };

    const result = await writeCueSubsongMetadata({
        sdk,
        target,
        tags: { TITLE: ['New title'] },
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
    assert.equal(calls.find((call) => call[0] === 'write')[1], target.path);
    assert.deepEqual(calls.find((call) => call[0] === 'restore-timestamps'), [
        'restore-timestamps',
        1,
        7,
        {
            creationTime: 1700000000000,
            lastAccessTime: 1700000001000,
            lastWriteTime: 1700000002000
        }
    ]);
});

test('does not dispatch a subsong write when the original Windows timestamps cannot be read', async () => {
    let writeCalled = false;
    const sdk = {
        on: () => () => {},
        metadata: {
            async write() {
                writeCalled = true;
                return { success: true, dispatched: true };
            }
        }
    };

    await assert.rejects(
        writeCueSubsongMetadata({
            sdk,
            target: {
                path: 'E:\\Music\\album.flac|subsong:1',
                subsong: 1,
                playlistIndex: 0,
                playlistItemIndex: 0
            },
            tags: { TITLE: ['New title'] },
            readTimestamps: async () => ({
                timestamps: {
                    ...TIMESTAMPS.timestamps,
                    lastWriteTime: { readable: false, unixMilliseconds: null }
                }
            }),
            restoreTimestamps: async () => {}
        }),
        { code: 'TIMESTAMP_SNAPSHOT_UNAVAILABLE' }
    );
    assert.equal(writeCalled, false);
});

test('does not accept fields outside the established CrayonShell track-tag set', async () => {
    await assert.rejects(
        writeCueSubsongMetadata({
            sdk: {},
            target: {},
            tags: { PRIVATE_FIELD: ['value'] },
            readTimestamps: async () => TIMESTAMPS,
            restoreTimestamps: async () => {}
        }),
        { code: 'CUE_SUBSONG_FIELD_UNSUPPORTED' }
    );
});
