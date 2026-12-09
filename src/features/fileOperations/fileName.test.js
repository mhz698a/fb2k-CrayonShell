import test from 'node:test';
import assert from 'node:assert/strict';
import {
    buildRenameTarget,
    getNativeFileNameParts,
    normalizeMediaPath,
    stripSubsongSuffix
} from './fileName.js';

test('preserves the file extension and parent directory', () => {
    const result = buildRenameTarget('E:\\Music\\Track.flac', 'New Track');
    assert.equal(result.newName, 'New Track.flac');
    assert.equal(result.targetPath, 'E:\\Music\\New Track.flac');
    assert.equal(result.currentBaseName, 'Track');
});

test('removes the subsong suffix for filesystem operations', () => {
    assert.equal(stripSubsongSuffix('E:\\Music\\Album.cue|subsong:3'), 'E:\\Music\\Album.cue');
    assert.equal(getNativeFileNameParts('E:\\Music\\Album.cue|subsong:3').fileName, 'Album.cue');
});

test('normalizes drive paths for comparison', () => {
    assert.equal(normalizeMediaPath('E:/Music/Track.flac'), 'e:\\music\\track.flac');
    assert.equal(normalizeMediaPath('E:\\Music\\Track.flac|subsong:1'), 'e:\\music\\track.flac');
});

test('rejects invalid Windows names and reserved device names', () => {
    for (const value of ['', '   ', 'bad/name', 'bad:name', 'trail.', 'trail ', 'CON', 'LPT1']) {
        assert.throws(() => buildRenameTarget('C:\\Music\\Track.mp3', value));
    }
});

test('rejects non-local paths and names that exceed the final path limit', () => {
    assert.throws(() => buildRenameTarget('https://example.com/track.mp3', 'new'));
    assert.throws(() => buildRenameTarget('C:\\Music\\Track.mp3', 'x'.repeat(240)));
});

test('rejects an unchanged filename', () => {
    assert.throws(() => buildRenameTarget('C:\\Music\\Track.mp3', 'Track'));
});
