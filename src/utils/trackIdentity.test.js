import test from 'node:test';
import assert from 'node:assert/strict';
import {
    normalizeTrackPath,
    trackPathsMatch,
    resolveCurrentTrackIndex,
    resolvePlayingTrackIndex
} from './trackIdentity.js';

test('normalizes Windows paths without case or slash differences', () => {
    assert.deepEqual(
        normalizeTrackPath('D:/Music/Artist/Track.FLAC'),
        { path: 'd:\\music\\artist\\track.flac', subsong: null }
    );
    assert.equal(
        trackPathsMatch('D:\\Music\\Artist\\Track.FLAC', 'd:/music/artist/track.flac'),
        true
    );
});

test('rejects URI-like and relative paths instead of resolving them', () => {
    assert.deepEqual(
        normalizeTrackPath('virtual://D:/Music/Artist/Track.flac'),
        { path: '', subsong: null }
    );
    assert.deepEqual(
        normalizeTrackPath('Music/Artist/Track.flac'),
        { path: '', subsong: null }
    );
});

test('normalizes native UNC paths without losing the network prefix', () => {
    assert.deepEqual(
        normalizeTrackPath('\\\\nas-server\\Music\\Track.flac'),
        { path: '\\\\nas-server\\music\\track.flac', subsong: null }
    );
});

test('keeps distinct subsongs separate while allowing a path-only match', () => {
    assert.equal(trackPathsMatch('D:\\Audio\\Album.flac|subsong:1', 'd:/audio/album.flac|subsong:1'), true);
    assert.equal(trackPathsMatch('D:\\Audio\\Album.flac|subsong:1', 'D:\\Audio\\Album.flac|subsong:2'), false);
    assert.equal(trackPathsMatch('D:\\Audio\\Album.flac|subsong:1', 'D:\\Audio\\Album.flac'), true);
    assert.equal(trackPathsMatch('D:\\Audio\\Album.flac', 'D:\\Audio\\Album.flac', 2, 2), true);
    assert.equal(trackPathsMatch('D:\\Audio\\Album.flac', 'D:\\Audio\\Album.flac', 1, 2), false);
});

test('prefers a native index belonging to the active playlist', () => {
    assert.equal(resolvePlayingTrackIndex({
        items: [{ index: 5, path: 'D:\\Music\\A.flac' }],
        playingTrackIndex: { found: true, playlistGuid: 'active', index: 5 },
        currentTrackResponse: { found: true, track: { path: 'D:\\Music\\A.flac' } },
        activePlaylistGuid: 'active',
        playbackState: 'playing'
    }), 5);
});

test('rejects a stale native index when its row path conflicts with the current track', () => {
    assert.equal(resolvePlayingTrackIndex({
        items: [
            { index: 0, path: 'D:\\Music\\Previous.flac' },
            { index: 1, path: 'D:\\Music\\Current.flac' }
        ],
        playingTrackIndex: { found: true, playlistGuid: 'active', index: 0 },
        currentTrackResponse: {
            found: true,
            track: { path: 'D:\\Music\\Current.flac' }
        },
        activePlaylistGuid: 'active',
        playbackState: 'playing'
    }), 1);
});

test('falls back to a route match when the native index belongs to another playlist', () => {
    assert.equal(resolvePlayingTrackIndex({
        items: [
            { index: 0, path: 'D:\\Music\\First.flac' },
            { index: 8, path: 'D:\\Music\\Current.flac' }
        ],
        playingTrackIndex: { found: true, playlistGuid: 'other', index: 2 },
        currentTrackResponse: {
            found: true,
            track: { absolutePath: 'D:\\Music\\Current.flac' }
        },
        activePlaylistGuid: 'active',
        playbackState: 'playing'
    }), 8);
});

test('prefers a matching native handle over duplicate file paths', () => {
    assert.equal(resolvePlayingTrackIndex({
        items: [
            { index: 1, handle: 'handle-a', path: 'D:\\Music\\Track.flac' },
            { index: 7, handle: 'handle-b', path: 'D:\\Music\\Track.flac' }
        ],
        currentTrackResponse: {
            found: true,
            track: { handle: 'handle-b', path: 'D:\\Music\\Track.flac' }
        },
        activePlaylistGuid: 'active',
        playbackState: 'playing'
    }), 7);
});

test('uses subsong metadata to distinguish rows that share one container path', () => {
    assert.equal(resolvePlayingTrackIndex({
        items: [
            { index: 3, path: 'D:\\Music\\Cue.flac', subsong: 1 },
            { index: 4, path: 'D:\\Music\\Cue.flac', subsong: 2 }
        ],
        currentTrackResponse: {
            found: true,
            track: { path: 'D:\\Music\\Cue.flac', subsong: 2 }
        },
        activePlaylistGuid: 'active',
        playbackState: 'playing'
    }), 4);
});

test('does not mark a track after Stop or when no path can be matched', () => {
    const input = {
        items: [{ index: 0, path: 'D:\\Music\\Track.flac' }],
        currentTrackResponse: { found: true, track: { path: 'D:\\Music\\Other.flac' } },
        activePlaylistGuid: 'active'
    };
    assert.equal(resolvePlayingTrackIndex({ ...input, playbackState: 'stopped' }), -1);
    assert.equal(resolvePlayingTrackIndex({ ...input, playbackState: 'playing' }), -1);
});

test('resolves the flat SDK track response and its numeric playing-playlist index', () => {
    assert.equal(resolvePlayingTrackIndex({
        items: [{
            index: 9,
            path: 'D:\\Music\\Current.flac',
            absolutePath: 'D:\\Music\\Current.flac',
            subsong: 1
        }],
        playingTrackIndex: { found: true, playlist: 2, index: 9 },
        playlists: [{ index: 2, guid: 'active' }],
        currentTrackResponse: {
            id: 'D:\\Music\\Current.flac|subsong:1',
            path: 'D:\\Music\\Current.flac',
            absolutePath: 'D:\\Music\\Current.flac',
            fullPath: 'D:\\Music\\Current.flac|subsong:1',
            subsong: 1
        },
        activePlaylistGuid: 'active',
        playbackState: 'playing'
    }), 9);
});

test('matches the flat SDK track identity when its playing playlist is different', () => {
    assert.equal(resolvePlayingTrackIndex({
        items: [
            { index: 0, path: 'D:\\Music\\Other.flac' },
            { index: 8, path: 'D:\\Music\\Current.flac', subsong: 0 }
        ],
        playingTrackIndex: { found: true, playlist: 0, index: 3 },
        playlists: [{ index: 0, guid: 'playing-playlist' }],
        currentTrackResponse: {
            id: 'D:\\Music\\Current.flac|subsong:0'
        },
        activePlaylistGuid: 'active-playlist',
        playbackState: 'playing'
    }), 8);
});


test('resolves the current row and track details from one atomic SDK location snapshot', () => {
    const snapshot = {
        found: true,
        playlist: 2,
        playlistGuid: 'active',
        index: 7,
        track: {
            handle: 'D:\\Music\\Playing.flac',
            absolutePath: 'D:\\Music\\Playing.flac',
            path: 'D:\\Music\\Playing.flac',
            subsong: 0
        }
    };

    assert.equal(resolveCurrentTrackIndex({
        items: [{
            index: 7,
            handle: 'D:\\Music\\Playing.flac',
            absolutePath: 'D:\\Music\\Playing.flac',
            path: 'D:\\Music\\Playing.flac',
            subsong: 0
        }],
        playingTrackIndex: snapshot,
        activePlaylistGuid: 'active'
    }), 7);
});

test('current track location remains available for selection when playback is stopped', () => {
    const options = {
        items: [{ index: 4, handle: 'D:\\Music\\Loaded.flac' }],
        playingTrackIndex: {
            found: true,
            playlistGuid: 'active',
            index: 4,
            track: { handle: 'D:\\Music\\Loaded.flac' }
        },
        activePlaylistGuid: 'active',
        playbackState: 'stopped'
    };

    assert.equal(resolveCurrentTrackIndex(options), 4);
    assert.equal(resolvePlayingTrackIndex(options), -1);
});


test('falls back to getCurrentTrack when the playback location snapshot has no playlist row', () => {
    assert.equal(resolveCurrentTrackIndex({
        items: [
            { index: 0, handle: 'D:\\Music\\Other.flac', path: 'D:\\Music\\Other.flac' },
            { index: 6, handle: 'D:\\Music\\Loaded.flac', path: 'D:\\Music\\Loaded.flac' }
        ],
        playingTrackIndex: {
            found: false,
            playlist: null,
            playlistGuid: null,
            index: null
        },
        currentTrackResponse: {
            found: true,
            track: {
                handle: 'D:\\Music\\Loaded.flac',
                path: 'D:\\Music\\Loaded.flac',
                absolutePath: 'D:\\Music\\Loaded.flac',
                subsong: 0
            }
        },
        activePlaylistGuid: 'active'
    }), 6);
});


test('resolves the playing track after Facets replaces rows within the same active playlist', () => {
    const result = resolveCurrentTrackIndex({
        items: [
            { index: 2, handle: 'facet-b-track', path: 'D:\\Music\\Subfolder B\\Other.flac' },
            { index: 8, handle: 'playing-track', path: 'D:\\Music\\Subfolder A\\Current.flac' }
        ],
        playingTrackIndex: {
            found: true,
            playlistGuid: 'library-viewer-selection',
            index: 2,
            track: {
                handle: 'playing-track',
                path: 'D:\\Music\\Subfolder A\\Current.flac'
            }
        },
        activePlaylistGuid: 'library-viewer-selection'
    });

    assert.equal(result, 8);
});
