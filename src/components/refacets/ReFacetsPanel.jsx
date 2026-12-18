import { useCallback, useEffect, useRef, useState } from 'react';
import FacetColumn from './FacetColumn.jsx';
import { normalizeMediaPath } from '../../features/fileOperations/fileName.js';
import { useLibraryFacets } from '../../hooks/useLibraryFacets.js';
import {
    DEFAULT_REFACETS_COLUMN_SPLIT as DEFAULT_YEARS_WIDTH,
    MAX_REFACETS_COLUMN_SPLIT as MAX_YEARS_WIDTH,
    MIN_REFACETS_COLUMN_SPLIT as MIN_YEARS_WIDTH,
    REFACETS_COLUMN_SPLIT_STORAGE_KEY as COLUMN_SPLIT_STORAGE_KEY,
    REFACETS_PRESENTATION_STORAGE_KEY as PREFS_KEY,
    readRefacetsColumnSplit,
    readRefacetsPresentation
} from '../../features/refacets/refacetsSettings.js';

function formatProgress(progress) {
    if (!progress) return 'Preparando consulta…';
    return (Number(progress.fetched) || 0).toLocaleString('es-MX') + ' carpetas consultadas';
}

export default function ReFacetsPanel({
    visible = true,
    catalogRequested = false,
    onDirectoryCatalogChange,
    onNavigationReady,
    onBeforeFacetChange,
    onShareYear,
    onAssignFolderRule,
    onRenameSubfolder,
    onPasteInNewSubfolder,
    canPasteInNewSubfolder = false
}) {
    // Keep the original lazy start, but allow Spotlight to request this same
    // catalog without making hidden ReFacets selections synchronize a playlist.
    const [hasBeenVisible, setHasBeenVisible] = useState(visible);
    const [hasBeenInitialized, setHasBeenInitialized] = useState(visible);

    useEffect(() => {
        if (visible) {
            setHasBeenVisible(true);
            setHasBeenInitialized(true);
        }
    }, [visible]);

    useEffect(() => {
        if (catalogRequested) setHasBeenInitialized(true);
    }, [catalogRequested]);

    const [prefs, setPrefs] = useState(readRefacetsPresentation);

    const {
        status,
        message,
        directories,
        progress,
        totalTracks,
        directoryCount,
        years,
        subfolders,
        selectedYears,
        selectedSubfolders,
        filteredCount,
        playlistSyncStatus,
        playlistSyncMessage,
        playlistSyncStats,
        diagnostics,
        addDiagnostic,
        openFacetFolder,
        selectFacetsProgrammatically,
        clearFacetsForExternalLocation,
        selectYear,
        selectSubfolder,
        clearYears,
        clearSubfolders,
        refresh
    } = useLibraryFacets(
        hasBeenInitialized,
        prefs.playlistAccessMode,
        hasBeenVisible
    );

    useEffect(() => {
        onDirectoryCatalogChange?.({ directories, status, message });
    }, [directories, status, message, onDirectoryCatalogChange]);

    const runFacetChange = useCallback(async (operation) => {
        if (typeof onBeforeFacetChange === 'function') {
            const allowed = await onBeforeFacetChange();
            if (allowed === false) return false;
        }
        operation();
        return true;
    }, [onBeforeFacetChange]);

    const pendingDirectoryPathRef = useRef('');

    const selectDirectoryByPath = useCallback((path) => {
        const normalizedPath = normalizeMediaPath(path);
        if (!normalizedPath) return { stale: true };

        const directory = directories.find((entry) => (
            normalizeMediaPath(entry.absolutePath) === normalizedPath
            && Number(entry.trackCount) > 0
        ));
        if (directory) {
            pendingDirectoryPathRef.current = '';
            return selectFacetsProgrammatically({ directoryId: directory.id });
        }

        // The library tree may still be rebuilding after sdk.file.rename.
        // Keep the exact path and let the next catalog publication resolve it.
        pendingDirectoryPathRef.current = normalizedPath;
        refresh();
        return { pending: true };
    }, [directories, refresh, selectFacetsProgrammatically]);

    useEffect(() => {
        const pendingPath = pendingDirectoryPathRef.current;
        if (!pendingPath) return;

        const directory = directories.find((entry) => (
            normalizeMediaPath(entry.absolutePath) === pendingPath
            && Number(entry.trackCount) > 0
        ));
        if (!directory) return;

        pendingDirectoryPathRef.current = '';
        Promise.resolve(selectFacetsProgrammatically({ directoryId: directory.id }))
            .catch((error) => {
                addDiagnostic(
                    'error',
                    'No se pudo volver a seleccionar la subcarpeta renombrada',
                    error?.message || String(error)
                );
            });
    }, [directories, selectFacetsProgrammatically, addDiagnostic]);

    const selectLocationProgrammatically = useCallback(async (target) => {
        if (typeof onBeforeFacetChange === 'function') {
            const allowed = await onBeforeFacetChange();
            if (allowed === false) return { stale: true, trackCount: 0 };
        }
        setHasBeenVisible(true);
        return selectFacetsProgrammatically(target);
    }, [onBeforeFacetChange, selectFacetsProgrammatically]);

    const clearLocationProgrammatically = useCallback(async (target) => {
        if (typeof onBeforeFacetChange === 'function') {
            const allowed = await onBeforeFacetChange();
            if (allowed === false) return { stale: true };
        }
        return clearFacetsForExternalLocation(target);
    }, [clearFacetsForExternalLocation, onBeforeFacetChange]);

    useEffect(() => {
        if (!onNavigationReady) return undefined;
        onNavigationReady({
            selectLocation: selectLocationProgrammatically,
            clearLocation: clearLocationProgrammatically,
            selectDirectoryByPath
        });
        return () => onNavigationReady(null);
    }, [onNavigationReady, selectLocationProgrammatically, clearLocationProgrammatically, selectDirectoryByPath]);

    const [menu, setMenu] = useState(null);
    const [diagnosticsOpen, setDiagnosticsOpen] = useState(false);
    const menuRef = useRef(null);
    const columnsRef = useRef(null);
    const columnDraggingRef = useRef(false);
    const [yearsWidth, setYearsWidth] = useState(readRefacetsColumnSplit);
    const [isColumnResizing, setIsColumnResizing] = useState(false);
    const isLoading = status === 'loading';

    useEffect(() => {
        try {
            window.localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
        } catch {
            // Las preferencias permanecen activas durante esta sesión.
        }
    }, [prefs]);

    useEffect(() => {
        try {
            window.localStorage.setItem(COLUMN_SPLIT_STORAGE_KEY, String(yearsWidth));
        } catch {
            // Keep the current column proportions for this session.
        }
    }, [yearsWidth]);

    function handleColumnSplitterPointerDown(event) {
        if (event.button !== 0) return;
        columnDraggingRef.current = true;
        event.currentTarget.setPointerCapture(event.pointerId);
        setIsColumnResizing(true);
        event.preventDefault();
    }

    function handleColumnSplitterPointerMove(event) {
        if (!columnDraggingRef.current || !columnsRef.current) return;
        const bounds = columnsRef.current.getBoundingClientRect();
        if (bounds.width <= 0) return;
        const nextWidth = ((event.clientX - bounds.left) / bounds.width) * 100;
        setYearsWidth(Math.round(Math.max(
            MIN_YEARS_WIDTH,
            Math.min(MAX_YEARS_WIDTH, nextWidth)
        )));
    }

    function stopColumnSplitterDrag(event) {
        if (!columnDraggingRef.current) return;
        if (event?.pointerId !== undefined
            && event.currentTarget.hasPointerCapture(event.pointerId)) {
            event.currentTarget.releasePointerCapture(event.pointerId);
        }
        columnDraggingRef.current = false;
        setIsColumnResizing(false);
    }

    function handleColumnSplitterKeyDown(event) {
        const step = event.shiftKey ? 10 : 2;
        let nextWidth = yearsWidth;
        if (event.key === 'ArrowLeft') nextWidth -= step;
        else if (event.key === 'ArrowRight') nextWidth += step;
        else if (event.key === 'Home') nextWidth = MIN_YEARS_WIDTH;
        else if (event.key === 'End') nextWidth = MAX_YEARS_WIDTH;
        else return;
        event.preventDefault();
        setYearsWidth(Math.max(MIN_YEARS_WIDTH, Math.min(MAX_YEARS_WIDTH, nextWidth)));
    }

    useEffect(() => {
        if (!menu) return undefined;
        function dismiss(event) {
            if (!menuRef.current?.contains(event.target)) setMenu(null);
        }
        function escape(event) {
            if (event.key === 'Escape') setMenu(null);
        }
        document.addEventListener('pointerdown', dismiss);
        document.addEventListener('keydown', escape);
        return () => {
            document.removeEventListener('pointerdown', dismiss);
            document.removeEventListener('keydown', escape);
        };
    }, [menu]);

    function openColumnMenu(event, column, value) {
        event.preventDefault();
        const width = 245;
        const height = 480;
        setMenu({
            column,
            value,
            left: Math.max(8, Math.min(event.clientX, window.innerWidth - width - 8)),
            top: Math.max(8, Math.min(event.clientY, window.innerHeight - height - 8))
        });
    }


    function getFacetDirectoryPath(column, value) {
        const directory = directories.find((entry) => (
            column === 'year' ? entry.yearValue === value : entry.subfolderValue === value
        ));
        if (!directory?.absolutePath) return '';
        let path = String(directory.absolutePath);
        if (column === 'year') {
            const parts = path.replace(/\\/g, '/').split('/').filter(Boolean);
            const yearIndex = parts.length - 3;
            if (yearIndex >= 0) path = parts.slice(0, yearIndex + 1).join('\\');
        }
        return path;
    }

    function assignFolderRule(type) {
        const path = getFacetDirectoryPath(menu?.column, menu?.value);
        if (!path) {
            addDiagnostic('error', 'No se pudo resolver la ruta de la carpeta seleccionada.');
            setMenu(null);
            return;
        }
        onAssignFolderRule?.(type, path);
        setMenu(null);
    }

    async function shareYear() {
        // SMB Share receives one path argument. Its get_important_path()
        // takes the first four path components, e.g. E:\\_Internal\\2026\\23. music.
        // Keep the source directory intact; truncating it to the year changes the share name to "2026".
        const sourceDirectory = directories.find((entry) => (
            entry.yearValue === menu?.value && entry.absolutePath
        ));
        const path = sourceDirectory?.absolutePath ? String(sourceDirectory.absolutePath) : '';
        if (!path) {
            addDiagnostic('error', 'No se pudo resolver la ruta del año seleccionado.');
            setMenu(null);
            return;
        }
        try {
            await onShareYear?.(path, menu?.value);
        } catch (error) {
            addDiagnostic('error', 'No se pudo iniciar Compartir con SMB', error?.message || String(error));
        }
        setMenu(null);
    }

    function requestRenameSubfolder() {
        const value = menu?.value;
        const candidates = directories.filter((directory) => (
            directory.subfolderValue === value
            && directory.absolutePath
            && directory.rootId != null
            && directory.pathId != null
            && Number(directory.trackCount) > 0
        ));
        if (candidates.length === 0) {
            addDiagnostic('error', 'No se encontró una ruta física para la subcarpeta seleccionada.');
            setMenu(null);
            return;
        }

        setMenu(null);
        void runFacetChange(() => onRenameSubfolder?.(candidates));
    }

    function requestPasteInNewSubfolder() {
        const value = menu?.value;
        const candidates = directories.filter((directory) => (
            directory.subfolderValue === value
            && directory.absolutePath
            && directory.rootId != null
            && directory.pathId != null
            && Number(directory.trackCount) > 0
        ));
        if (!canPasteInNewSubfolder) {
            addDiagnostic('error', 'Cut Selection está vacío o Paste está ocupado.');
            setMenu(null);
            return;
        }
        if (candidates.length === 0) {
            addDiagnostic('error', 'No se encontró una ruta física para la subcarpeta seleccionada.');
            setMenu(null);
            return;
        }

        setMenu(null);
        void runFacetChange(() => onPasteInNewSubfolder?.(candidates));
    }


    function updatePref(key, value) {
        setPrefs((current) => ({ ...current, [key]: value }));
    }

    async function revealFolder() {
        if (!menu?.value) return;
        try {
            await openFacetFolder(menu.column, menu.value);
        } catch (error) {
            addDiagnostic('error', 'No se pudo abrir la carpeta en Explorer', error.message || String(error));
        }
        setMenu(null);
    }

    async function clearColumnSelection() {
        const clearSelection = menu?.column === 'year' ? clearYears : clearSubfolders;
        setMenu(null);
        await runFacetChange(clearSelection);
    }

    function toggleCount() {
        const key = menu?.column === 'year' ? 'yearsCount' : 'subfoldersCount';
        updatePref(key, !prefs[key]);
        setMenu(null);
    }

    function setYearsNavigationMode(mode) {
        updatePref('yearsNavigationMode', mode);
        setMenu(null);
    }

    return (
        <div className="refacets-panel">
            {prefs.showHeader && (
                <header className="refacets-heading">
                    <div className="refacets-title">
                        <strong>ReFacets</strong>
                        <span className={'refacets-status is-' + status} title={message}>
                            {status === 'ready' ? 'Conectado'
                                : status === 'loading' ? 'Consultando'
                                    : status === 'waiting' ? 'Esperando'
                                        : status === 'disabled' ? 'Deshabilitada'
                                            : status === 'unavailable' ? 'Sin conexión'
                                                : status === 'error' ? 'Error'
                                                    : 'Sin iniciar'}
                        </span>
                    </div>
                    <button
                        type="button"
                        className="refacets-refresh"
                        title="Actualizar estructura de Media Library"
                        aria-label="Actualizar estructura de Media Library"
                        disabled={isLoading || status === 'unavailable' || status === 'waiting'}
                        onClick={refresh}
                    >
                        ↻
                    </button>
                </header>
            )}

            {isLoading && (
                <div className="refacets-progress" aria-live="polite">
                    <span>{formatProgress(progress)}</span>
                </div>
            )}

            {(status === 'waiting' || status === 'disabled'
                || status === 'unavailable' || status === 'error') && (
                <div className={'refacets-message is-' + status} title={message}>
                    {message}
                </div>
            )}

            <div
                ref={columnsRef}
                className={'refacets-columns' + (isColumnResizing ? ' is-resizing' : '')}
                style={{
                    '--refacets-years-width': yearsWidth + 'fr',
                    '--refacets-subfolders-width': (100 - yearsWidth) + 'fr'
                }}
            >
                <FacetColumn
                    title="Years"
                    items={years}
                    selectedValues={selectedYears}
                    onSelect={(value, multi) => {
                        void runFacetChange(() => selectYear(value, multi));
                    }}
                    onClear={() => {
                        void runFacetChange(clearYears);
                    }}
                    onContextMenu={openColumnMenu}
                    showCount={prefs.yearsCount}
                    showHeader={prefs.showHeader}
                    navigationMode={prefs.yearsNavigationMode}
                    emptyMessage={isLoading ? 'Consultando años…' : 'No hay años.'}
                />
                <div
                    className="refacets-column-splitter"
                    role="separator"
                    aria-label="Cambiar el ancho entre Years y Subfolders"
                    aria-orientation="vertical"
                    aria-valuemin={MIN_YEARS_WIDTH}
                    aria-valuemax={MAX_YEARS_WIDTH}
                    aria-valuenow={yearsWidth}
                    tabIndex={visible ? 0 : -1}
                    title="Arrastrar para cambiar el ancho de las columnas"
                    onPointerDown={handleColumnSplitterPointerDown}
                    onPointerMove={handleColumnSplitterPointerMove}
                    onPointerUp={stopColumnSplitterDrag}
                    onPointerCancel={stopColumnSplitterDrag}
                    onLostPointerCapture={() => {
                        columnDraggingRef.current = false;
                        setIsColumnResizing(false);
                    }}
                    onKeyDown={handleColumnSplitterKeyDown}
                    onDoubleClick={() => setYearsWidth(DEFAULT_YEARS_WIDTH)}
                />
                <FacetColumn
                    title="Subfolders"
                    items={subfolders}
                    selectedValues={selectedSubfolders}
                    onSelect={(value, multi) => {
                        void runFacetChange(() => selectSubfolder(value, multi));
                    }}
                    onClear={() => {
                        void runFacetChange(clearSubfolders);
                    }}
                    onContextMenu={openColumnMenu}
                    showCount={prefs.subfoldersCount}
                    showHeader={prefs.showHeader}
                    emptyMessage={isLoading ? 'Consultando carpetas…' : 'No hay subcarpetas.'}
                />
            </div>

            {prefs.showFooter && (
                <footer className="refacets-footer">
                    <span title={filteredCount + ' pistas coincidentes'}>
                        {filteredCount.toLocaleString('es-MX')} pistas
                    </span>
                    <span>
                        {selectedYears.length + selectedSubfolders.length > 0
                            ? selectedYears.length + selectedSubfolders.length + ' filtros'
                            : totalTracks.toLocaleString('es-MX') + ' en biblioteca'}
                    </span>
                    {playlistSyncMessage && (
                        <span
                            className={'facet-playlist-status is-' + playlistSyncStatus}
                            title={playlistSyncMessage}
                        >
                            {playlistSyncMessage}
                        </span>
                    )}
                    <span className="facet-selection-hint">Ctrl + clic: múltiple</span>
                </footer>
            )}

            {menu && (
                <div
                    ref={menuRef}
                    className="refacets-context-menu"
                    role="menu"
                    style={{ left: menu.left + 'px', top: menu.top + 'px' }}
                    onContextMenu={(event) => event.preventDefault()}
                >
                    <button type="button" role="menuitem" disabled={!menu.value} onClick={revealFolder}>
                        Open Folder in Explorer
                    </button>
                    {menu.column === 'year' && (
                        <button type="button" role="menuitem" disabled={!menu.value || !onShareYear} onClick={() => void shareYear()}>
                            Compartir con SMB
                        </button>
                    )}
                    {menu.column === 'subfolder' && (
                        <>
                            <button
                                type="button"
                                role="menuitem"
                                disabled={!menu.value || !onPasteInNewSubfolder || !canPasteInNewSubfolder}
                                onClick={requestPasteInNewSubfolder}
                            >
                                Paste in new subfolder
                            </button>
                            <button
                                type="button"
                                role="menuitem"
                                disabled={!menu.value || !onRenameSubfolder}
                                onClick={requestRenameSubfolder}
                            >
                                Renombrar Subcarpeta
                            </button>
                            <div className="refacets-menu-separator" />
                            <div className="refacets-menu-heading">Asignar Auto Preset</div>
                            <button className="refacets-menu-assignment" type="button" role="menuitem" disabled={!menu.value} onClick={() => assignFolderRule('theme')}>Asignar Tema</button>
                            <button className="refacets-menu-assignment" type="button" role="menuitem" disabled={!menu.value} onClick={() => assignFolderRule('background')}>Asignar Fondo</button>
                            <button type="button" role="menuitem" disabled={!menu.value} onClick={() => assignFolderRule('dsp')}>Asignar DSP</button>
                        </>
                    )}
                    <button type="button" role="menuitem" onClick={clearColumnSelection}>
                        Limpiar selección de {menu.column === 'year' ? 'Years' : 'Subfolders'}
                    </button>
                    {menu.column === 'year' && (
                        <>
                            <div className="refacets-menu-separator" />
                            <div className="refacets-menu-heading">Desplazamiento de Years</div>
                            <button
                                type="button"
                                role="menuitemradio"
                                aria-checked={prefs.yearsNavigationMode === 'buttons'}
                                onClick={() => setYearsNavigationMode('buttons')}
                            >
                                {prefs.yearsNavigationMode === 'buttons' ? '● ' : '○ '}
                                Botones arriba/abajo
                            </button>
                            <button
                                type="button"
                                role="menuitemradio"
                                aria-checked={prefs.yearsNavigationMode === 'scrollbar'}
                                onClick={() => setYearsNavigationMode('scrollbar')}
                            >
                                {prefs.yearsNavigationMode === 'scrollbar' ? '● ' : '○ '}
                                Scrollbar
                            </button>
                        </>
                    )}
                    {menu.column === 'subfolder' && (
                        <>
                            <div className="refacets-menu-separator" />
                            <div className="refacets-menu-heading">Acceso al seleccionar subcarpetas</div>
                            <button
                                type="button"
                                role="menuitemradio"
                                aria-checked={prefs.playlistAccessMode === 'immediate'}
                                onClick={() => {
                                    updatePref('playlistAccessMode', 'immediate');
                                    setMenu(null);
                                }}
                            >
                                {prefs.playlistAccessMode === 'immediate' ? '● ' : '○ '}
                                Inmediato (método actual)
                            </button>
                            <button
                                type="button"
                                role="menuitemradio"
                                aria-checked={prefs.playlistAccessMode === 'media-library'}
                                onClick={() => {
                                    updatePref('playlistAccessMode', 'media-library');
                                    setMenu(null);
                                }}
                            >
                                {prefs.playlistAccessMode === 'media-library' ? '● ' : '○ '}
                                Media Library (índice de foobar2000)
                            </button>
                        </>
                    )}
                    <div className="refacets-menu-separator" />
                    <button type="button" role="menuitem" disabled={isLoading} onClick={() => {
                        refresh();
                        setMenu(null);
                    }}>
                        Actualizar estructura mediante Media Library
                    </button>
                    <button type="button" role="menuitem" onClick={toggleCount}>
                        {prefs[menu.column === 'year' ? 'yearsCount' : 'subfoldersCount']
                            ? 'Ocultar' : 'Mostrar'} conteo de archivos en esta columna
                    </button>
                    <button type="button" role="menuitem" onClick={() => {
                        updatePref('showHeader', !prefs.showHeader);
                        setMenu(null);
                    }}>
                        {prefs.showHeader ? 'Ocultar' : 'Mostrar'} encabezado
                    </button>
                    <button type="button" role="menuitem" onClick={() => {
                        updatePref('showFooter', !prefs.showFooter);
                        setMenu(null);
                    }}>
                        {prefs.showFooter ? 'Ocultar' : 'Mostrar'} pie
                    </button>
                    <div className="refacets-menu-separator" />
                    <button type="button" role="menuitem" onClick={() => {
                        setDiagnosticsOpen(true);
                        setMenu(null);
                    }}>
                        Diagnóstico…
                    </button>
                </div>
            )}

            {diagnosticsOpen && (
                <div className="refacets-diagnostics-backdrop" onMouseDown={(event) => {
                    if (event.target === event.currentTarget) setDiagnosticsOpen(false);
                }}>
                    <section className="refacets-diagnostics" role="dialog" aria-modal="true" aria-labelledby="ReFacetsDiagnosticsTitle">
                        <header>
                            <strong id="ReFacetsDiagnosticsTitle">Diagnóstico de ReFacets</strong>
                            <button type="button" aria-label="Cerrar diagnóstico" onClick={() => setDiagnosticsOpen(false)}>×</button>
                        </header>
                        <div className="refacets-diagnostics-summary">
                            <div><span>Estado</span><strong>{status}</strong></div>
                            <div><span>Carpetas</span><strong>{directoryCount.toLocaleString('es-MX')}</strong></div>
                            <div><span>Pistas coincidentes (índice)</span><strong>{filteredCount.toLocaleString('es-MX')}</strong></div>
                            <div><span>Playlist</span><strong>{playlistSyncStatus}</strong></div>
                            <div><span>Filas en playlist</span><strong>{(playlistSyncStats?.trackCount || 0).toLocaleString('es-MX')}</strong></div>
                            <div><span>Selección conservada</span><strong>{(playlistSyncStats?.selectionRestoredCount || 0).toLocaleString('es-MX')}</strong></div>
                            <div><span>Selección descartada</span><strong>{(playlistSyncStats?.selectionDroppedCount || 0).toLocaleString('es-MX')}</strong></div>
                            <div><span>Foco</span><strong>{playlistSyncStats?.focusRestored
                                ? 'Restaurado'
                                : playlistSyncStats?.focusDropped
                                    ? 'Limpiado (identidad excluida)'
                                    : playlistSyncStats?.selectionRestoreError
                                        ? 'No verificado'
                                        : 'Sin cambio'}</strong></div>
                        </div>
                        <p className="refacets-diagnostics-current">
                            {message}
                            {playlistSyncStats?.selectionRestoreError && (
                                <> Selección/foco: {playlistSyncStats.selectionRestoreError}</>
                            )}
                        </p>
                        <div className="refacets-diagnostics-log">
                            {diagnostics.length === 0 ? (
                                <div className="facet-empty">Todavía no hay eventos registrados.</div>
                            ) : diagnostics.slice().reverse().map((entry) => (
                                <article key={entry.id} className={'refacets-diagnostic-entry is-' + entry.level}>
                                    <time>{entry.time}</time>
                                    <div><strong>{entry.message}</strong>{entry.details && <span>{entry.details}</span>}</div>
                                </article>
                            ))}
                        </div>
                        <footer>
                            <button type="button" className="spectrum-primary-button" onClick={() => setDiagnosticsOpen(false)}>Cerrar</button>
                        </footer>
                    </section>
                </div>
            )}
        </div>
    );
}
