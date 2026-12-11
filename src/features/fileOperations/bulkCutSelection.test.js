import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBulkCutSelectionSnapshot } from './bulkCutSelection.js';

function row(index, path, subsong = 0, handle = 'h-' + index) {
    return {
        index,
        handle,
        path,
        absolutePath: path,
        subsong
    };
}

const cuePath = 'C:\\Music\\Disc.cue';

test('groups selected subsongs by physical file and retains every playlist reference', () => {
    const first = row(1, cuePath, 1, 'cue-1');
    const second = row(3, cuePath, 2, 'cue-2');
    const third = row(5, cuePath, 3, 'cue-3');
    const independent = row(7, 'C:\\Music\\Other.flac');
    const snapshot = buildBulkCutSelectionSnapshot({
        selectedRows: [first, second, independent],
        playlistItems: [first, second, third, independent],
        playlistGuid: 'playlist-guid',
        playlistIndex: 0,
        playlistName: 'Music'
    });

    assert.equal(snapshot.selectedRowCount, 3);
    assert.equal(snapshot.fileCount, 2);
    assert.equal(snapshot.files[0].path, cuePath);
    assert.deepEqual(snapshot.files[0].selectedRows.map((entry) => entry.index), [1, 3]);
    assert.deepEqual(snapshot.files[0].playlistRows.map((entry) => entry.index), [1, 3, 5]);
    assert.equal(snapshot.files[0].representativeIndex, 1);
    assert.equal(snapshot.files[1].path, 'C:\\Music\\Other.flac');
});

test('deduplicates repeated playlist rows that reference the same physical file', () => {
    const first = row(0, 'C:\\Music\\Track.flac', 0, 'first');
    const duplicate = row(4, 'C:\\Music\\Track.flac', 0, 'duplicate');
    const snapshot = buildBulkCutSelectionSnapshot({
        selectedRows: [first, duplicate],
        playlistItems: [first, duplicate],
        playlistGuid: 'playlist-guid',
        playlistIndex: 2
    });

    assert.equal(snapshot.selectedRowCount, 2);
    assert.equal(snapshot.fileCount, 1);
    assert.deepEqual(snapshot.files[0].selectedRows.map((entry) => entry.index), [0, 4]);
    assert.deepEqual(snapshot.files[0].playlistRows.map((entry) => entry.index), [0, 4]);
});

test('rejects non-local sources instead of silently dropping them', () => {
    const local = row(0, 'C:\\Music\\Local.flac');
    const stream = row(1, 'https://example.com/stream.mp3');
    assert.throws(
        () => buildBulkCutSelectionSnapshot({
            selectedRows: [local, stream],
            playlistItems: [local, stream],
            playlistGuid: 'playlist-guid',
            playlistIndex: 0
        }),
        (error) => error.code === 'BULK_CUT_NON_LOCAL_SOURCE'
    );
});

test('rejects a selected row whose identity changed after the selection snapshot', () => {
    const selected = row(1, 'C:\\Music\\Before.flac', 0, 'same-handle');
    const changed = row(1, 'C:\\Music\\After.flac', 0, 'same-handle');
    assert.throws(
        () => buildBulkCutSelectionSnapshot({
            selectedRows: [selected, row(2, 'C:\\Music\\Second.flac')],
            playlistItems: [changed, row(2, 'C:\\Music\\Second.flac')],
            playlistGuid: 'playlist-guid',
            playlistIndex: 0
        }),
        (error) => error.code === 'BULK_CUT_SOURCE_ROW_MISSING'
            || error.code === 'BULK_CUT_SELECTION_STALE'
    );
});

test('requires a playlist identity and at least two selected rows', () => {
    const first = row(0, 'C:\\Music\\One.flac');
    const second = row(1, 'C:\\Music\\Two.flac');
    assert.throws(
        () => buildBulkCutSelectionSnapshot({
            selectedRows: [first],
            playlistItems: [first],
            playlistGuid: 'playlist-guid',
            playlistIndex: 0
        }),
        (error) => error.code === 'BULK_CUT_SELECTION_TOO_SMALL'
    );
    assert.throws(
        () => buildBulkCutSelectionSnapshot({
            selectedRows: [first, second],
            playlistItems: [first, second],
            playlistGuid: '',
            playlistIndex: 0
        }),
        (error) => error.code === 'BULK_CUT_PLAYLIST_IDENTITY_UNAVAILABLE'
    );
});
