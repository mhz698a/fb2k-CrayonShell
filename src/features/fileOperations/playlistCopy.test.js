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


test('selected playlist rows retain playlist order and repeated physical tracks', async () => {
    const { getSelectedPlaylistItems } = await import('./playlistCopy.js');
    const items = [
        track('C:\\Music\\002. Beta.mp3', { index: 0 }),
        track('C:\\Music\\001. Alpha.mp3', { index: 1 }),
        track('C:\\Music\\002. Beta.mp3', { index: 2 })
    ];

    assert.deepEqual(
        getSelectedPlaylistItems(items, [2, 1]),
        [items[1], items[2]]
    );
});

test('enumerated copy strips existing prefixes and numbers rows in selected order', async () => {
    const { buildEnumeratedPlaylistCopyText } = await import('./playlistCopy.js');
    const items = [
        track('C:\\Music\\23. Gamma.mp3'),
        track('C:\\Music\\01. Alpha.flac'),
        track('C:\\Music\\23. Gamma.mp3', { index: 2 })
    ];

    assert.equal(
        buildEnumeratedPlaylistCopyText(items),
        '1. Gamma\\n2. Alpha\\n3. Gamma'
    );
});

test('enumerated copy uses two and three digit widths based on selection size', async () => {
    const { buildEnumeratedPlaylistCopyText } = await import('./playlistCopy.js');
    const tenTracks = Array.from({ length: 10 }, (_, index) => (
        track('C:\\Music\\Track ' + (index + 1) + '.mp3', { index })
    ));
    const hundredTracks = Array.from({ length: 100 }, (_, index) => (
        track('C:\\Music\\Track ' + (index + 1) + '.mp3', { index })
    ));

    assert.match(buildEnumeratedPlaylistCopyText(tenTracks).split('\\n')[0], /^01\\. /);
    assert.match(buildEnumeratedPlaylistCopyText(tenTracks).split('\\n')[9], /^10\\. /);
    assert.match(buildEnumeratedPlaylistCopyText(hundredTracks).split('\\n')[0], /^001\\. /);
    assert.match(buildEnumeratedPlaylistCopyText(hundredTracks).split('\\n')[99], /^100\\. /);
});

test('enumerated copy rejects more than 999 valid rows', async () => {
    const { buildEnumeratedPlaylistCopyText } = await import('./playlistCopy.js');
    const tracks = Array.from({ length: 1000 }, (_, index) => (
        track('C:\\Music\\Track ' + index + '.mp3', { index })
    ));
    assert.throws(() => buildEnumeratedPlaylistCopyText(tracks), /máximo de 999/);
});
