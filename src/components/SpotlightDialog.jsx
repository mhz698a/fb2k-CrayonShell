import { useEffect, useMemo, useRef, useState } from 'react';
import { formatItemLine, formatItemSubtitle } from '../utils/playlistDisplay.js';
import { rankPlaylistItems } from '../features/playlistManager/spotlightSearch.js';
import {
    SPOTLIGHT_RESULT_WINDOW_SIZE,
    formatGlobalSpotlightTitle,
    getGlobalSpotlightLocationLabel,
    formatGlobalSpotlightMetadata,
    getGlobalSpotlightResultKey,
    getNextSpotlightActiveIndex,
    getSpotlightScopeFromHorizontalArrow
} from '../features/spotlightGlobal/spotlightPresentation.js';

const EMPTY_GLOBAL_STATE = Object.freeze({
    status: 'idle',
    items: [],
    total: 0,
    nextOffset: 0,
    hasMore: false,
    loadError: ''
});

export default function SpotlightDialog({
    open = false,
    items = [],
    playingItemIndex = -1,
    playbackState = 'stopped',
    globalSearchService = null,
    directoryCatalog = null,
    onPlay,
    onSelectGlobal,
    onClose
}) {
    const dialogRef = useRef(null);
    const inputRef = useRef(null);
    const resultsRef = useRef(null);
    const requestGenerationRef = useRef(0);
    const loadingMoreRef = useRef(false);
    const [query, setQuery] = useState('');
    const [scope, setScope] = useState('library');
    const [activeIndex, setActiveIndex] = useState(0);
    const [windowStart, setWindowStart] = useState(0);
    const [globalState, setGlobalState] = useState(EMPTY_GLOBAL_STATE);
    const [loadingMore, setLoadingMore] = useState(false);
    const [selectedGlobalKey, setSelectedGlobalKey] = useState('');
    const [activatingGlobal, setActivatingGlobal] = useState(false);
    const [activationError, setActivationError] = useState('');

    const playlistResults = useMemo(
        () => rankPlaylistItems(items, query),
        [items, query]
    );
    const sourceResults = scope === 'library' ? globalState.items : playlistResults;
    const visibleResults = sourceResults.slice(
        windowStart,
        windowStart + SPOTLIGHT_RESULT_WINDOW_SIZE
    );
    const selectedGlobalItem = scope === 'library'
        ? sourceResults.find((item) => getGlobalSpotlightResultKey(item) === selectedGlobalKey)
        : null;
    const canAdvanceResults = windowStart + SPOTLIGHT_RESULT_WINDOW_SIZE < sourceResults.length
        || (scope === 'library' && globalState.hasMore);
    const facetCatalogReady = directoryCatalog?.status === 'ready';
    const activeOptionId = activeIndex >= windowStart
        && activeIndex < windowStart + visibleResults.length
        ? 'spotlight-option-' + activeIndex
        : undefined;

    useEffect(() => {
        if (!open) {
            if (dialogRef.current?.open) dialogRef.current.close();
            setQuery('');
            setScope('library');
            setActiveIndex(0);
            setWindowStart(0);
            setGlobalState(EMPTY_GLOBAL_STATE);
            setSelectedGlobalKey('');
            setActivatingGlobal(false);
            setActivationError('');
            setLoadingMore(false);
            loadingMoreRef.current = false;
            return;
        }

        const dialog = dialogRef.current;
        if (dialog && !dialog.open) dialog.showModal();
        setScope('library');
        setQuery('');
        setActiveIndex(0);
        setWindowStart(0);
        setGlobalState(EMPTY_GLOBAL_STATE);
        setSelectedGlobalKey('');
        setActivatingGlobal(false);
        setActivationError('');
        inputRef.current?.focus();
    }, [open]);

    useEffect(() => {
        setActiveIndex(0);
        setWindowStart(0);
        setSelectedGlobalKey('');
        setActivationError('');
        setActivatingGlobal(false);
    }, [query, scope]);

    useEffect(() => {
        const generation = ++requestGenerationRef.current;
        if (!open || scope !== 'library' || !query.trim() || !globalSearchService) {
            globalSearchService?.cancel();
            setGlobalState(EMPTY_GLOBAL_STATE);
            setLoadingMore(false);
            loadingMoreRef.current = false;
            return undefined;
        }

        setGlobalState({ ...EMPTY_GLOBAL_STATE, status: 'loading' });
        setLoadingMore(false);
        loadingMoreRef.current = false;

        let active = true;
        globalSearchService.search(query, { offset: 0 }).then((result) => {
            if (!active || generation !== requestGenerationRef.current) return;
            if (result?.stale || result?.status === 'stale') {
                setGlobalState({
                    ...EMPTY_GLOBAL_STATE,
                    status: 'stale'
                });
                return;
            }
            const pageItems = Array.isArray(result.items) ? result.items : [];
            setGlobalState({
                status: result.status || 'ready',
                items: pageItems,
                total: Math.max(0, Number(result.total) || 0),
                nextOffset: Math.max(0, Number(result.offset) || 0) + pageItems.length,
                hasMore: result.hasMore === true,
                loadError: ''
            });
        }).catch((error) => {
            if (!active || generation !== requestGenerationRef.current) return;
            setGlobalState({
                ...EMPTY_GLOBAL_STATE,
                status: 'error',
                loadError: error?.message || String(error)
            });
        });

        return () => {
            active = false;
            globalSearchService.cancel();
            if (generation === requestGenerationRef.current) {
                requestGenerationRef.current += 1;
            }
        };
    }, [open, scope, query, globalSearchService, directoryCatalog]);

    useEffect(() => {
        const list = resultsRef.current;
        const row = list?.querySelector(
            '[data-spotlight-index="' + activeIndex + '"]'
        );
        if (!list || !row) return;

        const listBounds = list.getBoundingClientRect();
        const rowBounds = row.getBoundingClientRect();
        if (rowBounds.top < listBounds.top) {
            list.scrollTop -= listBounds.top - rowBounds.top;
        } else if (rowBounds.bottom > listBounds.bottom) {
            list.scrollTop += rowBounds.bottom - listBounds.bottom;
        }
    }, [activeIndex, windowStart, visibleResults.length, sourceResults.length]);

    function close() {
        if (dialogRef.current?.open) dialogRef.current.close();
        onClose?.();
    }

    function setActiveResult(index) {
        setActiveIndex(index);
        if (index < windowStart) {
            setWindowStart(index);
        } else if (index >= windowStart + SPOTLIGHT_RESULT_WINDOW_SIZE) {
            setWindowStart(index - SPOTLIGHT_RESULT_WINDOW_SIZE + 1);
        }
    }

    async function loadNextGlobalPage({ moveSelection = false, startAtPage = false } = {}) {
        if (!globalSearchService || loadingMoreRef.current || !globalState.hasMore || !query.trim()) {
            return;
        }

        loadingMoreRef.current = true;
        setLoadingMore(true);
        const generation = requestGenerationRef.current;
        const previousCount = globalState.items.length;
        const offset = Math.max(0, Number(globalState.nextOffset) || 0);

        try {
            const page = await globalSearchService.search(query, { offset });
            if (generation !== requestGenerationRef.current) return;
            if (page?.stale || page?.status === 'stale') {
                setGlobalState({
                    ...EMPTY_GLOBAL_STATE,
                    status: 'stale'
                });
                return;
            }

            const pageItems = Array.isArray(page.items) ? page.items : [];
            const seen = new Set(globalState.items.map(getGlobalSpotlightResultKey));
            const appended = pageItems.filter(
                (item) => !seen.has(getGlobalSpotlightResultKey(item))
            );
            const nextItems = [...globalState.items, ...appended];
            setGlobalState({
                status: nextItems.length > 0 ? 'ready' : 'empty',
                items: nextItems,
                total: Math.max(0, Number(page.total) || globalState.total),
                nextOffset: Math.max(0, Number(page.offset) || offset) + pageItems.length,
                hasMore: page.hasMore === true && appended.length > 0,
                loadError: ''
            });

            if (moveSelection && appended.length > 0) {
                setActiveIndex(previousCount);
                setWindowStart(startAtPage
                    ? previousCount
                    : Math.max(0, previousCount - SPOTLIGHT_RESULT_WINDOW_SIZE + 1));
            }
        } catch (error) {
            if (generation === requestGenerationRef.current) {
                setGlobalState((current) => ({
                    ...current,
                    loadError: error?.message || String(error)
                }));
            }
        } finally {
            if (generation === requestGenerationRef.current) {
                loadingMoreRef.current = false;
                setLoadingMore(false);
            }
        }
    }

    async function advanceResultsWindow() {
        const nextStart = windowStart + SPOTLIGHT_RESULT_WINDOW_SIZE;
        if (nextStart < sourceResults.length) {
            setWindowStart(nextStart);
            setActiveIndex(nextStart);
            resultsRef.current?.scrollTo?.({ top: 0 });
            return;
        }
        if (scope === 'library' && globalState.hasMore) {
            await loadNextGlobalPage({ moveSelection: true, startAtPage: true });
            resultsRef.current?.scrollTo?.({ top: 0 });
        }
    }

    async function chooseResult(item, index) {
        setActiveResult(index);
        if (scope === 'playlist') {
            if (!item) return;
            close();
            void onPlay?.(item.index);
            return;
        }
        if (!item || activatingGlobal) return;
        if (!facetCatalogReady) {
            setActivationError(directoryCatalog?.message
                || 'Espera a que ReFacets termine de consultar la estructura de carpetas antes de activar este resultado.');
            return;
        }

        setSelectedGlobalKey(getGlobalSpotlightResultKey(item));
        setActivationError('');
        if (typeof onSelectGlobal !== 'function') return;

        setActivatingGlobal(true);
        try {
            const result = await onSelectGlobal(item);
            if (result?.stale || !dialogRef.current?.open) return;
            if (result?.success === false) {
                throw new Error(result.error || 'No se pudo activar la pista seleccionada.');
            }
            close();
        } catch (error) {
            if (dialogRef.current?.open) {
                setActivationError(error?.message || String(error));
            }
        } finally {
            if (dialogRef.current?.open) setActivatingGlobal(false);
        }
    }

    useEffect(() => {
        if (!open) return undefined;

        function handleSpotlightKeyDown(event) {
            if (!dialogRef.current?.open) return;

            if (event.key === 'Escape') {
                event.preventDefault();
                close();
                return;
            }

            if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
                const target = event.target;
                const isSearchInput = target === inputRef.current;
                const nextScope = getSpotlightScopeFromHorizontalArrow(
                    scope,
                    event.key,
                    {
                        isSearchInput,
                        selectionStart: isSearchInput ? target.selectionStart : 0,
                        selectionEnd: isSearchInput ? target.selectionEnd : 0,
                        valueLength: isSearchInput ? target.value.length : 0
                    }
                );
                if (!nextScope) return;

                event.preventDefault();
                setScope(nextScope);
                setActiveIndex(0);
                setWindowStart(0);
                setSelectedGlobalKey('');
                inputRef.current?.focus({ preventScroll: true });
                return;
            }

            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                if (sourceResults.length === 0) return;
                event.preventDefault();

                const direction = event.key === 'ArrowDown' ? 1 : -1;
                // Keep the combobox as the real DOM focus target. The active
                // option is exposed through aria-activedescendant and scrolled
                // explicitly inside the results list.
                inputRef.current?.focus({ preventScroll: true });

                if (direction > 0 && activeIndex === sourceResults.length - 1
                    && scope === 'library' && globalState.hasMore) {
                    void loadNextGlobalPage({ moveSelection: true });
                    return;
                }

                const nextIndex = getNextSpotlightActiveIndex(
                    activeIndex,
                    direction,
                    sourceResults.length
                );
                setActiveResult(nextIndex);
                return;
            }

            if (event.key === 'Enter' && sourceResults.length > 0) {
                const target = event.target;
                const isSearchField = target === inputRef.current;
                const isResultOption = target?.closest?.('[role="option"]');
                // Do not steal Enter from the scope tabs or the pagination/
                // clear buttons; their native activation must remain intact.
                if (!isSearchField && !isResultOption) return;

                event.preventDefault();
                if (scope === 'library' && !facetCatalogReady) {
                    setActivationError(directoryCatalog?.message
                        || 'Espera a que ReFacets termine de consultar la estructura de carpetas antes de activar este resultado.');
                    return;
                }

                const item = sourceResults[Math.max(
                    0,
                    Math.min(sourceResults.length - 1, activeIndex)
                )];
                void chooseResult(item, activeIndex);
            }
        }

        // Capture key events at the window while Spotlight is open. This avoids
        // losing ArrowUp/ArrowDown when focus was last placed on a child button.
        window.addEventListener('keydown', handleSpotlightKeyDown, true);
        return () => window.removeEventListener('keydown', handleSpotlightKeyDown, true);
    }, [
        open,
        sourceResults,
        activeIndex,
        scope,
        globalState.hasMore,
        facetCatalogReady,
        directoryCatalog?.message,
        activatingGlobal,
        onSelectGlobal,
        onPlay,
        onClose
    ]);

    const emptyContent = (() => {
        if (!query.trim()) {
            return (
                <div className="spotlight-empty">
                    {scope === 'library'
                        ? 'Escribe para buscar en toda la Media Library.'
                        : 'Escribe para buscar en la playlist activa.'}
                </div>
            );
        }

        if (scope === 'playlist') {
            return visibleResults.length === 0
                ? <div className="spotlight-empty">No se encontraron coincidencias.</div>
                : null;
        }

        if (globalState.status === 'loading') {
            return <div className="spotlight-empty" role="status">Buscando en toda la Media Library…</div>;
        }
        if (globalState.status === 'disabled') {
            return <div className="spotlight-empty" role="status">La Media Library de foobar2000 está deshabilitada.</div>;
        }
        if (globalState.status === 'waiting') {
            return <div className="spotlight-empty" role="status">Esperando a que foobar2000 termine de inicializar la Media Library…</div>;
        }
        if (globalState.status === 'error') {
            return <div className="spotlight-empty" role="alert">{globalState.loadError || 'No se pudo consultar la Media Library.'}</div>;
        }
        if (globalState.status === 'stale') {
            return <div className="spotlight-empty" role="status">La biblioteca cambió durante la búsqueda. Vuelve a escribir para actualizar los resultados.</div>;
        }
        if (globalState.items.length === 0) {
            return <div className="spotlight-empty">No se encontraron coincidencias.</div>;
        }
        return null;
    })();

    return (
        <dialog ref={dialogRef} className="spotlight-dialog"
            aria-label="Buscar canciones en Spotlight"
            onCancel={(event) => {
                event.preventDefault();
                close();
            }}
            onClick={(event) => {
                const dialog = dialogRef.current;
                if (!dialog) return;
                const bounds = dialog.getBoundingClientRect();
                const clickedOutside = event.clientX < bounds.left
                    || event.clientX > bounds.right
                    || event.clientY < bounds.top
                    || event.clientY > bounds.bottom;
                if (event.target === dialog || clickedOutside) close();
            }}>
            <div className="spotlight-panel">
                <div className="spotlight-search-field">
                    <i className="fa fa-search" aria-hidden="true" />
                    <input ref={inputRef} type="search"
                        disabled={activatingGlobal}
                        className="spotlight-search-input"
                        placeholder={scope === 'library'
                            ? 'Buscar en toda la biblioteca…'
                            : 'Buscar en la playlist actual…'}
                        aria-label={scope === 'library'
                            ? 'Buscar en toda la Media Library'
                            : 'Buscar en la playlist actual'}
                        role="combobox"
                        aria-autocomplete="list"
                        aria-expanded={true}
                        aria-haspopup="listbox"
                        aria-activedescendant={activeOptionId}
                        aria-controls="SpotlightResults"
                        aria-keyshortcuts="ArrowUp ArrowDown Enter Escape"
                        value={query}
                        onChange={(event) => setQuery(event.target.value)} />
                    <button type="button" className="spotlight-clear"
                        aria-label="Limpiar búsqueda" title="Limpiar búsqueda"
                        disabled={!query || activatingGlobal}
                        onClick={() => {
                            setQuery('');
                            setActiveIndex(0);
                            setWindowStart(0);
                            setSelectedGlobalKey('');
                            inputRef.current?.focus();
                        }}>
                        <i className="fa fa-times" aria-hidden="true" />
                    </button>
                </div>

                <div className="spotlight-scope-switch" role="tablist" aria-label="Ámbito de búsqueda">
                    <button type="button" role="tab"
                        disabled={activatingGlobal}
                        aria-selected={scope === 'library'}
                        className={scope === 'library' ? 'is-active' : ''}
                        onClick={() => setScope('library')}>
                        Biblioteca completa
                    </button>
                    <button type="button" role="tab"
                        disabled={activatingGlobal}
                        aria-selected={scope === 'playlist'}
                        className={scope === 'playlist' ? 'is-active' : ''}
                        onClick={() => setScope('playlist')}>
                        Playlist actual
                    </button>
                </div>

                {scope === 'library' && directoryCatalog?.status === 'loading' && query.trim() && (
                    <div className="spotlight-catalog-status" role="status">
                        Resolviendo ubicaciones de Yearbook…
                    </div>
                )}
                {scope === 'library'
                    && ['error', 'disabled', 'unavailable'].includes(directoryCatalog?.status)
                    && query.trim() && (
                        <div className="spotlight-catalog-status" role="alert">
                            {directoryCatalog?.message
                                || 'No se pudo consultar el catálogo de ReFacets; la activación global permanece deshabilitada.'}
                        </div>
                    )}

                <div ref={resultsRef} id="SpotlightResults" className="spotlight-results"
                    role="listbox"
                    aria-busy={activatingGlobal}
                    aria-label={scope === 'library' ? 'Resultados de toda la biblioteca' : 'Resultados de la playlist actual'}>
                    {emptyContent}
                    {visibleResults.map((item, localIndex) => {
                        const index = windowStart + localIndex;
                        const isSelected = index === activeIndex;
                        const isChosen = scope === 'library'
                            && getGlobalSpotlightResultKey(item) === selectedGlobalKey;
                        const key = scope === 'library'
                            ? getGlobalSpotlightResultKey(item)
                            : String(item.index);

                        return (
                            <button key={key} id={'spotlight-option-' + index} type="button" role="option"
                                tabIndex={-1}
                                disabled={activatingGlobal || (scope === 'library' && !facetCatalogReady)}
                                aria-selected={isSelected}
                                data-spotlight-index={index}
                                className={'spotlight-result'
                                    + (isSelected ? ' is-active' : '')
                                    + (isChosen ? ' is-chosen' : '')}
                                onMouseEnter={() => setActiveResult(index)}
                                onClick={() => chooseResult(item, index)}>
                                <span className="spotlight-result-primary">
                                    {scope === 'library'
                                        ? formatGlobalSpotlightTitle(item)
                                        : formatItemLine(item, playingItemIndex, playbackState)}
                                </span>
                                <span className="spotlight-result-secondary">
                                    {scope === 'library'
                                        ? formatGlobalSpotlightMetadata(item)
                                        : formatItemSubtitle(item)}
                                </span>
                                {scope === 'library' && (
                                    <span className="spotlight-result-tertiary">
                                        {getGlobalSpotlightLocationLabel(item)}
                                    </span>
                                )}
                            </button>
                        );
                    })}
                </div>

                <footer className="spotlight-footer">
                    <span className="spotlight-footer-status">
                        {scope === 'library'
                            ? query.trim()
                                ? globalState.total.toLocaleString('es-MX') + ' coincidencias · '
                                    + globalState.items.length.toLocaleString('es-MX') + ' cargadas'
                                : 'Biblioteca completa'
                            : query.trim()
                                ? playlistResults.length.toLocaleString('es-MX') + ' coincidencias'
                                : 'Playlist actual'}
                        {selectedGlobalItem
                            ? ' · Seleccionada: ' + formatGlobalSpotlightTitle(selectedGlobalItem)
                            : ''}
                        {activatingGlobal ? ' · Activando pista…' : ''}
                    </span>
                    {canAdvanceResults && (
                        <button type="button" className="spotlight-more-results"
                            disabled={loadingMore || activatingGlobal}
                            onClick={() => void advanceResultsWindow()}>
                            {loadingMore ? 'Cargando…' : 'Siguientes'}
                        </button>
                    )}
                    <span>
                        <kbd>↑</kbd><kbd>↓</kbd> navegar <kbd>Enter</kbd>
                        reproducir
                        <kbd>Esc</kbd> cerrar
                    </span>
                </footer>
                {scope === 'library' && activationError && (
                    <div className="spotlight-catalog-status" role="alert">
                        {activationError}
                    </div>
                )}
                {scope === 'library' && globalState.loadError && globalState.status !== 'error' && (
                    <div className="spotlight-catalog-status" role="alert">
                        No se pudieron cargar más resultados: {globalState.loadError}
                    </div>
                )}
            </div>
        </dialog>
    );
}
