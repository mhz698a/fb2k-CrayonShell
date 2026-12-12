import { normalizeMediaPath } from '../fileOperations/fileName.js';

function normalizeSubsong(value) {
    if (value === null || value === undefined || value === '') return null;
    const normalized = Number(value);
    return Number.isSafeInteger(normalized) && normalized >= 0 ? normalized : null;
}

function getItemIdentity(item) {
    const handle = String(item?.handle || '').trim();
    if (handle) return { type: 'handle', value: handle };

    const path = normalizeMediaPath(item?.absolutePath || item?.path || '');
    return path ? { type: 'path', value: path } : null;
}

function sameIdentity(left, right) {
    return Boolean(left && right && left.type === right.type && left.value === right.value);
}

export function createPlaylistSelectionAnchor(items, index) {
    const source = Array.isArray(items) ? items : [];
    const normalizedIndex = Number(index);
    const item = source.find((entry) => Number(entry?.index) === normalizedIndex);
    if (!item) return null;

    const identity = getItemIdentity(item);
    if (!identity) return { index: normalizedIndex, subsong: normalizeSubsong(item.subsong), occurrence: 0 };

    const subsong = normalizeSubsong(item.subsong);
    const matchingBefore = source
        .filter((entry) => Number(entry?.index) < normalizedIndex)
        .filter((entry) => sameIdentity(getItemIdentity(entry), identity)
            && normalizeSubsong(entry.subsong) === subsong).length;

    return {
        ...identity,
        subsong,
        occurrence: matchingBefore,
        index: normalizedIndex
    };
}

export function resolvePlaylistSelectionAnchor(items, anchor) {
    const source = Array.isArray(items) ? items : [];
    if (!anchor) return -1;

    if (anchor.type && anchor.value) {
        const matches = source.filter((item) => (
            sameIdentity(getItemIdentity(item), anchor)
            && normalizeSubsong(item.subsong) === anchor.subsong
        ));
        const match = matches[Number(anchor.occurrence) || 0];
        if (match) return Number(match.index);
    }

    // Once an identity was available, an index that now belongs to a
    // different row is not a safe substitute for a removed/missing anchor.
    if (anchor.type && anchor.value) return -1;

    const fallbackIndex = Number(anchor.index);
    return source.some((item) => Number(item.index) === fallbackIndex)
        ? fallbackIndex
        : -1;
}

/**
 * Resolves a playlist click into the native selection set. Shift ranges are
 * based on the current item order while the anchor is re-resolved by identity.
 */
export function buildPlaylistSelectionForClick({
    items = [],
    selectedIndices = [],
    clickedIndex,
    anchor = null,
    ctrlKey = false,
    shiftKey = false
} = {}) {
    const source = Array.isArray(items) ? items : [];
    const clicked = Number(clickedIndex);
    const clickedPosition = source.findIndex((item) => Number(item?.index) === clicked);
    if (clickedPosition < 0) {
        return {
            selectedIndices: Array.isArray(selectedIndices) ? selectedIndices.slice() : [],
            focusedIndex: -1,
            anchor
        };
    }

    const validIndices = new Set(source.map((item) => Number(item.index)));
    const currentSelection = new Set(
        (Array.isArray(selectedIndices) ? selectedIndices : [])
            .map(Number)
            .filter((index) => Number.isInteger(index) && validIndices.has(index))
    );
    const nextAnchor = createPlaylistSelectionAnchor(source, clicked);

    if (shiftKey) {
        const resolvedAnchor = resolvePlaylistSelectionAnchor(source, anchor);
        const anchorIndex = resolvedAnchor >= 0 ? resolvedAnchor : clicked;
        const anchorPosition = source.findIndex((item) => Number(item.index) === anchorIndex);
        const start = Math.min(anchorPosition, clickedPosition);
        const end = Math.max(anchorPosition, clickedPosition);
        const range = source.slice(start, end + 1).map((item) => Number(item.index));
        const next = ctrlKey ? new Set(currentSelection) : new Set();
        range.forEach((index) => next.add(index));
        return {
            selectedIndices: Array.from(next).sort((left, right) => left - right),
            focusedIndex: clicked,
            anchor: anchor || nextAnchor
        };
    }

    if (ctrlKey) {
        if (currentSelection.has(clicked)) currentSelection.delete(clicked);
        else currentSelection.add(clicked);
        return {
            selectedIndices: Array.from(currentSelection).sort((left, right) => left - right),
            focusedIndex: clicked,
            anchor: nextAnchor
        };
    }

    return {
        selectedIndices: [clicked],
        focusedIndex: clicked,
        anchor: nextAnchor
    };
}

/** A right-click preserves the current multi-selection only when its row belongs to it. */
export function buildPlaylistContextSelection({ selectedIndices = [], clickedIndex } = {}) {
    const clicked = Number(clickedIndex);
    const current = Array.isArray(selectedIndices) ? selectedIndices.map(Number) : [];
    const preserve = current.includes(clicked);
    return {
        selectedIndices: preserve ? current : [clicked],
        focusedIndex: clicked,
        preserve
    };
}

/** Reapply selection only when right-click changes which rows are selected. */
export function shouldApplyPlaylistContextSelection(result) {
    return result?.preserve !== true;
}
