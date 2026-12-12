import test from 'node:test';
import assert from 'node:assert/strict';
import {
    buildPlaylistContextSelection,
    buildPlaylistSelectionForClick,
    createPlaylistSelectionAnchor,
    shouldApplyPlaylistContextSelection
} from './playlistSelection.js';

const items = [
    { index: 0, handle: 'a', path: 'C:\\Music\\a.flac', subsong: 0 },
    { index: 1, handle: 'b', path: 'C:\\Music\\b.flac', subsong: 0 },
    { index: 2, handle: 'c', path: 'C:\\Music\\c.flac', subsong: 0 },
    { index: 3, handle: 'd', path: 'C:\\Music\\d.flac', subsong: 0 },
    { index: 4, handle: 'e', path: 'C:\\Music\\e.flac', subsong: 0 }
];

test('plain click replaces the playlist selection with the clicked row', () => {
    const result = buildPlaylistSelectionForClick({
        items,
        selectedIndices: [0, 1, 3],
        clickedIndex: 2
    });
    assert.deepEqual(result.selectedIndices, [2]);
    assert.equal(result.focusedIndex, 2);
    assert.equal(result.anchor.value, 'c');
});

test('Ctrl-click toggles a row without clearing the rest of the selection', () => {
    const added = buildPlaylistSelectionForClick({
        items,
        selectedIndices: [0, 2],
        clickedIndex: 3,
        ctrlKey: true
    });
    assert.deepEqual(added.selectedIndices, [0, 2, 3]);

    const removed = buildPlaylistSelectionForClick({
        items,
        selectedIndices: [0, 2, 3],
        clickedIndex: 2,
        ctrlKey: true
    });
    assert.deepEqual(removed.selectedIndices, [0, 3]);
    assert.equal(removed.focusedIndex, 2);
});

test('Shift-click selects the inclusive interval from the stable anchor', () => {
    const anchor = createPlaylistSelectionAnchor(items, 1);
    const result = buildPlaylistSelectionForClick({
        items,
        selectedIndices: [4],
        clickedIndex: 3,
        anchor,
        shiftKey: true
    });
    assert.deepEqual(result.selectedIndices, [1, 2, 3]);
    assert.equal(result.focusedIndex, 3);
    assert.equal(result.anchor, anchor);
});

test('Ctrl+Shift-click adds the range to the existing selection', () => {
    const anchor = createPlaylistSelectionAnchor(items, 1);
    const result = buildPlaylistSelectionForClick({
        items,
        selectedIndices: [0, 4],
        clickedIndex: 3,
        anchor,
        ctrlKey: true,
        shiftKey: true
    });
    assert.deepEqual(result.selectedIndices, [0, 1, 2, 3, 4]);
});

test('selection anchor follows its handle after playlist rows are reordered', () => {
    const anchor = createPlaylistSelectionAnchor(items, 1);
    const reordered = [
        { ...items[0], index: 0 },
        { ...items[3], index: 1 },
        { ...items[1], index: 2 },
        { ...items[2], index: 3 },
        { ...items[4], index: 4 }
    ];
    const result = buildPlaylistSelectionForClick({
        items: reordered,
        selectedIndices: [],
        clickedIndex: 3,
        anchor,
        shiftKey: true
    });
    assert.deepEqual(result.selectedIndices, [2, 3]);
    assert.equal(result.anchor, anchor);
});

test('right-click preserves an existing multi-selection without reapplying it to the host', () => {
    const result = buildPlaylistContextSelection({ selectedIndices: [0, 2, 4], clickedIndex: 2 });
    assert.deepEqual(result, { selectedIndices: [0, 2, 4], focusedIndex: 2, preserve: true });
    assert.equal(shouldApplyPlaylistContextSelection(result), false);
});

test('right-click on an unselected row applies a single-row selection before opening its menu', () => {
    const result = buildPlaylistContextSelection({ selectedIndices: [0, 2, 4], clickedIndex: 3 });
    assert.deepEqual(result, { selectedIndices: [3], focusedIndex: 3, preserve: false });
    assert.equal(shouldApplyPlaylistContextSelection(result), true);
});

test('a missing stable anchor does not fall back to a different row at its old index', () => {
    const anchor = createPlaylistSelectionAnchor(items, 1);
    const withoutAnchorTrack = items
        .filter((item) => item.index !== 1)
        .map((item, index) => ({ ...item, index }));
    const result = buildPlaylistSelectionForClick({
        items: withoutAnchorTrack,
        selectedIndices: [],
        clickedIndex: 2,
        anchor,
        shiftKey: true
    });
    assert.deepEqual(result.selectedIndices, [2]);
    assert.equal(result.focusedIndex, 2);
});

test('empty or invalid subsong values normalize to no subsong identity', () => {
    const anchor = createPlaylistSelectionAnchor([
        { index: 0, handle: 'a', path: 'C:\\Music\\a.flac', subsong: '' }
    ], 0);
    assert.equal(anchor.subsong, null);
});
