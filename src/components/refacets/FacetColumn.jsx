import { useEffect, useRef, useState } from 'react';

export default function FacetColumn({
    title,
    items,
    selectedValues,
    onSelect,
    onClear,
    onContextMenu,
    emptyMessage,
    showCount = true,
    showHeader = true,
    navigationMode = 'scrollbar'
}) {
    const selected = new Set(selectedValues);
    const selectedCount = selectedValues.length;
    const column = title === 'Years' ? 'year' : 'subfolder';
    const itemsViewportRef = useRef(null);
    const itemsContentRef = useRef(null);
    const [scrollState, setScrollState] = useState({
        hasOverflow: false,
        canScrollUp: false,
        canScrollDown: false
    });

    const updateScrollState = () => {
        const viewport = itemsViewportRef.current;
        if (!viewport) return;

        const hasOverflow = viewport.scrollHeight > viewport.clientHeight + 1;
        const nextState = {
            hasOverflow,
            canScrollUp: viewport.scrollTop > 1,
            canScrollDown: viewport.scrollTop + viewport.clientHeight < viewport.scrollHeight - 1
        };

        setScrollState((current) => (
            current.hasOverflow === nextState.hasOverflow
            && current.canScrollUp === nextState.canScrollUp
            && current.canScrollDown === nextState.canScrollDown
                ? current
                : nextState
        ));
    };

    useEffect(() => {
        const viewport = itemsViewportRef.current;
        const content = itemsContentRef.current;
        if (!viewport) return undefined;

        updateScrollState();

        if (typeof ResizeObserver !== 'undefined') {
            const observer = new ResizeObserver(updateScrollState);
            observer.observe(viewport);
            if (content) observer.observe(content);
            return () => observer.disconnect();
        }

        if (typeof window !== 'undefined') {
            window.addEventListener('resize', updateScrollState);
            return () => window.removeEventListener('resize', updateScrollState);
        }

        return undefined;
    }, [items.length, showCount, navigationMode, emptyMessage]);

    const openMenu = (event, item = null) => {
        event.preventDefault();
        onContextMenu?.(event, column, item?.value || selectedValues[0] || null);
    };

    const scrollItems = (direction) => {
        const viewport = itemsViewportRef.current;
        if (!viewport) return;
        const distance = Math.max(36, Math.floor(viewport.clientHeight * 0.75));
        if (typeof viewport.scrollBy === 'function') {
            viewport.scrollBy({ top: direction * distance, behavior: 'smooth' });
        } else {
            viewport.scrollTop += direction * distance;
        }
    };

    const showNavigationButtons = navigationMode === 'buttons' && scrollState.hasOverflow;

    return (
        <section
            className="facet-column"
            aria-label={title}
            onContextMenu={(event) => {
                if (event.target.closest('.facet-item')) return;
                openMenu(event);
            }}
        >
            {showHeader && (
                <header className="facet-column-heading">
                    <strong>{title}</strong>
                    {showCount && <span>{items.length.toLocaleString('es-MX')}</span>}
                    {selectedCount > 0 && (
                        <button
                            type="button"
                            className="facet-clear-button"
                            title={'Limpiar selección de ' + title}
                            aria-label={'Limpiar selección de ' + title}
                            onClick={onClear}
                        >
                            ×
                        </button>
                    )}
                </header>
            )}

            {showNavigationButtons && (
                <button
                    type="button"
                    className="facet-navigation-button"
                    aria-label={'Desplazar ' + title + ' hacia arriba'}
                    title="Desplazar hacia arriba"
                    disabled={!scrollState.canScrollUp}
                    onClick={() => scrollItems(-1)}
                >
                    ↑
                </button>
            )}

            <div
                ref={itemsViewportRef}
                className={'facet-items' + (navigationMode === 'buttons' ? ' is-button-navigation' : '')}
                role="listbox"
                aria-label={title}
                aria-multiselectable="true"
                onScroll={updateScrollState}
            >
                <div ref={itemsContentRef} className="facet-items-content">
                    {items.length === 0 ? (
                        <div className="facet-empty">{emptyMessage}</div>
                    ) : items.map((item) => {
                        const isSelected = selected.has(item.value);
                        return (
                            <button
                                key={item.value}
                                type="button"
                                className={'facet-item' + (isSelected ? ' is-selected' : '')}
                                role="option"
                                aria-selected={isSelected}
                                title={item.label}
                                onClick={(event) => onSelect(
                                    item.value,
                                    event.ctrlKey || event.metaKey
                                )}
                                onContextMenu={(event) => openMenu(event, item)}
                            >
                                <span className="facet-item-label">{item.label}</span>
                                {showCount && (
                                    <span className="facet-item-count">
                                        {item.count.toLocaleString('es-MX')}
                                    </span>
                                )}
                            </button>
                        );
                    })}
                </div>
            </div>

            {showNavigationButtons && (
                <button
                    type="button"
                    className="facet-navigation-button"
                    aria-label={'Desplazar ' + title + ' hacia abajo'}
                    title="Desplazar hacia abajo"
                    disabled={!scrollState.canScrollDown}
                    onClick={() => scrollItems(1)}
                >
                    ↓
                </button>
            )}
        </section>
    );
}
