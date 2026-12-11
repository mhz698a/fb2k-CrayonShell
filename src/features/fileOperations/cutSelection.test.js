import test from 'node:test';
import assert from 'node:assert/strict';
import {
    buildCutSelectionSnapshot,
    getNativeWindowsFilePath,
    isCutSelectionSource,
    isSameCutSelection,
    normalizeNativeWindowsFilePath
} from './cutSelection.js';

const playlist = {
    playlistGuid: 'playlist-guid',
    playlistIndex: 2,
    playlistName: 'Library'
};

test('builds one cut entry for a physical file selected through several subsongs', () => {
    const result = buildCutSelectionSnapshot([
        { index: 3, handle: 'handle-a', path: 'E:\\Music\\Album.cue|subsong:0', subsong: 0, title: 'Track A' },
        { index: 4, handle: 'handle-b', path: 'E:/Music/Album.cue|subsong:1', subsong: 1, title: 'Track B' }
    ], playlist);

    assert.equal(result.length, 1);
    assert.equal(result[0].path, 'E:\\Music\\Album.cue');
    assert.equal(result[0].rows.length, 2);
    assert.deepEqual(result[0].rows.map((row) => row.itemIndex), [3, 4]);
});

test('deduplicates repeated physical playlist rows without losing their references', () => {
    const result = buildCutSelectionSnapshot([
        { index: 1, path: 'C:\\Music\\Track.flac' },
        { index: 9, path: 'c:/music/track.flac' }
    ], playlist);

    assert.equal(result.length, 1);
    assert.deepEqual(result[0].rows.map((row) => row.itemIndex), [1, 9]);
});

test('accepts native drive and UNC paths but rejects URI and relative paths', () => {
    assert.equal(getNativeWindowsFilePath('D:\\Music\\Track.mp3'), 'D:\\Music\\Track.mp3');
    assert.equal(getNativeWindowsFilePath('\\\\nas\\music\\Track.mp3'), '\\\\nas\\music\\Track.mp3');
    assert.equal(getNativeWindowsFilePath('file://D:/Music/Track.mp3'), '');
    assert.equal(getNativeWindowsFilePath('https://example.com/Track.mp3'), '');
    assert.equal(getNativeWindowsFilePath('Music\\Track.mp3'), '');
});

test('normalizes native Windows separators and case without URI conversion', () => {
    assert.equal(
        normalizeNativeWindowsFilePath('E:/Music/Track.flac'),
        normalizeNativeWindowsFilePath('e:\\music\\track.flac')
    );
    assert.equal(normalizeNativeWindowsFilePath('file://E:/Music/Track.flac'), '');
});

test('rejects a selection containing an unresolved row instead of silently cutting a subset', () => {
    assert.throws(() => buildCutSelectionSnapshot([
        { index: 1, path: 'C:\\Music\\Track.mp3' },
        { index: 2, path: 'virtual://track/2' }
    ], playlist), /rutas nativas de Windows/);
});

test('uses the native path field when the alternate path field is not a filesystem path', () => {
    const result = buildCutSelectionSnapshot([
        { index: 7, absolutePath: 'file://unavailable', path: 'F:\\Music\\Track.flac' }
    ], playlist);
    assert.equal(result[0].path, 'F:\\Music\\Track.flac');
});

test('does not treat the same path from another playlist as the same Cut selection', () => {
    const first = buildCutSelectionSnapshot([
        { index: 1, path: 'C:\\Music\\Track.flac' }
    ], playlist);
    const second = buildCutSelectionSnapshot([
        { index: 1, path: 'C:\\Music\\Track.flac' }
    ], { ...playlist, playlistGuid: 'another-playlist' });
    assert.equal(isSameCutSelection(first, second), false);
});

test('identifies rows by physical path and compares selected physical-file sets', () => {
    const selected = buildCutSelectionSnapshot([
        { index: 1, path: 'C:\\Music\\A.flac' },
        { index: 2, path: 'C:\\Music\\B.flac' }
    ], playlist);
    assert.equal(isCutSelectionSource(selected, { path: 'c:/music/a.flac' }), true);
    assert.equal(isCutSelectionSource(selected, { path: 'C:\\Music\\C.flac' }), false);
    assert.equal(isSameCutSelection(selected, [...selected].reverse()), true);
});
