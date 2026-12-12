import assert from 'node:assert/strict';
import test from 'node:test';
import {
    addPlaylistYearToDetails,
    extractPlaylistYear,
    PLAYLIST_FORMATS
} from './playlistFormats.js';

test('does not derive the playlist year from fixed character positions or duration metadata', () => {
    assert.doesNotMatch(PLAYLIST_FORMATS.details, /\$substr\(%path%/);
    assert.doesNotMatch(PLAYLIST_FORMATS.details, /00\. /);
    assert.doesNotMatch(PLAYLIST_FORMATS.details, /%length%/);
});

test('extracts the year from the first four-digit directory under the configured Yearbook root', () => {
    const path = 'E:\\_Internal\\2026\\23. _d.rt\\clip.mkv';
    assert.equal(extractPlaylistYear(path, 'E:\\_Internal'), '2026');
    assert.equal(
        addPlaylistYearToDetails('clip', path, 'E:\\_Internal'),
        '2026. clip'
    );
});

test('finds the year when folders exist between the root and the year directory', () => {
    const path = 'E:\\_Internal\\Music\\2027\\Series\\Disk 1\\clip.mp3';
    assert.equal(extractPlaylistYear(path, 'E:\\_Internal'), '2027');
    assert.equal(
        extractPlaylistYear('F:\\Archive\\2031\\folder\\track.mp3', 'F:\\Archive'),
        '2031'
    );
});

test('supports UNC roots and Windows file URLs', () => {
    assert.equal(
        extractPlaylistYear(
            '\\\\server\\share\\Yearbook\\2028\\track.flac',
            '\\\\server\\share\\Yearbook'
        ),
        '2028'
    );
    assert.equal(
        extractPlaylistYear('file:///E:/_Internal/2029/folder/track.mp3', 'E:\\_Internal'),
        '2029'
    );
});

test('does not match paths outside the configured root or partial root names', () => {
    assert.equal(
        extractPlaylistYear('E:\\_InternalBackup\\2026\\folder\\track.mp3', 'E:\\_Internal'),
        ''
    );
    assert.equal(
        addPlaylistYearToDetails('track.mp3', 'C:\\Music\\track.mp3', 'E:\\_Internal'),
        'track.mp3'
    );
});

test('uses the file name whenever a playlist path is available', () => {
    assert.match(PLAYLIST_FORMATS.details, /\$if\(%path%,%filename% /);
    assert.doesNotMatch(PLAYLIST_FORMATS.details, /\$if\(%length%,%filename%/);
});
