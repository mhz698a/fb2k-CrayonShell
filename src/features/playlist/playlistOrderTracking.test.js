import test from 'node:test';
import assert from 'node:assert/strict';
import { getPlaylistOrderIdentity } from './playlistOrderTracking.js';

test('keeps playlist order identity stable when enumeration renames a track with a stable handle', () => {
    const before = {
        handle: 'foobar-handle-a',
        path: 'C:\\\\Music\\\\25. Track A.mp3',
        absolutePath: 'C:\\\\Music\\\\25. Track A.mp3',
        subsong: 0
    };
    const after = {
        ...before,
        path: 'C:\\\\Music\\\\Track A.mp3',
        absolutePath: 'C:\\\\Music\\\\Track A.mp3'
    };

    assert.equal(getPlaylistOrderIdentity(before), getPlaylistOrderIdentity(after));
});

test('detects an actual manual reorder by comparing stable track handles in sequence', () => {
    const first = { handle: 'track-a', path: 'C:\\\\Music\\\\A.mp3' };
    const second = { handle: 'track-b', path: 'C:\\\\Music\\\\B.mp3' };

    const originalOrder = [first, second].map(getPlaylistOrderIdentity);
    const reordered = [second, first].map(getPlaylistOrderIdentity);

    assert.notDeepEqual(reordered, originalOrder);
});

test('uses normalized paths as a fallback when a playlist row has no handle', () => {
    const first = { path: 'C:\\\\Music\\\\Track A.mp3', subsong: 0 };
    const sameTrackDifferentCase = { path: 'c:\\\\music\\\\track a.mp3', subsong: 0 };
    const renamedWithoutHandle = { path: 'C:\\\\Music\\\\Track A (No Number).mp3', subsong: 0 };

    assert.equal(getPlaylistOrderIdentity(first), getPlaylistOrderIdentity(sameTrackDifferentCase));
    assert.notEqual(getPlaylistOrderIdentity(first), getPlaylistOrderIdentity(renamedWithoutHandle));
});

test('keeps different subsongs distinct even when the SDK reuses a track handle', () => {
    assert.notEqual(
        getPlaylistOrderIdentity({ handle: 'shared-handle', subsong: 0 }),
        getPlaylistOrderIdentity({ handle: 'shared-handle', subsong: 1 })
    );
});
