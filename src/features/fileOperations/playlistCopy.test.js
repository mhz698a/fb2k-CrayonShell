import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPlaylistCopyText, getPlaylistItemCopyValue } from './playlistCopy.js';

function track(path, extra = {}) {
    return { path, absolutePath: path, ...extra };
}

test('Filename copies the basename without its extension', () => {
    assert.equal(
        getPlaylistItemCopyValue(track('C:\\Music\\001. Alpha.mp3'), 'filename'),
        '001. Alpha'
    );
    assert.equal(
        getPlaylistItemCopyValue(track('C:\\Music\\NoExtension'), 'filename'),
        'NoExtension'
    );
    assert.equal(
        getPlaylistItemCopyValue(track('C:\\Music\\.hidden'), 'filename'),
        '.hidden'
    );
});

test('Copy All Filenames preserves playlist order and repeated rows', () => {
    const items = [
        track('C:\\Music\\003. Gamma.flac'),
        track('C:\\Music\\001. Alpha.mp3'),
        track('C:\\Music\\003. Gamma.flac', { index: 2 })
    ];

    assert.equal(
        buildPlaylistCopyText(items, 'filename'),
        '003. Gamma\n001. Alpha\n003. Gamma'
    );
});

test('Copy All Paths preserves playlist order and strips subsong suffixes', () => {
    const items = [
        track('C:\\Music\\003. Gamma.flac|subsong:1'),
        track('D:\\Archive\\001. Alpha.mp3')
    ];

    assert.equal(
        buildPlaylistCopyText(items, 'path'),
        'C:\\Music\\003. Gamma.flac\nD:\\Archive\\001. Alpha.mp3'
    );
});

test('copy helpers ignore rows without a usable path', () => {
    assert.equal(
        buildPlaylistCopyText([track(''), { title: 'Missing path' }, track('C:\\Music\\Alpha.mp3')], 'filename'),
        'Alpha'
    );
    assert.equal(buildPlaylistCopyText([], 'path'), '');
});
