import test from 'node:test';
import assert from 'node:assert/strict';
import {
    getBulkCutPasteRestoredSelection,
    restoreBulkCutPastePlaylist,
    synchronizeBulkCutPastePlaylist
} from './bulkCutPastePlaylistSync.js';

function makePlaylist() {
    let version = 1;
    let nextHandle = 1;
    let tracks = [
        { index: 0, handle: 'a-0', path: 'C:\\Music\\A.flac', absolutePath: 'C:\\Music\\A.flac', subsong: 0 },
        { index: 1, handle: 'a-1', path: 'C:\\Music\\A.flac', absolutePath: 'C:\\Music\\A.flac', subsong: 1 },
        { index: 2, handle: 'b-0', path: 'C:\\Music\\B.flac', absolutePath: 'C:\\Music\\B.flac', subsong: 0 }
    ];
    const normalize = () => {
        tracks = tracks.map((track, index) => ({ ...track, index }));
    };
    const sdk = {
        playlist: {
            removeTracks: async (_playlist, indices) => {
                tracks = tracks.filter(track => !indices.includes(track.index));
                normalize();
                version += 1;
                return { success: true, contentVersion: 'v' + version };
            },
            insertTracks: async (_playlist, index, items) => {
                const inserted = items.map(item => ({
                    index: -1,
                    handle: 'new-' + nextHandle++,
                    path: item.path,
                    absolutePath: item.path,
                    subsong: item.subsong
                }));
                tracks.splice(index, 0, ...inserted);
                normalize();
                version += 1;
                return { success: true, contentVersion: 'v' + version };
            }
        }
    };
    return {
        sdk,
        readPlaylistSnapshot: async () => ({
            tracks: tracks.map(track => ({ ...track })),
            contentVersion: 'v' + version
        }),
        get tracks() { return tracks.map(track => ({ ...track })); }
    };
}

function manifest() {
    return {
        sourcePlaylistGuid: 'source-guid',
        sourcePlaylistTrackCount: 3,
        sourceIsLibraryViewer: false,
        sourceFocusedIndex: 1,
        items: [
            {
                sourcePath: 'C:\\Music\\A.flac',
                destinationPath: 'C:\\Archive\\A.flac',
                playlistRows: [
                    { index: 0, handle: 'a-0', subsong: 0 },
                    { index: 1, handle: 'a-1', subsong: 1 }
                ],
                selectedRows: [{ index: 1, handle: 'a-1', subsong: 1 }]
            },
            {
                sourcePath: 'C:\\Music\\B.flac',
                destinationPath: 'C:\\Archive\\B.flac',
                playlistRows: [{ index: 2, handle: 'b-0', subsong: 0 }],
                selectedRows: [{ index: 2, handle: 'b-0', subsong: 0 }]
            }
        ]
    };
}

test('sync replaces every physical-file row including distinct subsongs and duplicate playlist references', async () => {
    const fixture = makePlaylist();
    const result = await synchronizeBulkCutPastePlaylist(fixture.sdk, manifest(), {
        readPlaylistSnapshot: fixture.readPlaylistSnapshot
    });
    assert.equal(result.manifestItems.length, 2);
    assert.deepEqual(
        fixture.tracks.map(track => [track.path, track.subsong]),
        [
            ['C:\\Archive\\A.flac', 0],
            ['C:\\Archive\\A.flac', 1],
            ['C:\\Archive\\B.flac', 0]
        ]
    );
    assert.equal(result.updates.length, 3);
});

test('restore is idempotent and returns all playlist rows to original paths', async () => {
    const fixture = makePlaylist();
    await synchronizeBulkCutPastePlaylist(fixture.sdk, manifest(), {
        readPlaylistSnapshot: fixture.readPlaylistSnapshot
    });
    const restored = await restoreBulkCutPastePlaylist(fixture.sdk, manifest(), {
        readPlaylistSnapshot: fixture.readPlaylistSnapshot
    });
    assert.deepEqual(
        fixture.tracks.map(track => [track.path, track.subsong]),
        [
            ['C:\\Music\\A.flac', 0],
            ['C:\\Music\\A.flac', 1],
            ['C:\\Music\\B.flac', 0]
        ]
    );
    assert.equal(restored.updates.length, 3);
});

test('selection and focus are remapped from original playlist indices after replacement', () => {
    const view = getBulkCutPasteRestoredSelection(manifest(), [
        { originalIndex: 1, index: 1 },
        { originalIndex: 2, index: 2 }
    ]);
    assert.deepEqual(view.selectedIndices, [1, 2]);
    assert.equal(view.focusedIndex, 1);
});

test('restores selection for blocked and moved rows after a partial batch', () => {
    const value = manifest();
    value.sourceSelectedIndices = [0, 1, 2, 5];
    const view = getBulkCutPasteRestoredSelection(value, [
        { originalIndex: 1, index: 1 },
        { originalIndex: 2, index: 3 }
    ]);
    assert.deepEqual(view.selectedIndices, [0, 1, 3, 5]);
});

test('Library Viewer Selection skips ordinary playlist row mutation', async () => {
    const value = manifest();
    value.sourceIsLibraryViewer = true;
    const fixture = makePlaylist();
    const result = await synchronizeBulkCutPastePlaylist(fixture.sdk, value, {
        readPlaylistSnapshot: fixture.readPlaylistSnapshot
    });
    assert.equal(result.skipped, true);
    assert.equal(fixture.tracks[0].path, 'C:\\Music\\A.flac');
});
