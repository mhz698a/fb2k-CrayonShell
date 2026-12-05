import test from 'node:test';
import assert from 'node:assert/strict';
import {
    LIBRARY_VIEWER_SELECTION_PLAYLIST_NAME,
    SPOTLIGHT_SEARCH_PLAYLIST_NAME,
    createSpotlightNavigationService,
    resolvePlaylistTrackIndex
} from './spotlightNavigationService.js';

test('resolves a playlist row by handle and subsong, never by library index', () => {
    const items = [
        { index: 18, handle: 'handle-a', path: 'E:\\\\Music\\\\same.flac', subsong: 0 },
        { index: 4, handle: 'handle-b', path: 'E:\\\\Music\\\\other.flac', subsong: 0 },
        { index: 31, handle: 'handle-a', path: 'E:\\\\Music\\\\same.flac', subsong: 2 }
    ];

    assert.equal(resolvePlaylistTrackIndex(items, {
        handle: 'handle-a',
        path: 'E:\\\\Music\\\\same.flac',
        subsong: 2,
        libraryIndex: 900
    }), 31);
});

test('falls back to an exact path and subsong when the row handle differs', () => {
    const items = [
        { index: 7, handle: 'different-handle', absolutePath: 'E:\\\\Music\\\\Track.flac', subsong: 1 }
    ];

    assert.equal(resolvePlaylistTrackIndex(items, {
        handle: 'not-present',
        path: 'e:/music/track.flac',
        subsong: 1
    }), 7);
});

test('does not match the same path when its subsong differs', () => {
    const items = [
        { index: 7, handle: 'handle-a', path: 'E:\\\\Music\\\\Track.flac', subsong: 1 }
    ];

    assert.equal(resolvePlaylistTrackIndex(items, {
        handle: 'handle-a',
        path: 'E:\\\\Music\\\\Track.flac',
        subsong: 2
    }), -1);
});

test('reuses or creates a dedicated Spotlight Search playlist without touching personal playlists', async () => {
    const calls = [];
    let playlists = [
        { guid: 'personal-guid', name: 'Personal', isLocked: false, isAutoplaylist: false }
    ];
    const sdk = {
        playlist: {
            async getAll() {
                return { success: true, playlists: playlists.slice() };
            },
            async create(name) {
                calls.push(['create', name]);
                playlists.push({ guid: 'spotlight-guid', name, isLocked: false, isAutoplaylist: false });
                return { success: true };
            },
            async clear(guid) {
                calls.push(['clear', guid]);
                return { success: true };
            },
            async addHandles(guid, handles) {
                calls.push(['addHandles', guid, handles]);
                return { success: true };
            }
        }
    };
    const service = createSpotlightNavigationService({ getSdk: () => sdk });

    const result = await service.setSpotlightSearchTrack({
        handle: 'native-handle',
        path: 'E:\\\\Music\\\\track.flac',
        subsong: 2
    });

    assert.equal(result.playlistGuid, 'spotlight-guid');
    assert.equal(calls[0][0], 'create');
    assert.deepEqual(calls[1], ['clear', 'spotlight-guid']);
    assert.deepEqual(calls[2], [
        'addHandles',
        'spotlight-guid',
        [{ path: 'E:\\\\Music\\\\track.flac', subsong: 2 }]
    ]);
    assert.deepEqual(playlists.find((entry) => entry.guid === 'personal-guid'), {
        guid: 'personal-guid', name: 'Personal', isLocked: false, isAutoplaylist: false
    });
    assert.equal(SPOTLIGHT_SEARCH_PLAYLIST_NAME, 'Spotlight Search');
    assert.equal(LIBRARY_VIEWER_SELECTION_PLAYLIST_NAME, 'Library Viewer Selection');
});

test('finds the existing managed playlist without creating another one', async () => {
    const calls = [];
    const sdk = {
        playlist: {
            async getAll() {
                return { success: true, playlists: [
                    { guid: 'existing-guid', name: 'spotlight search' }
                ] };
            },
            async create(name) {
                calls.push(['create', name]);
                return { success: true };
            },
            async clear(guid) {
                calls.push(['clear', guid]);
                return { success: true };
            },
            async addHandles(guid, handles) {
                calls.push(['addHandles', guid, handles]);
                return { success: true };
            }
        }
    };
    const service = createSpotlightNavigationService({ getSdk: () => sdk });

    assert.equal(
        await service.findPlaylistGuidByName(LIBRARY_VIEWER_SELECTION_PLAYLIST_NAME),
        null
    );
    assert.equal(
        await service.findPlaylistGuidByName(SPOTLIGHT_SEARCH_PLAYLIST_NAME),
        'existing-guid'
    );
    assert.equal(calls.length, 0);
});

test('does not clear or populate a managed playlist after the request becomes stale', async () => {
    const calls = [];
    let apply = false;
    const sdk = {
        playlist: {
            async getAll() {
                return { success: true, playlists: [
                    { guid: 'spotlight-guid', name: 'Spotlight Search' }
                ] };
            },
            async create() { throw new Error('should not create'); },
            async clear(guid) {
                calls.push(['clear', guid]);
                return { success: true };
            },
            async addHandles() {
                calls.push(['addHandles']);
                return { success: true };
            }
        }
    };
    const service = createSpotlightNavigationService({ getSdk: () => sdk });

    const result = await service.setSpotlightSearchTrack({
        handle: 'native-handle',
        path: 'E:\\\\Music\\\\track.flac'
    }, { shouldApply: () => apply });

    assert.deepEqual(result, { stale: true });
    assert.equal(calls.length, 0);
});
