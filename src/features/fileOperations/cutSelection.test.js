import test from 'node:test';
import assert from 'node:assert/strict';
import {
    buildCutSelectionSnapshot,
    buildCutPasteBatchPlan,
    getNativeWindowsFilePath,
    isCutSelectionSource,
    isLibraryViewerSelectionSource,
    isSameCutSelection,
    normalizeNativeWindowsFilePath
} from './cutSelection.js';

const playlist = {
    playlistGuid: 'playlist-guid',
    playlistIndex: 2,
    playlistName: 'Library'
};

test('builds one cut entry for a physical file selected through several subsongs', () => {
    const result = buildCutSelectionSnapshot([
        { index: 3, handle: 'handle-a', path: 'E:\\Music\\Album.cue|subsong:0', subsong: 0, title: 'Track A' },
        { index: 4, handle: 'handle-b', path: 'E:/Music/Album.cue|subsong:1', subsong: 1, title: 'Track B' }
    ], playlist);

    assert.equal(result.length, 1);
    assert.equal(result[0].path, 'E:\\Music\\Album.cue');
    assert.equal(result[0].rows.length, 2);
    assert.deepEqual(result[0].rows.map((row) => row.itemIndex), [3, 4]);
});

test('deduplicates repeated physical playlist rows without losing their references', () => {
    const result = buildCutSelectionSnapshot([
        { index: 1, path: 'C:\\Music\\Track.flac' },
        { index: 9, path: 'c:/music/track.flac' }
    ], playlist);

    assert.equal(result.length, 1);
    assert.deepEqual(result[0].rows.map((row) => row.itemIndex), [1, 9]);
});

test('accepts native drive and UNC paths but rejects URI and relative paths', () => {
    assert.equal(getNativeWindowsFilePath('D:\\Music\\Track.mp3'), 'D:\\Music\\Track.mp3');
    assert.equal(getNativeWindowsFilePath('\\\\nas\\music\\Track.mp3'), '\\\\nas\\music\\Track.mp3');
    assert.equal(getNativeWindowsFilePath('virtual://unsupported/Track.mp3'), '');
    assert.equal(getNativeWindowsFilePath('https://example.com/Track.mp3'), '');
    assert.equal(getNativeWindowsFilePath('Music\\Track.mp3'), '');
});

test('normalizes native Windows separators and case without URI conversion', () => {
    assert.equal(
        normalizeNativeWindowsFilePath('E:/Music/Track.flac'),
        normalizeNativeWindowsFilePath('e:\\music\\track.flac')
    );
    assert.equal(normalizeNativeWindowsFilePath('virtual://unsupported/Track.flac'), '');
});

test('rejects a selection containing an unresolved row instead of silently cutting a subset', () => {
    assert.throws(() => buildCutSelectionSnapshot([
        { index: 1, path: 'C:\\Music\\Track.mp3' },
        { index: 2, path: 'virtual://track/2' }
    ], playlist), /rutas nativas de Windows/);
});

test('uses the native path field when the alternate path field is not a filesystem path', () => {
    const result = buildCutSelectionSnapshot([
        { index: 7, absolutePath: 'virtual://unavailable', path: 'F:\\Music\\Track.flac' }
    ], playlist);
    assert.equal(result[0].path, 'F:\\Music\\Track.flac');
});

test('recognizes Library Viewer Selection as a dynamic source playlist', () => {
    assert.equal(isLibraryViewerSelectionSource('Library Viewer Selection', 'Library Viewer Selection'), true);
    assert.equal(isLibraryViewerSelectionSource('Default Playlist', 'Library Viewer Selection'), false);
    assert.equal(isLibraryViewerSelectionSource('', 'Library Viewer Selection'), false);
});

test('does not treat the same path from another playlist as the same Cut selection', () => {
    const first = buildCutSelectionSnapshot([
        { index: 1, path: 'C:\\Music\\Track.flac' }
    ], playlist);
    const second = buildCutSelectionSnapshot([
        { index: 1, path: 'C:\\Music\\Track.flac' }
    ], { ...playlist, playlistGuid: 'another-playlist' });
    assert.equal(isSameCutSelection(first, second), false);
});

test('identifies rows by physical path and compares selected physical-file sets', () => {
    const selected = buildCutSelectionSnapshot([
        { index: 1, path: 'C:\\Music\\A.flac' },
        { index: 2, path: 'C:\\Music\\B.flac' }
    ], playlist);
    assert.equal(isCutSelectionSource(selected, { path: 'c:/music/a.flac' }), true);
    assert.equal(isCutSelectionSource(selected, { path: 'C:\\Music\\C.flac' }), false);
    assert.equal(isSameCutSelection(selected, [...selected].reverse()), true);
});


const volume = '11111111-2222-3333-4444-555555555555';

function cutFile(path, itemIndex = 0) {
    return {
        path,
        pathKey: normalizeNativeWindowsFilePath(path),
        playlistGuid: playlist.playlistGuid,
        playlistIndex: playlist.playlistIndex,
        volumeIdentity: volume,
        playlistRows: [{ index: itemIndex, handle: 'handle-' + itemIndex, subsong: 0 }]
    };
}

test('builds a same-volume batch plan without changing source filenames', () => {
    const plan = buildCutPasteBatchPlan([
        cutFile('E:\\Music\\A.flac', 1),
        cutFile('E:\\Music\\B.flac', 2)
    ], {
        targetPath: 'E:\\Music\\Destination\\Existing.mp3',
        targetVolumeIdentity: volume
    });

    assert.equal(plan.requiresNumberingDecision, false);
    assert.deepEqual(plan.files.map((file) => file.destinationPath), [
        'E:\\Music\\Destination\\A.flac',
        'E:\\Music\\Destination\\B.flac'
    ]);
});

test('builds a batch plan directly from a new sibling directory path', () => {
    const plan = buildCutPasteBatchPlan([
        cutFile('E:\\Music\\Source\\A.flac', 1),
        cutFile('E:\\Music\\Source\\B.flac', 2)
    ], {
        targetDirectory: 'E:/Music/New Folder',
        targetVolumeIdentity: volume
    });

    assert.equal(plan.requiresNumberingDecision, false);
    assert.equal(plan.targetDirectory, 'E:\\Music\\New Folder\\');
    assert.deepEqual(plan.files.map((file) => file.destinationPath), [
        'E:\\Music\\New Folder\\A.flac',
        'E:\\Music\\New Folder\\B.flac'
    ]);
});

test('rejects a non-native target directory for new-subfolder paste', () => {
    assert.throws(() => buildCutPasteBatchPlan([
        cutFile('E:\\Music\\Source\\A.flac', 1)
    ], {
        targetDirectory: 'file:///E:/Music/New%20Folder',
        targetVolumeIdentity: volume
    }), /ruta nativa de Windows/);
});

test('requests one numbering decision for the complete batch', () => {
    const plan = buildCutPasteBatchPlan([
        cutFile('E:\\Music\\01. A.flac', 1),
        cutFile('E:\\Music\\B.flac', 2)
    ], {
        targetPath: 'E:\\Music\\Destination\\Existing.mp3',
        targetVolumeIdentity: volume
    });

    assert.equal(plan.requiresNumberingDecision, true);
    assert.equal(plan.files.length, 0);
});

test('applies the remove-numbering decision only to numbered items', () => {
    const plan = buildCutPasteBatchPlan([
        cutFile('E:\\Music\\01. A.flac', 1),
        cutFile('E:\\Music\\B.flac', 2)
    ], {
        targetPath: 'E:\\Music\\Destination\\Existing.mp3',
        targetVolumeIdentity: volume,
        numberingDecision: 'remove'
    });

    assert.deepEqual(plan.files.map((file) => file.fileName), ['A.flac', 'B.flac']);
});

test('rejects a different or missing destination volume before any movement', () => {
    assert.throws(() => buildCutPasteBatchPlan([
        cutFile('E:\\Music\\A.flac')
    ], {
        targetPath: 'E:\\Music\\Destination\\Existing.mp3',
        targetVolumeIdentity: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'
    }), /GUID de volumen/);
});

test('rejects a destination in the same source folder', () => {
    assert.throws(() => buildCutPasteBatchPlan([
        cutFile('E:\\Music\\A.flac')
    ], {
        targetPath: 'E:\\Music\\Other.flac',
        targetVolumeIdentity: volume
    }), /ya está en la carpeta destino/);
});

test('rejects duplicate final destinations before any movement', () => {
    assert.throws(() => buildCutPasteBatchPlan([
        cutFile('E:\\Music\\FolderA\\A.flac', 1),
        cutFile('E:\\Music\\FolderB\\A.flac', 2)
    ], {
        targetPath: 'E:\\Music\\Destination\\Existing.mp3',
        targetVolumeIdentity: volume
    }), /producirían el mismo destino/);
});
