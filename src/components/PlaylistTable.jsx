import { useEffect, useRef, useState } from 'react';
import { formatItemLine, formatItemSubtitle } from '../utils/playlistDisplay.js';
import { normalizeMediaPath } from '../features/fileOperations/fileName.js';
import {
    buildPlaylistContextSelection,
    buildPlaylistSelectionForClick,
    createPlaylistSelectionAnchor
} from '../features/playlist/playlistSelection.js';

export default function PlaylistTable({
    items,
    totalItems,
    focusedItem,
    selectedIndices = [],
    playingItemIndex,
    playbackState,
    playlistGuid,
    scrollRequest = { version: 0, target: 'playing' },
    cutItem = null,
    playlistOrderModified = false,
    enumerationHighlightPaths = null,
    onSelect,
    onPlay,
    onRename,
    onContextMenu,
    onReorder
}) {
    const clickTimerRef = useRef(null);
    const draggedRowRef = useRef(null);
    const [draggedIndex, setDraggedIndex] = useState(-1);
    const [dropTarget, setDropTarget] = useState(null);
    const [isReordering, setIsReordering] = useState(false);
    const tableWrapRef = useRef(null);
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
        return () => {
            window.clearTimeout(clickTimerRef.current);
        };
    }, []);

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
            targetIndex = scrollRequest.target === 'focused'
                ? focusedItem
                : playingItemIndex;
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
        const centerPlayingRow = requestChanged
            ? scrollRequest.target === 'playing'
            : playingChanged || (playlistChanged && playingItemIndex >= 0);

        if (centerPlayingRow) {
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
        focusPlaylist();
        keyboardFocusRef.current = index;
        window.clearTimeout(clickTimerRef.current);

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
        void Promise.resolve(onSelect?.(result.selectedIndices, result.focusedIndex));
    }

    function handleDoubleClick(index) {
        focusPlaylist();
        keyboardFocusRef.current = index;
        window.clearTimeout(clickTimerRef.current);
        clickTimerRef.current = null;
        onPlay(index);
    }

    function handleKeyDown(event) {
        if (event.key === 'F2') {
            const editableTarget = event.target?.closest?.(
                'input, textarea, select, [contenteditable="true"], [role="textbox"], dialog[open]'
            );
            if (
                event.defaultPrevented
                || event.repeat
                || event.altKey
                || event.ctrlKey
                || event.metaKey
                || event.shiftKey
                || editableTarget
            ) return;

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
            window.clearTimeout(clickTimerRef.current);
            clickTimerRef.current = null;
            onPlay(selected.index);
            return;
        }

        if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
        if (items.length === 0) return;

        event.preventDefault();
        event.stopPropagation();
        window.clearTimeout(clickTimerRef.current);
        clickTimerRef.current = null;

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
        focusPlaylist();
        keyboardFocusRef.current = index;
        window.clearTimeout(clickTimerRef.current);
        clickTimerRef.current = null;

        const result = buildPlaylistContextSelection({
            selectedIndices: localSelectionRef.current,
            clickedIndex: index
        });
        if (!result.preserve) {
            selectionAnchorRef.current = createPlaylistSelectionAnchor(items, index);
        }
        localSelectionRef.current = result.selectedIndices;
        const selectionApplied = await Promise.resolve(
            onSelect?.(result.selectedIndices, result.focusedIndex)
        );
        if (selectionApplied === false) return;
        onContextMenu?.(index, { x: event.clientX, y: event.clientY });
    }

    function handleDragStart(event, index) {
        if (isReordering || typeof onReorder !== 'function') {
            event.preventDefault();
            return;
        }
        window.clearTimeout(clickTimerRef.current);
        clickTimerRef.current = null;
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
        if (!dragged || dragged.playlistGuid !== playlistGuid || isReordering) return;
        event.preventDefault();
        if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
        const bounds = event.currentTarget.getBoundingClientRect();
        const placement = event.clientY >= bounds.top + bounds.height / 2 ? 'after' : 'before';
        setDropTarget({ index, placement });
    }

    async function handleDrop(event, targetIndex) {
        const dragged = draggedRowRef.current;
        if (!dragged || dragged.playlistGuid !== playlistGuid || isReordering) return;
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

    const emptyMessage = totalItems === 0
        ? 'No hay pistas en la playlist activa.'
        : 'No hay coincidencias para el filtro.';

    return (
        <div
            ref={tableWrapRef}
            className="playlist-table-wrap"
            tabIndex={0}
            role="region"
            aria-label="Pistas de la playlist. Arrastra una pista para cambiar su posición. Usa las flechas para seleccionar y Enter para reproducir."
            aria-keyshortcuts="ArrowUp ArrowDown Enter"
            onKeyDown={handleKeyDown}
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
                        const isCutPending = Boolean(cutItem && (
                            (cutItem.handle && item.handle && String(cutItem.handle) === String(item.handle))
                            || normalizeMediaPath(cutItem.absolutePath || cutItem.path)
                                === normalizeMediaPath(item.absolutePath || item.path)
                        ));
                        const isEnumerationAffected = Boolean(
                            enumerationHighlightPaths?.has(normalizeMediaPath(item.absolutePath || item.path))
                        );
                        const line = formatItemLine(item, playingItemIndex, playbackState);
                        const subtitle = formatItemSubtitle(item);

                        return (
                            <tr
                                key={playlistGuid + ':' + item.index}
                                data-index={item.index}
                                draggable={!isReordering && typeof onReorder === 'function' && items.length > 1}
                                title="Arrastra para cambiar la posición de esta pista"
                                aria-grabbed={draggedIndex === item.index}
                                className={(isSelected ? 'selected ' : '') + (isFocused ? 'focused ' : '') + (isPlaying ? 'playing ' : '') + (isCutPending ? 'is-cut-pending ' : '') + (isEnumerationAffected ? 'is-enumeration-affected ' : '') + (draggedIndex === item.index ? 'is-dragging ' : '') + (dropTarget?.index === item.index ? (dropTarget.placement === 'after' ? 'is-drop-after' : 'is-drop-before') : '')}
                                aria-selected={isSelected}
                                aria-current={isFocused ? 'true' : undefined}
                                aria-label={line + (isCutPending ? ' · Pendiente de pegar' : '') + (isEnumerationAffected ? ' · Será afectado por la enumeración' : '')}
                                onClick={(event) => handleClick(item.index, event)}
                                onDoubleClick={() => handleDoubleClick(item.index)}
                                onContextMenu={(event) => handleContextMenu(event, item.index)}
                                onDragStart={(event) => handleDragStart(event, item.index)}
                                onDragOver={(event) => handleDragOver(event, item.index)}
                                onDrop={(event) => void handleDrop(event, item.index)}
                                onDragEnd={handleDragEnd}
                            >
                                <td className="playlist-line" title={line + '\n' + subtitle}>
                                    <div className="playlist-primary-line">{line}</div>
                                    <div className="playlist-secondary-line">{subtitle}</div>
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

