import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeFolderEnumeration, buildEnumerationPreview } from './enumeration.js';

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

test('analyzes the contextual playlist row only once when it is already in the playlist snapshot', () => {
    const item = track('Alpha.mp3', 'C:\\Music', { index: 0, handle: 'track-1' });
    const result = analyzeFolderEnumeration(item, [item]);
    assert.equal(result.files.length, 1);
    assert.equal(result.files[0].rows.length, 1);
    assert.equal(result.files[0].rows[0].index, 0);
});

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
    const names = ['002. Beta.mp3', '001. Alpha.mp3', '003. Gamma.mp3'];
    const unchanged = analyze(names);
    const changed = analyze(names, { orderModified: true });
    assert.equal(unchanged.actions.apply.enabled, false);
    assert.match(unchanged.actions.apply.reason, /Drag and Drop/);
    assert.equal(changed.actions.apply.enabled, true);
    assert.equal(changed.orderMismatch, true);
});

test('Regenerate is enabled by numbering gaps alone, without requiring new unnumbered files', () => {
    const result = analyze(['001. Alpha.mp3', '003. Gamma.mp3', '004. Delta.mp3']);
    assert.equal(result.status, 'numbered-with-gaps');
    assert.equal(result.hasGaps, true);
    assert.equal(result.files.every((file) => file.prefix.kind === 'numbered'), true);
    assert.equal(result.actions.regenerate.enabled, true);
    assert.equal(result.actions.remove.enabled, true);
    const preview = buildEnumerationPreview(result, 'regenerate');
    assert.deepEqual(preview.entries.map((entry) => entry.newName), [
        '001. Alpha.mp3',
        '002. Gamma.mp3',
        '003. Delta.mp3'
    ]);
    assert.deepEqual(preview.changes.map((entry) => entry.newName), [
        '002. Gamma.mp3',
        '003. Delta.mp3'
    ]);
});

test('duplicate enumeration groups identify every distinct file sharing a number', () => {
    const result = analyze([
        '01. Alpha.mp3',
        '01. Beta.mp3',
        '02. Gamma.mp3',
        '03. Delta.mp3'
    ]);

    assert.equal(result.hasDuplicates, true);
    assert.deepEqual(result.duplicateGroups, [{
        number: 1,
        files: [
            {
                fileName: '01. Alpha.mp3',
                path: 'C:\\Music\\01. Alpha.mp3',
                playlistRows: []
            },
            {
                fileName: '01. Beta.mp3',
                path: 'C:\\Music\\01. Beta.mp3',
                playlistRows: []
            }
        ]
    }]);
});

test('duplicate search remains available when duplicated numeric values use mixed widths', () => {
    const first = track('01. Alpha.mp3', 'C:\\Music', { index: 0 });
    const second = track('1. Beta.mp3', 'C:\\Music', { index: 1 });
    const result = analyzeFolderEnumeration(first, [first, second]);

    assert.equal(result.status, 'mixed-width');
    assert.equal(result.hasDuplicates, true);
    assert.equal(result.duplicateGroups[0].number, 1);
    assert.deepEqual(result.duplicateGroups[0].files.map((file) => file.playlistRows), [[1], [2]]);
});

test('duplicate enumeration search is omitted when every numeric prefix is unique', () => {
    const result = analyze(['01. Alpha.mp3', '02. Beta.mp3']);

    assert.equal(result.hasDuplicates, false);
    assert.deepEqual(result.duplicateGroups, []);
});

test('Regenerate detects real gaps even when the numbering also contains duplicates', () => {
    const sourceNumbers = [
        ...Array.from({ length: 23 }, (_, index) => index + 1),
        ...Array.from({ length: 10 }, (_, index) => index + 25),
        36,
        36,
        ...Array.from({ length: 20 }, (_, index) => index + 37),
        58,
        59,
        ...Array.from({ length: 22 }, (_, index) => index + 63)
    ];
    const names = sourceNumbers.map((number, index) => (
        String(number).padStart(2, '0') + '. Track ' + (index + 1) + '.mp3'
    ));
    const result = analyze(names);

    assert.equal(result.files.length, 79);
    assert.equal(result.status, 'numbered-with-gaps-and-duplicates');
    assert.equal(result.hasGaps, true);
    assert.equal(result.actions.regenerate.enabled, true);
    assert.equal(result.actions.remove.enabled, false);

    const preview = buildEnumerationPreview(result, 'regenerate');
    assert.equal(preview.entries.length, 79);
    assert.deepEqual(
        preview.entries.map((entry) => entry.newName),
        names.map((name, index) => String(index + 1).padStart(2, '0') + '. Track ' + (index + 1) + '.mp3')
    );
    assert.equal(preview.canExecute, true);
});

test('mixed widths, mixed names, duplicate numbers and malformed prefixes block destructive actions', () => {
    const cases = [
        ['01. Alpha.mp3', '002. Beta.mp3'],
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


test('Apply remains unavailable when the changed playlist order does not affect this folder', () => {
    const result = analyze(['001. Alpha.mp3', '002. Beta.mp3'], { orderModified: true });
    assert.equal(result.orderMismatch, false);
    assert.equal(result.actions.apply.enabled, false);
    assert.match(result.actions.apply.reason, /ya coincide/);
});

test('Create preview generates sequential names using a width based on the file count', () => {
    const short = analyze(['Alpha.mp3', 'Beta.mp3', 'Gamma.mp3']);
    const shortPreview = buildEnumerationPreview(short, 'create');
    assert.deepEqual(shortPreview.changes.map((entry) => entry.newName), [
        '1. Alpha.mp3',
        '2. Beta.mp3',
        '3. Gamma.mp3'
    ]);
    assert.equal(shortPreview.canExecute, true);

    const tenFiles = Array.from({ length: 10 }, (_, index) => `Track ${index + 1}.mp3`);
    const widePreview = buildEnumerationPreview(analyze(tenFiles), 'create');
    assert.equal(widePreview.width, 2);
    assert.equal(widePreview.changes[0].newName, '01. Track 1.mp3');
    assert.equal(widePreview.changes[9].newName, '10. Track 10.mp3');
});

test('Apply preview assigns numbers in the current playlist order', () => {
    const result = analyze(['002. Beta.mp3', '001. Alpha.mp3'], { orderModified: true });
    const preview = buildEnumerationPreview(result, 'apply');
    assert.deepEqual(preview.changes.map((entry) => entry.newName), [
        '001. Beta.mp3',
        '002. Alpha.mp3'
    ]);
});

test('Regenerate preview compacts gaps while preserving the current folder row order', () => {
    const result = analyze(['003. Gamma.mp3', '001. Alpha.mp3', '004. Delta.mp3']);
    const preview = buildEnumerationPreview(result, 'regenerate');
    assert.deepEqual(preview.changes.map((entry) => entry.newName), [
        '001. Gamma.mp3',
        '002. Alpha.mp3',
        '003. Delta.mp3'
    ]);
});

test('Remove preview strips only the recognized numeric prefix and preserves the filename remainder', () => {
    const result = analyze(['001. Alpha.mp3', '002.  Beta .mp3']);
    const preview = buildEnumerationPreview(result, 'remove');
    assert.deepEqual(preview.changes.map((entry) => entry.newName), [
        'Alpha.mp3',
        ' Beta .mp3'
    ]);
});

test('preview rejects actions that are not available for the analyzed folder', () => {
    const result = analyze(['01. Alpha.mp3', '002. Beta.mp3']);
    assert.throws(() => buildEnumerationPreview(result, 'remove'), /mismo formato y ancho/);
});

test('Create is disabled when a folder contains more than 999 eligible files', () => {
    const names = Array.from({ length: 1000 }, (_, index) => `Track ${index + 1}.mp3`);
    const result = analyze(names);
    assert.equal(result.actions.create.enabled, false);
    assert.match(result.actions.create.reason, /máximo de 999/);
    assert.throws(() => buildEnumerationPreview(result, 'create'), /máximo de 999/);
});

test('preview reports Windows filename length and path validation errors', () => {
    const longName = 'A'.repeat(245) + '.mp3';
    const result = analyze([longName]);
    const preview = buildEnumerationPreview(result, 'create');
    assert.equal(preview.errors.length, 1);
    assert.match(preview.errors[0].reason, /255 caracteres|longitud/);
});


test('Regenerate appends trailing unnumbered files after compacting existing gaps', () => {
    const result = analyze([
        '001. Alpha.mp3',
        '003. Gamma.mp3',
        '004. Delta.mp3',
        'Epsilon.mp3',
        'Zeta.mp3'
    ]);

    assert.equal(result.status, 'numbered-with-gaps-and-unnumbered');
    assert.equal(result.actions.regenerate.enabled, true);
    assert.equal(result.actions.apply.enabled, false);
    assert.equal(result.actions.remove.enabled, false);

    const preview = buildEnumerationPreview(result, 'regenerate');
    assert.deepEqual(preview.entries.map((entry) => entry.newName), [
        '001. Alpha.mp3',
        '002. Gamma.mp3',
        '003. Delta.mp3',
        '004. Epsilon.mp3',
        '005. Zeta.mp3'
    ]);
});

test('Regenerate accepts a numbered sequence followed by one unnumbered file', () => {
    const result = analyze(['01. Alpha.mp3', 'Beta.mp3']);

    assert.equal(result.actions.create.enabled, false);
    assert.equal(result.actions.apply.enabled, false);
    assert.equal(result.actions.regenerate.enabled, true);
    assert.equal(result.actions.remove.enabled, false);
});

test('Regenerate appends trailing unnumbered files even when the numbered prefix has no gaps', () => {
    const result = analyze(['01. Alpha.mp3', '02. Beta.mp3', 'Gamma.mp3']);

    assert.equal(result.status, 'numbered-with-trailing-unnumbered');
    assert.equal(result.hasGaps, false);
    assert.equal(result.actions.regenerate.enabled, true);
    assert.deepEqual(
        buildEnumerationPreview(result, 'regenerate').entries.map((entry) => entry.newName),
        ['01. Alpha.mp3', '02. Beta.mp3', '03. Gamma.mp3']
    );
});

test('Regenerate is disabled when appending unnumbered files would exceed three digits', () => {
    const names = Array.from({ length: 999 }, (_, index) => (
        String(index + 1).padStart(3, '0') + '. Track ' + (index + 1) + '.mp3'
    ));
    names.push('Last Track.mp3');

    const result = analyze(names);

    assert.equal(result.files.length, 1000);
    assert.equal(result.status, 'numbered-with-trailing-unnumbered');
    assert.equal(result.actions.regenerate.enabled, false);
    assert.match(result.actions.regenerate.reason, /máximo de 999 archivos/);
});

test('Regenerate rejects unnumbered files interleaved with numbered files', () => {
    const result = analyze(['01. Alpha.mp3', 'Beta.mp3', '02. Gamma.mp3']);

    assert.equal(result.status, 'mixed-or-malformed');
    assert.equal(result.actions.regenerate.enabled, false);
    assert.match(result.actions.regenerate.reason, /al final de la playlist/);
});

test('moving a numbered file can derive a destination filename without its prefix', async () => {
    const { getFileNameWithoutEnumerationPrefix } = await import('./enumeration.js');

    assert.equal(
        getFileNameWithoutEnumerationPrefix('C:\\Music\\01. Alpha.mp3'),
        'Alpha.mp3'
    );
    assert.equal(
        getFileNameWithoutEnumerationPrefix('C:\\Music\\001.  Alpha.flac'),
        ' Alpha.flac'
    );
    assert.throws(
        () => getFileNameWithoutEnumerationPrefix('C:\\Music\\Alpha.mp3'),
        /prefijo de enumeración reconocido/
    );
});

test('expected enumeration prefix detection accepts only the supported numeric prefix format', async () => {
    const { hasExpectedEnumerationPrefix } = await import('./enumeration.js');

    assert.equal(hasExpectedEnumerationPrefix(track('001. Alpha.mp3')), true);
    assert.equal(hasExpectedEnumerationPrefix(track('01. Alpha.mp3')), true);
    assert.equal(hasExpectedEnumerationPrefix(track('01 - Alpha.mp3')), false);
    assert.equal(hasExpectedEnumerationPrefix(track('Alpha.mp3')), false);
});
