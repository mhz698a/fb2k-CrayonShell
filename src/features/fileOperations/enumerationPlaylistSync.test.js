import test from 'node:test';
import assert from 'node:assert/strict';
import {
    replaceEnumerationPlaylistRows,
    restoreEnumerationPlaylistRows
} from './enumerationPlaylistSync.js';

function createPlaylistSdk(initialTracks, options = {}) {
    const tracks = initialTracks.slice();
    let insertCount = 0;
    let version = 'v0';
    return {
        tracks,
        sdk: {
            playlist: {
                async removeTracks(playlistIndex, indices, expectedVersion) {
                    assert.equal(playlistIndex, 0);
                    assert.equal(expectedVersion, version);
                    for (const index of indices.slice().sort((a, b) => b - a)) {
                        if (index < 0 || index >= tracks.length) {
                            return { success: false, error: 'INVALID_INDEX' };
                        }
                        tracks.splice(index, 1);
                    }
                    version = 'v' + (Number(version.slice(1)) + 1);
                    return { success: true, contentVersion: version };
                },
                async insertTracks(playlistIndex, index, entries, expectedVersion) {
                    assert.equal(playlistIndex, 0);
                    assert.equal(expectedVersion, version);
                    insertCount += 1;
                    if (typeof options.failInsert === 'function'
                        && options.failInsert({ index, entries, insertCount })) {
                        return { success: false, error: 'SIMULATED_INSERT_FAILURE' };
                    }
                    tracks.splice(index, 0, ...entries.map((entry) => ({
                        path: entry.path,
                        subsong: entry.subsong || 0
                    })));
                    version = 'v' + (Number(version.slice(1)) + 1);
                    return { success: true, contentVersion: version };
                }
            }
        }
    };
}

test('replaces all affected playlist rows from highest index to lowest without changing their positions', async () => {
    const playlist = createPlaylistSdk([
        { path: 'C:\\Music\\001. A.mp3', subsong: 0 },
        { path: 'C:\\Music\\002. B.mp3', subsong: 0 },
        { path: 'C:\\Music\\001. A.mp3', subsong: 0 },
        { path: 'C:\\Music\\003. C.mp3', subsong: 0 }
    ]);
    const progress = [];
    const updates = await replaceEnumerationPlaylistRows(playlist.sdk, 0, [
        {
            sourcePath: 'C:\\Music\\001. A.mp3',
            targetPath: 'C:\\Music\\002. A.mp3',
            rows: [
                { index: 0, subsong: 0, handle: 'a1' },
                { index: 2, subsong: 0, handle: 'a2' }
            ]
        },
        {
            sourcePath: 'C:\\Music\\002. B.mp3',
            targetPath: 'C:\\Music\\001. B.mp3',
            rows: [{ index: 1, subsong: 0, handle: 'b' }]
        }
    ], { contentVersion: 'v0', onProgress: (value) => progress.push(value) });

    assert.deepEqual(playlist.tracks.map((entry) => entry.path), [
        'C:\\Music\\002. A.mp3',
        'C:\\Music\\001. B.mp3',
        'C:\\Music\\002. A.mp3',
        'C:\\Music\\003. C.mp3'
    ]);
    assert.deepEqual(updates.map((entry) => entry.index), [2, 1, 0]);
    assert.equal(updates.every((entry) => entry.removed && entry.inserted), true);
    assert.equal(progress.at(-1).completed, 3);
});

test('restores original playlist rows after a partial insertion failure', async () => {
    const playlist = createPlaylistSdk([
        { path: 'C:\\Music\\001. A.mp3', subsong: 0 },
        { path: 'C:\\Music\\002. B.mp3', subsong: 0 }
    ], {
        failInsert: ({ insertCount }) => insertCount === 2
    });
    let capturedUpdates = [];

    await assert.rejects(
        replaceEnumerationPlaylistRows(playlist.sdk, 0, [
            {
                sourcePath: 'C:\\Music\\001. A.mp3',
                targetPath: 'C:\\Music\\002. A.mp3',
                rows: [{ index: 0 }]
            },
            {
                sourcePath: 'C:\\Music\\002. B.mp3',
                targetPath: 'C:\\Music\\001. B.mp3',
                rows: [{ index: 1 }]
            }
        ], { contentVersion: 'v0' }).catch((error) => {
            capturedUpdates = error.enumerationPlaylistUpdates;
            capturedUpdates.contentVersion = error.enumerationPlaylistContentVersion;
            throw error;
        }),
        /No se pudo insertar la nueva ruta/
    );

    assert.deepEqual(playlist.tracks, [
        { path: 'C:\\Music\\002. A.mp3', subsong: 0 }
    ]);
    // Only the first row has a new reference; the second is still removed.
    assert.equal(capturedUpdates[0].inserted, true);
    assert.equal(capturedUpdates[1].removed, true);
    await restoreEnumerationPlaylistRows(playlist.sdk, 0, capturedUpdates, {
        contentVersion: capturedUpdates.contentVersion
    });
    assert.deepEqual(playlist.tracks, [
        { path: 'C:\\Music\\001. A.mp3', subsong: 0 },
        { path: 'C:\\Music\\002. B.mp3', subsong: 0 }
    ]);
});


test('does not replace rows that foobar2000 already redirected to their renamed paths', async () => {
    const playlist = createPlaylistSdk([
        { path: 'C:\\Music\\002. A.mp3', subsong: 0 },
        { path: 'C:\\Music\\001. B.mp3', subsong: 0 }
    ]);
    const updates = await replaceEnumerationPlaylistRows(playlist.sdk, 'playlist-guid', [
        {
            sourcePath: 'C:\\Music\\001. A.mp3',
            targetPath: 'C:\\Music\\002. A.mp3',
            rows: [{ index: 0 }]
        },
        {
            sourcePath: 'C:\\Music\\002. B.mp3',
            targetPath: 'C:\\Music\\001. B.mp3',
            rows: [{ index: 1 }]
        }
    ], {
        contentVersion: 'v0',
        alreadyUpdatedIndices: [0, 1]
    });

    assert.equal(playlist.tracks[0].path, 'C:\\Music\\002. A.mp3');
    assert.equal(playlist.tracks[1].path, 'C:\\Music\\001. B.mp3');
    assert.equal(updates.every((entry) => entry.removed && entry.inserted), true);
    assert.equal(playlist.sdk.playlist.removeTracks.mock?.calls?.length || 0, 0);
    assert.equal(updates.contentVersion, 'v0');
});

test('rejects playlist synchronization when no contentVersion snapshot was supplied', async () => {
    const playlist = createPlaylistSdk([
        { path: 'C:\\Music\\001. A.mp3', subsong: 0 }
    ]);
    await assert.rejects(
        replaceEnumerationPlaylistRows(playlist.sdk, 0, [{
            sourcePath: 'C:\\Music\\001. A.mp3',
            targetPath: 'C:\\Music\\002. A.mp3',
            rows: [{ index: 0 }]
        }]),
        /No se recibió contentVersion/
    );
});

test('rejects duplicate playlist indices that point to different physical files', async () => {
    const playlist = createPlaylistSdk([]);
    await assert.rejects(
        replaceEnumerationPlaylistRows(playlist.sdk, 0, [
            {
                sourcePath: 'C:\\Music\\A.mp3',
                targetPath: 'C:\\Music\\1. A.mp3',
                rows: [{ index: 0 }]
            },
            {
                sourcePath: 'C:\\Music\\B.mp3',
                targetPath: 'C:\\Music\\1. B.mp3',
                rows: [{ index: 0 }]
            }
        ]),
        /aparece asociado a varios archivos/
    );
});
