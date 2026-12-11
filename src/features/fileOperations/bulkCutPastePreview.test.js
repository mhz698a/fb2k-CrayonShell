import test from 'node:test';
import assert from 'node:assert/strict';
import {
    buildBulkCutPastePreview,
    getBulkCutPasteDestinationCandidates
} from './bulkCutPastePreview.js';

function file(path, volumeIdentity = 'volume-a') {
    const fileName = path.split('\\\\').pop();
    const normalizedPath = path.toLowerCase();
    return {
        path,
        normalizedPath,
        fileName,
        volumeIdentity
    };
}

function statesFor(files, targetDirectory, decision = 'keep') {
    const candidates = getBulkCutPasteDestinationCandidates(files, targetDirectory);
    return Object.fromEntries(candidates.map((path) => [
        path.toLowerCase(),
        { exists: false }
    ]));
}

function sourceStatesFor(files) {
    return Object.fromEntries(files.map((entry) => [
        entry.normalizedPath,
        { exists: true, isFile: true, volumeIdentity: entry.volumeIdentity }
    ]));
}

test('builds ready destinations and retains source extensions', () => {
    const files = [file('C:\\Music\\Alpha.flac'), file('C:\\Music\\Beta.mp3')];
    const preview = buildBulkCutPastePreview({
        files,
        targetDirectory: 'C:\\Archive\\',
        targetPath: 'C:\\Archive\\folder-target.flac',
        targetVolumeIdentity: 'volume-a',
        sourceStates: sourceStatesFor(files),
        destinationStates: statesFor(files, 'C:\\Archive\\')
    });

    assert.equal(preview.readyCount, 2);
    assert.equal(preview.blockedCount, 0);
    assert.deepEqual(preview.readyRows.map((row) => row.destinationName), ['Alpha.flac', 'Beta.mp3']);
});

test('blocks files when source and destination volume identities differ', () => {
    const files = [file('C:\\Music\\Alpha.flac', 'volume-a')];
    const preview = buildBulkCutPastePreview({
        files,
        targetDirectory: 'D:\\Archive\\',
        targetVolumeIdentity: 'volume-b',
        sourceStates: sourceStatesFor(files),
        destinationStates: statesFor(files, 'D:\\Archive\\')
    });

    assert.equal(preview.readyCount, 0);
    assert.match(preview.blockedRows[0].reasons.join(' '), /volúmenes diferentes/);
});

test('blocks files already located in the destination directory', () => {
    const files = [file('C:\\Archive\\Alpha.flac')];
    const preview = buildBulkCutPastePreview({
        files,
        targetDirectory: 'C:\\Archive\\',
        targetVolumeIdentity: 'volume-a',
        sourceStates: sourceStatesFor(files),
        destinationStates: statesFor(files, 'C:\\Archive\\')
    });

    assert.match(preview.blockedRows[0].reasons.join(' '), /ya está en la carpeta/);
});

test('blocks existing destinations and unverified destination states', () => {
    const files = [file('C:\\Music\\Alpha.flac'), file('C:\\Music\\Beta.flac')];
    const destinations = statesFor(files, 'C:\\Archive\\');
    destinations['c:\\archive\\alpha.flac'] = { exists: true };
    delete destinations['c:\\archive\\beta.flac'];

    const preview = buildBulkCutPastePreview({
        files,
        targetDirectory: 'C:\\Archive\\',
        targetVolumeIdentity: 'volume-a',
        sourceStates: sourceStatesFor(files),
        destinationStates: destinations
    });

    assert.equal(preview.blockedCount, 2);
    assert.match(preview.files[0].reasons.join(' '), /Ya existe/);
    assert.match(preview.files[1].reasons.join(' '), /No se pudo comprobar si el destino/);
});

test('detects collisions created when enumeration prefixes are removed', () => {
    const files = [
        file('C:\\Music\\01. Alpha.flac'),
        file('C:\\Music\\Alpha.flac')
    ];
    const decision = 'remove';
    const preview = buildBulkCutPastePreview({
        files,
        targetDirectory: 'C:\\Archive\\',
        targetVolumeIdentity: 'volume-a',
        sourceStates: sourceStatesFor(files),
        destinationStates: statesFor(files, 'C:\\Archive\\', decision)
    }, decision);

    assert.equal(preview.readyCount, 0);
    assert.equal(preview.blockedCount, 2);
    assert.ok(preview.files.every((row) => row.reasons.some((reason) => /Colisión/.test(reason))));
});

test('keeps or removes recognized numbering prefixes consistently across the batch', () => {
    const files = [
        file('C:\\Music\\01. Alpha.flac'),
        file('C:\\Music\\02. Beta.mp3')
    ];
    const base = {
        files,
        targetDirectory: 'C:\\Archive\\',
        targetVolumeIdentity: 'volume-a',
        sourceStates: sourceStatesFor(files)
    };
    const keep = buildBulkCutPastePreview({
        ...base,
        destinationStates: statesFor(files, 'C:\\Archive\\')
    }, 'keep');
    const remove = buildBulkCutPastePreview({
        ...base,
        destinationStates: statesFor(files, 'C:\\Archive\\')
    }, 'remove');

    assert.deepEqual(keep.files.map((row) => row.destinationName), ['01. Alpha.flac', '02. Beta.mp3']);
    assert.deepEqual(remove.files.map((row) => row.destinationName), ['Alpha.flac', 'Beta.mp3']);
});

test('candidate destinations include both numbering choices for preflight checks', () => {
    const files = [file('C:\\Music\\01. Alpha.flac')];
    assert.deepEqual(
        getBulkCutPasteDestinationCandidates(files, 'C:\\Archive\\').sort(),
        ['C:\\Archive\\01. Alpha.flac', 'C:\\Archive\\Alpha.flac'].sort()
    );
});

test('blocks invalid source states and target folders without volume identity', () => {
    const files = [file('C:\\Music\\Alpha.flac')];
    const preview = buildBulkCutPastePreview({
        files,
        targetDirectory: '',
        targetVolumeIdentity: '',
        sourceStates: {
            [files[0].normalizedPath]: { exists: false, isFile: false, volumeIdentity: '' }
        },
        destinationStates: {}
    });
    assert.equal(preview.canProceed, false);
    assert.ok(preview.blockedRows[0].reasons.length >= 3);
});
