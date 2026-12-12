import test from 'node:test';
import assert from 'node:assert/strict';
import {
    buildRenameTarget,
    getNativeFileNameParts,
    normalizeMediaPath,
    stripSubsongSuffix,
    toNativeWindowsPath
} from './fileName.js';

test('preserves the file extension and parent directory', () => {
    const result = buildRenameTarget('E:\\Music\\Track.flac', 'New Track');
    assert.equal(result.newName, 'New Track.flac');
    assert.equal(result.targetPath, 'E:\\Music\\New Track.flac');
    assert.equal(result.currentBaseName, 'Track');
    assert.equal(result.requestedBaseName, 'New Track');
    const verified = buildRenameTarget('E:\\Music\\Track.flac', result.requestedBaseName);
    assert.equal(verified.targetPath, result.targetPath);
});

test('removes the subsong suffix for filesystem operations', () => {
    assert.equal(stripSubsongSuffix('E:\\Music\\Album.cue|subsong:3'), 'E:\\Music\\Album.cue');
    assert.equal(getNativeFileNameParts('E:\\Music\\Album.cue|subsong:3').fileName, 'Album.cue');
});

test('normalizes drive paths for comparison', () => {
    assert.equal(normalizeMediaPath('E:/Music/Track.flac'), 'e:\\music\\track.flac');
    assert.equal(normalizeMediaPath('E:\\Music\\Track.flac|subsong:1'), 'e:\\music\\track.flac');
});

test('converts foobar file URIs with drive paths to native Windows paths', () => {
    const nativePath = 'E:\\_Internal\\2026\\23. music\\24. End of the Hour (η).mp3';
    assert.equal(toNativeWindowsPath('file://' + nativePath), nativePath);
    assert.equal(toNativeWindowsPath('file:///E:/_Internal/2026/Track.mp3'), 'E:\\_Internal\\2026\\Track.mp3');
    assert.equal(toNativeWindowsPath('file://E:/_Internal/2026/Track.mp3'), 'E:\\_Internal\\2026\\Track.mp3');
    assert.equal(
        normalizeMediaPath('file://' + nativePath),
        normalizeMediaPath(nativePath)
    );
});

test('converts UNC file URIs and localhost drive file URIs', () => {
    assert.equal(toNativeWindowsPath('file://server/share/Music/Track.flac'), '\\\\server\\share\\Music\\Track.flac');
    assert.equal(toNativeWindowsPath('file://localhost/E:/Music/Track.flac'), 'E:\\Music\\Track.flac');
});

test('rejects unsupported URI paths instead of converting them into Windows paths', () => {
    assert.equal(normalizeMediaPath('https://example.com/Track.flac'), '');
});

test('allows whitespace before an extension but never at the end of a filename', () => {
    const withExtension = buildRenameTarget('C:\\Music\\Track.mp3', 'Track ');
    assert.equal(withExtension.newName, 'Track .mp3');
    assert.throws(() => buildRenameTarget('C:\\Music\\Track', 'Track '));
    assert.throws(() => buildRenameTarget('C:\\Music\\Track.mp3', 'CON '));
});

test('rejects invalid Windows names and reserved device names', () => {
    for (const value of ['', '   ', 'bad/name', 'bad:name', 'trail.', 'CON', 'LPT1']) {
        assert.throws(() => buildRenameTarget('C:\\Music\\Track.mp3', value));
    }
});

test('rejects non-local paths and names that exceed the final path limit', () => {
    assert.throws(() => buildRenameTarget('https://example.com/track.mp3', 'new'));
    assert.throws(() => buildRenameTarget('C:\\Music\\Track.mp3', 'x'.repeat(247)));
});

test('rejects an unchanged filename', () => {
    assert.throws(() => buildRenameTarget('C:\\Music\\Track.mp3', 'Track'));
});
