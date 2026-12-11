import test from 'node:test';
import assert from 'node:assert/strict';
import { getPlaylistOrderIdentity } from './playlistOrderTracking.js';

test('keeps playlist order identity stable when enumeration renames a track with a stable handle', () => {
    const before = {
        handle: 'foobar-handle-a',
        path: 'C:\\Music\\25. Track A.mp3',
        absolutePath: 'C:\\Music\\25. Track A.mp3',
        subsong: 0
    };
    const after = {
        ...before,
        path: 'C:\\Music\\Track A.mp3',
        absolutePath: 'C:\\Music\\Track A.mp3'
    };

    assert.equal(getPlaylistOrderIdentity(before), getPlaylistOrderIdentity(after));
});

test('detects an actual manual reorder by comparing stable track handles in sequence', () => {
    const first = { handle: 'track-a', path: 'C:\\Music\\A.mp3' };
    const second = { handle: 'track-b', path: 'C:\\Music\\B.mp3' };

    const originalOrder = [first, second].map(getPlaylistOrderIdentity);
    const reordered = [second, first].map(getPlaylistOrderIdentity);

    assert.notDeepEqual(reordered, originalOrder);
});

test('uses a case-insensitive path fallback when a playlist row has no handle', () => {
    const first = { path: 'C:\\Music\\Track A.mp3', subsong: 0 };
    const sameTrackDifferentCase = { path: 'c:\\music\\track a.mp3', subsong: 0 };
    const renamedWithoutHandle = { path: 'C:\\Music\\Track A (No Number).mp3', subsong: 0 };

    assert.equal(getPlaylistOrderIdentity(first), getPlaylistOrderIdentity(sameTrackDifferentCase));
    assert.notEqual(getPlaylistOrderIdentity(first), getPlaylistOrderIdentity(renamedWithoutHandle));
});

test('keeps different subsongs distinct even when the SDK reuses a track handle', () => {
    assert.notEqual(
        getPlaylistOrderIdentity({ handle: 'shared-handle', subsong: 0 }),
        getPlaylistOrderIdentity({ handle: 'shared-handle', subsong: 1 })
    );
});

import {
    buildPlaylistOrderEntries,
    findModifiedEnumeratedFolderPaths
} from './playlistOrderTracking.js';

const folderPath = (item) => {
    const path = String(item?.path || '')
        .replace(/\\/g, '/')
        .replace(/\\/+?/g, '/')
        .toLowerCase();
    return path.slice(0, path.lastIndexOf('/'));
};

test('does not mark rename or reorder changes in a folder without file enumeration', () => {
    const before = [
        { handle: 'track-a', path: 'E:\\\\Music\\\\A.mp3' },
        { handle: 'track-b', path: 'E:\\\\Music\\\\B.mp3' }
    ];
    const renamedAndReordered = [
        { handle: 'track-b', path: 'E:\\\\Music\\\\B.mp3' },
        { handle: 'track-a', path: 'E:\\\\Music\\\\A renamed.mp3' }
    ];
    const baseline = buildPlaylistOrderEntries(before, folderPath);

    assert.deepEqual(
        Array.from(findModifiedEnumeratedFolderPaths(baseline, renamedAndReordered, folderPath)),
        []
    );
});

test('marks reorder changes only for a folder that has numbered filenames', () => {
    const before = [
        { handle: 'track-a', path: 'E:\\\\Music\\\\01. A.mp3' },
        { handle: 'track-b', path: 'E:\\\\Music\\\\02. B.mp3' },
        { handle: 'other-a', path: 'E:\\\\Other\\\\A.mp3' },
        { handle: 'other-b', path: 'E:\\\\Other\\\\B.mp3' }
    ];
    const after = [
        before[1],
        before[0],
        before[3],
        before[2]
    ];
    const baseline = buildPlaylistOrderEntries(before, folderPath);

    assert.deepEqual(
        Array.from(findModifiedEnumeratedFolderPaths(baseline, after, folderPath)),
        ['e:/music']
    );
});

test('keeps a folder marked as enumerated after its last numeric prefix is renamed away', () => {
    const before = [
        { handle: 'track-a', path: 'E:\\\\Music\\\\01. A.mp3' }
    ];
    const after = [
        { handle: 'track-a', path: 'E:\\\\Music\\\\A renamed.mp3' }
    ];
    const baseline = buildPlaylistOrderEntries(before, folderPath);

    assert.deepEqual(
        Array.from(findModifiedEnumeratedFolderPaths(baseline, after, folderPath)),
        ['e:/music']
    );
});

test('marks a file rename in a numbered folder even when foobar2000 preserves its handle', () => {
    const before = [
        { handle: 'track-a', path: 'E:\\Music\\01. A.mp3' },
        { handle: 'track-b', path: 'E:\\Music\\02. B.mp3' }
    ];
    const after = [
        { handle: 'track-a', path: 'E:\\Music\\01. Renamed A.mp3' },
        before[1]
    ];
    const baseline = buildPlaylistOrderEntries(before, folderPath);

    assert.deepEqual(
        Array.from(findModifiedEnumeratedFolderPaths(baseline, after, folderPath)),
        ['e:/music']
    );
});

test('detects a rename that adds numbering to a previously unnumbered folder', () => {
    const before = [
        { handle: 'track-a', path: 'E:\\\\Music\\\\A.mp3' }
    ];
    const after = [
        { handle: 'track-a', path: 'E:\\\\Music\\\\01. A.mp3' }
    ];
    const baseline = buildPlaylistOrderEntries(before, folderPath);

    assert.deepEqual(
        Array.from(findModifiedEnumeratedFolderPaths(baseline, after, folderPath)),
        ['e:/music']
    );
});
