import { useCallback, useEffect, useRef } from 'react';

const PLAYLIST_SCROLL_POINTER_TYPES = new Set(['pen', 'touch', 'mouse']);
const DEFAULT_MOVEMENT_THRESHOLD = 6;

/**
 * Adds direct-manipulation scrolling to the playlist viewport.
 *
 * The native listeners run in capture phase so child rows cannot intercept
 * the gesture. Mouse is included because some Wacom drivers expose the pen as
 * a mouse pointer in WebView2.
 */
export default function usePlaylistPointerScroll(viewportRef, {
    enabled = true,
    movementThreshold = DEFAULT_MOVEMENT_THRESHOLD,
    ignoredSelector = '.playlist-drag-handle',
    onPointerSequenceStart
} = {}) {
    const gestureRef = useRef(null);
    const pendingPointerUpRef = useRef(null);
    const suppressClickRef = useRef(false);

    useEffect(() => {
        const viewport = viewportRef.current;
        if (!viewport || !enabled) return undefined;

        function handlePointerDown(event) {
            onPointerSequenceStart?.(event);
            gestureRef.current = null;
            pendingPointerUpRef.current = null;
            suppressClickRef.current = false;

            if (
                !PLAYLIST_SCROLL_POINTER_TYPES.has(event.pointerType)
                || event.button !== 0
                || event.isPrimary === false
            ) {
                return;
            }

            if (ignoredSelector && event.target?.closest?.(ignoredSelector)) return;

            // Do not take over a drag that starts on the native scrollbar.
            const scrollbarWidth = viewport.offsetWidth - viewport.clientWidth;
            if (scrollbarWidth > 0) {
                const bounds = viewport.getBoundingClientRect();
                if (event.clientX >= bounds.right - scrollbarWidth) return;
            }

            const row = event.target?.closest?.('tr[data-index]');
            const rowIndex = row ? Number(row.dataset.index) : null;
            gestureRef.current = {
                pointerId: event.pointerId,
                pointerType: event.pointerType,
                index: Number.isInteger(rowIndex) ? rowIndex : null,
                startX: event.clientX,
                startY: event.clientY,
                startScrollTop: viewport.scrollTop,
                isScrolling: false
            };
        }

        function handlePointerMove(event) {
            const gesture = gestureRef.current;
            if (!gesture || gesture.pointerId !== event.pointerId) return;

            const deltaX = event.clientX - gesture.startX;
            const deltaY = event.clientY - gesture.startY;

            if (!gesture.isScrolling) {
                if (
                    Math.max(Math.abs(deltaX), Math.abs(deltaY))
                    < movementThreshold
                ) {
                    return;
                }

                // A predominantly horizontal gesture should not move the list.
                if (Math.abs(deltaX) > Math.abs(deltaY)) {
                    gestureRef.current = null;
                    pendingPointerUpRef.current = null;
                    return;
                }

                gesture.isScrolling = true;
                pendingPointerUpRef.current = null;
                try {
                    viewport.setPointerCapture(event.pointerId);
                } catch {
                    // Scrolling can continue while the pointer remains over the viewport.
                }
            }

            if (event.cancelable) event.preventDefault();

            const maximumScrollTop = Math.max(
                0,
                viewport.scrollHeight - viewport.clientHeight
            );
            const nextScrollTop = gesture.startScrollTop - deltaY;
            viewport.scrollTop = Math.max(
                0,
                Math.min(maximumScrollTop, nextScrollTop)
            );
        }

        function handlePointerUp(event) {
            const gesture = gestureRef.current;
            if (!gesture || gesture.pointerId !== event.pointerId) return;

            if (gesture.isScrolling) {
                suppressClickRef.current = true;
                pendingPointerUpRef.current = null;
            } else if (Number.isInteger(gesture.index) && gesture.index >= 0) {
                pendingPointerUpRef.current = {
                    index: gesture.index,
                    pointerType: gesture.pointerType,
                    x: event.clientX,
                    y: event.clientY,
                    timeStamp: Number.isFinite(event.timeStamp)
                        ? event.timeStamp
                        : Date.now()
                };
            }

            gestureRef.current = null;
        }

        function cancelPointerGesture(event) {
            const gesture = gestureRef.current;
            if (!gesture || gesture.pointerId !== event.pointerId) return;

            gestureRef.current = null;
            pendingPointerUpRef.current = null;
            suppressClickRef.current = false;
        }

        viewport.addEventListener('pointerdown', handlePointerDown, true);
        viewport.addEventListener('pointermove', handlePointerMove, {
            capture: true,
            passive: false
        });
        viewport.addEventListener('pointerup', handlePointerUp, true);
        viewport.addEventListener('pointercancel', cancelPointerGesture, true);
        viewport.addEventListener('lostpointercapture', cancelPointerGesture, true);

        return () => {
            viewport.removeEventListener('pointerdown', handlePointerDown, true);
            viewport.removeEventListener('pointermove', handlePointerMove, true);
            viewport.removeEventListener('pointerup', handlePointerUp, true);
            viewport.removeEventListener('pointercancel', cancelPointerGesture, true);
            viewport.removeEventListener('lostpointercapture', cancelPointerGesture, true);
            gestureRef.current = null;
            pendingPointerUpRef.current = null;
            suppressClickRef.current = false;
        };
    }, [
        viewportRef,
        enabled,
        movementThreshold,
        ignoredSelector,
        onPointerSequenceStart
    ]);

    const handleClickCapture = useCallback((event) => {
        if (!suppressClickRef.current) return;

        suppressClickRef.current = false;
        event.preventDefault();
        event.stopPropagation();
    }, []);

    const consumePendingPointerUp = useCallback(() => {
        const pending = pendingPointerUpRef.current;
        pendingPointerUpRef.current = null;
        return pending;
    }, []);

    return {
        handleClickCapture,
        consumePendingPointerUp
    };
}
