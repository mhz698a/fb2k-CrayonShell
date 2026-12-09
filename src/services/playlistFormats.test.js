import assert from 'node:assert/strict';
import test from 'node:test';
import { PLAYLIST_FORMATS } from './playlistFormats.js';

test('derives the playlist year from the path, not from duration metadata', () => {
    assert.match(PLAYLIST_FORMATS.details, /\$ifgreater\(\$len\(%path%\),17,\$substr\(%path%,14,17\)\. ,00\. \)/);
    assert.doesNotMatch(PLAYLIST_FORMATS.details, /\$if\(%length%,\$substr\(%path%/);
});

test('uses the file name whenever a playlist path is available', () => {
    assert.match(PLAYLIST_FORMATS.details, /\$if\(%path%,%filename% /);
    assert.doesNotMatch(PLAYLIST_FORMATS.details, /\$if\(%length%,%filename%/);
});
