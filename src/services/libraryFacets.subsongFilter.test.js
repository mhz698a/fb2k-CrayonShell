import assert from 'node:assert/strict';
import test from 'node:test';
import { syncLibraryViewerSelection } from './libraryFacets.js';

const DIRECTORY = {
    rootId: 'music-root',
    pathId: 'album-folder',
    absolutePath: 'E:\\Music\\Album',
    trackCount: 2
};

const FILE_PATH = 'E:\\Music\\Album\\song.mka';

function createSdk(tracks) {
    const calls = {
        browseTree: 0,
        query: 0,
        cleared: [],
        addedHandles: []
    };
    const sdk = {
        library: {
            async browseTree() {
                calls.browseTree += 1;
                return { files: tracks };
            },
            async query() {
                calls.query += 1;
                return { tracks, total: tracks.length };
            }
        },
        playlist: {
            async getAll() {
                return {
                    playlists: [{
                        name: 'Library Viewer Selection',
                        guid: 'library-viewer-selection'
                    }]
                };
            },
            async clear(playlistRef) {
                calls.cleared.push(playlistRef);
                return { success: true };
            },
            async addHandles(playlistRef, handles) {
                calls.addedHandles.push({ playlistRef, handles });
                return { success: true };
            }
        }
    };
    return { sdk, calls };
}

function createTracks() {
    return [
        {
            handle: 'whole-file',
            path: FILE_PATH,
            absolutePath: FILE_PATH,
            subsong: 0
        },
        {
            handle: 'chapter-1',
            path: FILE_PATH,
            absolutePath: FILE_PATH,
            subsong: 1
        }
    ];
}

for (const accessMode of ['immediate', 'media-library']) {
    test('filters positive subsongs in ' + accessMode + ' mode before adding handles', async () => {
        const { sdk, calls } = createSdk(createTracks());

        const result = await syncLibraryViewerSelection(sdk, [DIRECTORY], {
            accessMode,
            filterSubsongs: true
        });

        assert.equal(result.stale, false);
        assert.equal(result.trackCount, 1);
        assert.equal(result.excludedSubsongCount, 1);
        assert.equal(calls.addedHandles.length, 1);
        assert.deepEqual(calls.addedHandles[0].handles, [FILE_PATH]);

        if (accessMode === 'immediate') {
            assert.equal(calls.browseTree, 1);
            assert.equal(calls.query, 0);
        } else {
            assert.equal(calls.browseTree, 0);
            assert.equal(calls.query, 1);
        }
    });
}

test('keeps whole-file and subsong handles when the filter is disabled', async () => {
    const { sdk, calls } = createSdk(createTracks());

    const result = await syncLibraryViewerSelection(sdk, [DIRECTORY], {
        accessMode: 'immediate',
        filterSubsongs: false
    });

    assert.equal(result.trackCount, 2);
    assert.equal(result.excludedSubsongCount, 0);
    assert.deepEqual(calls.addedHandles[0].handles, [
        FILE_PATH,
        { path: FILE_PATH, subsong: 1 }
    ]);
});

test('clears the generated selection when every row is filtered without adding a fallback', async () => {
    const { sdk, calls } = createSdk([{
        handle: 'chapter-only',
        path: FILE_PATH,
        absolutePath: FILE_PATH,
        subsong: 4
    }]);

    const result = await syncLibraryViewerSelection(sdk, [DIRECTORY], {
        accessMode: 'immediate',
        filterSubsongs: true
    });

    assert.equal(result.trackCount, 0);
    assert.equal(result.excludedSubsongCount, 1);
    assert.deepEqual(calls.cleared, ['library-viewer-selection']);
    assert.equal(calls.addedHandles.length, 0);
});
