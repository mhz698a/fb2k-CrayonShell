import test from 'node:test';
import assert from 'node:assert/strict';
import {
    buildFolderRenameTarget,
    classifyFolderPlaylistRowPath,
    collectFolderPlaylistRows,
    isPathWithinDirectory,
    mapFolderDescendantPath
} from './folderRename.js';

const source = 'E:\\_Internal\\2026\\23. music\\23. s.r.ballerina_night';
const target = 'E:\\_Internal\\2026\\23. music\\23. s.r.night';

test('uses directory-boundary matching and rejects similarly prefixed siblings', () => {
    assert.equal(isPathWithinDirectory(source + '\\song.flac', source), true);
    assert.equal(isPathWithinDirectory(source + '-backup\\song.flac', source), false);
    assert.equal(isPathWithinDirectory('E:\\_Internal\\2026\\23. music\\23. s.r.ballerina_nightfall\\song.flac', source), false);
});

test('maps descendant paths to the renamed directory without changing nested structure', () => {
    assert.equal(
        mapFolderDescendantPath(source + '\\subfolder\\track.flac', source, target),
        target.toLocaleLowerCase('en-US') + '\\subfolder\\track.flac'
    );
});

test('collects every playlist row under the source folder, preserving index and subsong', () => {
    const rows = collectFolderPlaylistRows([
        { index: 0, handle: 'outside', path: 'E:\\_Internal\\2026\\other\\song.flac', subsong: 0 },
        { index: 1, handle: 'cue-1', path: source + '\\album.cue', subsong: 1 },
        { index: 2, handle: 'other', path: source + '\\song.flac', subsong: 0 },
        { index: 3, handle: 'cue-2', absolutePath: source + '\\album.cue', path: source + '\\album.cue', subsong: 2 }
    ], source, target);

    assert.deepEqual(rows.map(({ index, handle, subsong }) => ({ index, handle, subsong })), [
        { index: 1, handle: 'cue-1', subsong: 1 },
        { index: 2, handle: 'other', subsong: 0 },
        { index: 3, handle: 'cue-2', subsong: 2 }
    ]);
    assert.equal(rows[2].targetPath, (target + '\\album.cue').toLocaleLowerCase('en-US'));
});

test('builds a same-parent folder rename target', () => {
    assert.deepEqual(buildFolderRenameTarget(source, '23. s.r.new_name'), {
        sourceDirectory: source,
        targetDirectory: 'E:\\_Internal\\2026\\23. music\\23. s.r.new_name',
        newName: '23. s.r.new_name',
        parentDirectory: 'E:\\_Internal\\2026\\23. music'
    });
    assert.throws(() => buildFolderRenameTarget(source, 'bad/name'), /no es válido/);
    assert.throws(() => buildFolderRenameTarget(source, 'x'.repeat(256)), /255 caracteres/);
    assert.throws(() => buildFolderRenameTarget('E:\\' + 'p'.repeat(254) + '\\old', 'new'), /259 caracteres/);
    assert.throws(() => buildFolderRenameTarget(source, '23. s.r.ballerina_night'), /no ha cambiado/);
});

test('classifies host-updated playlist paths before stale cached source paths', () => {
    assert.equal(
        classifyFolderPlaylistRowPath({
            absolutePath: source + '\\song.flac',
            path: target + '\\song.flac'
        }, source, target),
        'target'
    );
    assert.equal(
        classifyFolderPlaylistRowPath({ path: source + '\\song.flac' }, source, target),
        'source'
    );
    assert.equal(
        classifyFolderPlaylistRowPath({ path: 'E:\\_Internal\\2026\\elsewhere\\song.flac' }, source, target),
        'other'
    );
});
