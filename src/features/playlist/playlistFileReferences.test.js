import test from 'node:test';
import assert from 'node:assert/strict';
import {
    collectPlaylistPhysicalFileRows,
    resolveActivePlaylistPlaybackIndex,
    getPlaylistPhysicalPath,
    normalizePlaylistSubsong,
    playlistRowReferencesPhysicalPath,
    resolvePlaylistPhysicalFilePlaybackRow,
    shouldHandlePlaylistRenameShortcut
} from './playlistFileReferences.js';

const rows = [
    { index: 0, handle: 'a', path: 'C:\\Music\\one.flac', subsong: 0 },
    { index: 1, handle: 'cue-1', path: 'C:\\Music\\album.cue', subsong: 1 },
    { index: 2, handle: 'b', path: 'C:\\Music\\two.flac', subsong: 0 },
    { index: 3, handle: 'cue-2', path: 'C:\\Music\\album.cue', subsong: 2 },
    { index: 4, handle: 'cue-3', path: 'C:\\Music\\album.cue', subsong: 3 }
];

test('collects every subsong row for a physical file without collecting adjacent files', () => {
    assert.deepEqual(
        collectPlaylistPhysicalFileRows(rows, 'C:\\Music\\album.cue'),
        [
            { index: 1, handle: 'cue-1', subsong: 1, sourcePath: 'c:\\music\\album.cue' },
            { index: 3, handle: 'cue-2', subsong: 2, sourcePath: 'c:\\music\\album.cue' },
            { index: 4, handle: 'cue-3', subsong: 3, sourcePath: 'c:\\music\\album.cue' }
        ]
    );
});

test('physical path identity strips the subsong suffix before comparison', () => {
    assert.equal(
        getPlaylistPhysicalPath({ path: 'C:\\Music\\album.cue|subsong:2' }),
        getPlaylistPhysicalPath({ path: 'C:\\Music\\album.cue' })
    );
});

test('missing or invalid subsong values normalize to the base track', () => {
    assert.equal(normalizePlaylistSubsong(null), 0);
    assert.equal(normalizePlaylistSubsong(undefined), 0);
    assert.equal(normalizePlaylistSubsong(''), 0);
    assert.equal(normalizePlaylistSubsong(-1), 0);
    assert.equal(normalizePlaylistSubsong('2'), 2);
});

test('F2 is accepted only without modifiers, repeats, prevented events or editable targets', () => {
    assert.equal(shouldHandlePlaylistRenameShortcut({ key: 'F2' }), true);
    assert.equal(shouldHandlePlaylistRenameShortcut({ key: 'F2', ctrlKey: true }), false);
    assert.equal(shouldHandlePlaylistRenameShortcut({ key: 'F2', shiftKey: true }), false);
    assert.equal(shouldHandlePlaylistRenameShortcut({ key: 'F2', repeat: true }), false);
    assert.equal(shouldHandlePlaylistRenameShortcut({ key: 'F2', defaultPrevented: true }), false);
    assert.equal(shouldHandlePlaylistRenameShortcut({
        key: 'F2',
        target: { closest: () => ({}) }
    }), false);
    assert.equal(shouldHandlePlaylistRenameShortcut({
        key: 'F2',
        target: { closest: (selector) => selector.includes('[role="dialog"]') ? {} : null }
    }), false);
});

test('matches a physical file when only the secondary playlist path is current', () => {
    assert.equal(
        playlistRowReferencesPhysicalPath({
            absolutePath: 'C:\\Music\\old-name.cue',
            path: 'C:\\Music\\album.cue'
        }, 'C:\\Music\\album.cue'),
        true
    );
});

test('resolves the exact native playback index when the active playlist has duplicate references', () => {
    const playlists = [
        { index: 0, guid: 'other-playlist' },
        { index: 3, guid: 'active-playlist' }
    ];

    assert.equal(resolveActivePlaylistPlaybackIndex({
        found: true,
        playlist: 3,
        index: 5
    }, {
        activePlaylistGuid: 'active-playlist',
        playlists
    }), 5);
});

test('rejects playback locations from another playlist or without a confirmed native index', () => {
    const options = {
        activePlaylistGuid: 'active-playlist',
        playlists: [{ index: 3, guid: 'active-playlist' }]
    };

    assert.equal(resolveActivePlaylistPlaybackIndex({
        found: true,
        playlist: 0,
        index: 5
    }, options), -1);
    assert.equal(resolveActivePlaylistPlaybackIndex({
        found: false,
        playlist: 3,
        index: 5
    }, options), -1);
    assert.equal(resolveActivePlaylistPlaybackIndex({
        found: true,
        playlist: 3,
        index: null
    }, options), -1);
});

test('uses the live native index to choose the exact duplicate file/subsong row', () => {
    const rows = [
        { index: 2, path: 'C:\\Music\\album.cue', subsong: 1 },
        { index: 5, path: 'C:\\Music\\album.cue', subsong: 1 }
    ];
    const preferredIndex = resolveActivePlaylistPlaybackIndex({
        found: true,
        playlist: 3,
        index: 5
    }, {
        activePlaylistGuid: 'active-playlist',
        playlists: [{ index: 3, guid: 'active-playlist' }]
    });

    assert.equal(
        resolvePlaylistPhysicalFilePlaybackRow(rows, {
            path: 'C:\\Music\\album.cue',
            subsong: 1,
            preferredIndex
        }).index,
        5
    );
});

test('uses a unique path/subsong match when the host index is unavailable', () => {
    const rows = [
        { index: 2, sourcePath: 'C:\\Music\\album.cue', subsong: 1 },
        { index: 5, sourcePath: 'C:\\Music\\other.cue', subsong: 1 }
    ];
    assert.equal(
        resolvePlaylistPhysicalFilePlaybackRow(rows, {
            path: 'C:\\Music\\album.cue',
            subsong: 1
        }).index,
        2
    );
});


test('resolves a single playing row when getPosition returns a file URI and the playlist stores a native path', () => {
    const nativePath = 'E:\\_Internal\\2026\\23. music\\23. s.r.ballerina_night\\24. End of the Hour (η).mp3';
    const matchingRows = collectPlaylistPhysicalFileRows([
        {
            index: 23,
            handle: nativePath,
            path: nativePath,
            subsong: 0
        }
    ], nativePath);

    const resolved = resolvePlaylistPhysicalFilePlaybackRow(matchingRows, {
        path: 'file://' + nativePath,
        subsong: 0,
        preferredIndex: 23
    });

    assert.equal(matchingRows.length, 1);
    assert.equal(resolved?.index, 23);
    assert.equal(resolved?.handle, nativePath);
});

test('does not guess between duplicate rows when no preferred index exists', () => {
    const rows = [
        { index: 2, sourcePath: 'C:\\Music\\album.cue', subsong: 1 },
        { index: 5, sourcePath: 'C:\\Music\\album.cue', subsong: 1 }
    ];
    assert.equal(
        resolvePlaylistPhysicalFilePlaybackRow(rows, {
            path: 'C:\\Music\\album.cue',
            subsong: 1
        }),
        null
    );
});
