import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeFolderEnumeration } from './enumeration.js';

function track(fileName, folder = 'C:\\Music', extra = {}) {
    return {
        path: folder + '\\' + fileName,
        absolutePath: folder + '\\' + fileName,
        subsong: 0,
        handle: fileName,
        ...extra
    };
}

function analyze(fileNames, options = {}) {
    const items = fileNames.map((fileName) => track(fileName));
    return analyzeFolderEnumeration(items[0], items, options);
}

test('Create is available only when every eligible file has no enumeration', () => {
    const result = analyze(['Alpha.mp3', 'Beta.flac', 'Gamma.m4a']);
    assert.equal(result.status, 'unnumbered');
    assert.equal(result.actions.create.enabled, true);
    assert.equal(result.actions.apply.enabled, false);
    assert.equal(result.actions.regenerate.enabled, false);
    assert.equal(result.actions.remove.enabled, false);
});

test('recognizes consistent one-, two-, and three-digit numbering widths', () => {
    for (const names of [
        ['1. Alpha.mp3', '2. Beta.mp3'],
        ['01. Alpha.mp3', '02. Beta.mp3'],
        ['001. Alpha.mp3', '002. Beta.mp3']
    ]) {
        const result = analyze(names);
        assert.equal(result.status, 'numbered');
        assert.equal(result.width, names[0].slice(0, names[0].indexOf('.')).length);
        assert.equal(result.actions.remove.enabled, true);
        assert.equal(result.actions.regenerate.enabled, false);
    }
});

test('Apply requires a manual playlist order change and uniform numbering', () => {
    const names = ['001. Alpha.mp3', '002. Beta.mp3', '003. Gamma.mp3'];
    const unchanged = analyze(names);
    const changed = analyze(names, { orderModified: true });
    assert.equal(unchanged.actions.apply.enabled, false);
    assert.match(unchanged.actions.apply.reason, /Drag and Drop/);
    assert.equal(changed.actions.apply.enabled, true);
});

test('Regenerate is available only for a uniform sequence with gaps', () => {
    const result = analyze(['001. Alpha.mp3', '003. Gamma.mp3', '004. Delta.mp3']);
    assert.equal(result.status, 'numbered-with-gaps');
    assert.equal(result.hasGaps, true);
    assert.equal(result.actions.regenerate.enabled, true);
    assert.equal(result.actions.remove.enabled, true);
});

test('mixed widths, mixed names, duplicate numbers and malformed prefixes block destructive actions', () => {
    const cases = [
        ['01. Alpha.mp3', '002. Beta.mp3'],
        ['01. Alpha.mp3', 'Beta.mp3'],
        ['01. Alpha.mp3', '01. Beta.mp3'],
        ['000. Alpha.mp3', '001. Beta.mp3'],
        ['01 - Alpha.mp3', '02 - Beta.mp3'],
        ['1234. Alpha.mp3', '1235. Beta.mp3']
    ];

    for (const names of cases) {
        const result = analyze(names);
        assert.equal(result.actions.create.enabled, false, names.join(', '));
        assert.equal(result.actions.apply.enabled, false, names.join(', '));
        assert.equal(result.actions.regenerate.enabled, false, names.join(', '));
        assert.equal(result.actions.remove.enabled, false, names.join(', '));
    }
});

test('the analysis is scoped to the clicked file folder and deduplicates physical paths', () => {
    const clicked = track('01. Alpha.mp3');
    const beta = track('02. Beta.mp3');
    const items = [
        clicked,
        beta,
        track('01. Outside.mp3', 'C:\\Other'),
        { ...beta, handle: 'duplicate-playlist-row' }
    ];
    const result = analyzeFolderEnumeration(clicked, items);
    assert.equal(result.files.length, 2);
    assert.equal(result.folderPath, 'C:\\Music');
    assert.equal(result.files[1].rows.length, 2);
    assert.equal(result.actions.remove.enabled, true);
});

test('CUE and subsong-backed files are listed as skipped and block incomplete operations', () => {
    const cue = track('Album.cue', 'C:\\Music', { subsong: 1 });
    const ordinary = track('01. Single.mp3');
    const result = analyzeFolderEnumeration(ordinary, [ordinary, cue]);
    assert.equal(result.status, 'contains-unsupported');
    assert.equal(result.skipped.length, 1);
    assert.equal(result.actions.create.enabled, false);
    assert.equal(result.actions.remove.enabled, false);
    assert.match(result.actions.create.reason, /CUE\/subsong/);
});

test('a non-local selected item cannot start folder enumeration', () => {
    const result = analyzeFolderEnumeration({ path: 'https://example.com/stream.mp3' }, []);
    assert.equal(result.status, 'unsupported-target');
    assert.equal(result.folderPath, '');
    assert.equal(result.actions.create.enabled, false);
    assert.equal(result.skipped.length, 1);
});
