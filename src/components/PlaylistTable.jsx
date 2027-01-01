import { useCallback, useEffect, useRef, useState } from 'react';
import { formatItemLine, formatItemSubtitle } from '../utils/playlistDisplay.js';
import { normalizeMediaPath } from '../features/fileOperations/fileName.js';
import {
    buildPlaylistContextSelection,
    buildPlaylistSelectionForClick,
    createPlaylistSelectionAnchor,
    shouldApplyPlaylistContextSelection
} from '../features/playlist/playlistSelection.js';
import { shouldHandlePlaylistRenameShortcut } from '../features/playlist/playlistFileReferences.js';
import { isCutSelectionSource } from '../features/fileOperations/cutSelection.js';
import usePlaylistPointerScroll from '../features/playlist/hooks/usePlaylistPointerScroll.js';

const PEN_CLICK_MATCH_WINDOW_MS = 250;
const PEN_DOUBLE_TAP_WINDOW_MS = 500;
const PEN_DOUBLE_TAP_DISTANCE = 28;
const PEN_NATIVE_DOUBLE_CLICK_SUPPRESSION_MS = 700;

export default function PlaylistTable({
    items,
    totalItems,
    focusedItem,
    selectedIndices = [],
    playingItemIndex,
    playbackState,
    playlistGuid,
    scrollRequest = { version: 0, target: 'playing' },
    cutItems = [],
    playlistOrderModified = false,
    enumerationHighlightPaths = null,
    selectionLocked = false,
    displaySettings,
    onSelect,
    onPlay,
    onRename,
    onContextMenu,
    onReorder
}) {
    const draggedRowRef = useRef(null);
    const [draggedIndex, setDraggedIndex] = useState(-1);
    const [dropTarget, setDropTarget] = useState(null);
    const [isReordering, setIsReordering] = useState(false);
    const tableWrapRef = useRef(null);
    const lastPenTapRef = useRef(null);
    const lastPenDoubleTapRef = useRef(null);
    const resetPenPointerState = useCallback((event) => {
        lastPenDoubleTapRef.current = null;
        if (event.pointerType !== 'pen') lastPenTapRef.current = null;
    }, []);
    const {
        handleClickCapture: handlePlaylistScrollClickCapture,
        consumePendingPointerUp
    } = usePlaylistPointerScroll(tableWrapRef, {
        onPointerSequenceStart: resetPenPointerState
    });
    const keyboardFocusRef = useRef(focusedItem);
    const selectionAnchorRef = useRef(null);
    const localSelectionRef = useRef(selectedIndices);
    const previousPlaylistGuidRef = useRef(playlistGuid);
    const previousNavigationRef = useRef({
        focusedItem,
        playingItemIndex,
        playlistGuid,
        scrollRequestVersion: scrollRequest.version
    });

    useEffect(() => {
        keyboardFocusRef.current = focusedItem;
    }, [focusedItem, playlistGuid]);

    useEffect(() => {
        if (previousPlaylistGuidRef.current !== playlistGuid) {
            previousPlaylistGuidRef.current = playlistGuid;
            selectionAnchorRef.current = null;
        }
        localSelectionRef.current = selectedIndices;
    }, [selectedIndices, playlistGuid]);

    // Keep the playing/focused row visible after playback, focus and playlist events.
    useEffect(() => {
        const previous = previousNavigationRef.current;
        const playingChanged = previous.playingItemIndex !== playingItemIndex;
        const focusedChanged = previous.focusedItem !== focusedItem;
        const playlistChanged = previous.playlistGuid !== playlistGuid;
        const requestChanged = previous.scrollRequestVersion !== scrollRequest.version;

        previousNavigationRef.current = {
            focusedItem,
            playingItemIndex,
            playlistGuid,
            scrollRequestVersion: scrollRequest.version
        };

        let targetIndex = -1;
        if (requestChanged) {
            targetIndex = scrollRequest.target === 'playing'
                ? playingItemIndex
                : focusedItem;
        } else if (playingChanged) {
            targetIndex = playingItemIndex;
        } else if (focusedChanged) {
            targetIndex = focusedItem;
        } else if (playlistChanged) {
            targetIndex = playingItemIndex >= 0 ? playingItemIndex : focusedItem;
        }

        if (!Number.isInteger(targetIndex) || targetIndex < 0) return;

        const viewport = tableWrapRef.current;
        if (!viewport) return;

        const row = Array.from(viewport.querySelectorAll('tr[data-index]'))
            .find((element) => Number(element.dataset.index) === targetIndex);
        if (!row) return;

        const viewportBounds = viewport.getBoundingClientRect();
        const rowBounds = row.getBoundingClientRect();
        const centerRequestedRow = requestChanged
            ? scrollRequest.target === 'playing' || scrollRequest.target === 'focused-center'
            : playingChanged || (playlistChanged && playingItemIndex >= 0);

        if (centerRequestedRow) {
            const rowCenter = rowBounds.top + rowBounds.height / 2;
            const viewportCenter = viewportBounds.top + viewport.clientHeight / 2;
            const desiredScrollTop = viewport.scrollTop + rowCenter - viewportCenter;
            const maximumScrollTop = Math.max(0, viewport.scrollHeight - viewport.clientHeight);
            viewport.scrollTop = Math.max(0, Math.min(maximumScrollTop, desiredScrollTop));
        } else if (rowBounds.top < viewportBounds.top) {
            viewport.scrollTop -= viewportBounds.top - rowBounds.top;
        } else if (rowBounds.bottom > viewportBounds.bottom) {
            viewport.scrollTop += rowBounds.bottom - viewportBounds.bottom;
        }
    }, [focusedItem, playingItemIndex, playlistGuid, scrollRequest.version, scrollRequest.target]);

    function focusPlaylist() {
        tableWrapRef.current?.focus({ preventScroll: true });
    }

    function handleClick(index, event) {
        if (selectionLocked) {
            consumePendingPointerUp();
            event.preventDefault();
            return;
        }
        focusPlaylist();
        keyboardFocusRef.current = index;

        const clickTime = Number.isFinite(event?.timeStamp) ? event.timeStamp : Date.now();
        const penPointerType = event?.pointerType || event?.nativeEvent?.pointerType;
        const pendingPenClick = consumePendingPointerUp();
        const matchesPenPointerUp = Boolean(
            pendingPenClick
            && pendingPenClick.pointerType === 'pen'
            && pendingPenClick.index === index
            && Math.abs(clickTime - pendingPenClick.timeStamp) <= PEN_CLICK_MATCH_WINDOW_MS
            && Math.hypot(event.clientX - pendingPenClick.x, event.clientY - pendingPenClick.y)
                <= PEN_DOUBLE_TAP_DISTANCE
        );

        const isPenClick = penPointerType === 'pen' || matchesPenPointerUp;
        let playFromPenDoubleTap = false;
        if (isPenClick) {
            const previousTap = lastPenTapRef.current;
            const isDoubleTap = Boolean(
                previousTap
                && previousTap.index === index
                && clickTime >= previousTap.timeStamp
                && clickTime - previousTap.timeStamp <= PEN_DOUBLE_TAP_WINDOW_MS
                && Math.hypot(event.clientX - previousTap.x, event.clientY - previousTap.y)
                    <= PEN_DOUBLE_TAP_DISTANCE
            );
            if (isDoubleTap) {
                lastPenTapRef.current = null;
                lastPenDoubleTapRef.current = { index, time: Date.now() };
                playFromPenDoubleTap = true;
            } else {
                lastPenTapRef.current = {
                    index,
                    timeStamp: clickTime,
                    x: event.clientX,
                    y: event.clientY
                };
            }
        } else {
            lastPenTapRef.current = null;
        }

        const result = buildPlaylistSelectionForClick({
            items,
            selectedIndices: localSelectionRef.current,
            clickedIndex: index,
            anchor: selectionAnchorRef.current
                || createPlaylistSelectionAnchor(items, focusedItem),
            ctrlKey: Boolean(event?.ctrlKey || event?.metaKey),
            shiftKey: Boolean(event?.shiftKey)
        });
        selectionAnchorRef.current = result.anchor;
        localSelectionRef.current = result.selectedIndices;
        // Apply every click immediately so rapid Ctrl-clicks cannot cancel one another.
        void Promise.resolve(onSelect?.(result.selectedIndices, result.focusedIndex)).catch(() => {});
        if (playFromPenDoubleTap) handleDoubleClick(index);
    }

    function handleDoubleClick(index) {
        focusPlaylist();
        keyboardFocusRef.current = index;
        onPlay(index);
    }

    function handleNativeDoubleClick(index) {
        const penDoubleTap = lastPenDoubleTapRef.current;
        if (
            penDoubleTap
            && penDoubleTap.index === index
            && Date.now() - penDoubleTap.time <= PEN_NATIVE_DOUBLE_CLICK_SUPPRESSION_MS
        ) {
            lastPenDoubleTapRef.current = null;
            return;
        }
        handleDoubleClick(index);
    }

    function handleKeyDown(event) {
        if (selectionLocked) {
            if (['ArrowUp', 'ArrowDown', 'Enter', 'F2'].includes(event.key)) {
                event.preventDefault();
                event.stopPropagation();
            }
            return;
        }
        if (event.key === 'F2') {
            if (!shouldHandlePlaylistRenameShortcut(event)) return;

            const focusedIndex = Number(keyboardFocusRef.current);
            if (!Number.isInteger(focusedIndex) || focusedIndex < 0) return;
            const focusedTrack = items.find((item) => Number(item.index) === focusedIndex);
            if (!focusedTrack) return;

            event.preventDefault();
            event.stopPropagation();
            onRename?.(focusedIndex);
            return;
        }

        if (event.altKey || event.ctrlKey || event.metaKey) return;

        if (event.key === 'Enter') {
            const selected = items.find((item) => item.index === keyboardFocusRef.current);
            if (!selected) return;

            event.preventDefault();
            event.stopPropagation();
            onPlay(selected.index);
            return;
        }

        if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
        if (items.length === 0) return;

        event.preventDefault();
        event.stopPropagation();

        const direction = event.key === 'ArrowDown' ? 1 : -1;
        const currentPosition = items.findIndex((item) => item.index === keyboardFocusRef.current);
        const nextPosition = currentPosition < 0
            ? (direction > 0 ? 0 : items.length - 1)
            : Math.max(0, Math.min(items.length - 1, currentPosition + direction));

        const nextItem = items[nextPosition];
        if (nextItem && nextItem.index !== keyboardFocusRef.current) {
            keyboardFocusRef.current = nextItem.index;
            selectionAnchorRef.current = createPlaylistSelectionAnchor(items, nextItem.index);
            localSelectionRef.current = [nextItem.index];
            onSelect?.([nextItem.index], nextItem.index);
        }
    }

    async function handleContextMenu(event, index) {
        event.preventDefault();
        event.stopPropagation();
        if (selectionLocked) return;
        focusPlaylist();
        keyboardFocusRef.current = index;

        const result = buildPlaylistContextSelection({
            selectedIndices: localSelectionRef.current,
            clickedIndex: index
        });
        if (!result.preserve) {
            selectionAnchorRef.current = createPlaylistSelectionAnchor(items, index);
        }
        localSelectionRef.current = result.selectedIndices;
        if (shouldApplyPlaylistContextSelection(result)) {
            const selectionApplied = await Promise.resolve(
                onSelect?.(result.selectedIndices, result.focusedIndex)
            );
            if (selectionApplied === false) return;
        }
        // The clicked row already belongs to the native selection. Do not send
        // a redundant setSelection request that can prevent the menu from opening.
        onContextMenu?.(index, { x: event.clientX, y: event.clientY }, result.selectedIndices.slice());
    }

    function handleDragStart(event, index) {
        if (selectionLocked || isReordering || typeof onReorder !== 'function') {
            event.preventDefault();
            return;
        }
        draggedRowRef.current = { playlistGuid, index };
        setDraggedIndex(index);
        setDropTarget(null);
        if (event.dataTransfer) {
            event.dataTransfer.effectAllowed = 'move';
            event.dataTransfer.setData('text/plain', String(index));
        }
    }

    function handleDragOver(event, index) {
        const dragged = draggedRowRef.current;
        if (selectionLocked || !dragged || dragged.playlistGuid !== playlistGuid || isReordering) return;
        event.preventDefault();
        if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
        const bounds = event.currentTarget.getBoundingClientRect();
        const placement = event.clientY >= bounds.top + bounds.height / 2 ? 'after' : 'before';
        setDropTarget({ index, placement });
    }

    async function handleDrop(event, targetIndex) {
        const dragged = draggedRowRef.current;
        if (selectionLocked || !dragged || dragged.playlistGuid !== playlistGuid || isReordering) return;
        event.preventDefault();
        event.stopPropagation();

        const sourcePosition = items.findIndex((item) => item.index === dragged.index);
        const targetPosition = items.findIndex((item) => item.index === targetIndex);
        const placement = dropTarget?.index === targetIndex ? dropTarget.placement : 'before';
        if (sourcePosition < 0 || targetPosition < 0) {
            handleDragEnd();
            return;
        }

        const nextItems = items.slice();
        const [movedItem] = nextItems.splice(sourcePosition, 1);
        let insertionIndex = targetPosition + (placement === 'after' ? 1 : 0);
        if (sourcePosition < insertionIndex) insertionIndex -= 1;
        insertionIndex = Math.max(0, Math.min(nextItems.length, insertionIndex));
        nextItems.splice(insertionIndex, 0, movedItem);
        if (nextItems.every((item, index) => item.index === items[index]?.index)) {
            handleDragEnd();
            return;
        }
        handleDragEnd();
        setIsReordering(true);
        try {
            await onReorder(nextItems);
        } finally {
            setIsReordering(false);
        }
    }

    function handleDragEnd() {
        draggedRowRef.current = null;
        setDraggedIndex(-1);
        setDropTarget(null);
    }

    const canReorderItems = !selectionLocked && !isReordering
        && typeof onReorder === 'function' && items.length > 1;
    const showReorderHandle = !selectionLocked
        && typeof onReorder === 'function' && items.length > 1;

    const emptyMessage = totalItems === 0
        ? 'No hay pistas en la playlist activa.'
        : 'No hay coincidencias para el filtro.';

    return (
        <div
            ref={tableWrapRef}
            className="playlist-table-wrap"
            tabIndex={0}
            role="region"
            aria-label="Pistas de la playlist. Usa clic, Ctrl+clic y Shift+clic para seleccionar; F2 renombra la pista enfocada; las flechas mueven el foco y Enter reproduce."
            aria-keyshortcuts="ArrowUp ArrowDown Enter F2"
            onKeyDown={handleKeyDown}
            onClickCapture={handlePlaylistScrollClickCapture}
        >
            {playlistOrderModified && (
                <div className="playlist-order-pending" role="status" aria-live="polite">
                    Orden manual modificado. La enumeración de archivos todavía no se ha aplicado.
                </div>
            )}
            <table id="PlaylistTable" aria-label="Pistas de la playlist">
                <tbody id="PlaylistRows">
                    {items.map((item) => {
                        const isFocused = item.index === focusedItem;
                        const isSelected = selectedIndices.includes(Number(item.index));
                        const isPlaying = item.index === playingItemIndex;
                        const isCutPending = isCutSelectionSource(cutItems,item);
                        const isEnumerationAffected = Boolean(
                            enumerationHighlightPaths?.has(normalizeMediaPath(item.absolutePath || item.path))
                        );
                        const line = formatItemLine(item, playingItemIndex, playbackState, displaySettings);
                        const subtitle = formatItemSubtitle(item, displaySettings);

                        return (
                            <tr
                                key={playlistGuid + ':' + item.index}
                                data-index={item.index}
                                aria-grabbed={draggedIndex === item.index}
                                className={(isSelected ? 'selected ' : '') + (isFocused ? 'focused ' : '') + (isPlaying ? 'playing ' : '') + (isCutPending ? 'is-cut-pending ' : '') + (isEnumerationAffected ? 'is-enumeration-affected ' : '') + (draggedIndex === item.index ? 'is-dragging ' : '') + (dropTarget?.index === item.index ? (dropTarget.placement === 'after' ? 'is-drop-after' : 'is-drop-before') : '')}
                                aria-selected={isSelected}
                                aria-current={isFocused ? 'true' : undefined}
                                aria-label={line + (isCutPending ? ' · Pendiente de pegar' : '') + (isEnumerationAffected ? ' · Será afectado por la enumeración' : '')}
                                onClick={(event) => handleClick(item.index, event)}
                                onDoubleClick={() => handleNativeDoubleClick(item.index)}
                                onContextMenu={(event) => handleContextMenu(event, item.index)}
                                onDragOver={(event) => handleDragOver(event, item.index)}
                                onDrop={(event) => void handleDrop(event, item.index)}
                            >
                                <td className="playlist-line" title={line + '\n' + subtitle}>
                                    <div className="playlist-line-layout">
                                        {showReorderHandle && (
                                            <span
                                                className="playlist-drag-handle"
                                                draggable={canReorderItems}
                                                title="Arrastra aquí para cambiar la posición de esta pista"
                                                aria-hidden="true"
                                                onDragStart={(event) => handleDragStart(event, item.index)}
                                                onDragEnd={handleDragEnd}
                                            >⠿</span>
                                        )}
                                        <div className="playlist-line-content">
                                            <div className="playlist-primary-line">{line}</div>
                                            <div className="playlist-secondary-line">{subtitle}</div>
                                        </div>
                                    </div>
                                </td>
                            </tr>
                        );
                    })}
                </tbody>
            </table>

            {items.length === 0 && (
                <div id="PlaylistEmpty" className="visible">{emptyMessage}</div>
            )}
        </div>
    );
}

