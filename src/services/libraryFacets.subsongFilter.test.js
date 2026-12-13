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

function createSdk(tracks, viewState = {}) {
    const existingRows = Array.isArray(viewState.rows) ? viewState.rows : [];
    const selectedIndices = Array.isArray(viewState.selectedIndices) ? viewState.selectedIndices : [];
    const focusedIndex = Number.isInteger(viewState.focusedIndex) ? viewState.focusedIndex : -1;
    const calls = {
        browseTree: 0,
        query: 0,
        cleared: [],
        addedHandles: [],
        selectionsRestored: [],
        focusRestored: []
    };
    const sdk = {
        player: {
            async getPlayingPlaylist() {
                return viewState.playingPlaylist || { success: true, found: false };
            },
            async getState() {
                return viewState.playbackState || { success: true, state: 'stopped' };
            }
        },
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
            async getSelection() {
                return { items: selectedIndices, contentVersion: 'existing-version' };
            },
            async getSelectedTracks() {
                return {
                    tracks: existingRows.filter((track) => selectedIndices.includes(track.index)),
                    contentVersion: 'existing-version'
                };
            },
            async getFocused() {
                return { index: focusedIndex };
            },
            async getTracks(_playlistRef, start, count) {
                return {
                    tracks: existingRows.filter((track) => track.index >= start).slice(0, count),
                    contentVersion: 'existing-version'
                };
            },
            async setSelection(playlistRef, indices, clearOthers) {
                calls.selectionsRestored.push({ playlistRef, indices, clearOthers });
                return { success: true };
            },
            async setFocused(playlistRef, index) {
                calls.focusRestored.push({ playlistRef, index });
                return { success: true };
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

test('reconciles native selection by handle and drops rows excluded from the generated playlist', async () => {
    const existingRows = [
        { index: 0, handle: 'whole-file', path: FILE_PATH, absolutePath: FILE_PATH, subsong: 0 },
        { index: 1, handle: 'chapter-1', path: FILE_PATH, absolutePath: FILE_PATH, subsong: 1 },
        { index: 2, handle: 'other-file', path: 'E:\\Music\\Album\\z-other.mka', absolutePath: 'E:\\Music\\Album\\z-other.mka', subsong: 0 }
    ];
    const { sdk, calls } = createSdk([
        existingRows[0],
        existingRows[1],
        existingRows[2]
    ], {
        rows: existingRows,
        selectedIndices: [0, 1],
        focusedIndex: 0
    });

    const result = await syncLibraryViewerSelection(sdk, [DIRECTORY], {
        accessMode: 'immediate',
        filterSubsongs: true
    });

    assert.equal(result.selectionSnapshotAvailable, true);
    assert.equal(result.selectionRestoredCount, 1);
    assert.equal(result.selectionDroppedCount, 1);
    assert.equal(result.focusRestored, true);
    assert.equal(result.focusDropped, false);
    assert.deepEqual(calls.selectionsRestored[0].indices, [0]);
    assert.deepEqual(calls.focusRestored[0].index, 0);
});

test('clears focus instead of reusing an old index for a different surviving track', async () => {
    const otherPath = 'E:\\Music\\Album\\z-other.mka';
    const existingRows = [
        { index: 0, handle: 'whole-file', path: FILE_PATH, absolutePath: FILE_PATH, subsong: 0 },
        { index: 1, handle: 'chapter-1', path: FILE_PATH, absolutePath: FILE_PATH, subsong: 1 }
    ];
    const { sdk, calls } = createSdk([
        existingRows[0],
        existingRows[1],
        { handle: 'other-file', path: otherPath, absolutePath: otherPath, subsong: 0 }
    ], {
        rows: existingRows,
        selectedIndices: [0],
        focusedIndex: 1
    });

    const result = await syncLibraryViewerSelection(sdk, [DIRECTORY], {
        accessMode: 'immediate',
        filterSubsongs: true
    });

    assert.equal(result.focusRestored, false);
    assert.equal(result.focusDropped, true);
    assert.deepEqual(calls.focusRestored.map((entry) => entry.index), [-1]);
    assert.deepEqual(calls.selectionsRestored[0].indices, [0]);
});

for (const playbackState of ['playing', 'paused']) {
    test('defers playlist reconstruction while Library Viewer Selection is ' + playbackState, async () => {
        const { sdk, calls } = createSdk(createTracks(), {
            playingPlaylist: {
                success: true,
                found: true,
                playlistGuid: 'library-viewer-selection',
                playlist: 0
            },
            playbackState: { success: true, state: playbackState }
        });

        const result = await syncLibraryViewerSelection(sdk, [DIRECTORY], {
            accessMode: 'immediate',
            filterSubsongs: true
        });

        assert.equal(result.deferredPlayback, true);
        assert.equal(result.updated, false);
        assert.match(result.reason, /se mantiene intacta/i);
        assert.deepEqual(calls.cleared, []);
        assert.deepEqual(calls.addedHandles, []);
    });
}

test('does not defer when another playlist is playing', async () => {
    const { sdk, calls } = createSdk(createTracks(), {
        playingPlaylist: {
            success: true,
            found: true,
            playlistGuid: 'another-playlist',
            playlist: 1
        },
        playbackState: { success: true, state: 'playing' }
    });

    const result = await syncLibraryViewerSelection(sdk, [DIRECTORY], {
        accessMode: 'immediate',
        filterSubsongs: true
    });

    assert.equal(result.deferredPlayback, undefined);
    assert.equal(result.updated, true);
    assert.deepEqual(calls.cleared, ['library-viewer-selection']);
    assert.equal(calls.addedHandles.length, 1);
});

test('resumes normal synchronization after playback has stopped', async () => {
    const { sdk, calls } = createSdk(createTracks(), {
        playingPlaylist: {
            success: true,
            found: true,
            playlistGuid: 'library-viewer-selection',
            playlist: 0
        },
        playbackState: { success: true, state: 'stopped' }
    });

    const result = await syncLibraryViewerSelection(sdk, [DIRECTORY], {
        accessMode: 'immediate',
        filterSubsongs: true
    });

    assert.equal(result.deferredPlayback, undefined);
    assert.equal(result.updated, true);
    assert.deepEqual(calls.cleared, ['library-viewer-selection']);
    assert.equal(calls.addedHandles.length, 1);
});

test('fails safe when playback inspection methods are unavailable', async () => {
    const { sdk, calls } = createSdk(createTracks());
    delete sdk.player;

    const result = await syncLibraryViewerSelection(sdk, [DIRECTORY], {
        accessMode: 'immediate',
        filterSubsongs: false
    });

    assert.equal(result.deferredPlayback, true);
    assert.match(result.reason, /no expone getPlayingPlaylist\/getState/i);
    assert.deepEqual(calls.cleared, []);
    assert.deepEqual(calls.addedHandles, []);
});

test('fails safe when the SDK cannot identify playback state', async () => {
    const { sdk, calls } = createSdk(createTracks(), {
        playingPlaylist: { success: true, found: true, playlistGuid: 'library-viewer-selection', playlist: 0 },
        playbackState: { success: true, state: 'unknown' }
    });

    const result = await syncLibraryViewerSelection(sdk, [DIRECTORY], {
        accessMode: 'immediate',
        filterSubsongs: true
    });

    assert.equal(result.deferredPlayback, true);
    assert.deepEqual(calls.cleared, []);
    assert.deepEqual(calls.addedHandles, []);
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
