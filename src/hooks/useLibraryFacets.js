import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getFooSdk } from '../services/fooSdk.js';
import {
    buildLibraryFacetTree,
    syncLibraryViewerSelection
} from '../services/libraryFacets.js';
import {
    REFACETS_SELECTION_STORAGE_KEY,
    readRefacetsSelection,
    normalizeRefacetsSelection
} from '../features/refacets/refacetsSettings.js';

const SYNC_DEBOUNCE_MS = 350;
function updateSelection(current, value, multi) {
    if (!multi) {
        return current.length === 1 && current[0] === value ? [] : [value];
    }
    return current.includes(value)
        ? current.filter((item) => item !== value)
        : [...current, value];
}

function collatorCompare(left, right) {
    return new Intl.Collator('es', {
        numeric: true,
        sensitivity: 'base'
    }).compare(left, right);
}

function sortYears(left, right) {
    const leftNumber = Number(left.label);
    const rightNumber = Number(right.label);
    const leftIsYear = /^\d{4}$/.test(left.label) && Number.isFinite(leftNumber);
    const rightIsYear = /^\d{4}$/.test(right.label) && Number.isFinite(rightNumber);

    if (leftIsYear && rightIsYear) return leftNumber - rightNumber;
    if (leftIsYear) return -1;
    if (rightIsYear) return 1;
    return collatorCompare(left.label, right.label);
}

function buildFacetData(directories, selectedYears, selectedSubfolders) {
    const yearCounts = new Map();
    const yearLabels = new Map();
    const subfolderCounts = new Map();
    const subfolderLabels = new Map();
    const yearFilter = new Set(selectedYears);
    const subfolderFilter = new Set(selectedSubfolders);
    let filteredCount = 0;

    directories.forEach((directory) => {
        const count = Math.max(0, Number(directory.trackCount) || 0);
        if (count === 0) return;

        yearCounts.set(
            directory.yearValue,
            (yearCounts.get(directory.yearValue) || 0) + count
        );
        yearLabels.set(directory.yearValue, directory.yearLabel);

        const matchesYear = yearFilter.size === 0 || yearFilter.has(directory.yearValue);
        const matchesSubfolder = subfolderFilter.size === 0
            || subfolderFilter.has(directory.subfolderValue);
        if (matchesYear) {
            subfolderCounts.set(
                directory.subfolderValue,
                (subfolderCounts.get(directory.subfolderValue) || 0) + count
            );
            subfolderLabels.set(directory.subfolderValue, directory.subfolderLabel);
        }
        if (matchesYear && matchesSubfolder) {
            filteredCount += count;
        }
    });

    const years = Array.from(yearCounts, ([value, count]) => ({
        value,
        label: yearLabels.get(value) || value,
        count
    })).sort(sortYears);

    const subfolders = Array.from(subfolderCounts, ([value, count]) => ({
        value,
        label: subfolderLabels.get(value) || value,
        count
    })).sort((left, right) => collatorCompare(left.label, right.label));

    return { years, subfolders, filteredCount };
}

const INITIAL_STATE = {
    status: 'idle',
    message: 'Abre el panel para consultar la Media Library.',
    progress: null
};

export function useLibraryFacets(
    enabled = true,
    playlistAccessMode = 'immediate',
    playlistSyncEnabled = true,
    filterSubsongs = false
) {
    const [directories, setDirectories] = useState([]);
    const [state, setState] = useState(INITIAL_STATE);
    const [selectedYears, setSelectedYears] = useState(() => readRefacetsSelection().years);
    const [selectedSubfolders, setSelectedSubfolders] = useState(() => readRefacetsSelection().subfolders);
    const [playlistSyncStatus, setPlaylistSyncStatus] = useState('idle');
    const [playlistSyncMessage, setPlaylistSyncMessage] = useState('');
    const [playlistSyncStats, setPlaylistSyncStats] = useState(null);
    const [playbackSyncRevision, setPlaybackSyncRevision] = useState(0);
    const [diagnostics, setDiagnostics] = useState([]);

    const addDiagnostic = useCallback((level, message, details = '') => {
        const entry = {
            id: Date.now() + Math.random(),
            time: new Date().toLocaleTimeString('es-MX'),
            level,
            message: String(message || ''),
            details: details ? String(details) : ''
        };
        setDiagnostics((current) => [...current.slice(-99), entry]);
    }, []);

    useEffect(() => {
        try {
            window.localStorage.setItem(REFACETS_SELECTION_STORAGE_KEY, JSON.stringify(
                normalizeRefacetsSelection({ years: selectedYears, subfolders: selectedSubfolders })
            ));
        } catch {
            // Keep the current filters active for this session if storage is unavailable.
        }
    }, [selectedYears, selectedSubfolders]);

    const sdkRef = useRef(null);
    const refreshRef = useRef(() => {});
    const playbackStateRef = useRef('unknown');
    const playlistSyncRef = useRef({
        generation: 0,
        queue: Promise.resolve(),
        hadSelection: false,
        deferredForPlayback: false
    });
    const programmaticSelectionRef = useRef({ nextId: 0, pending: null });
    const [programmaticSelectionRevision, setProgrammaticSelectionRevision] = useState(0);

    useEffect(() => {
        if (!enabled) return undefined;

        let active = true;
        let syncTimer = null;
        let syncRunning = false;
        let syncPending = false;
        let sdk = null;
        let scanController = null;
        const unsubscribers = [];

        function setStatus(status, message, progress = null) {
            if (!active) return;
            setState({ status, message, progress });
            addDiagnostic(status === 'error' ? 'error' : 'info', message);
        }

        function publishDirectories(nextDirectories) {
            if (!active) return;

            const yearValues = new Set();
            const subfolderValues = new Set();
            nextDirectories.forEach((directory) => {
                yearValues.add(directory.yearValue);
                subfolderValues.add(directory.subfolderValue);
            });

            setDirectories(nextDirectories);
            setSelectedYears((current) => current.filter((value) => yearValues.has(value)));
            setSelectedSubfolders((current) => current.filter((value) => subfolderValues.has(value)));
        }

        async function runSyncCycle() {
            const libraryStatus = await sdk.library.getStatus();
            if (!libraryStatus || libraryStatus.success === false) {
                throw new Error(libraryStatus?.error || 'No se pudo consultar el estado de la Media Library.');
            }

            if (libraryStatus.enabled === false) {
                publishDirectories([]);
                setStatus('disabled', 'La Media Library de foobar2000 está deshabilitada.');
                return;
            }

            if (!libraryStatus.initialized) {
                setStatus('waiting', 'Esperando a que foobar2000 termine de cargar la biblioteca…');
                return;
            }

            scanController?.abort();
            scanController = new AbortController();
            const controller = scanController;

            setStatus('loading', 'Consultando el árbol de carpetas de foobar2000…', {
                fetched: 0,
                total: 0
            });

            const result = await buildLibraryFacetTree(sdk, {
                signal: controller.signal,
                onProgress(info) {
                    if (!active || controller.signal.aborted) return;
                    setState({
                        status: 'loading',
                        message: 'Consultando el árbol de carpetas de foobar2000…',
                        progress: {
                            fetched: Number(info.visited) || 0,
                            total: 0
                        }
                    });
                }
            });

            if (!active || controller.signal.aborted) return;

            publishDirectories(result.directories);
            const folderCount = result.directories.length.toLocaleString('es-MX');
            const trackCount = result.totalTracks.toLocaleString('es-MX');
            const cacheLabel = result.fromCache ? ' · caché nativa' : '';
            const skippedLabel = result.skippedTracks > 0
                ? ' · ' + result.skippedTracks.toLocaleString('es-MX') + ' pistas sin ruta local'
                : '';

            setStatus(
                'ready',
                'Media Library consultada · ' + trackCount + ' pistas · ' + folderCount
                    + ' carpetas' + cacheLabel + skippedLabel,
                { fetched: result.directories.length, total: 0 }
            );
        }

        async function queueSync() {
            if (!active) return;
            if (syncRunning) {
                syncPending = true;
                return;
            }

            syncRunning = true;
            try {
                do {
                    syncPending = false;
                    await runSyncCycle();
                } while (syncPending && active);
            } catch (error) {
                if (!active || error?.name === 'AbortError') return;
                setStatus('error', error.message || String(error));
            } finally {
                syncRunning = false;
            }
        }

        function scheduleSync() {
            if (!active) return;
            window.clearTimeout(syncTimer);
            syncTimer = window.setTimeout(() => {
                syncTimer = null;
                void queueSync();
            }, SYNC_DEBOUNCE_MS);
        }

        async function initialize(options = {}) {
            try {
                if (options.refreshLibrary) {
                    addDiagnostic('info', 'Solicitando actualización de la Media Library de foobar2000');
                    if (typeof sdk.library?.refresh !== 'function') {
                        throw new Error('El SDK no expone fb.library.refresh().');
                    }
                    const refreshResult = await sdk.library.refresh();
                    if (!refreshResult || refreshResult.success === false) {
                        throw new Error(refreshResult?.error || 'foobar2000 no pudo actualizar la Media Library.');
                    }
                    if (typeof sdk.library.invalidateCache === 'function') {
                        const cacheResult = await sdk.library.invalidateCache();
                        if (cacheResult?.success === false) {
                            throw new Error(cacheResult.error || 'No se pudo invalidar la caché del árbol de Media Library.');
                        }
                    }
                    addDiagnostic('success', 'Media Library actualizada; reconstruyendo estructura');
                }
                await queueSync();
            } catch (error) {
                if (active) {
                    addDiagnostic('error', 'Falló la actualización de Media Library', error.message || String(error));
                    setStatus('error', error.message || String(error));
                }
            }
        }

        try {
            sdk = getFooSdk();
            sdkRef.current = sdk;
        } catch (error) {
            setStatus('unavailable', error.message || String(error));
            return () => {
                active = false;
                sdkRef.current = null;
            };
        }

        ['library:initialized', 'library:itemsAdded', 'library:itemsRemoved'].forEach((eventName) => {
            const unsubscribe = sdk.on(eventName, () => {
                addDiagnostic('info', 'Evento de Media Library recibido', eventName);
                if (eventName === 'library:initialized') {
                    void initialize();
                } else {
                    scheduleSync();
                }
            });
            if (typeof unsubscribe === 'function') unsubscribers.push(unsubscribe);
        });

        const playbackStateUnsubscribe = sdk.on('playback:stateChanged', (event) => {
            if (!active) return;
            playbackStateRef.current = String(event?.state || 'unknown').toLowerCase();
            if (playbackStateRef.current !== 'stopped'
                || !playlistSyncRef.current.deferredForPlayback) return;
            addDiagnostic(
                'info',
                'Reproducción detenida; se reintentará la sincronización aplazada de ReFacets'
            );
            setPlaybackSyncRevision((current) => current + 1);
        });
        if (typeof playbackStateUnsubscribe === 'function') {
            unsubscribers.push(playbackStateUnsubscribe);
        }

        refreshRef.current = () => {
            void initialize({ refreshLibrary: true });
        };

        void initialize();

        return () => {
            active = false;
            window.clearTimeout(syncTimer);
            scanController?.abort();
            unsubscribers.forEach((unsubscribe) => unsubscribe());
            if (sdkRef.current === sdk) sdkRef.current = null;
            refreshRef.current = () => {};
        };
    }, [enabled, addDiagnostic]);

    const facetData = useMemo(
        () => buildFacetData(directories, selectedYears, selectedSubfolders),
        [directories, selectedYears, selectedSubfolders]
    );

    const matchingDirectories = useMemo(() => {
        if (selectedSubfolders.length === 0) return [];

        const years = new Set(selectedYears);
        const subfolders = new Set(selectedSubfolders);
        return directories.filter((directory) => (
            (years.size === 0 || years.has(directory.yearValue))
            && subfolders.has(directory.subfolderValue)
            && directory.trackCount > 0
        ));
    }, [directories, selectedYears, selectedSubfolders]);

    const clearFacetsForExternalLocation = useCallback(({ shouldApply = () => true } = {}) => {
        if (typeof shouldApply !== 'function' || !shouldApply()) {
            return { stale: true };
        }

        // Invalidate any in-flight/queued facet sync and do not rebuild the
        // full Library Viewer Selection when the selected global track is
        // outside Yearbook.
        const sync = playlistSyncRef.current;
        sync.generation += 1;
        sync.hadSelection = false;
        sync.deferredForPlayback = false;

        const pending = programmaticSelectionRef.current.pending;
        if (pending) {
            programmaticSelectionRef.current.pending = null;
            pending.resolve({ stale: true, trackCount: 0 });
        }

        setSelectedYears([]);
        setSelectedSubfolders([]);
        addDiagnostic(
            'info',
            'Spotlight limpió los filtros de ReFacets para una pista fuera de Yearbook'
        );
        return { stale: false };
    }, [addDiagnostic]);

    const selectFacetsProgrammatically = useCallback(({
        directoryId,
        shouldApply = () => true
    } = {}) => {
        const normalizedId = String(directoryId || '').trim();
        const directory = directories.find((entry) => (
            String(entry.id || '') === normalizedId
            && Number(entry.trackCount) > 0
        ));
        if (!directory) {
            throw new Error('No se encontró el directorio Yearbook solicitado en el catálogo actual de ReFacets.');
        }
        if (typeof shouldApply !== 'function' || !shouldApply()) {
            return Promise.resolve({ stale: true, trackCount: 0 });
        }

        const previous = programmaticSelectionRef.current.pending;
        if (previous) {
            programmaticSelectionRef.current.pending = null;
            previous.resolve({ stale: true, trackCount: 0 });
        }

        const requestId = ++programmaticSelectionRef.current.nextId;
        const promise = new Promise((resolve, reject) => {
            programmaticSelectionRef.current.pending = {
                id: requestId,
                shouldApply,
                resolve,
                reject
            };
        });

        // This is an explicit setter, not the user-facing toggle operation.
        // Arrays are replaced with the exact target values to avoid toggling
        // an existing selection off when the requested facet is already active.
        setSelectedYears([directory.yearValue]);
        setSelectedSubfolders([directory.subfolderValue]);
        setProgrammaticSelectionRevision(requestId);
        addDiagnostic(
            'info',
            'Spotlight solicitó selección programática de ReFacets',
            String(directory.yearLabel) + ' / ' + String(directory.subfolderLabel)
        );

        return promise;
    }, [directories, addDiagnostic]);

    useEffect(() => {
        const sync = playlistSyncRef.current;
        const programmaticRequest = programmaticSelectionRef.current.pending;

        if (!enabled || (!playlistSyncEnabled && !programmaticRequest)) {
            sync.generation += 1;
            return undefined;
        }

        const hasSubfolderSelection = selectedSubfolders.length > 0;
        if (!programmaticRequest
            && !hasSubfolderSelection
            && !sync.hadSelection
            && !sync.deferredForPlayback) {
            return undefined;
        }

        if (programmaticRequest && !programmaticRequest.shouldApply()) {
            if (programmaticSelectionRef.current.pending === programmaticRequest) {
                programmaticSelectionRef.current.pending = null;
                programmaticRequest.resolve({ stale: true, trackCount: 0 });
            }
            return undefined;
        }

        sync.hadSelection = hasSubfolderSelection;
        const generation = ++sync.generation;
        const sdk = sdkRef.current;
        if (!sdk) {
            if (programmaticRequest
                && programmaticSelectionRef.current.pending === programmaticRequest) {
                programmaticSelectionRef.current.pending = null;
                programmaticRequest.reject(new Error('ReFacets todavía no está conectado a foobar2000.'));
            }
            return undefined;
        }

        const targetDirectories = hasSubfolderSelection ? matchingDirectories : [];
        setPlaylistSyncStatus('syncing');
        setPlaylistSyncMessage('Actualizando Library Viewer Selection…');

        sync.queue = sync.queue.catch(() => {}).then(async () => {
            const requestIsCurrent = () => (
                generation === sync.generation
                && (!programmaticRequest
                    || (programmaticSelectionRef.current.pending === programmaticRequest
                        && programmaticRequest.shouldApply()))
            );
            if (!requestIsCurrent()) return;

            if (programmaticRequest) {
                programmaticRequest.started = true;
            }

            try {
                const result = await syncLibraryViewerSelection(sdk, targetDirectories, {
                    accessMode: playlistAccessMode,
                    filterSubsongs: filterSubsongs === true,
                    shouldApply: requestIsCurrent
                });

                if (result.stale || !requestIsCurrent()) {
                    if (programmaticRequest
                        && programmaticSelectionRef.current.pending === programmaticRequest) {
                        programmaticSelectionRef.current.pending = null;
                        programmaticRequest.resolve({ stale: true, trackCount: result.trackCount || 0 });
                    }
                    return;
                }

                if (result.deferredPlayback) {
                    sync.deferredForPlayback = true;
                    // Cover the race where the stop event arrives while the
                    // service is still resolving the playback/playlist snapshot.
                    if (playbackStateRef.current === 'stopped') {
                        setPlaybackSyncRevision((current) => current + 1);
                    }
                    setPlaylistSyncStatus('waiting');
                    setPlaylistSyncMessage(
                        'Library Viewer Selection · actualización aplazada hasta detener la reproducción'
                    );
                    addDiagnostic(
                        'warning',
                        'Sincronización aplazada para proteger la reproducción',
                        result.reason || 'La playlist está siendo utilizada por foobar2000.'
                    );
                    if (programmaticRequest
                        && programmaticSelectionRef.current.pending === programmaticRequest) {
                        programmaticSelectionRef.current.pending = null;
                        programmaticRequest.resolve({
                            stale: false,
                            deferredPlayback: true,
                            pendingTrackCount: Number(result.pendingTrackCount) || 0,
                            excludedSubsongCount: Number(result.excludedSubsongCount) || 0
                        });
                    }
                    return;
                }

                sync.deferredForPlayback = false;
                const trackCount = Number(result.trackCount) || 0;
                const excludedSubsongCount = Number(result.excludedSubsongCount) || 0;
                const selectionRestoredCount = Number(result.selectionRestoredCount) || 0;
                const selectionDroppedCount = Number(result.selectionDroppedCount) || 0;
                const syncStats = {
                    trackCount,
                    excludedSubsongCount,
                    selectionRestoredCount,
                    selectionDroppedCount,
                    selectionSnapshotAvailable: result.selectionSnapshotAvailable !== false,
                    focusRestored: result.focusRestored === true,
                    focusDropped: result.focusDropped === true,
                    selectionRestoreError: String(result.selectionRestoreError || '')
                };
                setPlaylistSyncStats(syncStats);

                const statusParts = [
                    trackCount.toLocaleString('es-MX') + ' pistas'
                ];
                if (excludedSubsongCount > 0) {
                    statusParts.push(excludedSubsongCount.toLocaleString('es-MX') + ' subsongs omitidos');
                }
                if (selectionDroppedCount > 0) {
                    statusParts.push(selectionDroppedCount.toLocaleString('es-MX') + ' selecciones no conservadas');
                }
                if (syncStats.focusDropped) statusParts.push('foco limpiado');
                setPlaylistSyncStatus('ready');
                setPlaylistSyncMessage('Library Viewer Selection · ' + statusParts.join(' · '));

                const diagnosticParts = [
                    trackCount + ' pistas agregadas',
                    excludedSubsongCount + ' subsongs excluidos',
                    selectionRestoredCount + ' selecciones conservadas',
                    selectionDroppedCount + ' selecciones no presentes en la nueva lista',
                    syncStats.focusRestored ? 'foco restaurado' : (syncStats.focusDropped ? 'foco limpiado por identidad ausente' : 'foco sin cambio')
                ];
                addDiagnostic('success', 'Playlist actualizada', diagnosticParts.join(' · '));
                if (syncStats.selectionRestoreError) {
                    addDiagnostic('warning', 'No se pudo preservar completamente la selección/foco', syncStats.selectionRestoreError);
                }

                if (programmaticRequest
                    && programmaticSelectionRef.current.pending === programmaticRequest) {
                    programmaticSelectionRef.current.pending = null;
                    programmaticRequest.resolve({
                        stale: false,
                        trackCount: result.trackCount || 0,
                        excludedSubsongCount: result.excludedSubsongCount || 0,
                        selectionRestoredCount: result.selectionRestoredCount || 0,
                        selectionDroppedCount: result.selectionDroppedCount || 0,
                        selectionSnapshotAvailable: result.selectionSnapshotAvailable !== false,
                        focusRestored: result.focusRestored === true,
                        focusDropped: result.focusDropped === true,
                        selectionRestoreError: result.selectionRestoreError || '',
                        updated: result.updated !== false
                    });
                }
            } catch (error) {
                if (generation !== sync.generation) return;
                setPlaylistSyncStatus('error');
                setPlaylistSyncMessage(
                    'Library Viewer Selection: ' + (error.message || String(error))
                );
                addDiagnostic('error', 'Error al actualizar la playlist', error.message || String(error));

                if (programmaticRequest
                    && programmaticSelectionRef.current.pending === programmaticRequest) {
                    programmaticSelectionRef.current.pending = null;
                    programmaticRequest.reject(error);
                }
            }
        });

        return () => {
            if (sync.generation === generation) sync.generation += 1;
            if (programmaticRequest
                && programmaticSelectionRef.current.pending === programmaticRequest) {
                programmaticSelectionRef.current.pending = null;
                programmaticRequest.resolve({ stale: true, trackCount: 0 });
            }
        };
    }, [
        enabled,
        playlistSyncEnabled,
        matchingDirectories,
        playlistAccessMode,
        filterSubsongs,
        selectedSubfolders,
        selectedYears,
        programmaticSelectionRevision,
        playbackSyncRevision,
        addDiagnostic
    ]);

    const selectYear = useCallback((value, multi = false) => {
        addDiagnostic('info', 'Filtro de año modificado', String(value));
        setSelectedYears((current) => updateSelection(current, value, multi));
    }, [addDiagnostic]);

    const selectSubfolder = useCallback((value, multi = false) => {
        addDiagnostic('info', 'Filtro de subcarpeta modificado', String(value));
        setSelectedSubfolders((current) => updateSelection(current, value, multi));
    }, [addDiagnostic]);

    const clearYears = useCallback(() => {
        addDiagnostic('info', 'Selección de Years limpiada');
        setSelectedYears([]);
    }, [addDiagnostic]);

    const clearSubfolders = useCallback(() => {
        addDiagnostic('info', 'Selección de Subfolders limpiada');
        setSelectedSubfolders([]);
    }, [addDiagnostic]);
    const refresh = useCallback(() => {
        addDiagnostic('info', 'Actualización manual solicitada');
        refreshRef.current();
    }, [addDiagnostic]);

    const openFacetFolder = useCallback(async (column, value) => {
        const matches = directories.filter((directory) => (
            column === 'year' ? directory.yearValue === value
                : directory.subfolderValue === value
        ));
        const directory = matches[0];
        if (!directory) throw new Error('No se encontró una carpeta para esta faceta.');
        let path = directory.absolutePath;
        if (column === 'year') {
            const parts = path.replace(/\\/g, '/').split('/').filter(Boolean);
            const yearIndex = parts.length - 3;
            if (yearIndex >= 0) path = parts.slice(0, yearIndex + 1).join('\\');
        }
        const sdk = sdkRef.current;
        if (typeof sdk?.shell?.showInExplorer !== 'function') {
            throw new Error('El SDK no expone fb.shell.showInExplorer().');
        }
        const result = await sdk.shell.showInExplorer(path);
        if (result?.success === false) throw new Error(result.error || 'No se pudo abrir la carpeta.');
        addDiagnostic('success', 'Carpeta abierta en el Explorador', path);
    }, [directories, addDiagnostic]);

    return {
        status: state.status,
        message: state.message,
        progress: state.progress,
        directories,
        directoryCount: directories.length,
        totalTracks: directories.reduce(
            (total, directory) => total + (Number(directory.trackCount) || 0),
            0
        ),
        years: facetData.years,
        subfolders: facetData.subfolders,
        selectedYears,
        selectedSubfolders,
        filteredCount: facetData.filteredCount,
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
    };
}
