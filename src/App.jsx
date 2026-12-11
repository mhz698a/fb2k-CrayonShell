import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import AppErrorBoundary from './components/AppErrorBoundary.jsx';
import BackgroundLayer from './components/BackgroundLayer.jsx';
import {
    backgroundAutoPresetController,
    startBackgroundAutoPresetController,
    registerBackgroundPresentationSettingsProvider,
    normalizeBackgroundPresentation
} from './features/backgrounds/index.js';
import ActivityBar from './components/activitybar/ActivityBar.jsx';
import ActivityBarManagerDialog from './components/activitybar/ActivityBarManagerDialog.jsx';
import ExternalToolsDialog from './components/activitybar/ExternalToolsDialog.jsx';
import SettingsBackupDialog from './components/settings/SettingsBackupDialog.jsx';
import SettingsCenterDialog from './components/settings/SettingsCenterDialog.jsx';
import WaveformCacheSettingsDialog from './components/settings/WaveformCacheSettingsDialog.jsx';
import DspAutoPresetDialog from './components/dspAutoPreset/DspAutoPresetDialog.jsx';
import ThemeAutoPresetDialog from './components/themeAutoPreset/ThemeAutoPresetDialog.jsx';
import BackgroundAutoPresetDialog from './components/backgrounds/BackgroundAutoPresetDialog.jsx';
import WindowsColorAutoPresetManagerHost from './components/settings/WindowsColorAutoPresetManagerHost.jsx';
import { useExternalToolsConfig } from './features/activitybar/hooks/useExternalToolsConfig.js';
import { useActivityBarConfig } from './features/activitybar/hooks/useActivityBarConfig.js';
import { useActivityBarActions } from './features/activitybar/hooks/useActivityBarActions.js';
import Sidebar from './components/Sidebar.jsx';
import SpotlightDialog from './components/SpotlightDialog.jsx';
import PlaylistTable from './components/PlaylistTable.jsx';
import StatusBar from './components/StatusBar.jsx';
import PlaybackBar from './components/PlaybackBar.jsx';
import FoobarMenuBar, { FoobarMenuActions, FoobarMenuPopup } from './components/FoobarMenuBar.jsx';
import MediaPlaybackProbe from './components/MediaPlaybackProbe.jsx';
import PropertiesPanel from './components/PropertiesPanel.jsx';
import BulkCutPastePreviewDialog from './components/BulkCutPastePreviewDialog.jsx';
import BulkCutPasteRecoveryDialog from './components/BulkCutPasteRecoveryDialog.jsx';
import RenameFileDialog from './components/RenameFileDialog.jsx';
import RenameSubfolderDialog from './components/RenameSubfolderDialog.jsx';
import BackgroundLibraryDialog from './components/BackgroundLibraryDialog.jsx';
import AutoPresetAssignmentDialog from './components/AutoPresetAssignmentDialog.jsx';
import WaveformSeekbar from './components/WaveformSeekbar.jsx';
import CustomTitlebar from './components/titlebar/CustomTitlebar.jsx';
import { usePlaylist } from './hooks/usePlaylist.js';
import { getFooSdk } from './services/fooSdk.js';
import { invoke } from './services/foobarApi.js';
import { PLAYLIST_FORMATS } from './services/playlistFormats.js';
import { buildRenameTarget, getNativeFileNameParts, isLocalWindowsPath, normalizeMediaPath, stripSubsongSuffix, toNativeWindowsPath } from './features/fileOperations/fileName.js';
import { buildBulkCutSelectionSnapshot } from './features/fileOperations/bulkCutSelection.js';
import {
    getBulkCutPasteDestinationCandidates
} from './features/fileOperations/bulkCutPastePreview.js';
import { inspectBulkCutPasteCueDependencies } from './features/fileOperations/bulkCutPasteCue.js';
import {
    executeBulkCutPasteTransaction,
    listBulkCutPasteRecoveryTransactions,
    markBulkCutPasteTransactionCompleted,
    markBulkCutPasteTransactionRecoveryRequired,
    recoverBulkCutPasteTransaction,
    rollbackBulkCutPasteTransaction
} from './features/fileOperations/bulkCutPasteTransaction.js';
import {
    getBulkCutPasteRestoredSelection,
    restoreBulkCutPastePlaylist,
    synchronizeBulkCutPastePlaylist
} from './features/fileOperations/bulkCutPastePlaylistSync.js';
import {
    collectPlaylistPhysicalFileRows,
    getPlaylistPhysicalPath,
    normalizePlaylistSubsong,
    playlistRowReferencesPhysicalPath,
    resolvePlaylistPhysicalFilePlaybackRow
} from './features/playlist/playlistFileReferences.js';
import {
    buildFolderRenameTarget,
    classifyFolderPlaylistRowPath,
    collectFolderPlaylistRows,
    isPathWithinDirectory,
    mapFolderDescendantPath
} from './features/folderOperations/folderRename.js';
import { createFolderRenameRecoveryService } from './features/folderOperations/folderRenameRecovery.js';
import { validateSubfolderName } from './features/folderOperations/verboseFolderName.js';
import {
    analyzeFolderEnumeration,
    buildEnumerationPreview,
    getFileNameWithoutEnumerationPrefix,
    hasExpectedEnumerationPrefix
} from './features/fileOperations/enumeration.js';
import {
    buildEnumeratedPlaylistCopyText,
    buildPlaylistCopyText,
    getPlaylistItemCopyValue,
    getSelectedPlaylistItems
} from './features/fileOperations/playlistCopy.js';
import EnumerationPreviewDialog from './components/EnumerationPreviewDialog.jsx';
import DuplicateEnumerationDialog from './components/DuplicateEnumerationDialog.jsx';
import EnumerationOrderDecisionDialog from './components/EnumerationOrderDecisionDialog.jsx';
import EnumerationRecoveryDialog from './components/EnumerationRecoveryDialog.jsx';
import ConfirmationDialog from './components/ConfirmationDialog.jsx';
import {
    executeEnumerationTransaction,
    listEnumerationRecoveryTransactions,
    markEnumerationRecoveryCommitted,
    markEnumerationTransactionCommitted,
    recoverEnumerationTransaction,
    rollbackCompletedEnumerationTransaction
} from './features/fileOperations/enumerationTransaction.js';
import {
    replaceEnumerationPlaylistRows,
    resolveEnumerationPlaylistRows,
    restoreEnumerationPlaylistRows
} from './features/fileOperations/enumerationPlaylistSync.js';
import {
    buildPlaybackPath,
    findPlaybackPlaylistRow,
    formatFileOperationError,
    readFileOperationPlaybackSnapshot,
    stopPlaybackAndWaitForRelease,
    waitForSeekablePlaybackTrack
} from './features/fileOperations/fileOperationPlayback.js';
import { readWindowsVolumeIdentity } from './services/windowsFileMetadata.js';
import { copyArtworkDataUrlToClipboard } from './services/artworkClipboard.js';
import { usePlaybackController } from './hooks/usePlaybackController.js';
import { useTrackProperties } from './hooks/useTrackProperties.js';
import { useWindowsFileMetadata } from './hooks/useWindowsFileMetadata.js';
import {
    SIDEBAR_COLLAPSED_STORAGE_KEY,
    SIDEBAR_VIEW_STORAGE_KEY,
    SIDEBAR_WIDTH_STORAGE_KEY,
    DEFAULT_SIDEBAR_WIDTH,
    PROPERTIES_COLLAPSED_STORAGE_KEY,
    PROPERTIES_WIDTH_STORAGE_KEY,
    DEFAULT_PROPERTIES_WIDTH,
    MAX_PROPERTIES_WIDTH,
    MIN_PROPERTIES_WIDTH,
    MAX_SIDEBAR_WIDTH,
    MIN_SIDEBAR_WIDTH,
    readPropertiesCollapsed,
    readPropertiesWidth,
    readMenuPresentationMode,
    writeMenuPresentationMode,
    readSidebarCollapsed,
    readSidebarView,
    readSidebarWidth
} from './features/settings/providers/coreUiSettings.js';
import { settingsRegistry, settingsService, diagnosticsRegistry } from './features/settings/index.js';
import { registerCoreSettingsProviders } from './features/settings/providers/coreSettingsProviders.js';
import {
    createStructureService,
    createStructureDiagnosticsProvider,
    createVerboseFolderMapsService
} from './features/structure/index.js';
import { registerThemeSettingsProvider, themeService } from './features/theme/index.js';
import { startDspAutoActivationController } from './features/dspAutoPreset/index.js';
import { startThemeAutoPresetController } from './features/themeAutoPreset/index.js';
import { startWindowsColorAutoPresetsController } from './features/windowsColorAutoPresets/index.js';
import { startSpotlightShortcutController } from './features/shortcuts/spotlightShortcutController.js';
import { createGlobalSpotlightSearchService } from './features/spotlightGlobal/index.js';
import {
    createSpotlightNavigationService,
    LIBRARY_VIEWER_SELECTION_PLAYLIST_NAME
} from './features/spotlightGlobal/spotlightNavigationService.js';
import {
    publishPlaybackTrackChanged,
    shouldPublishPlaybackTrackChange
} from './features/playbackAutomation/playbackTrackContext.js';

registerCoreSettingsProviders(settingsRegistry);
registerThemeSettingsProvider(settingsRegistry, themeService);
registerBackgroundPresentationSettingsProvider(settingsRegistry);
void themeService.initialize();

if (!diagnosticsRegistry.has('structure.source')) {
    diagnosticsRegistry.register(
        createStructureDiagnosticsProvider(createStructureService())
    );
}

const PROPERTIES_CONTEXT_STORAGE_KEY='crayonshell.playlist.properties-context-action.v1';
function readPropertiesContextAction(){try{return window.localStorage.getItem(PROPERTIES_CONTEXT_STORAGE_KEY)==='panel'?'panel':'native';}catch{return'native';}}
function getNewgroundsId(item, extraText = '') {
    if (!item) return '';
    const path = String(item.absolutePath || item.path || '');
    const filename = (path.split(/[\\/]/).pop() || '').replace(/\.[^.]*$/, '');
    const text = [path, item.title, item.details, extraText].filter(Boolean).join('\n');
    const urlMatch = text.match(/newgrounds(?:\.com)?\/audio\/listen\/(\d+)/i);
    if (urlMatch) return urlMatch[1];
    if (!/\s\(η\)$/i.test(filename)) return '';
    return text.match(/\bID\s*[:#]\s*(\d{4,})/i)?.[1] || '';
}

function clampSidebarWidth(width, containerWidth) {
    const availableMaximum = Math.max(
        MIN_SIDEBAR_WIDTH,
        Math.min(MAX_SIDEBAR_WIDTH, containerWidth * 0.55)
    );

    return Math.round(
        Math.min(availableMaximum, Math.max(MIN_SIDEBAR_WIDTH, width))
    );
}

function clampPropertiesWidth(width, containerWidth) {
    const availableMaximum = Math.max(
        MIN_PROPERTIES_WIDTH,
        Math.min(MAX_PROPERTIES_WIDTH, containerWidth * 0.45)
    );

    return Math.round(
        Math.min(availableMaximum, Math.max(MIN_PROPERTIES_WIDTH, width))
    );
}

function AppContent() {
    const containerRef = useRef(null);
    const draggingRef = useRef(false);
    const propertiesDraggingRef = useRef(false);
    const [sidebarCollapsed, setSidebarCollapsed] = useState(readSidebarCollapsed);
    const [sidebarWidth, setSidebarWidth] = useState(readSidebarWidth);
    const [sidebarView, setSidebarView] = useState(readSidebarView);
    const playlistManagerOpen = !sidebarCollapsed && sidebarView === 'playlists';
    const [propertiesCollapsed, setPropertiesCollapsed] = useState(readPropertiesCollapsed);
    const [propertiesWidth, setPropertiesWidth] = useState(readPropertiesWidth);
    const [menuPresentationMode, setMenuPresentationMode] = useState(readMenuPresentationMode);
    // null means the host is still being identified; true/false are resolved modes.
    const [standaloneHost, setStandaloneHost] = useState(null);
    const [titlebarMenuTrigger, setTitlebarMenuTrigger] = useState(null);
    const registerTitlebarMenuTrigger = useCallback((trigger) => {
        setTitlebarMenuTrigger(() => trigger);
    }, []);
    const [spotlightOpen, setSpotlightOpen] = useState(false);
    const [backgroundImageSrc, setBackgroundImageSrc] = useState('');
    const [backgroundPresentation, setBackgroundPresentation] = useState(
        () => normalizeBackgroundPresentation(settingsService.getSettings('background.presentation'))
    );
    const spotlightNavigationGenerationRef = useRef(0);
    const refacetsNavigationRef = useRef(null);
    const [spotlightDirectoryCatalog, setSpotlightDirectoryCatalog] = useState({
        directories: [],
        status: 'idle',
        message: ''
    });
    const [contentView, setContentView] = useState('playlist');
    const [diagnosticsOpen, setDiagnosticsOpen] = useState(false);
    const [activityActionError, setActivityActionError] = useState('');
    const [activityBarManagerOpen, setActivityBarManagerOpen] = useState(false);
    const [externalToolsSettingsOpen, setExternalToolsSettingsOpen] = useState(false);
    const [settingsCenterOpen, setSettingsCenterOpen] = useState(false);
    const [settingsCenterSection, setSettingsCenterSection] = useState('settings');
    const [spectrumSettingsRequest, setSpectrumSettingsRequest] = useState(0);
    const [settingsBackupOpen, setSettingsBackupOpen] = useState(false);
    const [waveformCacheSettingsOpen, setWaveformCacheSettingsOpen] = useState(false);
    const [waveformCacheActions, setWaveformCacheActions] = useState(null);
    const [waveformCacheProgress, setWaveformCacheProgress] = useState(null);
    const [dspAutoPresetManagerOpen, setDspAutoPresetManagerOpen] = useState(false);
    const [themeAutoPresetManagerOpen, setThemeAutoPresetManagerOpen] = useState(false);
    const [backgroundAutoPresetManagerOpen, setBackgroundAutoPresetManagerOpen] = useState(false);
    const [backgroundLibraryOpen, setBackgroundLibraryOpen] = useState(false);
    const [autoPresetAssignment, setAutoPresetAssignment] = useState(null);
    const [contextPopup, setContextPopup] = useState(null);
    const [bulkTagEditorBusy, setBulkTagEditorBusy] = useState(false);
    const [cutItem, setCutItem] = useState(null);
    const [cutSelection, setCutSelection] = useState(null);
    const [bulkCutPastePreview, setBulkCutPastePreview] = useState(null);
    const [bulkCutPasteValidationBusy, setBulkCutPasteValidationBusy] = useState(false);
    const [bulkCutPasteBusy, setBulkCutPasteBusy] = useState(false);
    const [bulkCutPasteProgress, setBulkCutPasteProgress] = useState(null);
    const [bulkCutPasteError, setBulkCutPasteError] = useState('');
    const bulkCutSelectionGenerationRef = useRef(0);
    const bulkCutPasteValidationGenerationRef = useRef(0);
    const [bulkCutPasteRecoveryEntries, setBulkCutPasteRecoveryEntries] = useState([]);
    const [bulkCutPasteRecoveryOpen, setBulkCutPasteRecoveryOpen] = useState(false);
    const [bulkCutPasteRecoveryBusy, setBulkCutPasteRecoveryBusy] = useState(false);
    const [bulkCutPasteRecoveryProgress, setBulkCutPasteRecoveryProgress] = useState(null);
    const [bulkCutPasteRecoveryError, setBulkCutPasteRecoveryError] = useState('');
    const [renameFileItem, setRenameFileItem] = useState(null);
    const [renameFileBusy, setRenameFileBusy] = useState(false);
    const [renameFileError, setRenameFileError] = useState('');
    const [renameSubfolderRequest, setRenameSubfolderRequest] = useState(null);
    const [renameSubfolderMaps, setRenameSubfolderMaps] = useState(null);
    const [renameSubfolderMapErrors, setRenameSubfolderMapErrors] = useState({});
    const [renameSubfolderMapsLoading, setRenameSubfolderMapsLoading] = useState(false);
    const [renameSubfolderBusy, setRenameSubfolderBusy] = useState(false);
    const [renameSubfolderError, setRenameSubfolderError] = useState('');
    const [enumerationPreview, setEnumerationPreview] = useState(null);
    const [enumerationDuplicateReview, setEnumerationDuplicateReview] = useState(null);
    const [moveEnumerationPrompt, setMoveEnumerationPrompt] = useState(null);
    const [enumerationBusy, setEnumerationBusy] = useState(false);
    const [enumerationProgress, setEnumerationProgress] = useState(null);
    const [enumerationError, setEnumerationError] = useState('');
    const [enumerationRecoveryEntries, setEnumerationRecoveryEntries] = useState([]);
    const [enumerationRecoveryOpen, setEnumerationRecoveryOpen] = useState(false);
    const [enumerationRecoveryBusy, setEnumerationRecoveryBusy] = useState(false);
    const [enumerationRecoveryProgress, setEnumerationRecoveryProgress] = useState(null);
    const [enumerationRecoveryError, setEnumerationRecoveryError] = useState('');
    const [confirmationRequest, setConfirmationRequest] = useState(null);
    const confirmationResolverRef = useRef(null);
    const requestConfirmation = useCallback((request = {}) => new Promise((resolve) => {
        confirmationResolverRef.current?.(false);
        confirmationResolverRef.current = resolve;
        setConfirmationRequest({ ...request });
    }), []);
    const finishConfirmation = useCallback((accepted) => {
        const resolve = confirmationResolverRef.current;
        confirmationResolverRef.current = null;
        setConfirmationRequest(null);
        resolve?.(accepted === true);
    }, []);
    const enumerationRecoveryLookupRef = useRef(new Set());
    const bulkCutPasteRecoveryLookupRef = useRef(new Set());
    const enumerationOperationRef = useRef(false);
    const contextMenuRequestRef = useRef(0);
    const renameSubfolderRequestRef = useRef(0);
    const [themeSnapshot, setThemeSnapshot] = useState(() => themeService.getSnapshot());
    const [propertiesContextAction, setPropertiesContextAction] = useState(readPropertiesContextAction);
    const [windowsColorAutoPresetManagerOpen, setWindowsColorAutoPresetManagerOpen] = useState(false);
    const { config: externalToolsConfig, saveConfig: saveExternalToolsConfig } = useExternalToolsConfig();
    const spotlightDirectoryCatalogRef = useRef(spotlightDirectoryCatalog);
    const externalToolsConfigRef = useRef(externalToolsConfig);
    spotlightDirectoryCatalogRef.current = spotlightDirectoryCatalog;
    externalToolsConfigRef.current = externalToolsConfig;

    const spotlightNavigationService = useMemo(() => createSpotlightNavigationService(), []);
    const verboseFolderMapsService = useMemo(() => createVerboseFolderMapsService(), []);
    const folderRenameRecoveryService = useMemo(() => createFolderRenameRecoveryService(), []);

    const globalSpotlightSearchService = useMemo(() => createGlobalSpotlightSearchService({
        getDirectories: () => spotlightDirectoryCatalogRef.current.directories,
        getInternalBasePath: () => externalToolsConfigRef.current.internalBasePath
    }), []);

    const handleDirectoryCatalogChange = useCallback((snapshot = {}) => {
        const directories = Array.isArray(snapshot.directories) ? snapshot.directories : [];
        const status = String(snapshot.status || 'idle');
        const message = String(snapshot.message || '');
        setSpotlightDirectoryCatalog((current) => (
            current.directories === directories
                && current.status === status
                && current.message === message
                ? current
                : { directories, status, message }
        ));
    }, []);

    const handleReFacetsNavigationReady = useCallback((controller) => {
        refacetsNavigationRef.current = controller;
    }, []);

    useEffect(() => () => {
        globalSpotlightSearchService.dispose();
        spotlightNavigationService.dispose();
    }, [globalSpotlightSearchService, spotlightNavigationService]);
    const {
        config: activityBarConfig,
        addButton: addActivityBarButton,
        removeButton: removeActivityBarButton,
        updateButton: updateActivityBarButton,
        moveButton: moveActivityBarButton,
        restoreDefaults: restoreActivityBarDefaults,
        replaceConfig: replaceActivityBarConfig
    } = useActivityBarConfig();

    const toggleSidebar = useCallback(() => {
        if (!sidebarCollapsed && sidebarView === 'library') {
            setSidebarCollapsed(true);
            return;
        }
        setSidebarView('library');
        setSidebarCollapsed(false);
    }, [sidebarCollapsed, sidebarView]);

    const selectSidebarView = useCallback((view) => {
        const nextView = view === 'yearbook' || view === 'playlists' ? view : 'library';
        if (!sidebarCollapsed && sidebarView === nextView) {
            setSidebarCollapsed(true);
            return;
        }
        setSidebarView(nextView);
        setSidebarCollapsed(false);
    }, [sidebarCollapsed, sidebarView]);

    const toggleContentView = useCallback(() => {
        setContentView((value) => value === 'playlist' ? 'video' : 'playlist');
    }, []);

    const togglePlaylistManager = useCallback(() => {
        selectSidebarView('playlists');
    }, [selectSidebarView]);

    const openSpotlight = useCallback(() => setSpotlightOpen(true), []);
    const closeSpotlight = useCallback(() => {
        spotlightNavigationGenerationRef.current += 1;
        setSpotlightOpen(false);
    }, []);

    const openDiagnostics = useCallback(() => {
        setDiagnosticsOpen(true);
    }, []);

    const openActivityBarManager = useCallback(() => {
        setActivityBarManagerOpen(true);
    }, []);

    const closeActivityBarManager = useCallback(() => {
        setActivityBarManagerOpen(false);
    }, []);

    const openExternalToolsSettings = useCallback(() => {
        setExternalToolsSettingsOpen(true);
    }, []);

    const closeExternalToolsSettings = useCallback(() => {
        setExternalToolsSettingsOpen(false);
    }, []);

    const openSettingsCenter = useCallback((section = 'settings') => {
        setSettingsCenterSection(section);
        setSettingsCenterOpen(true);
    }, []);

    const closeSettingsCenter = useCallback(() => {
        setSettingsCenterOpen(false);
    }, []);

    const openAppearanceSettings = useCallback(() => {
        openSettingsCenter('appearance');
    }, [openSettingsCenter]);

    const openBackgroundLibraryFromMenu = useCallback(() => { setBackgroundLibraryOpen(true); }, []);

    const updateBackgroundPresentation = useCallback((value) => {
        const updated = settingsService.applySettings('background.presentation', value);
        setBackgroundPresentation(normalizeBackgroundPresentation(
            settingsService.getSettings('background.presentation')
        ));
        return updated;
    }, []);

    const openSettingsDiagnostics = useCallback(() => {
        openSettingsCenter('diagnostics');
    }, [openSettingsCenter]);

    const openSpectrumSettings = useCallback(() => {
        setSidebarView('library');
        setSidebarCollapsed(false);
        setSpectrumSettingsRequest((request) => request + 1);
    }, []);

    const openSettingsBackup = useCallback(() => {
        setSettingsBackupOpen(true);
    }, []);

    const closeSettingsBackup = useCallback(() => {
        setSettingsBackupOpen(false);
    }, []);

    const openWaveformCacheSettings = useCallback(() => {
        setWaveformCacheSettingsOpen(true);
    }, []);

    const closeWaveformCacheSettings = useCallback(() => {
        setWaveformCacheSettingsOpen(false);
    }, []);

    const openDspAutoPresetManager = useCallback(() => {
        setDspAutoPresetManagerOpen(true);
    }, []);

    const closeDspAutoPresetManager = useCallback(() => {
        setDspAutoPresetManagerOpen(false);
    }, []);

    const openThemeAutoPresetManager = useCallback(() => {
        setThemeAutoPresetManagerOpen(true);
    }, []);

    const closeThemeAutoPresetManager = useCallback(() => {
        setThemeAutoPresetManagerOpen(false);
    }, []);

    const openBackgroundAutoPresetManager = useCallback(() => {
        setBackgroundAutoPresetManagerOpen(true);
    }, []);

    const closeBackgroundAutoPresetManager = useCallback(() => {
        setBackgroundAutoPresetManagerOpen(false);
    }, []);

    const openWindowsColorAutoPresetManager = useCallback(() => {
        setWindowsColorAutoPresetManagerOpen(true);
    }, []);

    const closeWindowsColorAutoPresetManager = useCallback(() => {
        setWindowsColorAutoPresetManagerOpen(false);
    }, []);

    useEffect(() => settingsService.subscribe(() => {
        try {
            setBackgroundPresentation(normalizeBackgroundPresentation(
                settingsService.getSettings('background.presentation')
            ));
        } catch (error) {
            console.error('[Settings] No se pudieron actualizar las preferencias de fondo.', error);
        }
    }), []);

    useEffect(() => themeService.subscribe(setThemeSnapshot), []);

    useEffect(() => startDspAutoActivationController(), []);
    useEffect(() => {
        let active = true;
        let releaseController = null;

        // Theme Auto-Presets must resolve only after saved themes and the
        // persisted Theme Engine selection have finished initializing.
        themeService.initialize().then(() => {
            if (active) releaseController = startThemeAutoPresetController();
        }).catch((error) => {
            console.error('[Theme Auto-Presets] No se pudo inicializar Theme Engine.', error);
        });

        return () => {
            active = false;
            releaseController?.();
        };
    }, []);

    useEffect(() => {
        let active = true;
        let releaseController = null;

        // Windows colors listen to the effective Theme Engine selection,
        // including the resolution performed by Theme Auto-Presets above.
        themeService.initialize().then(() => {
            if (active) releaseController = startWindowsColorAutoPresetsController();
        }).catch((error) => {
            console.warn('[Windows Color Auto Presets] Theme Engine no está disponible.', error);
        });

        return () => {
            active = false;
            releaseController?.();
        };
    }, []);

    const handleWaveformCacheActionsChange = useCallback((actions) => {
        setWaveformCacheActions(actions);
    }, []);

    const handleWaveformCacheProgressChange = useCallback((progress) => {
        setWaveformCacheProgress(progress);
    }, []);

    const reportActivityActionError = useCallback((failure) => {
        const message = failure.error?.message || 'Error desconocido al ejecutar la acción.';
        console.error('[ActivityBar] ' + failure.actionId + ': ' + message, failure.error?.cause);
        setActivityActionError(failure.actionId + ': ' + message);
    }, []);

    useEffect(() => {
        try {
            window.localStorage.setItem(SIDEBAR_COLLAPSED_STORAGE_KEY, String(sidebarCollapsed));
        } catch {
            // Keep the selected visibility for this session when storage is unavailable.
        }
    }, [sidebarCollapsed]);

    useEffect(() => {
        try {
            window.localStorage.setItem(SIDEBAR_WIDTH_STORAGE_KEY, String(sidebarWidth));
        } catch {
            // Keep the current width for this session when storage is unavailable.
        }
    }, [sidebarWidth]);

    useEffect(() => {
        try {
            window.localStorage.setItem(SIDEBAR_VIEW_STORAGE_KEY, sidebarView);
        } catch {
            // Keep the active Sidebar view for this session when storage is unavailable.
        }
    }, [sidebarView]);

    useEffect(() => {
        try {
            window.localStorage.setItem(PROPERTIES_COLLAPSED_STORAGE_KEY, String(propertiesCollapsed));
        } catch {
            // Keep the panel visibility for this session when storage is unavailable.
        }
    }, [propertiesCollapsed]);

    useEffect(() => {
        try {
            window.localStorage.setItem(PROPERTIES_WIDTH_STORAGE_KEY, String(propertiesWidth));
        } catch {
            // Keep the panel width for this session when storage is unavailable.
        }
    }, [propertiesWidth]);

    const {
        playlists,
        activePlaylistGuid,
        items,
        focusedItem,
        selectedIndices,
        playingItemIndex,
        playbackState,
        status,
        scrollRequest,
        isDemoMode,
        refreshPlaylist,
        refreshPlaylistItem,
        playlistOrderModified,
        playlistOrderChangedPaths,
        commitPlaylistOrderChanges,
        isFolderPlaylistOrderModified,
        reorderPlaylistItems,
        revertPlaylistOrderChanges,
        discardPlaylistOrderChanges,
        changePlaylist,
        selectItem,
        selectItems,
        playItem,
        playTrackByIdentity,
        focusPlayingTrack
    } = usePlaylist({ internalBasePath: externalToolsConfig.internalBasePath });
    const activePlaylistGuidRef = useRef(activePlaylistGuid);
    activePlaylistGuidRef.current = activePlaylistGuid;
    const cutSelectionRef = useRef(cutSelection);
    cutSelectionRef.current = cutSelection;

    useEffect(() => {
        if (!activePlaylistGuid
            || (enumerationRecoveryLookupRef.current.has(activePlaylistGuid)
                && bulkCutPasteRecoveryLookupRef.current.has(activePlaylistGuid))) return undefined;
        let current = true;
        const scan = async () => {
            let sdk;
            try {
                sdk = getFooSdk();
            } catch (error) {
                if (current) {
                    setActivityActionError(
                        'No se pudieron abrir los servicios de recuperación: '
                        + formatFileOperationError(error)
                    );
                }
                return;
            }
            if (!enumerationRecoveryLookupRef.current.has(activePlaylistGuid)) {
                try {
                    const entries = await listEnumerationRecoveryTransactions(sdk);
                    if (!current) return;
                    enumerationRecoveryLookupRef.current.add(activePlaylistGuid);
                    if (entries.length > 0) {
                        setEnumerationRecoveryEntries(entries);
                        setEnumerationRecoveryOpen(true);
                        setEnumerationRecoveryError('');
                    }
                } catch (error) {
                    if (current) {
                        setActivityActionError(
                            'No se pudieron revisar los manifiestos de recuperación de enumeración: '
                            + formatFileOperationError(error)
                        );
                    }
                }
            }
            if (!bulkCutPasteRecoveryLookupRef.current.has(activePlaylistGuid)) {
                try {
                    const entries = await listBulkCutPasteRecoveryTransactions(sdk);
                    if (!current) return;
                    bulkCutPasteRecoveryLookupRef.current.add(activePlaylistGuid);
                    if (entries.length > 0) {
                        setBulkCutPasteRecoveryEntries(entries);
                        setBulkCutPasteRecoveryOpen(true);
                        setBulkCutPasteRecoveryError('');
                    }
                } catch (error) {
                    if (current) {
                        setActivityActionError(
                            'No se pudieron revisar los manifiestos de recuperación de Cut/Paste masivo: '
                            + formatFileOperationError(error)
                        );
                    }
                }
            }
        };
        void scan();
        return () => {
            current = false;
        };
    }, [activePlaylistGuid]);

    const enumerationHighlightPaths = useMemo(() => new Set([
        ...(enumerationPreview?.changes || []).map((entry) => normalizeMediaPath(entry.path)),
        ...Array.from(playlistOrderChangedPaths || [])
    ]), [enumerationPreview, playlistOrderChangedPaths]);

    const confirmFacetNavigation = useCallback(async () => {
        if (!playlistOrderModified) {
            discardPlaylistOrderChanges();
            return true;
        }
        const accepted = await requestConfirmation({
            title: 'Descartar el orden manual',
            message: 'El orden de la playlist fue cambiado manualmente y todavía no se ha aplicado a los nombres de los archivos. Al cambiar la selección de ReFacets, este orden se descartará.',
            confirmLabel: 'Descartar y continuar',
            cancelLabel: 'Mantener el orden',
            danger: true
        });
        if (!accepted) return false;
        discardPlaylistOrderChanges();
        return true;
    }, [discardPlaylistOrderChanges, playlistOrderModified, requestConfirmation]);

    // Keep one native playback controller alive and expose its snapshot/actions to the bar.
    const playbackController = usePlaybackController();
    const shareYearFolder=async(folderPath)=>{
        const exe=String(externalToolsConfig.pythonExecutable||'pythonw.exe').trim(),script=String(externalToolsConfig.smbYearScript||'').trim();
        if(!script){setActivityActionError('Compartir con SMB: configura el script SMB en Herramientas externas.');setExternalToolsSettingsOpen(true);return;}
        try{const r=await getFooSdk().shell.spawn(exe,{args:[script,folderPath],hidden:false});if(!r||r.success===false)throw Error(r?.error||'No se pudo iniciar la herramienta SMB.');setActivityActionError('');}
        catch(e){setActivityActionError('Compartir con SMB: '+(e?.message||String(e)));}
    };
    const openTrackContainingFolder=async(item)=>{
        const path=String(item?.absolutePath||item?.path||'').replace(/\|subsong:\d+$/i,'');
        if(!path||!(/^[a-z]:[\\/]/i.test(path)||/^\\\\/.test(path))){setActivityActionError('Open Containing Folder: la pista no tiene una ruta local válida.');return;}
        try{const r=await getFooSdk().shell.showInExplorer(path);if(!r||r.success===false)throw Error(r?.error||'No se pudo abrir la carpeta.');setActivityActionError('');}
        catch(e){setActivityActionError('Open Containing Folder: '+(e?.message||String(e)));}
    };
    const copyPlaylistItemValue=async(item,kind)=>{
        const filename=getPlaylistItemCopyValue(item,'filename'),title=String(item?.title||filename),artist=String(item?.artist||'');
        const value=kind==='title-artist'?[title,artist].filter(Boolean).join(' - '):getPlaylistItemCopyValue(item,kind);
        try{const r=await getFooSdk().clipboard.write(value);if(!r||r.success===false)throw Error(r?.error||'No se pudo escribir en el portapapeles.');setActivityActionError('');}
        catch(e){setActivityActionError('Copy: '+(e?.message||String(e)));}
    };
    const copyAllPlaylistItems=async(kind)=>{
        const value=buildPlaylistCopyText(items,kind);
        if(!value){setActivityActionError('Copy: la playlist no contiene rutas válidas para copiar.');return;}
        try{const r=await getFooSdk().clipboard.write(value);if(!r||r.success===false)throw Error(r?.error||'No se pudo escribir en el portapapeles.');setActivityActionError('');}
        catch(e){setActivityActionError('Copy: '+(e?.message||String(e)));}
    };
    const copySelectedPlaylistItems=async(selection,kind)=>{
        try{
            const value=kind==='enumerated'
                ?buildEnumeratedPlaylistCopyText(selection)
                :buildPlaylistCopyText(selection,kind);
            if(!value){setActivityActionError('Copy Selection: la selección no contiene rutas válidas.');return;}
            const result=await getFooSdk().clipboard.write(value);
            if(!result||result.success===false)throw Error(result?.error||'No se pudo escribir en el portapapeles.');
            setActivityActionError('');
        }catch(error){
            setActivityActionError('Copy Selection: '+(error?.message||String(error)));
        }
    };
    const copyArtworkDataUrl=async(dataUrl,label='Artwork')=>{
        await copyArtworkDataUrlToClipboard(dataUrl);
        setActivityActionError('');
    };
    const copyPlaylistArtwork=async(item,type)=>{
        const path=String(item?.absolutePath||item?.path||'');if(!path)return;
        try{
            const art=await getFooSdk().artwork.getForTrack(path,type);
            if(!art||art.success===false||!art.available||!art.dataUrl)throw Error(art?.error||'La pista no tiene ese tipo de artwork disponible.');
            await copyArtworkDataUrl(art.dataUrl,'Artwork '+type);
        }catch(e){setActivityActionError('Copy Artwork: '+(e?.message||String(e)));}
    };
    const resolveNewgroundsId = async (item) => {
        const directId = getNewgroundsId(item);
        if (directId) return directId;
        const path = String(item?.absolutePath || item?.path || '');
        const filename = (path.split(/[\\/]/).pop() || '').replace(/\.[^.]*$/, '');
        if (!path || !/\s\(η\)$/i.test(filename)) return '';
        try {
            const result = await getFooSdk().metadata.read(path);
            if (!result || result.success === false) return '';
            const tags = result.tags && typeof result.tags === 'object' ? result.tags : {};
            const comments = Object.entries(tags)
                .filter(([name]) => name.toUpperCase() === 'COMMENT')
                .flatMap(([, value]) => Array.isArray(value) ? value : [value])
                .filter((value) => typeof value === 'string');
            return getNewgroundsId(item, comments.join('\n'));
        } catch {
            return '';
        }
    };

    const copyNewgroundsId = async (item, resolvedId = '') => {
        const id = resolvedId || getNewgroundsId(item);
        if (!id) return;
        try {
            const result = await getFooSdk().clipboard.write(id);
            if (!result || result.success === false) throw new Error(result?.error || 'No se pudo copiar el ID.');
            setActivityActionError('');
        } catch (error) {
            setActivityActionError('Newgrounds: ' + (error?.message || String(error)));
        }
    };
    const openNewgroundsPage = async (item, resolvedId = '') => {
        const id = resolvedId || getNewgroundsId(item);
        if (!id) return;
        try {
            const result = await getFooSdk().shell.openExternal('https://www.newgrounds.com/audio/listen/' + id);
            if (!result || result.success === false) throw new Error(result?.error || 'No se pudo abrir Newgrounds.');
        } catch (error) {
            setActivityActionError('Newgrounds: ' + (error?.message || String(error)));
        }
    };
    const searchPlaylistItem=async(item,t)=>{
        const p=String(item?.absolutePath||item?.path||''),filename=(p.split(/[\\/]/).pop()||p).replace(/\.[^.]*$/,''),title=String(item?.title||filename),artist=String(item?.artist||'');
        const base=t.startsWith('filename')?filename:[title,artist].filter(Boolean).join(' '),suffix=t.endsWith('lyrics')?' lyrics':t.endsWith('release')?' release date':'';
        try{const r=await getFooSdk().shell.openExternal('https://www.google.com/search?q='+encodeURIComponent(base+suffix));if(!r||r.success===false)throw Error(r?.error||'No se pudo abrir Google Search.');}
        catch(e){setActivityActionError('Google Search: '+(e?.message||String(e)));}
    };
    const openNativeProperties=async(item)=>{
        try{await selectItem(item.index);const sdk=getFooSdk(),menu=await sdk.menu.getContextMenu({mode:'selection'});
            if(!menu||menu.success===false)throw Error(menu?.error||'No se pudo consultar el menú nativo.');
            const commands=[],walk=(nodes)=>{for(const n of Array.isArray(nodes)?nodes:[]){if(n?.type==='command')commands.push(n);if(Array.isArray(n?.children))walk(n.children);}};
            walk(menu.items);const found=commands.filter(n=>/^(properties|propiedades)$/i.test(String(n.displayLabel||n.label||'').trim()));
            if(found.length!==1||!Number.isInteger(found[0].commandId))throw Error('El menú nativo no expuso un comando Properties inequívoco.');
            if(!menu.targetKey||!found[0].path)throw Error('El menú nativo no entregó la identidad necesaria para ejecutar Properties de forma segura.');
            const r=await sdk.menu.runContextCommandById(found[0].commandId,{mode:'selection',expectPath:found[0].path,expectTarget:menu.targetKey});
            if(!r||r.success===false)throw Error(r?.error||'No se pudo abrir Properties.');setActivityActionError('');
        }catch(e){setActivityActionError('Properties: '+(e?.message||String(e)));}
    };
    const openRecycleBin=async()=>{const p=String(externalToolsConfig.recycleBinPath||'').trim();if(!p){setActivityActionError('Configura la ruta de Open Recycle Bin en Herramientas externas.');setExternalToolsSettingsOpen(true);return;}
        try{const r=await getFooSdk().shell.showInExplorer(p);if(!r||r.success===false)throw Error(r?.error||'No se pudo abrir la Papelera configurada.');setActivityActionError('');}catch(e){setActivityActionError('Open Recycle Bin: '+(e?.message||String(e)));}};
    const updatePropertiesContextAction=(v)=>{const n=v==='panel'?'panel':'native';setPropertiesContextAction(n);try{window.localStorage.setItem(PROPERTIES_CONTEXT_STORAGE_KEY,n);}catch{/* session-only */}};

    const createContextCommand=(actionId,label,enabled=true,reason='')=>({
        type:'command',
        source:'crayonshell',
        actionId,
        label,
        enabled,
        ...(reason ? {unaddressableReason:reason} : {})
    });
    const createContextSubmenu=(label,children,enabled=true)=>({
        type:'submenu',
        label,
        enabled,
        children
    });
    const isSameTrackIdentity=(left,right)=>{
        if(!left||!right)return false;
        if(left.handle&&right.handle&&String(left.handle)===String(right.handle))return true;
        const leftPath=normalizeMediaPath(left.absolutePath||left.path||'');
        const rightPath=normalizeMediaPath(right.absolutePath||right.path||'');
        return Boolean(leftPath&&rightPath&&leftPath===rightPath);
    };
    const buildPlaylistContextItems=(item,newgroundsId='',artworkAvailability=null,selectedRows=[])=>{
        const sourcePath=stripSubsongSuffix(item?.absolutePath||item?.path||'');
        const localFile= /^[a-z]:[\\/]/i.test(sourcePath)||/^\\\\/.test(sourcePath);
        const bulkPasteTargetPath=toNativeWindowsPath(item?.absolutePath||item?.path||'');
        const canPasteBulkToTarget=isLocalWindowsPath(bulkPasteTargetPath);
        const isCutSource=isSameTrackIdentity(cutItem,item);
        const selectedIdentityKeys=selectedRows
            .map((row)=>[
                Number(row.index),
                String(row.handle||''),
                normalizeMediaPath(row.absolutePath||row.path||''),
                normalizePlaylistSubsong(row.subsong)
            ].join('|'))
            .sort();
        const cutIdentityKeys=(Array.isArray(cutSelection?.selectedRows)?cutSelection.selectedRows:[])
            .map((row)=>[
                Number(row.index),
                String(row.handle||''),
                normalizeMediaPath(row.absolutePath||row.path||''),
                normalizePlaylistSubsong(row.subsong)
            ].join('|'))
            .sort();
        const isCurrentBulkCutSelection=selectedIdentityKeys.length>1
            && selectedIdentityKeys.length===cutIdentityKeys.length
            && selectedIdentityKeys.every((key,index)=>key===cutIdentityKeys[index]);
        const canCutSelectedRows=selectedRows.length>1&&selectedRows.every((row)=>{
            const path=stripSubsongSuffix(row.absolutePath||row.path||'');
            return /^[a-z]:[\\/]/i.test(path)||/^\\\\/.test(path);
        });
        const enumerationAnalysis=analyzeFolderEnumeration(item,items,{
            orderModified:isFolderPlaylistOrderModified(item)
        });
        const enumerationStatusLabels={
            unnumbered:'Sin enumeración',
            numbered:'Numeración uniforme',
            'numbered-with-gaps':'Numeración uniforme con saltos',
            'numbered-with-trailing-unnumbered':'Numeración uniforme con pistas finales sin numerar',
            'numbered-with-gaps-and-unnumbered':'Numeración uniforme con saltos y pistas finales sin numerar',
            'numbered-with-gaps-and-duplicates':'Numeración con saltos y números duplicados',
            'numbered-with-gaps-and-duplicates-and-unnumbered':'Numeración con saltos, duplicados y pistas finales sin numerar',
            'mixed-width':'Anchos de numeración mezclados',
            'duplicate-numbers':'Números duplicados',
            'mixed-or-malformed':'Numeración mixta o malformada',
            'contains-unsupported':'Contiene CUE/subsong no compatible',
            'unsupported-target':'La pista no es una ruta local',
            empty:'No hay archivos candidatos'
        };
        const enumerationAction=(key,actionId,label)=>{
            const availability=enumerationAnalysis.actions[key];
            const title=availability.enabled
                ? 'Abrir una vista previa de los cambios. Esta acción todavía no renombra archivos.'
                : availability.reason;
            return createContextCommand(actionId,label,availability.enabled,title);
        };
        const enumerationDetails='Carpeta: '+(enumerationAnalysis.folderPath||'no disponible')
            +' · Archivos: '+enumerationAnalysis.files.length
            +(enumerationAnalysis.skipped.length?' · Excluidos: '+enumerationAnalysis.skipped.length:'');
        const artworkCommand=(type,actionId,label)=>{
            const known=Boolean(artworkAvailability&&typeof artworkAvailability[type]==='boolean');
            const enabled=known&&artworkAvailability[type]===true;
            return createContextCommand(
                actionId,
                label,
                enabled,
                known?'No hay artwork de este tipo para la pista seleccionada.':'Consultando disponibilidad del artwork…'
            );
        };
        return [
            createContextCommand('playlist.play','Play'),
            createContextCommand('playlist.open-containing-folder','Open Containing Folder'),
            {type:'separator'},
            ...(selectedRows.length>1 ? [
                createContextSubmenu('Copy Selection ('+selectedRows.length+')',[
                    createContextCommand('playlist.copy-selection-paths','Copy Paths'),
                    createContextCommand('playlist.copy-selection-filenames','Copy Filenames'),
                    createContextCommand('playlist.copy-selection-filenames-enumerated','Copy Filenames with Enumeration')
                ]),
                createContextCommand(
                    'playlist.cut-selection',
                    (isCurrentBulkCutSelection?'Replace Cut Selection (':'Cut Selection (')+selectedRows.length+')',
                    canCutSelectedRows,
                    canCutSelectedRows?'':'Every selected item must be a local Windows file.'
                )
            ] : []),
            createContextSubmenu('Copy',[
                createContextCommand('playlist.copy-filename','Filename'),
                createContextCommand('playlist.copy-title-artist','Title + Artist'),
                createContextCommand('playlist.copy-path','Path'),
                {type:'separator'},
                createContextCommand('playlist.copy-all-filenames','All Filenames (Playlist)'),
                createContextCommand('playlist.copy-all-paths','All Paths (Playlist)')
            ]),
            createContextSubmenu('Copy Artwork',[
                artworkCommand('front','playlist.copy-artwork-front','Front Cover (Main)'),
                artworkCommand('back','playlist.copy-artwork-back','Back Cover'),
                artworkCommand('disc','playlist.copy-artwork-disc','Disc'),
                artworkCommand('icon','playlist.copy-artwork-icon','Icon'),
                artworkCommand('artist','playlist.copy-artwork-artist','Artist')
            ],Boolean(artworkAvailability&&Object.values(artworkAvailability).some(Boolean))),
            {type:'separator'},
            ...(selectedRows.length<=1 ? [
                createContextCommand('playlist.cut',isCutSource?'Cancel Cut':'Cut',localFile,
                    localFile?'':'Cut requires a local Windows file.')
            ] : []),
            ...(cutSelection ? [
                createContextCommand(
                    'playlist.paste-selection',
                    'Paste Selection',
                    cutSelection.status==='ready'
                        && !bulkCutPasteValidationBusy
                        && canPasteBulkToTarget
                        && isMediaLibrarySelectionPlaylist(activePlaylistGuid),
                    cutSelection.status==='checking-volumes'
                        ? 'Verifying the source volume of every physical file…'
                        : cutSelection.status==='blocked'
                            ? 'At least one source volume could not be verified. Cancel Cut Selection and retry after resolving the error.'
                            : bulkCutPasteValidationBusy
                                ? 'Paste Selection prevalidation is already running.'
                                : !isMediaLibrarySelectionPlaylist(activePlaylistGuid)
                                    ? 'Paste only works on a folder represented by Library Viewer Selection (Media Library).'
                                    : !canPasteBulkToTarget
                                        ? 'Select a local Windows file inside the destination folder.'
                                        : 'Validate every source, volume, destination and collision before reviewing the batch.'
                ),
                createContextCommand('playlist.cancel-cut-selection','Cancel Cut Selection')
            ] : [
                createContextCommand(
                    'playlist.paste',
                    'Paste',
                    Boolean(cutItem?.volumeIdentity && localFile && !isCutSource
                        && isMediaLibrarySelectionPlaylist(activePlaylistGuid)),
                    !cutItem
                        ? 'Cut a track first.'
                        : !isMediaLibrarySelectionPlaylist(activePlaylistGuid)
                            ? 'Paste only works on a folder represented by Library Viewer Selection (Media Library).'
                            : !cutItem.volumeIdentity
                                ? 'Windows could not verify the source volume. Paste remains disabled for safety.'
                                : !localFile
                                    ? 'Paste requires a target folder on a local Windows volume.'
                                    : isCutSource
                                        ? 'Choose a different destination folder.'
                                        : ''
                ),
                ...(cutItem ? [createContextCommand('playlist.cancel-cut','Cancel Cut')] : [])
            ]),
            {type:'separator'},
            createContextCommand('playlist.set-theme','Set Theme'),
            createContextCommand('playlist.set-background','Set Background'),
            createContextCommand('playlist.rename-file','Rename File',localFile,
                localFile?'':'Rename File requires a local Windows file.'),
            createContextSubmenu('Enumeración',[
                createContextCommand(
                    'playlist.enumeration.revert',
                    'Revertir Cambios',
                    playlistOrderModified,
                    playlistOrderModified
                        ? 'Restaura la playlist al orden exacto que tenía antes del primer movimiento manual.'
                        : 'No hay cambios de orden manual pendientes.'
                ),
                {type:'separator'},
                createContextCommand(
                    'playlist.enumeration.status',
                    'Estado: '+(enumerationStatusLabels[enumerationAnalysis.status]||enumerationAnalysis.status),
                    false,
                    enumerationDetails
                ),
                ...(enumerationAnalysis.hasDuplicates ? [
                    {type:'separator'},
                    createContextCommand(
                        'playlist.enumeration.find-duplicates',
                        'Buscar Enumerados Duplicados',
                        true,
                        'Muestra los archivos que comparten el mismo número para que puedas corregirlos manualmente.'
                    )
                ] : []),
                {type:'separator'},
                enumerationAction('create','playlist.enumeration.create','Crear enumeración'),
                enumerationAction('apply','playlist.enumeration.apply','Aplicar enumeración'),
                enumerationAction('regenerate','playlist.enumeration.regenerate','Regenerar enumeración'),
                enumerationAction('remove','playlist.enumeration.remove','Quitar enumeración')
            ],localFile),
            ...(newgroundsId ? [createContextSubmenu('Newgrounds',[
                createContextCommand('playlist.newgrounds-copy-id','Copy ID'),
                createContextCommand('playlist.newgrounds-open','Open Original Webpage')
            ])] : []),
            createContextSubmenu('Google Search',[
                createContextCommand('playlist.google-filename','By Filename'),
                createContextCommand('playlist.google-filename-lyrics','By Filename + Lyrics'),
                createContextCommand('playlist.google-filename-release','By Filename + Release Date'),
                createContextCommand('playlist.google-title-artist','By Title + Artist'),
                createContextCommand('playlist.google-title-artist-lyrics','By Title + Artist + Lyrics'),
                createContextCommand('playlist.google-title-artist-release','By Title + Artist + Release Date')
            ]),
            {type:'separator'},
            createContextCommand('playlist.properties','Properties')
        ];
    };

    const resolvePlaylistArtworkAvailability=async(item)=>{
        const path=String(item?.absolutePath||item?.path||'');
        const types=['front','back','disc','icon','artist'];
        const entries=await Promise.all(types.map(async(type)=>{
            try{
                const artwork=await getFooSdk().artwork.getForTrack(path,type);
                return [type,Boolean(artwork&&artwork.success!==false&&artwork.available&&artwork.dataUrl)];
            }catch{
                return [type,false];
            }
        }));
        return Object.fromEntries(entries);
    };

    // Display immediately. Metadata and artwork availability are resolved in the background.
    const openPlaylistContextMenu=(index,point,contextSelectionIndices=selectedIndices)=>{
        const requestId=++contextMenuRequestRef.current;
        const item=items.find(entry=>entry.index===index);
        if(!item)return;
        const resolvedSelection=getSelectedPlaylistItems(items,contextSelectionIndices);
        const selectedRows=(resolvedSelection.length?resolvedSelection:[item]).map((entry)=>({...entry}));
        setContextPopup({
            requestId,
            kind:'playlist',
            item,
            selectedItems:selectedRows,
            artworkAvailability:null,
            nodes:buildPlaylistContextItems(item,'',null,selectedRows),
            position:{left:Number(point?.x)||0,top:Number(point?.y)||0}
        });
        void resolveNewgroundsId(item).then((newgroundsId)=>{
            if(contextMenuRequestRef.current!==requestId)return;
            setContextPopup(current=>{
                if(current?.requestId!==requestId)return current;
                const next={...current,newgroundsId:newgroundsId||''};
                return {...next,nodes:buildPlaylistContextItems(item,next.newgroundsId,next.artworkAvailability,selectedRows)};
            });
        });
        void resolvePlaylistArtworkAvailability(item).then((artworkAvailability)=>{
            if(contextMenuRequestRef.current!==requestId)return;
            setContextPopup(current=>{
                if(current?.requestId!==requestId)return current;
                const next={...current,artworkAvailability};
                return {...next,nodes:buildPlaylistContextItems(item,next.newgroundsId||'',artworkAvailability,selectedRows)};
            });
        });
    };

    const closeContextPopup=()=>{
        contextMenuRequestRef.current+=1;
        setContextPopup(null);
    };

    const openEnumerationPreviewForItem = (item, action) => {
        const analysis = analyzeFolderEnumeration(item, items, {
            orderModified: isFolderPlaylistOrderModified(item)
        });
        setEnumerationPreview({
            ...buildEnumerationPreview(analysis, action),
            contextItem: {
                index: Number(item.index),
                handle: String(item.handle || ''),
                path: String(item.path || ''),
                absolutePath: String(item.absolutePath || ''),
                subsong: Number.isInteger(Number(item.subsong)) ? Number(item.subsong) : 0
            },
            playlistGuid: activePlaylistGuid
        });
        setEnumerationProgress(null);
        setEnumerationError('');
    };

    const openEnumerationDuplicateReviewForItem = (item) => {
        const analysis = analyzeFolderEnumeration(item, items, {
            orderModified: isFolderPlaylistOrderModified(item)
        });
        if (!analysis.hasDuplicates) {
            setActivityActionError('Ya no hay enumeraciones duplicadas en la carpeta seleccionada. Actualiza el menú contextual.');
            return;
        }
        setEnumerationDuplicateReview({
            folderPath: analysis.folderPath,
            groups: analysis.duplicateGroups,
            playlistGuid: activePlaylistGuid
        });
        setActivityActionError('');
    };

    const resolvePendingMoveTarget = (pending) => {
        if (!pending || pending.playlistGuid !== activePlaylistGuid) return null;
        return items.find((row) => (
            Number(row.index) === pending.targetIndex
            && normalizeMediaPath(row.absolutePath || row.path) === pending.targetPath
            && (!pending.targetHandle || String(row.handle || '') === pending.targetHandle)
        )) || null;
    };

    const runMoveEnumerationDecision = (decision) => {
        const pending = moveEnumerationPrompt;
        setMoveEnumerationPrompt(null);
        if (!pending) return;
        if (!cutItem || normalizeMediaPath(cutItem.path) !== pending.sourcePath
            || cutItem.playlistGuid !== pending.sourcePlaylistGuid) {
            setActivityActionError('La pista marcada para mover cambió. Vuelve a marcarla con Cut.');
            return;
        }
        const targetItem = resolvePendingMoveTarget(pending);
        if (!targetItem) {
            setActivityActionError('La carpeta de destino cambió. Vuelve a seleccionar el destino con Paste.');
            return;
        }
        void pasteCutFileIntoFolder(targetItem, decision);
    };

    const handleMoveEnumerationKeep = () => runMoveEnumerationDecision('keep');
    const handleMoveEnumerationRemove = () => runMoveEnumerationDecision('remove');
    const handleMoveEnumerationCancel = () => setMoveEnumerationPrompt(null);

    const getPlaylistIndex=(guid)=>{
        const playlist=playlists.find(entry=>entry.guid===guid);
        const index=Number(playlist?.index);
        return Number.isInteger(index)&&index>=0?index:-1;
    };
    const isMediaLibrarySelectionPlaylist=(guid)=>(
        playlists.find(entry=>entry.guid===guid)?.name===LIBRARY_VIEWER_SELECTION_PLAYLIST_NAME
    );
    const getParentDirectory=(path)=>{
        const value=stripSubsongSuffix(path);
        const index=Math.max(value.lastIndexOf('\\'),value.lastIndexOf('/'));
        return index<0?'':value.slice(0,index+1);
    };
    const cancelBulkCutSelection=()=>{
        bulkCutSelectionGenerationRef.current+=1;
        bulkCutPasteValidationGenerationRef.current+=1;
        setBulkCutPastePreview(null);
        setBulkCutPasteValidationBusy(false);
        setCutSelection(null);
    };

    const handleCutSelection=async(selectedRows)=>{
        const requestId=++bulkCutSelectionGenerationRef.current;
        bulkCutPasteValidationGenerationRef.current+=1;
        setBulkCutPastePreview(null);
        setBulkCutPasteValidationBusy(false);
        const playlistIndex=getPlaylistIndex(activePlaylistGuid);
        try{
            const snapshot=buildBulkCutSelectionSnapshot({
                selectedRows,
                playlistItems:items,
                playlistGuid:activePlaylistGuid,
                playlistIndex,
                playlistName:playlists.find(entry=>entry.guid===activePlaylistGuid)?.name||''
            });
            const sourceFocusedIndex=Number.isInteger(Number(focusedItem))?Number(focusedItem):-1;
            setCutItem(null);
            setCutSelection({
                ...snapshot,
                sourceFocusedIndex,
                requestId,
                status:'checking-volumes',
                files:snapshot.files.map(file=>({...file}))
            });
            setActivityActionError('');

            const sdk=getFooSdk();
            const checkedFiles=[];
            for(let offset=0;offset<snapshot.files.length;offset+=12){
                if(bulkCutSelectionGenerationRef.current!==requestId)return;
                const batch=snapshot.files.slice(offset,offset+12);
                const results=await Promise.all(batch.map(async(file)=>{
                    const [identity,info,rowResponse]=await Promise.all([
                        readWindowsVolumeIdentity(playlistIndex,file.representativeIndex)
                            .catch(error=>({error:error?.message||String(error)})),
                        sdk.file.getInfo(file.path)
                            .catch(error=>({success:false,error:error?.message||String(error)})),
                        sdk.playlist.getTracksAt(activePlaylistGuid,[file.representativeIndex])
                            .catch(error=>({success:false,error:error?.message||String(error)}))
                    ]);
                    const volumeIdentity=String(identity?.volumeIdentity||'').trim().toLowerCase();
                    const hasFingerprint=info?.success!==false&&info?.exists===true&&info?.isFile===true
                        &&Number.isFinite(Number(info.size))&&Number(info.size)>=0
                        &&Number.isFinite(Number(info.modified))&&Number(info.modified)>=0;
                    const expectedRepresentative=file.playlistRows[0];
                    const currentRepresentative=(Array.isArray(rowResponse?.tracks)?rowResponse.tracks:[])
                        .find(row=>Number(row.index)===Number(file.representativeIndex));
                    const representativeMatches=Boolean(currentRepresentative&&expectedRepresentative
                        &&normalizeMediaPath(getPlaylistPhysicalPath(currentRepresentative))===file.normalizedPath
                        &&normalizePlaylistSubsong(currentRepresentative.subsong)===normalizePlaylistSubsong(expectedRepresentative.subsong)
                        &&(!expectedRepresentative.handle||!currentRepresentative.handle
                            ||String(expectedRepresentative.handle)===String(currentRepresentative.handle)));
                    const volumeError=volumeIdentity?'':(identity?.error||'No se pudo verificar el GUID de volumen.');
                    const fingerprintError=hasFingerprint?'':(info?.error||'No se pudo capturar el tamaño y la fecha de modificación del archivo.');
                    const rowError=representativeMatches?''
                        :(rowResponse?.error||'La playlist cambió durante Cut; no se pudo vincular el GUID de volumen con el archivo físico marcado.');
                    return {
                        ...file,
                        volumeIdentity,
                        volumeError:[volumeError,fingerprintError,rowError].filter(Boolean).join(' '),
                        sourceFingerprint:hasFingerprint
                            ?{size:Number(info.size),modified:Number(info.modified)}
                            :null
                    };
                }));
                checkedFiles.push(...results);
            }
            if(bulkCutSelectionGenerationRef.current!==requestId)return;

            const failures=checkedFiles.filter(file=>!file.volumeIdentity||!file.sourceFingerprint||Boolean(file.volumeError));
            setCutSelection({
                ...snapshot,
                sourceFocusedIndex,
                requestId,
                status:failures.length?'blocked':'ready',
                files:checkedFiles
            });
            if(failures.length){
                setActivityActionError(
                    'Cut Selection quedó marcado, pero no se pudo verificar el volumen o la huella del archivo de '
                    +failures.length+' elemento(s). Paste permanecerá deshabilitado. '
                    +failures.map(file=>file.fileName+': '+file.volumeError).join(' · ')
                );
            }else{
                setActivityActionError('');
            }
        }catch(error){
            if(bulkCutSelectionGenerationRef.current===requestId){
                setCutSelection(null);
                setActivityActionError('Cut Selection: '+(error?.message||String(error)));
            }
        }
    };

    const handlePasteBulkSelection=async(targetItem)=>{
        const selection=cutSelection;
        const targetPlaylistGuid=activePlaylistGuid;
        const requestId=++bulkCutPasteValidationGenerationRef.current;
        const isCurrentRequest=()=>(
            bulkCutPasteValidationGenerationRef.current===requestId
            &&activePlaylistGuidRef.current===targetPlaylistGuid
            &&cutSelectionRef.current===selection
        );
        if(!selection||selection.status!=='ready'){
            setActivityActionError('Paste Selection requiere una selección Cut con todos los volúmenes verificados.');
            return;
        }
        if(!isMediaLibrarySelectionPlaylist(targetPlaylistGuid)){
            setActivityActionError('Paste Selection solo está disponible sobre una carpeta de Library Viewer Selection.');
            return;
        }

        const sdk=getFooSdk();
        const sourcePlaylistIndex=getPlaylistIndex(selection.playlistGuid);
        const sourceIsLibraryViewer=selection.playlistName===LIBRARY_VIEWER_SELECTION_PLAYLIST_NAME;
        const targetPlaylistIndex=getPlaylistIndex(targetPlaylistGuid);
        const targetPath=toNativeWindowsPath(targetItem?.absolutePath||targetItem?.path||'');
        const targetDirectory=getParentDirectory(targetPath);
        if(sourcePlaylistIndex<0||targetPlaylistIndex<0||!targetPath||!targetDirectory
            ||!isLocalWindowsPath(targetPath)){
            setActivityActionError('Paste Selection no pudo resolver la playlist, el archivo destino o su carpeta.');
            return;
        }

        setBulkCutPasteValidationBusy(true);
        setBulkCutPastePreview(null);
        setActivityActionError('');
        try{
            const targetRowsResponse=await sdk.playlist.getTracksAt(targetPlaylistGuid,[Number(targetItem.index)]);
            if(!targetRowsResponse||targetRowsResponse.success===false){
                throw new Error(targetRowsResponse?.error||'No se pudo volver a leer la fila de destino.');
            }
            const targetRow=(Array.isArray(targetRowsResponse.tracks)?targetRowsResponse.tracks:[])
                .find(row=>Number(row.index)===Number(targetItem.index));
            if(!targetRow
                ||normalizeMediaPath(getPlaylistPhysicalPath(targetRow))!==normalizeMediaPath(targetPath)
                ||(targetItem.handle&&targetRow.handle&&String(targetItem.handle)!==String(targetRow.handle))){
                throw new Error('La fila de destino cambió desde que abriste el menú. Vuelve a seleccionar la carpeta.');
            }

            const [targetInfo,targetDirectoryInfo,targetVolume]=await Promise.all([
                sdk.file.getInfo(targetPath),
                sdk.file.getInfo(targetDirectory),
                readWindowsVolumeIdentity(targetPlaylistIndex,Number(targetItem.index))
            ]);
            if(!targetInfo||targetInfo.success===false||targetInfo.exists!==true||targetInfo.isFile!==true){
                throw new Error(targetInfo?.error||'El elemento seleccionado como destino ya no es un archivo local existente.');
            }
            if(!targetDirectoryInfo||targetDirectoryInfo.success===false
                ||targetDirectoryInfo.exists!==true||targetDirectoryInfo.isDirectory!==true){
                throw new Error(targetDirectoryInfo?.error||'La carpeta de destino ya no existe o no es un directorio.');
            }
            const targetVolumeIdentity=String(targetVolume?.volumeIdentity||'').trim().toLowerCase();
            if(!targetVolumeIdentity){
                throw new Error('Windows no devolvió un GUID de volumen válido para la carpeta de destino.');
            }
            if(!isCurrentRequest())return;

            const expectedRows=selection.files.flatMap(file=>file.playlistRows);
            const rowIndices=Array.from(new Set(expectedRows.map(row=>Number(row.index))))
                .filter(index=>Number.isSafeInteger(index)&&index>=0)
                .sort((left,right)=>left-right);
            if(rowIndices.length!==expectedRows.length){
                throw new Error('La selección Cut contiene índices de playlist duplicados o inválidos.');
            }
            const actualRowsByIndex=new Map();
            if(!sourceIsLibraryViewer){
                for(let offset=0;offset<rowIndices.length;offset+=200){
                    if(!isCurrentRequest())return;
                    const response=await sdk.playlist.getTracksAt(
                        selection.playlistGuid,
                        rowIndices.slice(offset,offset+200)
                    );
                    if(!response||response.success===false){
                        throw new Error(response?.error||'No se pudieron verificar las filas originales de la selección Cut.');
                    }
                    for(const row of Array.isArray(response.tracks)?response.tracks:[]){
                        actualRowsByIndex.set(Number(row.index),row);
                    }
                }
            }
            if(!isCurrentRequest())return;

            const sourceStates={};
            for(let offset=0;offset<selection.files.length;offset+=12){
                if(!isCurrentRequest())return;
                const batch=selection.files.slice(offset,offset+12);
                const verified=await Promise.all(batch.map(async(file)=>{
                    const errors=[];
                    const expectedPhysicalPath=normalizeMediaPath(file.path);
                    if(!sourceIsLibraryViewer){
                        for(const expected of file.playlistRows){
                            const actual=actualRowsByIndex.get(Number(expected.index));
                            const actualPath=actual?normalizeMediaPath(getPlaylistPhysicalPath(actual)):'';
                            if(!actual||actualPath!==expectedPhysicalPath
                                ||normalizePlaylistSubsong(actual.subsong)!==normalizePlaylistSubsong(expected.subsong)
                                ||(expected.handle&&actual.handle&&String(expected.handle)!==String(actual.handle))){
                                errors.push('La playlist de origen cambió desde Cut; vuelve a marcar este archivo.');
                                break;
                            }
                        }
                    }
                    const [info,volume]=await Promise.all([
                        sdk.file.getInfo(file.path).catch(error=>({success:false,error:error?.message||String(error)})),
                        sourceIsLibraryViewer
                            ?Promise.resolve({volumeIdentity:file.volumeIdentity})
                            :readWindowsVolumeIdentity(sourcePlaylistIndex,file.representativeIndex)
                                .catch(error=>({error:error?.message||String(error)}))
                    ]);
                    if(!info||info.success===false||info.exists!==true||info.isFile!==true){
                        errors.push(info?.error||'El archivo de origen ya no existe o no es un archivo regular.');
                    }
                    const currentVolume=String(volume?.volumeIdentity||'').trim().toLowerCase();
                    if(!currentVolume){
                        errors.push(volume?.error||'No se pudo volver a verificar el volumen del archivo de origen.');
                    }else if(file.volumeIdentity
                        &&currentVolume!==String(file.volumeIdentity).trim().toLowerCase()){
                        errors.push('El volumen del archivo cambió desde Cut. Vuelve a marcarlo.');
                    }
                    const fingerprint=file.sourceFingerprint;
                    if(!fingerprint
                        ||Number(info?.size)!==fingerprint.size
                        ||Number(info?.modified)!==fingerprint.modified){
                        errors.push('El archivo cambió desde Cut; su tamaño o fecha de modificación ya no coincide.');
                    }
                    return [file.normalizedPath,{
                        exists:Boolean(info?.exists),
                        isFile:info?.isFile===true,
                        volumeIdentity:currentVolume,
                        error:errors.join(' ')
                    }];
                }));
                verified.forEach(([key,state])=>{sourceStates[key]=state;});
            }
            if(!isCurrentRequest())return;

            const cueInspection=await inspectBulkCutPasteCueDependencies(
                sdk,
                selection.files,
                {searchRoot:externalToolsConfig.internalBasePath}
            );
            if(!isCurrentRequest())return;
            cueInspection.errors.forEach((message,key)=>{
                const previous=sourceStates[key]||{};
                sourceStates[key]={
                    ...previous,
                    error:[previous.error,message].filter(Boolean).join(' ')
                };
            });

            const candidates=getBulkCutPasteDestinationCandidates(selection.files,targetDirectory);
            const destinationStates={};
            for(let offset=0;offset<candidates.length;offset+=16){
                if(!isCurrentRequest())return;
                const batch=candidates.slice(offset,offset+16);
                const verified=await Promise.all(batch.map(async(path)=>{
                    try{
                        const info=await sdk.file.getInfo(path);
                        return [normalizeMediaPath(path),info&&info.success!==false
                            &&typeof info.exists==='boolean'
                            ?{exists:info.exists}
                            :{error:info?.error||'El host no devolvió un estado de existencia válido para el destino.'}];
                    }catch(error){
                        return [normalizeMediaPath(path),{error:error?.message||String(error)}];
                    }
                }));
                verified.forEach(([key,state])=>{destinationStates[key]=state;});
            }
            if(!isCurrentRequest())return;


            const finalTargetRows=await sdk.playlist.getTracksAt(targetPlaylistGuid,[Number(targetItem.index)]);
            const finalTargetRow=(Array.isArray(finalTargetRows?.tracks)?finalTargetRows.tracks:[])
                .find(row=>Number(row.index)===Number(targetItem.index));
            if(!finalTargetRows||finalTargetRows.success===false||!finalTargetRow
                ||normalizeMediaPath(getPlaylistPhysicalPath(finalTargetRow))!==normalizeMediaPath(targetPath)
                ||(targetItem.handle&&finalTargetRow.handle
                    &&String(targetItem.handle)!==String(finalTargetRow.handle))){
                throw new Error('La carpeta destino cambió durante la prevalidación. Vuelve a abrir Paste Selection.');
            }

            if(!sourceIsLibraryViewer){
                const finalSourceRowsByIndex=new Map();
                for(let offset=0;offset<rowIndices.length;offset+=200){
                    if(!isCurrentRequest())return;
                    const response=await sdk.playlist.getTracksAt(
                        selection.playlistGuid,
                        rowIndices.slice(offset,offset+200)
                    );
                    if(!response||response.success===false){
                        throw new Error(response?.error||'No se pudo confirmar la identidad final de las filas de origen.');
                    }
                    for(const row of Array.isArray(response.tracks)?response.tracks:[]){
                        finalSourceRowsByIndex.set(Number(row.index),row);
                    }
                }
                for(const file of selection.files){
                    const stale=file.playlistRows.some(expected=>{
                        const actual=finalSourceRowsByIndex.get(Number(expected.index));
                        return !actual
                            ||normalizeMediaPath(getPlaylistPhysicalPath(actual))!==normalizeMediaPath(file.path)
                            ||normalizePlaylistSubsong(actual.subsong)!==normalizePlaylistSubsong(expected.subsong)
                            ||(expected.handle&&actual.handle&&String(expected.handle)!==String(actual.handle));
                    });
                    if(stale){
                        const key=file.normalizedPath;
                        const previous=sourceStates[key]||{};
                        sourceStates[key]={
                            ...previous,
                            error:[previous.error,'La playlist cambió durante la prevalidación; vuelve a marcar este archivo.']
                                .filter(Boolean).join(' ')
                        };
                    }
                }
            }
            if(!isCurrentRequest())return;
            const finalTargetVolume=await readWindowsVolumeIdentity(
                targetPlaylistIndex,
                Number(targetItem.index)
            );
            if(String(finalTargetVolume?.volumeIdentity||'').trim().toLowerCase()!==targetVolumeIdentity){
                throw new Error('El volumen de destino cambió durante la prevalidación. Vuelve a abrir Paste Selection.');
            }

            for(let offset=0;offset<selection.files.length;offset+=12){
                if(!isCurrentRequest())return;
                const batch=selection.files.slice(offset,offset+12);
                const finalStates=await Promise.all(batch.map(async(file)=>{
                    const [info,volume]=await Promise.all([
                        sdk.file.getInfo(file.path).catch(error=>({success:false,error:error?.message||String(error)})),
                        sourceIsLibraryViewer
                            ?Promise.resolve({volumeIdentity:file.volumeIdentity})
                            :readWindowsVolumeIdentity(sourcePlaylistIndex,file.representativeIndex)
                                .catch(error=>({error:error?.message||String(error)}))
                    ]);
                    const previous=sourceStates[file.normalizedPath]||{};
                    const currentVolume=String(volume?.volumeIdentity||'').trim().toLowerCase();
                    const fingerprint=file.sourceFingerprint;
                    const errors=[previous.error].filter(Boolean);
                    if(!info||info.success===false||info.exists!==true||info.isFile!==true){
                        errors.push(info?.error||'El archivo de origen dejó de existir durante la prevalidación.');
                    }
                    if(!currentVolume){
                        errors.push(volume?.error||'No se pudo confirmar el volumen de origen al finalizar la prevalidación.');
                    }else if(file.volumeIdentity&&currentVolume!==String(file.volumeIdentity).trim().toLowerCase()){
                        errors.push('El volumen de origen cambió durante la prevalidación.');
                    }
                    if(!fingerprint||Number(info?.size)!==fingerprint.size
                        ||Number(info?.modified)!==fingerprint.modified){
                        errors.push('La huella del archivo cambió durante la prevalidación.');
                    }
                    return [file.normalizedPath,{
                        exists:info?.exists===true,
                        isFile:info?.isFile===true,
                        volumeIdentity:currentVolume,
                        error:errors.join(' ')
                    }];
                }));
                finalStates.forEach(([key,state])=>{sourceStates[key]=state;});
            }
            if(!isCurrentRequest())return;
            setBulkCutPastePreview({
                files:selection.files,
                targetDirectory,
                targetPath,
                targetPlaylistGuid,
                targetRowIndex:Number(targetItem.index),
                targetHandle:String(targetItem.handle||''),
                targetPlaylistIndex,
                targetVolumeIdentity,
                sourcePlaylistGuid:selection.playlistGuid,
                sourcePlaylistIndex,
                sourcePlaylistName:selection.playlistName,
                sourceIsLibraryViewer,
                sourceFocusedIndex:Number.isInteger(Number(selection.sourceFocusedIndex))
                    ?Number(selection.sourceFocusedIndex):-1,
                sourceSelectedIndices:(Array.isArray(selection.selectedRows)?selection.selectedRows:[])
                    .map(row=>Number(row.index)).filter(index=>Number.isInteger(index)&&index>=0),
                sourceStates,
                destinationStates
            });
        }catch(error){
            if(isCurrentRequest()){
                setActivityActionError('Paste Selection: '+(error?.message||String(error)));
            }
        }finally{
            if(bulkCutPasteValidationGenerationRef.current===requestId){
                setBulkCutPasteValidationBusy(false);
            }
        }
    };

    const handleCutTrack=async(item)=>{
        bulkCutSelectionGenerationRef.current+=1;
        bulkCutPasteValidationGenerationRef.current+=1;
        setBulkCutPastePreview(null);
        setBulkCutPasteValidationBusy(false);
        setCutSelection(null);
        if(isSameTrackIdentity(cutItem,item)){
            setCutItem(null);
            return;
        }
        const playlistIndex=getPlaylistIndex(activePlaylistGuid);
        const sourcePath=stripSubsongSuffix(item.absolutePath||item.path||'');
        if(playlistIndex<0||!sourcePath){
            setActivityActionError('Cut: no se pudo identificar la playlist y la ruta local de origen.');
            return;
        }
        const nextCutItem={
            handle:item.handle||'',
            path:sourcePath,
            absolutePath:sourcePath,
            title:item.title||'',
            subsong:Number.isInteger(item.subsong)?item.subsong:0,
            playlistGuid:activePlaylistGuid,
            playlistIndex,
            playlistName:playlists.find(entry=>entry.guid===activePlaylistGuid)?.name||'',
            itemIndex:item.index,
            volumeIdentity:''
        };
        setCutItem(nextCutItem);
        setActivityActionError('');
        try{
            const identity=await readWindowsVolumeIdentity(playlistIndex,item.index);
            setCutItem(current=>current&&isSameTrackIdentity(current,nextCutItem)
                ? {...current,volumeIdentity:identity.volumeIdentity}
                : current);
        }catch(error){
            setCutItem(current=>current&&isSameTrackIdentity(current,nextCutItem)
                ? {...current,volumeError:error?.message||String(error)}
                : current);
            setActivityActionError('Cut está marcado, pero Windows no pudo verificar el volumen de origen. Paste permanecerá deshabilitado. '+(error?.message||String(error)));
        }
    };

    const pasteCutFileIntoFolder=async(targetItem,numberingDecision='')=>{
        const source=cutItem;
        if(!source||!source.volumeIdentity){
            setActivityActionError(source?.volumeError||'Paste requiere una identidad de volumen de origen verificada.');
            return;
        }
        if(!isMediaLibrarySelectionPlaylist(activePlaylistGuid)){
            setActivityActionError('Paste solo está disponible sobre una carpeta representada por Library Viewer Selection de la Media Library.');
            return;
        }
        const targetPlaylistIndex=getPlaylistIndex(activePlaylistGuid);
        const targetPath=stripSubsongSuffix(targetItem?.absolutePath||targetItem?.path||'');
        if(targetPlaylistIndex<0||!targetPath){
            setActivityActionError('Paste: no se pudo determinar la playlist o la carpeta de destino.');
            return;
        }

        const sourceParent=getParentDirectory(source.path);
        const targetParent=getParentDirectory(targetPath);
        if(!sourceParent||!targetParent){
            setActivityActionError('Paste requiere rutas locales completas para origen y destino.');
            return;
        }
        if(normalizeMediaPath(sourceParent)===normalizeMediaPath(targetParent)){
            setActivityActionError('El archivo ya está en esa carpeta.');
            return;
        }

        let targetIdentity;
        try{
            targetIdentity=await readWindowsVolumeIdentity(targetPlaylistIndex,targetItem.index);
        }catch(error){
            setActivityActionError('Paste cancelado: Windows no pudo verificar el volumen de destino. '+(error?.message||String(error)));
            return;
        }
        if(targetIdentity.volumeIdentity!==source.volumeIdentity){
            setActivityActionError('Paste bloqueado: origen y destino pertenecen a volúmenes diferentes. No se movió ningún archivo.');
            return;
        }

        let fileName;
        try{
            fileName=getNativeFileNameParts(source.path).fileName;
            if(hasExpectedEnumerationPrefix({path:source.path})){
                if(numberingDecision!=='keep'&&numberingDecision!=='remove'){
                    setMoveEnumerationPrompt({
                        fileName,
                        sourcePath:normalizeMediaPath(source.path),
                        sourcePlaylistGuid:source.playlistGuid,
                        targetPlaylistGuid:activePlaylistGuid,
                        playlistGuid:activePlaylistGuid,
                        targetIndex:Number(targetItem.index),
                        targetPath:normalizeMediaPath(targetItem.absolutePath||targetItem.path||''),
                        targetHandle:String(targetItem.handle||'')
                    });
                    return;
                }
                if(numberingDecision==='remove'){
                    fileName=getFileNameWithoutEnumerationPrefix(source.path);
                }
            }
        }catch(error){setActivityActionError(error?.message||String(error));return;}
        const destinationPath=targetParent+fileName;
        const sdk=getFooSdk();
        let moved=false;
        let sourcePlaylistRowRemoved=false;
        let sourcePlaylistRowInserted=false;
        let transactionCommitted=false;
        let wasPlaying=false;
        let previousPlaybackState='stopped';
        let previousPosition=0;
        let sourcePlaylistRowIndex=-1;
        const sourcePlaylistIndex=getPlaylistIndex(source.playlistGuid);
        const sourceIsLibraryViewer=source.playlistName===LIBRARY_VIEWER_SELECTION_PLAYLIST_NAME;
        if(sourcePlaylistIndex<0){
            setActivityActionError('Paste cancelado: la playlist de origen ya no está disponible.');
            return;
        }
        try{
            const sourcePage=await sdk.playlist.getTracks(sourcePlaylistIndex,source.itemIndex,1);
            if(!sourcePage||sourcePage.success===false){
                throw new Error(sourcePage?.error||'No se pudo verificar la fila de origen en su playlist.');
            }
            const sourceRow=(Array.isArray(sourcePage.tracks)?sourcePage.tracks:[])
                .find(row=>Number(row.index)===source.itemIndex);
            if(sourceRow&&normalizeMediaPath(sourceRow.absolutePath||sourceRow.path)===normalizeMediaPath(source.path)){
                sourcePlaylistRowIndex=Number(sourceRow.index);
            }else if(!sourceIsLibraryViewer){
                throw new Error('La playlist de origen cambió desde Cut. Vuelve a marcar la pista para evitar modificar una fila distinta.');
            }

            const sourceInfo=await sdk.file.getInfo(source.path);
            if(!sourceInfo||sourceInfo.success===false||!sourceInfo.exists||!sourceInfo.isFile){
                throw new Error(sourceInfo?.error||'El archivo marcado para Cut ya no existe.');
            }
            const destinationInfo=await sdk.file.getInfo(destinationPath);
            if(!destinationInfo||destinationInfo.success===false){
                throw new Error(destinationInfo?.error||'No se pudo verificar la carpeta de destino.');
            }
            if(destinationInfo.exists){
                throw new Error('Ya existe un archivo con ese nombre en la carpeta de destino.');
            }

            const playbackSnapshot=await readFileOperationPlaybackSnapshot(sdk,playbackController);
            previousPlaybackState=playbackSnapshot.state;
            wasPlaying=previousPlaybackState!=='stopped'
                && normalizeMediaPath(playbackSnapshot.currentTrackPath)===normalizeMediaPath(source.path);
            if(wasPlaying){
                const position=await sdk.player.getPosition();
                if(position?.success===false)throw new Error(position.error||'No se pudo leer la posición de reproducción.');
                previousPosition=Number.isFinite(Number(position?.position))?Math.max(0,Number(position.position)):0;
                await stopPlaybackAndWaitForRelease(sdk);
            }

            // Use the synchronous rename-style move only after comparing the
            // Windows volume GUIDs. Never use moveAsync's cross-volume fallback.
            const moveResult=await sdk.file.move(source.path,destinationPath);
            if(!moveResult||moveResult.success===false)throw new Error(moveResult?.error||'Windows no pudo mover el archivo.');
            moved=true;

            if(sourcePlaylistRowIndex>=0){
                const removeResult=await sdk.playlist.removeTracks(sourcePlaylistIndex,[sourcePlaylistRowIndex]);
                if(!removeResult||removeResult.success===false)throw new Error(removeResult?.error||'No se pudo retirar la referencia antigua de la playlist.');
                sourcePlaylistRowRemoved=true;

                const insertResult=await sdk.playlist.insertTracks(
                    sourcePlaylistIndex,
                    sourcePlaylistRowIndex,
                    [{path:destinationPath,subsong:source.subsong||0}]
                );
                if(!insertResult||insertResult.success===false)throw new Error(insertResult?.error||'No se pudo actualizar la playlist con la nueva ruta.');
                sourcePlaylistRowInserted=true;
            }
            transactionCommitted=true;

            try{
                const refreshResult=await sdk.library.refresh();
                if(refreshResult?.success===false)throw new Error(refreshResult.error||'No se pudo actualizar la Media Library.');
            }catch(error){
                console.warn('[Cut/Paste] Media Library refresh did not complete after the file move.',error);
            }

            const refreshedItems=await refreshPlaylist();
            if(source.playlistGuid===activePlaylistGuid){
                const movedRow=refreshedItems.find(row=>normalizeMediaPath(row.absolutePath||row.path)===normalizeMediaPath(destinationPath));
                if(movedRow){
                    await sdk.playlist.setSelection(targetPlaylistIndex,[movedRow.index],true);
                    await sdk.playlist.setFocused(targetPlaylistIndex,movedRow.index);
                }
            }else{
                const targetRow=refreshedItems.find(row=>isSameTrackIdentity(row,targetItem));
                if(targetRow){
                    await sdk.playlist.setSelection(targetPlaylistIndex,[targetRow.index],true);
                    await sdk.playlist.setFocused(targetPlaylistIndex,targetRow.index);
                }
            }

            if(wasPlaying){
                const resume=sourcePlaylistRowIndex>=0
                    ? await sdk.playlist.playTrack(sourcePlaylistIndex,sourcePlaylistRowIndex)
                    : await sdk.player.playPath(buildPlaybackPath(destinationPath,source.subsong));
                if(!resume||resume.success===false)throw new Error(resume?.error||'El archivo se movió, pero no se pudo reanudar la reproducción desde la nueva ruta.');
                if(previousPosition>0){
                    const seek=await sdk.player.seek(previousPosition);
                    if(seek?.success===false)throw new Error(seek.error||'No se pudo restaurar la posición.');
                }
                if(previousPlaybackState==='paused'){
                    const pause=await sdk.player.pause();
                    if(pause?.success===false)throw new Error(pause.error||'No se pudo restaurar el estado pausado.');
                }
            }

            setCutItem(null);
            setActivityActionError('');
        }catch(error){
            if(moved&&!transactionCommitted){
                try{
                    if(sourcePlaylistRowInserted){
                        const removeNew=await sdk.playlist.removeTracks(sourcePlaylistIndex,[sourcePlaylistRowIndex]);
                        if(!removeNew||removeNew.success===false)throw new Error(removeNew?.error||'No se pudo retirar la ruta nueva para revertir el movimiento.');
                    }
                    const rollback=await sdk.file.move(destinationPath,source.path);
                    if(!rollback||rollback.success===false)throw new Error(rollback?.error||'No se pudo revertir el movimiento del archivo.');
                    if(sourcePlaylistRowRemoved){
                        const restore=await sdk.playlist.insertTracks(
                            sourcePlaylistIndex,
                            sourcePlaylistRowIndex,
                            [{path:source.path,subsong:source.subsong||0}]
                        );
                        if(!restore||restore.success===false)throw new Error(restore?.error||'No se pudo restaurar la fila original.');
                    }
                    await refreshPlaylist();
                }catch(rollbackError){
                    setActivityActionError('El movimiento requirió recuperación manual: '+(rollbackError?.message||String(rollbackError)));
                    return;
                }
            }else if(moved&&transactionCommitted){
                setCutItem(null);
                setActivityActionError('El archivo se movió y la playlist se actualizó, pero una operación posterior no terminó: '+(error?.message||String(error)));
                return;
            }
            if(wasPlaying){
                try{
                    const restore=sourcePlaylistRowIndex>=0
                        ? await sdk.playlist.playTrack(sourcePlaylistIndex,sourcePlaylistRowIndex)
                        : await sdk.player.playPath(buildPlaybackPath(source.path,source.subsong));
                    if(restore?.success!==false&&previousPosition>0)await sdk.player.seek(previousPosition);
                    if(previousPlaybackState==='paused')await sdk.player.pause();
                }catch(restoreError){
                    console.warn('[Cut/Paste] Playback could not be restored after a failed move.',restoreError);
                }
            }
            setActivityActionError(formatFileOperationError(error,'No se pudo mover el archivo.'));
        }
    };

    const runContextPopupCommand=async(node)=>{
        const popup=contextPopup;
        if(!popup||!node?.actionId)return;
        if(popup.kind==='viewer-artwork'){
            if(node.actionId==='viewer.copy-artwork'){
                try{await copyArtworkDataUrl(popup.artwork?.dataUrl,'Viewer Artwork');}
                catch(error){setActivityActionError('Copy Artwork: '+(error?.message||String(error)));}
            }
            return;
        }

        const item=popup.item;
        const selectedItems=Array.isArray(popup.selectedItems)&&popup.selectedItems.length
            ?popup.selectedItems:[item];
        const newgroundsId=popup.newgroundsId||'';
        try{
            switch(node.actionId){
                case 'playlist.play': void playItem(item.index); break;
                case 'playlist.open-containing-folder': await openTrackContainingFolder(item); break;
                case 'playlist.copy-filename': await copyPlaylistItemValue(item,'filename'); break;
                case 'playlist.copy-all-filenames': await copyAllPlaylistItems('filename'); break;
                case 'playlist.copy-title-artist': await copyPlaylistItemValue(item,'title-artist'); break;
                case 'playlist.copy-path': await copyPlaylistItemValue(item,'path'); break;
                case 'playlist.copy-all-paths': await copyAllPlaylistItems('path'); break;
                case 'playlist.copy-selection-paths': await copySelectedPlaylistItems(selectedItems,'path'); break;
                case 'playlist.copy-selection-filenames': await copySelectedPlaylistItems(selectedItems,'filename'); break;
                case 'playlist.copy-selection-filenames-enumerated': await copySelectedPlaylistItems(selectedItems,'enumerated'); break;
                case 'playlist.copy-artwork-front': await copyPlaylistArtwork(item,'front'); break;
                case 'playlist.copy-artwork-back': await copyPlaylistArtwork(item,'back'); break;
                case 'playlist.copy-artwork-disc': await copyPlaylistArtwork(item,'disc'); break;
                case 'playlist.copy-artwork-icon': await copyPlaylistArtwork(item,'icon'); break;
                case 'playlist.copy-artwork-artist': await copyPlaylistArtwork(item,'artist'); break;
                case 'playlist.cut-selection':
                    await handleCutSelection(selectedItems);
                    break;
                case 'playlist.cancel-cut-selection':
                    cancelBulkCutSelection();
                    break;
                case 'playlist.cut':
                    await handleCutTrack(item);
                    break;
                case 'playlist.cancel-cut': setCutItem(null); break;
                case 'playlist.paste-selection':
                    await handlePasteBulkSelection(item);
                    break;
                case 'playlist.paste':
                    await pasteCutFileIntoFolder(item);
                    break;
                case 'playlist.rename-file':
                    handleRequestRenameFile(item.index);
                    break;
                case 'playlist.enumeration.revert':
                    await revertPlaylistOrderChanges();
                    break;
                case 'playlist.enumeration.find-duplicates':
                    openEnumerationDuplicateReviewForItem(item);
                    break;
                case 'playlist.enumeration.create':
                case 'playlist.enumeration.apply':
                case 'playlist.enumeration.regenerate':
                case 'playlist.enumeration.remove': {
                    if (enumerationRecoveryEntries.length > 0) {
                        setEnumerationRecoveryOpen(true);
                        break;
                    }
                    const actionById = {
                        'playlist.enumeration.create': 'create',
                        'playlist.enumeration.apply': 'apply',
                        'playlist.enumeration.regenerate': 'regenerate',
                        'playlist.enumeration.remove': 'remove'
                    };
                    openEnumerationPreviewForItem(item, actionById[node.actionId]);
                    break;
                }
                case 'playlist.set-theme': setAutoPresetAssignment({type:'theme',scope:'track',path:item.absolutePath||item.path}); break;
                case 'playlist.set-background': setAutoPresetAssignment({type:'background',scope:'track',path:item.absolutePath||item.path}); break;
                case 'playlist.newgrounds-copy-id': await copyNewgroundsId(item,newgroundsId); break;
                case 'playlist.newgrounds-open': await openNewgroundsPage(item,newgroundsId); break;
                case 'playlist.google-filename': await searchPlaylistItem(item,'filename'); break;
                case 'playlist.google-filename-lyrics': await searchPlaylistItem(item,'filename-lyrics'); break;
                case 'playlist.google-filename-release': await searchPlaylistItem(item,'filename-release'); break;
                case 'playlist.google-title-artist': await searchPlaylistItem(item,'title-artist'); break;
                case 'playlist.google-title-artist-lyrics': await searchPlaylistItem(item,'title-artist-lyrics'); break;
                case 'playlist.google-title-artist-release': await searchPlaylistItem(item,'title-artist-release'); break;
                case 'playlist.properties':
                    if(propertiesContextAction==='panel'){
                        setPropertiesCollapsed(false);
                        await selectItem(item.index);
                    }else{
                        await openNativeProperties(item);
                    }
                    break;
                default: break;
            }
        }catch(error){
            setActivityActionError('Menú contextual: '+(error?.message||String(error)));
        }
    };

    const handleRequestRenameFile = (index) => {
        if (renameFileBusy || renameFileItem || isDemoMode) return false;
        const item = items.find((entry) => Number(entry.index) === Number(index));
        if (!item) return false;

        const sourcePath = stripSubsongSuffix(item.absolutePath || item.path || '');
        try {
            getNativeFileNameParts(sourcePath);
        } catch {
            return false;
        }

        setRenameFileError('');
        setRenameFileItem(item);
        return true;
    };

    const handleRenameFileSubmit = async (plan) => {
        if (!renameFileItem || renameFileBusy) return;

        const item = renameFileItem;
        const sourcePath = stripSubsongSuffix(item.absolutePath || item.path || '');
        const sourceIdentity = getPlaylistPhysicalPath({ path: sourcePath });
        const activeGuid = activePlaylistGuid;
        const activePlaylistIndex = getPlaylistIndex(activeGuid);
        const sdk = getFooSdk();

        let renamed = false;
        let rowsRemoved = false;
        let transactionCommitted = false;
        let pausedForRename = false;
        let previousPlaybackState = 'stopped';
        let previousPosition = 0;
        let renameRollbackSucceeded = false;
        let playlistContentVersion = '';
        let insertedTargetIndices = [];
        let matchingRows = [];
        let savedSelection = [];
        let savedFocus = -1;
        let playbackRowIndex = -1;
        let playbackSubsong = Number.isInteger(item.subsong) ? item.subsong : 0;

        setRenameFileBusy(true);
        setRenameFileError('');

        const pathForRow = getPlaylistPhysicalPath;
        const normalizeSubsong = normalizePlaylistSubsong;

        const insertRowsAtOriginalPositions = async (rows, physicalPath, expectedVersion) => {
            let version = expectedVersion;
            for (const row of rows.slice().sort((left, right) => left.index - right.index)) {
                const response = await sdk.playlist.insertTracks(
                    activePlaylistIndex,
                    row.index,
                    [{ path: physicalPath, subsong: row.subsong }],
                    version
                );
                if (!response || response.success === false) {
                    throw new Error(response?.error || 'No se pudo reconstruir una fila de subsong en su posición original.');
                }
                if (Number(response.addedCount) !== 1) {
                    if (Number(response.addedCount) > 0) {
                        throw new Error('La inserción de una referencia de subsong produjo una cantidad inesperada de filas.');
                    }
                    throw new Error('foobar2000 no insertó una de las referencias de subsong.');
                }
                if (normalizeMediaPath(physicalPath) === normalizeMediaPath(plan?.targetPath)) {
                    insertedTargetIndices.push(row.index);
                }
                if (typeof response.contentVersion !== 'string' || !response.contentVersion) {
                    throw new Error('foobar2000 no devolvió contentVersion después de insertar una fila.');
                }
                version = response.contentVersion;
                playlistContentVersion = version;
            }
            return version;
        };

        try {
            if (activePlaylistIndex < 0 || !activeGuid) {
                throw new Error('No hay una playlist activa para renombrar y reconciliar la pista.');
            }

            const requestedBaseName = String(plan?.requestedBaseName ?? '');
            if (!requestedBaseName) {
                throw new Error('No se recibió el nombre nuevo desde el diálogo. Cierra Rename File y vuelve a abrirlo.');
            }

            const validated = buildRenameTarget(sourcePath, requestedBaseName);
            if (
                validated.newName !== plan?.newName
                || normalizeMediaPath(validated.targetPath) !== normalizeMediaPath(plan?.targetPath)
            ) {
                throw new Error('El destino cambió mientras se preparaba el renombrado. Vuelve a intentarlo.');
            }

            // Read one stable playlist snapshot. Every logical row sharing the same
            // physical path must be rebuilt, not only the row that opened the dialog.
            const playlistSnapshot = await sdk.playlist.getTracks(
                activePlaylistIndex,
                0,
                items.length
            );
            if (!playlistSnapshot || playlistSnapshot.success === false) {
                throw new Error(playlistSnapshot?.error || 'No se pudo verificar la playlist antes del renombrado.');
            }
            if (
                !Array.isArray(playlistSnapshot.tracks)
                || playlistSnapshot.total !== items.length
                || playlistSnapshot.tracks.length !== playlistSnapshot.total
                || typeof playlistSnapshot.contentVersion !== 'string'
                || !playlistSnapshot.contentVersion
            ) {
                throw new Error('La playlist cambió o devolvió una instantánea incompleta. Actualízala e inténtalo de nuevo.');
            }

            const selectedSnapshot = await sdk.playlist.getSelection(activePlaylistIndex);
            if (
                !selectedSnapshot
                || selectedSnapshot.success === false
                || selectedSnapshot.contentVersion !== playlistSnapshot.contentVersion
                || !Array.isArray(selectedSnapshot.items)
            ) {
                throw new Error('La selección nativa cambió durante la comprobación de la playlist. Vuelve a intentarlo.');
            }
            const focusSnapshot = await sdk.playlist.getFocused(activePlaylistIndex);
            if (!focusSnapshot || focusSnapshot.success === false) {
                throw new Error(focusSnapshot?.error || 'No se pudo comprobar la pista enfocada.');
            }

            savedSelection = selectedSnapshot.items.map(Number);
            savedFocus = Number.isInteger(Number(focusSnapshot.index))
                ? Number(focusSnapshot.index)
                : -1;
            playlistContentVersion = playlistSnapshot.contentVersion;

            matchingRows = collectPlaylistPhysicalFileRows(
                playlistSnapshot.tracks,
                sourcePath
            );

            if (matchingRows.length === 0) {
                throw new Error('No se encontró ninguna fila de playlist que corresponda al archivo seleccionado.');
            }

            const focusedSourceRow = matchingRows.find((row) => row.index === Number(item.index));
            if (!focusedSourceRow) {
                throw new Error('La fila enfocada ya no corresponde al archivo que se intenta renombrar.');
            }
            if (item.handle && focusedSourceRow.handle && focusedSourceRow.handle !== String(item.handle)) {
                throw new Error('La identidad de la fila enfocada cambió. Actualiza la playlist antes de renombrar.');
            }

            const sourceInfo = await sdk.file.getInfo(sourcePath);
            if (!sourceInfo || sourceInfo.success === false || !sourceInfo.exists || !sourceInfo.isFile) {
                throw new Error(sourceInfo?.error || 'El origen ya no existe o no es un archivo local.');
            }

            const targetInfo = await sdk.file.getInfo(validated.targetPath);
            if (!targetInfo || targetInfo.success === false) {
                throw new Error(targetInfo?.error || 'No se pudo comprobar el destino.');
            }
            if (targetInfo.exists) {
                throw new Error('Ya existe un archivo con ese nombre en la carpeta.');
            }

            const playbackSnapshot = await readFileOperationPlaybackSnapshot(sdk, playbackController);
            const currentPlaybackPath = normalizeMediaPath(
                stripSubsongSuffix(playbackSnapshot.currentTrackPath || '')
            );
            previousPlaybackState = playbackSnapshot.state;

            const currentPlayingRow = items.find((row) => (
                Number(row.index) === Number(playingItemIndex)
                && playlistRowReferencesPhysicalPath(row, sourceIdentity)
            ));
            const targetIsPlaying = previousPlaybackState !== 'stopped'
                && (
                    currentPlaybackPath === sourceIdentity
                    || Boolean(currentPlayingRow)
                );

            if (targetIsPlaying) {
                const position = await sdk.player.getPosition();
                if (!position || position.success === false) {
                    throw new Error(position?.error || 'No se pudo consultar la posición de reproducción.');
                }
                const positionPath = normalizeMediaPath(stripSubsongSuffix(position.path || ''));
                if (positionPath && positionPath !== sourceIdentity) {
                    throw new Error('La pista activa cambió mientras se preparaba el renombrado. Vuelve a intentarlo.');
                }
                previousPosition = Number.isFinite(Number(position.position))
                    ? Math.max(0, Number(position.position))
                    : 0;
                const activeLogicalRow = resolvePlaylistPhysicalFilePlaybackRow(matchingRows, {
                    path: position.path,
                    subsong: position.subsong,
                    preferredIndex: currentPlayingRow?.index ?? playingItemIndex
                });
                if (!activeLogicalRow) {
                    throw new Error('Hay varias referencias iguales al mismo archivo/subsong y foobar2000 no identificó cuál está reproduciéndose. No se renombró el archivo.');
                }
                playbackRowIndex = activeLogicalRow.index;
                playbackSubsong = activeLogicalRow.subsong;
                await stopPlaybackAndWaitForRelease(sdk);
                pausedForRename = true;
            }

            const renameResponse = await sdk.file.rename(sourcePath, validated.newName);
            if (!renameResponse || renameResponse.success === false) {
                throw new Error(renameResponse?.error || 'foobar2000 no pudo renombrar el archivo.');
            }
            renamed = true;

            // Removing all matching rows once and inserting each at its original
            // index preserves unrelated rows even when matching subsongs are apart.
            const removeResponse = await sdk.playlist.removeTracks(
                activePlaylistIndex,
                matchingRows.map((row) => row.index),
                playlistContentVersion
            );
            if (!removeResponse || removeResponse.success === false) {
                throw new Error(removeResponse?.error || 'El archivo se renombró, pero no se pudieron retirar sus referencias anteriores.');
            }
            rowsRemoved = true;
            if (typeof removeResponse.contentVersion !== 'string' || !removeResponse.contentVersion) {
                throw new Error('foobar2000 no devolvió contentVersion después de retirar las referencias anteriores.');
            }
            playlistContentVersion = removeResponse.contentVersion;

            playlistContentVersion = await insertRowsAtOriginalPositions(
                matchingRows,
                validated.targetPath,
                playlistContentVersion
            );

            try {
                await sdk.library.refresh();
            } catch (error) {
                console.warn('[Rename File] Media Library refresh failed after successful rename.', error);
            }

            const refreshedItems = await refreshPlaylist();
            const refreshedByIndex = new Map(
                refreshedItems.map((row) => [Number(row.index), row])
            );
            for (const oldRow of matchingRows) {
                const refreshedRow = refreshedByIndex.get(oldRow.index);
                if (
                    !refreshedRow
                    || !playlistRowReferencesPhysicalPath(refreshedRow, validated.targetPath)
                    || normalizeSubsong(refreshedRow.subsong) !== oldRow.subsong
                ) {
                    throw new Error('No se pudo verificar la nueva ruta de todas las filas de subsong.');
                }
            }

            const selectionResponse = await sdk.playlist.setSelection(
                activePlaylistIndex,
                savedSelection,
                true
            );
            if (!selectionResponse || selectionResponse.success === false) {
                throw new Error(selectionResponse?.error || 'No se pudo restaurar la selección nativa.');
            }

            const focusToRestore = savedFocus >= 0 ? savedFocus : focusedSourceRow.index;
            const focusResponse = await sdk.playlist.setFocused(activePlaylistIndex, focusToRestore);
            if (!focusResponse || focusResponse.success === false) {
                throw new Error(focusResponse?.error || 'No se pudo restaurar el foco de la playlist.');
            }

            transactionCommitted = true;

            if (pausedForRename) {
                const playResponse = await sdk.playlist.playTrack(activePlaylistIndex, playbackRowIndex);
                if (!playResponse || playResponse.success === false) {
                    throw new Error(playResponse?.error || 'El archivo se renombró, pero no se pudo reanudar la reproducción.');
                }
                await waitForSeekablePlaybackTrack(
                    sdk,
                    validated.targetPath,
                    playbackSubsong
                );
                if (previousPosition > 0) {
                    const seekResponse = await sdk.player.seek(previousPosition);
                    if (seekResponse?.success === false) {
                        throw new Error(seekResponse.error || 'No se pudo restaurar la posición de reproducción.');
                    }
                }
                if (previousPlaybackState === 'paused') {
                    const pauseResponse = await sdk.player.pause();
                    if (pauseResponse?.success === false) {
                        throw new Error(pauseResponse.error || 'No se pudo restaurar el estado pausado.');
                    }
                }
            }

            setCutItem((current) => (
                current && playlistRowReferencesPhysicalPath(current, sourceIdentity)
                    ? null
                    : current
            ));
            setRenameFileItem(null);
            setActivityActionError('');
        } catch (error) {
            if (renamed && transactionCommitted) {
                setRenameFileItem(null);
                setActivityActionError(
                    'El archivo se renombró y las referencias de playlist se actualizaron, pero no se pudo restaurar la reproducción: '
                    + formatFileOperationError(error)
                );
                return;
            }

            if (renamed) {
                try {
                    if (insertedTargetIndices.length > 0) {
                        const removeNewRows = await sdk.playlist.removeTracks(
                            activePlaylistIndex,
                            insertedTargetIndices,
                            playlistContentVersion
                        );
                        if (!removeNewRows || removeNewRows.success === false) {
                            throw new Error(removeNewRows?.error || 'No se pudieron retirar las referencias nuevas para revertir el renombrado.');
                        }
                        if (typeof removeNewRows.contentVersion !== 'string' || !removeNewRows.contentVersion) {
                            throw new Error('foobar2000 no devolvió contentVersion durante el rollback.');
                        }
                        playlistContentVersion = removeNewRows.contentVersion;
                        insertedTargetIndices = [];
                    }

                    const sourceName = sourcePath.split(/[\\/]/).pop() || '';
                    const rollback = await sdk.file.rename(validated.targetPath, sourceName);
                    if (!rollback || rollback.success === false) {
                        throw new Error(rollback?.error || 'No se pudo revertir el nombre del archivo.');
                    }
                    renameRollbackSucceeded = true;

                    if (rowsRemoved) {
                        playlistContentVersion = await insertRowsAtOriginalPositions(
                            matchingRows,
                            sourcePath,
                            playlistContentVersion
                        );
                    }

                    try {
                        await sdk.library.refresh();
                    } catch (libraryError) {
                        console.warn('[Rename File] Media Library refresh failed after rollback.', libraryError);
                    }

                    await refreshPlaylist();
                    const restoreSelection = await sdk.playlist.setSelection(
                        activePlaylistIndex,
                        savedSelection,
                        true
                    );
                    if (!restoreSelection || restoreSelection.success === false) {
                        throw new Error(restoreSelection?.error || 'El archivo volvió a su nombre original, pero no se pudo recuperar la selección.');
                    }
                    const restoreFocus = await sdk.playlist.setFocused(
                        activePlaylistIndex,
                        savedFocus >= 0 ? savedFocus : Number(item.index)
                    );
                    if (!restoreFocus || restoreFocus.success === false) {
                        throw new Error(restoreFocus?.error || 'El archivo volvió a su nombre original, pero no se pudo recuperar el foco.');
                    }
                } catch (rollbackError) {
                    setRenameFileError(
                        'El renombrado requirió recuperación manual. Origen: '
                        + sourcePath
                        + '. Destino: '
                        + validated.targetPath
                        + '. Detalle: '
                        + formatFileOperationError(rollbackError)
                    );
                    return;
                }
            }

            if (pausedForRename && (!renamed || renameRollbackSucceeded)) {
                try {
                    const restoreIndex = playbackRowIndex >= 0 ? playbackRowIndex : Number(item.index);
                    const restored = await sdk.playlist.playTrack(activePlaylistIndex, restoreIndex);
                    if (!restored || restored.success === false) {
                        throw new Error(restored?.error || 'No se pudo reanudar la pista original.');
                    }
                    await waitForSeekablePlaybackTrack(sdk, sourcePath, playbackSubsong);
                    if (previousPosition > 0) {
                        const seekResponse = await sdk.player.seek(previousPosition);
                        if (seekResponse?.success === false) {
                            throw new Error(seekResponse.error || 'No se pudo restaurar la posición original.');
                        }
                    }
                    if (previousPlaybackState === 'paused') {
                        const pauseResponse = await sdk.player.pause();
                        if (pauseResponse?.success === false) {
                            throw new Error(pauseResponse.error || 'No se pudo restaurar el estado pausado.');
                        }
                    }
                } catch (resumeError) {
                    console.warn('[Rename File] Playback could not be restored after failure.', resumeError);
                }
            }

            setRenameFileError(formatFileOperationError(error, 'No se pudo renombrar el archivo.'));
        } finally {
            setRenameFileBusy(false);
        }
    };

    const handleRequestRenameSubfolder = useCallback(async (directories) => {
        if (renameSubfolderBusy || renameFileBusy || enumerationBusy || isDemoMode) return false;

        const candidates = Array.isArray(directories)
            ? directories.filter((directory) => directory?.absolutePath && directory?.rootId != null && directory?.pathId != null)
            : [];
        if (candidates.length === 0) return false;

        const requestId = ++renameSubfolderRequestRef.current;
        setRenameSubfolderRequest({ directories: candidates });
        setRenameSubfolderMaps(null);
        setRenameSubfolderMapErrors({});
        setRenameSubfolderError('');
        setRenameSubfolderMapsLoading(true);

        const loaded = await verboseFolderMapsService.load();
        if (requestId !== renameSubfolderRequestRef.current) return false;

        setRenameSubfolderMapsLoading(false);
        if (loaded.success && loaded.snapshot) {
            setRenameSubfolderMaps(loaded.snapshot.maps);
            setRenameSubfolderMapErrors(loaded.errors || {});
        } else {
            setRenameSubfolderMaps(null);
            setRenameSubfolderMapErrors({
                architecture: loaded.error || 'No se pudo cargar el mapa architecture.',
                business: loaded.error || 'No se pudo cargar el mapa business.'
            });
        }
        return true;
    }, [
        enumerationBusy,
        isDemoMode,
        renameFileBusy,
        renameSubfolderBusy,
        verboseFolderMapsService
    ]);

    const handleCloseRenameSubfolder = useCallback(() => {
        if (renameSubfolderBusy) return;
        renameSubfolderRequestRef.current += 1;
        setRenameSubfolderRequest(null);
        setRenameSubfolderMaps(null);
        setRenameSubfolderMapErrors({});
        setRenameSubfolderError('');
        setRenameSubfolderMapsLoading(false);
    }, [renameSubfolderBusy]);

    const handleRenameSubfolderSubmit = async ({ directory, newName }) => {
        if (!directory || !newName || renameSubfolderBusy) return;
        const sdk = getFooSdk();
        const activePlaylistIndex = getPlaylistIndex(activePlaylistGuid);
        let sourceDirectory = String(directory.absolutePath || '');
        let targetDirectory = '';
        let physicalRenameResponse = null;
        let physicalRenameCompleted = false;
        let playlistContentVersion = '';
        let matchingRows = [];
        let rowsNeedingReplacement = [];
        let insertedReplacementRows = [];
        let savedSelection = [];
        let savedFocus = -1;
        let playbackSnapshot = null;
        let playbackPosition = 0;
        let playbackSubsong = 0;
        let playbackRow = null;
        let pausedForRename = false;
        let shouldPauseForRename = false;
        let transactionCommitted = false;
        let recoveryManifestPath = '';
        let recoveryManifest = null;
        let rollbackCompleted = false;

        setRenameSubfolderBusy(true);
        setRenameSubfolderError('');

        const refreshLibraryTree = async () => {
            if (typeof sdk.library?.refresh === 'function') {
                const result = await sdk.library.refresh();
                if (!result || result.success === false) {
                    throw new Error(result?.error || 'No se pudo actualizar la Media Library.');
                }
            }
            if (typeof sdk.library?.invalidateCache === 'function') {
                const result = await sdk.library.invalidateCache();
                if (result?.success === false) {
                    throw new Error(result.error || 'No se pudo invalidar la caché de Media Library.');
                }
            }
        };

        const insertRows = async (rows, useTargetPaths, startingVersion) => {
            let version = startingVersion;
            for (const row of rows.slice().sort((left, right) => left.index - right.index)) {
                const path = useTargetPaths
                    ? mapFolderDescendantPath(row.sourcePath, sourceDirectory, physicalRenameResponse?.newPath || targetDirectory)
                    : row.sourcePath;
                if (!path) throw new Error('No se pudo reconstruir la ruta de una pista dentro de la subcarpeta.');

                const inserted = await sdk.playlist.insertTracks(
                    activePlaylistIndex,
                    row.index,
                    [{ path, subsong: row.subsong }],
                    version
                );
                if (!inserted || inserted.success === false) {
                    throw new Error(inserted?.error || 'No se pudo reconstruir una referencia de playlist.');
                }
                if (Number(inserted.addedCount) !== 1) {
                    throw new Error('foobar2000 no insertó exactamente una referencia de playlist.');
                }
                if (useTargetPaths) insertedReplacementRows.push(row);
                if (typeof inserted.contentVersion !== 'string' || !inserted.contentVersion) {
                    throw new Error('foobar2000 no devolvió contentVersion al insertar una referencia.');
                }
                version = inserted.contentVersion;
                playlistContentVersion = version;
            }
            return version;
        };

        try {
            if (isDemoMode) throw new Error('No se pueden renombrar subcarpetas en modo de demostración.');
            if (activePlaylistIndex < 0 || !activePlaylistGuid) {
                throw new Error('No hay una playlist activa para reconciliar las referencias de la subcarpeta.');
            }

            // A facet descriptor is a physical identity, not just its visible label.
            const latestDirectory = spotlightDirectoryCatalogRef.current.directories.find((entry) => (
                String(entry.rootId) === String(directory.rootId)
                && String(entry.pathId) === String(directory.pathId)
                && normalizeMediaPath(entry.absolutePath) === normalizeMediaPath(sourceDirectory)
            ));
            if (!latestDirectory) {
                throw new Error('La carpeta cambió desde que abriste el menú. Actualiza ReFacets y vuelve a intentarlo.');
            }

            const safeNewName = validateSubfolderName(newName);
            const renameTarget = buildFolderRenameTarget(sourceDirectory, safeNewName);
            sourceDirectory = renameTarget.sourceDirectory;
            targetDirectory = renameTarget.targetDirectory;

            const [sourceInfo, targetInfo] = await Promise.all([
                sdk.file.getInfo(sourceDirectory),
                sdk.file.getInfo(targetDirectory)
            ]);
            if (!sourceInfo || sourceInfo.success === false || !sourceInfo.exists || sourceInfo.isDirectory !== true) {
                throw new Error(sourceInfo?.error || 'La carpeta de origen ya no existe o no es un directorio.');
            }
            if (!targetInfo || targetInfo.success === false) {
                throw new Error(targetInfo?.error || 'No se pudo comprobar el nombre de destino.');
            }
            if (targetInfo.exists) throw new Error('Ya existe una subcarpeta con ese nombre.');

            // A recursive inventory must succeed completely before the folder can be changed.
            const inventory = await sdk.file.list(sourceDirectory, { recursive: true });
            if (
                !inventory
                || inventory.success === false
                || !Array.isArray(inventory.files)
                || !Array.isArray(inventory.directories)
            ) {
                throw new Error(inventory?.error || 'No se pudo inventariar el contenido completo de la subcarpeta.');
            }

            const playlistSnapshot = await sdk.playlist.getTracks(
                activePlaylistIndex,
                0,
                items.length
            );
            if (
                !playlistSnapshot
                || playlistSnapshot.success === false
                || !Array.isArray(playlistSnapshot.tracks)
                || playlistSnapshot.total !== items.length
                || playlistSnapshot.tracks.length !== playlistSnapshot.total
                || typeof playlistSnapshot.contentVersion !== 'string'
                || !playlistSnapshot.contentVersion
            ) {
                throw new Error('La playlist cambió o devolvió una instantánea incompleta. Actualízala e inténtalo de nuevo.');
            }

            const [selectionSnapshot, focusSnapshot] = await Promise.all([
                sdk.playlist.getSelection(activePlaylistIndex),
                sdk.playlist.getFocused(activePlaylistIndex)
            ]);
            if (
                !selectionSnapshot
                || selectionSnapshot.success === false
                || selectionSnapshot.contentVersion !== playlistSnapshot.contentVersion
                || !Array.isArray(selectionSnapshot.items)
            ) {
                throw new Error('La selección nativa cambió durante la comprobación de la playlist. Vuelve a intentarlo.');
            }
            if (!focusSnapshot || focusSnapshot.success === false) {
                throw new Error(focusSnapshot?.error || 'No se pudo comprobar el foco de la playlist.');
            }

            savedSelection = selectionSnapshot.items.map(Number);
            savedFocus = Number.isInteger(Number(focusSnapshot.index)) ? Number(focusSnapshot.index) : -1;
            playlistContentVersion = playlistSnapshot.contentVersion;
            matchingRows = collectFolderPlaylistRows(
                playlistSnapshot.tracks,
                sourceDirectory,
                targetDirectory
            );

            playbackSnapshot = await readFileOperationPlaybackSnapshot(sdk, playbackController);
            if (
                playbackSnapshot.state !== 'stopped'
                && isPathWithinDirectory(playbackSnapshot.currentTrackPath, sourceDirectory)
            ) {
                const position = await sdk.player.getPosition();
                if (!position || position.success === false || !isPathWithinDirectory(position.path, sourceDirectory)) {
                    throw new Error(position?.error || 'No se pudo identificar la pista activa dentro de la subcarpeta.');
                }
                playbackPosition = Math.max(0, Number(position.position) || 0);
                playbackSubsong = normalizePlaylistSubsong(position.subsong);

                playbackRow = resolvePlaylistPhysicalFilePlaybackRow(matchingRows, {
                    path: position.path,
                    subsong: playbackSubsong,
                    preferredIndex: playingItemIndex
                });
                if (!playbackRow) {
                    throw new Error('La pista en reproducción está dentro de la carpeta, pero no se encontró una fila equivalente en la playlist activa. Se canceló para no perder la reproducción.');
                }

                shouldPauseForRename = true;
            }

            const recovery = await folderRenameRecoveryService.create({
                sourceDirectory,
                targetDirectory,
                newName: renameTarget.newName,
                parentDirectory: renameTarget.parentDirectory,
                rootId: String(directory.rootId),
                pathId: String(directory.pathId),
                playlistGuid: activePlaylistGuid,
                playlistIndex: activePlaylistIndex,
                playlistTotal: playlistSnapshot.total,
                selectedIndices: savedSelection,
                focusedIndex: savedFocus,
                inventory: {
                    files: inventory.files,
                    directories: inventory.directories
                },
                playlistRows: matchingRows,
                playback: {
                    state: playbackSnapshot.state,
                    path: playbackSnapshot.currentTrackPath,
                    rowIndex: playbackRow?.index ?? -1,
                    subsong: playbackSubsong,
                    position: playbackPosition,
                    willPauseForRename: shouldPauseForRename
                }
            });
            recoveryManifestPath = recovery.manifestPath;
            recoveryManifest = recovery.manifest;

            if (shouldPauseForRename) {
                await stopPlaybackAndWaitForRelease(sdk);
                pausedForRename = true;
                recoveryManifest = await folderRenameRecoveryService.update(
                    recoveryManifestPath,
                    recoveryManifest,
                    {
                        phase: 'playback-released',
                        playback: {
                            ...recoveryManifest.playback,
                            pausedForRename: true
                        }
                    }
                );
            }

            physicalRenameResponse = await sdk.file.rename(sourceDirectory, renameTarget.newName);
            if (!physicalRenameResponse || physicalRenameResponse.success === false) {
                throw new Error(physicalRenameResponse?.error || 'foobar2000 no pudo renombrar el directorio.');
            }
            physicalRenameCompleted = true;
            recoveryManifest = await folderRenameRecoveryService.update(
                recoveryManifestPath,
                recoveryManifest,
                {
                    state: 'renamed',
                    phase: 'physical-rename-complete',
                    physicalNewPath: physicalRenameResponse.newPath || targetDirectory
                }
            );

            // A folder rename can update some playlist references automatically.
            // Re-read the native playlist and replace only rows that still point to
            // the old physical directory; do not blindly remove all captured indices.
            const targetRoot = physicalRenameResponse.newPath || targetDirectory;
            const postRenameSnapshot = await sdk.playlist.getTracks(
                activePlaylistIndex,
                0,
                playlistSnapshot.total
            );
            if (
                !postRenameSnapshot
                || postRenameSnapshot.success === false
                || !Array.isArray(postRenameSnapshot.tracks)
                || postRenameSnapshot.total !== playlistSnapshot.total
                || postRenameSnapshot.tracks.length !== playlistSnapshot.total
                || typeof postRenameSnapshot.contentVersion !== 'string'
                || !postRenameSnapshot.contentVersion
            ) {
                throw new Error('La playlist cambió durante el renombrado físico; no se puede reconciliar con una instantánea estable.');
            }

            rowsNeedingReplacement = [];
            for (const row of matchingRows) {
                const current = postRenameSnapshot.tracks.find((entry) => Number(entry.index) === row.index);
                if (
                    !current
                    || normalizePlaylistSubsong(current.subsong) !== row.subsong
                    || (row.handle && current.handle && String(current.handle) !== row.handle)
                ) {
                    throw new Error('La identidad de una fila de playlist cambió durante el renombrado. Se canceló para no modificar otra pista.');
                }

                const pathState = classifyFolderPlaylistRowPath(
                    current,
                    sourceDirectory,
                    targetRoot
                );
                if (pathState === 'target') continue;
                if (pathState === 'source') {
                    rowsNeedingReplacement.push(row);
                    continue;
                }
                throw new Error('Una referencia de playlist dejó de apuntar al origen y tampoco coincide con el destino. Se requiere revisar la playlist.');
            }

            playlistContentVersion = postRenameSnapshot.contentVersion;
            if (rowsNeedingReplacement.length > 0) {
                const removed = await sdk.playlist.removeTracks(
                    activePlaylistIndex,
                    rowsNeedingReplacement.map((row) => row.index),
                    playlistContentVersion
                );
                if (!removed || removed.success === false) {
                    throw new Error(removed?.error || 'El directorio cambió de nombre, pero no se pudieron actualizar las referencias anteriores.');
                }
                if (typeof removed.contentVersion !== 'string' || !removed.contentVersion) {
                    throw new Error('foobar2000 no devolvió contentVersion después de retirar las referencias anteriores.');
                }
                playlistContentVersion = removed.contentVersion;
                playlistContentVersion = await insertRows(
                    rowsNeedingReplacement,
                    true,
                    playlistContentVersion
                );
            }

            await refreshLibraryTree();
            const verified = await sdk.playlist.getTracks(
                activePlaylistIndex,
                0,
                playlistSnapshot.total
            );
            if (
                !verified
                || verified.success === false
                || !Array.isArray(verified.tracks)
                || verified.total !== playlistSnapshot.total
                || verified.tracks.length !== playlistSnapshot.total
            ) {
                throw new Error('No se pudo verificar la playlist después de renombrar la subcarpeta.');
            }

            for (const row of matchingRows) {
                const expectedPath = mapFolderDescendantPath(row.sourcePath, sourceDirectory, targetRoot);
                const current = verified.tracks.find((entry) => Number(entry.index) === row.index);
                const currentPaths = [current?.absolutePath, current?.path]
                    .filter((value) => typeof value === 'string' && value)
                    .map((value) => normalizeMediaPath(stripSubsongSuffix(value)));
                if (
                    !current
                    || !currentPaths.includes(normalizeMediaPath(expectedPath))
                    || normalizePlaylistSubsong(current.subsong) !== row.subsong
                ) {
                    throw new Error('Una o más referencias de playlist no coinciden con la nueva ruta física o el subsong original.');
                }
            }

            const selectionRestored = await sdk.playlist.setSelection(
                activePlaylistIndex,
                savedSelection,
                true
            );
            if (!selectionRestored || selectionRestored.success === false) {
                throw new Error(selectionRestored?.error || 'No se pudo restaurar la selección nativa.');
            }
            const focusRestored = await sdk.playlist.setFocused(
                activePlaylistIndex,
                savedFocus >= 0 ? savedFocus : (matchingRows[0]?.index ?? 0)
            );
            if (!focusRestored || focusRestored.success === false) {
                throw new Error(focusRestored?.error || 'No se pudo restaurar el foco de la playlist.');
            }

            await refreshPlaylist();
            transactionCommitted = true;
            try {
                recoveryManifest = await folderRenameRecoveryService.update(
                    recoveryManifestPath,
                    recoveryManifest,
                    {
                        state: 'completed',
                        phase: 'complete',
                        playlistContentVersion,
                        physicalNewPath: targetRoot
                    }
                );
            } catch (manifestError) {
                setActivityActionError(
                    'La subcarpeta se renombró y la playlist quedó sincronizada, pero no se pudo marcar el manifiesto como completado. Manifiesto: '
                    + recoveryManifestPath
                    + '. Detalle: '
                    + formatFileOperationError(manifestError)
                );
            }

            const refacetsNavigation = refacetsNavigationRef.current;
            if (typeof refacetsNavigation?.selectDirectoryByPath === 'function') {
                Promise.resolve(refacetsNavigation.selectDirectoryByPath(targetRoot))
                    .catch((navigationError) => {
                        setActivityActionError(
                            'La subcarpeta se renombró, pero ReFacets no pudo volver a seleccionarla: '
                            + formatFileOperationError(navigationError)
                        );
                    });
            }

            if (pausedForRename && playbackRow) {
                const newPlaybackPath = mapFolderDescendantPath(
                    playbackRow.sourcePath,
                    sourceDirectory,
                    targetRoot
                );
                const playResult = await sdk.playlist.playTrack(activePlaylistIndex, playbackRow.index);
                if (!playResult || playResult.success === false) {
                    throw new Error(playResult?.error || 'La subcarpeta se renombró, pero no se pudo reanudar la pista.');
                }
                await waitForSeekablePlaybackTrack(sdk, newPlaybackPath, playbackSubsong);
                if (playbackPosition > 0) {
                    const seekResult = await sdk.player.seek(playbackPosition);
                    if (seekResult?.success === false) throw new Error(seekResult.error || 'No se pudo restaurar la posición.');
                }
                if (playbackSnapshot.state === 'paused') {
                    const pauseResult = await sdk.player.pause();
                    if (pauseResult?.success === false) throw new Error(pauseResult.error || 'No se pudo restaurar el estado pausado.');
                }
            }

            setRenameSubfolderRequest(null);
            setRenameSubfolderMaps(null);
            setRenameSubfolderMapErrors({});
            setRenameSubfolderError('');
            setActivityActionError('');
            return true;
        } catch (error) {
            if (!physicalRenameCompleted && recoveryManifestPath && recoveryManifest) {
                try {
                    const [sourceAfterAttempt, targetAfterAttempt] = await Promise.all([
                        sdk.file.getInfo(sourceDirectory),
                        sdk.file.getInfo(targetDirectory)
                    ]);
                    if (
                        !sourceAfterAttempt
                        || sourceAfterAttempt.success === false
                        || typeof sourceAfterAttempt.exists !== 'boolean'
                        || !targetAfterAttempt
                        || targetAfterAttempt.success === false
                        || typeof targetAfterAttempt.exists !== 'boolean'
                    ) {
                        throw new Error('El host no devolvió un estado fiable del origen y el destino.');
                    }

                    if (sourceAfterAttempt.exists === false && targetAfterAttempt.exists === true) {
                        // file.rename may have completed while its response was lost.
                        physicalRenameCompleted = true;
                        physicalRenameResponse = {
                            success: true,
                            oldPath: sourceDirectory,
                            newPath: targetDirectory
                        };
                        recoveryManifest = await folderRenameRecoveryService.update(
                            recoveryManifestPath,
                            recoveryManifest,
                            {
                                state: 'renamed',
                                phase: 'physical-rename-inferred-after-error',
                                physicalNewPath: targetDirectory,
                                originalError: formatFileOperationError(error)
                            }
                        );
                    } else if (!(sourceAfterAttempt.exists === true && targetAfterAttempt.exists === false)) {
                        throw new Error('El origen y el destino no permiten confirmar si el directorio cambió de nombre.');
                    }
                } catch (inspectionError) {
                    let manifestError = null;
                    try {
                        recoveryManifest = await folderRenameRecoveryService.update(
                            recoveryManifestPath,
                            recoveryManifest,
                            {
                                state: 'recovery-required',
                                phase: 'physical-rename-outcome-unknown',
                                physicalNewPath: 'unknown',
                                originalError: formatFileOperationError(error),
                                inspectionError: formatFileOperationError(inspectionError)
                            }
                        );
                    } catch (failure) {
                        manifestError = failure;
                    }

                    setRenameSubfolderError(
                        'No se pudo confirmar si el directorio cambió de nombre. La reproducción permanece detenida para evitar abrir una ruta incorrecta. '
                        + 'Origen: ' + sourceDirectory
                        + '. Destino: ' + targetDirectory
                        + '. Manifiesto: ' + recoveryManifestPath
                        + '. Error: ' + formatFileOperationError(inspectionError)
                        + (manifestError
                            ? '. No se pudo actualizar el manifiesto: ' + formatFileOperationError(manifestError)
                            : '')
                    );
                    return false;
                }
            }

            if (transactionCommitted) {
                setRenameSubfolderRequest(null);
                setActivityActionError(
                    'La subcarpeta se renombró correctamente, pero no se pudo restaurar la reproducción: '
                    + formatFileOperationError(error)
                );
                return false;
            }

            if (physicalRenameCompleted) {
                try {
                    const targetRoot = physicalRenameResponse?.newPath || targetDirectory;
                    const rollbackSnapshot = await sdk.playlist.getTracks(
                        activePlaylistIndex,
                        0,
                        playlistSnapshot.total
                    );
                    if (
                        !rollbackSnapshot
                        || rollbackSnapshot.success === false
                        || !Array.isArray(rollbackSnapshot.tracks)
                        || rollbackSnapshot.total !== (
                            playlistSnapshot.total
                            - rowsNeedingReplacement.length
                            + insertedReplacementRows.length
                        )
                        || rollbackSnapshot.tracks.length !== rollbackSnapshot.total
                        || typeof rollbackSnapshot.contentVersion !== 'string'
                        || !rollbackSnapshot.contentVersion
                    ) {
                        throw new Error('No se pudo obtener una instantánea válida de la playlist para revertir el renombrado.');
                    }

                    const relativeIdentity = (path, root) => {
                        const normalizedPath = normalizeMediaPath(stripSubsongSuffix(path || ''));
                        const normalizedRoot = normalizeMediaPath(root || '');
                        if (!isPathWithinDirectory(normalizedPath, normalizedRoot)) return '';
                        return normalizedPath === normalizedRoot
                            ? ''
                            : normalizedPath.slice(normalizedRoot.length).replace(/^[\\]+/, '');
                    };
                    const signatureForOriginalRow = (row) => (
                        relativeIdentity(row.sourcePath, sourceDirectory)
                        + '::'
                        + String(row.subsong)
                    );
                    const expectedSignatures = new Map();
                    matchingRows.forEach((row) => {
                        const signature = signatureForOriginalRow(row);
                        expectedSignatures.set(signature, (expectedSignatures.get(signature) || 0) + 1);
                    });
                    rowsNeedingReplacement.forEach((row) => {
                        const signature = signatureForOriginalRow(row);
                        expectedSignatures.set(signature, (expectedSignatures.get(signature) || 0) - 1);
                    });
                    insertedReplacementRows.forEach((row) => {
                        const signature = signatureForOriginalRow(row);
                        expectedSignatures.set(signature, (expectedSignatures.get(signature) || 0) + 1);
                    });

                    const currentFolderRows = [];
                    const actualSignatures = new Map();
                    for (const current of rollbackSnapshot.tracks) {
                        const pathState = classifyFolderPlaylistRowPath(
                            current,
                            sourceDirectory,
                            targetRoot
                        );
                        if (pathState === 'other') continue;

                        const currentPath = [current.absolutePath, current.path]
                            .filter((value) => typeof value === 'string' && value)
                            .find((value) => isPathWithinDirectory(value, pathState === 'target' ? targetRoot : sourceDirectory));
                        const signature = relativeIdentity(
                            currentPath,
                            pathState === 'target' ? targetRoot : sourceDirectory
                        ) + '::' + String(normalizePlaylistSubsong(current.subsong));
                        if (!signature || !expectedSignatures.has(signature)) {
                            throw new Error('La playlist contiene una referencia inesperada dentro del directorio durante el rollback.');
                        }
                        currentFolderRows.push({ index: Number(current.index), signature });
                        actualSignatures.set(signature, (actualSignatures.get(signature) || 0) + 1);
                    }

                    const expectedFolderCount = Array.from(expectedSignatures.values())
                        .reduce((sum, count) => sum + Math.max(0, count), 0);
                    if (
                        currentFolderRows.length !== expectedFolderCount
                        || Array.from(expectedSignatures.entries()).some(([signature, count]) => (
                            (actualSignatures.get(signature) || 0) !== Math.max(0, count)
                        ))
                    ) {
                        throw new Error('La cantidad o identidad de las referencias del directorio cambió fuera de la transacción. No se sobrescribirá la playlist.');
                    }

                    playlistContentVersion = rollbackSnapshot.contentVersion;
                    if (currentFolderRows.length > 0) {
                        const removed = await sdk.playlist.removeTracks(
                            activePlaylistIndex,
                            currentFolderRows.map((row) => row.index),
                            playlistContentVersion
                        );
                        if (!removed || removed.success === false || !removed.contentVersion) {
                            throw new Error(removed?.error || 'No se pudieron retirar las referencias del directorio durante el rollback.');
                        }
                        playlistContentVersion = removed.contentVersion;
                    }

                    const originalName = sourceDirectory.split(/[\\/]/).filter(Boolean).pop();
                    const rollback = await sdk.file.rename(targetRoot, originalName);
                    if (!rollback || rollback.success === false) {
                        throw new Error(rollback?.error || 'No se pudo restaurar el nombre original de la carpeta.');
                    }
                    rollbackCompleted = true;
                    recoveryManifest = await folderRenameRecoveryService.update(
                        recoveryManifestPath,
                        recoveryManifest,
                        {
                            state: 'rolling-back',
                            phase: 'physical-rename-restored',
                            physicalNewPath: sourceDirectory
                        }
                    );

                    // Restore the complete original set, not only the rows that were
                    // manually reinserted. This also recovers a partially failed batch.
                    if (matchingRows.length > 0) {
                        playlistContentVersion = await insertRows(
                            matchingRows,
                            false,
                            playlistContentVersion
                        );
                    }

                    await refreshLibraryTree();
                    await refreshPlaylist();
                    const refacetsNavigation = refacetsNavigationRef.current;
                    if (typeof refacetsNavigation?.selectDirectoryByPath === 'function') {
                        Promise.resolve(refacetsNavigation.selectDirectoryByPath(sourceDirectory))
                            .catch((navigationError) => {
                                console.warn('[Rename Subfolder] ReFacets could not restore the original selection after rollback.', navigationError);
                            });
                    }

                    const restoredSnapshot = await sdk.playlist.getTracks(
                        activePlaylistIndex,
                        0,
                        playlistSnapshot.total
                    );
                    if (
                        !restoredSnapshot
                        || restoredSnapshot.success === false
                        || !Array.isArray(restoredSnapshot.tracks)
                        || restoredSnapshot.total !== playlistSnapshot.total
                        || restoredSnapshot.tracks.length !== playlistSnapshot.total
                    ) {
                        throw new Error('No se pudo verificar el número de filas original después del rollback.');
                    }
                    for (const row of matchingRows) {
                        const current = restoredSnapshot.tracks.find((entry) => Number(entry.index) === row.index);
                        if (
                            !current
                            || !playlistRowReferencesPhysicalPath(current, sourceDirectory)
                            || normalizePlaylistSubsong(current.subsong) !== row.subsong
                        ) {
                            throw new Error('El rollback no restauró todas las referencias originales de la subcarpeta.');
                        }
                    }

                    const restoreSelection = await sdk.playlist.setSelection(
                        activePlaylistIndex,
                        savedSelection,
                        true
                    );
                    if (!restoreSelection || restoreSelection.success === false) {
                        throw new Error(restoreSelection?.error || 'El directorio volvió a su nombre original, pero falló la selección.');
                    }
                    const restoreFocus = await sdk.playlist.setFocused(
                        activePlaylistIndex,
                        savedFocus >= 0 ? savedFocus : (matchingRows[0]?.index ?? 0)
                    );
                    if (!restoreFocus || restoreFocus.success === false) {
                        throw new Error(restoreFocus?.error || 'El directorio volvió a su nombre original, pero falló el foco.');
                    }

                    recoveryManifest = await folderRenameRecoveryService.update(
                        recoveryManifestPath,
                        recoveryManifest,
                        {
                            state: 'rolled-back',
                            phase: 'complete',
                            physicalNewPath: sourceDirectory,
                            playlistContentVersion
                        }
                    );
                } catch (rollbackError) {
                    let manifestError = null;
                    try {
                        if (recoveryManifestPath && recoveryManifest) {
                            recoveryManifest = await folderRenameRecoveryService.update(
                                recoveryManifestPath,
                                recoveryManifest,
                                {
                                    state: 'recovery-required',
                                    phase: 'rollback-failed',
                                    physicalNewPath: rollbackCompleted
                                        ? sourceDirectory
                                        : (physicalRenameResponse?.newPath || targetDirectory),
                                    originalError: formatFileOperationError(error),
                                    rollbackError: formatFileOperationError(rollbackError),
                                    playlistContentVersion
                                }
                            );
                        }
                    } catch (failure) {
                        manifestError = failure;
                    }
                    setRenameSubfolderError(
                        'El renombrado requiere recuperación manual. Origen: '
                        + sourceDirectory
                        + '. Destino: '
                        + targetDirectory
                        + '. Manifiesto: '
                        + (recoveryManifestPath || 'no disponible')
                        + '. Detalle del rollback: '
                        + formatFileOperationError(rollbackError)
                        + (manifestError
                            ? '. No se pudo actualizar el manifiesto: ' + formatFileOperationError(manifestError)
                            : '')
                    );
                    return false;
                }
            }

            if (pausedForRename && (!physicalRenameCompleted || rollbackCompleted) && playbackRow) {
                try {
                    const resume = await sdk.playlist.playTrack(activePlaylistIndex, playbackRow.index);
                    if (!resume || resume.success === false) {
                        throw new Error(resume?.error || 'No se pudo reanudar la pista original.');
                    }
                    await waitForSeekablePlaybackTrack(sdk, playbackRow.sourcePath, playbackSubsong);
                    if (playbackPosition > 0) {
                        const seek = await sdk.player.seek(playbackPosition);
                        if (seek?.success === false) throw new Error(seek.error || 'No se pudo restaurar el seek original.');
                    }
                    if (playbackSnapshot?.state === 'paused') await sdk.player.pause();
                } catch (resumeError) {
                    setRenameSubfolderError(formatFileOperationError(
                        resumeError,
                        'No se pudo restaurar la reproducción original.'
                    ));
                }
            }

            if (!physicalRenameCompleted && recoveryManifestPath && recoveryManifest) {
                try {
                    recoveryManifest = await folderRenameRecoveryService.update(
                        recoveryManifestPath,
                        recoveryManifest,
                        {
                            state: 'cancelled',
                            phase: 'cancelled-before-physical-rename',
                            originalError: formatFileOperationError(error)
                        }
                    );
                } catch (manifestError) {
                    console.warn('[Rename Subfolder] Could not mark the unused recovery manifest as cancelled.', manifestError);
                }
            }
            setRenameSubfolderError((current) => current || formatFileOperationError(error, 'No se pudo renombrar la subcarpeta.'));
            return false;
        } finally {
            setRenameSubfolderBusy(false);
        }
    };

    const handleEnumerationExecute = async () => {
        const pendingPreview = enumerationPreview;
        if (!pendingPreview || enumerationOperationRef.current || enumerationBusy) return;

        enumerationOperationRef.current = true;
        setEnumerationBusy(true);
        setEnumerationError('');
        setEnumerationProgress({
            phase: 'validating',
            completed: 0,
            total: pendingPreview.count,
            message: 'Comprobando que la vista previa siga vigente'
        });

        const activeGuid = activePlaylistGuid;
        const activePlaylistIndex = getPlaylistIndex(activeGuid);
        const savedSelection = selectedIndices.slice();
        const savedFocus = focusedItem;
        const sdk = getFooSdk();
        let transactionResult = null;
        let playbackSnapshot = null;
        let playbackChange = null;
        let playbackPosition = 0;
        let playbackWasStopped = false;
        let safeToResumeOriginal = false;

        const reportProgress = (payload) => {
            setEnumerationProgress(payload);
        };

        const restorePlaylistViewState = async () => {
            if (activePlaylistIndex < 0) return;
            if (typeof sdk.playlist.setSelection === 'function' && savedSelection.length > 0) {
                const response = await sdk.playlist.setSelection(activePlaylistIndex, savedSelection, true);
                if (!response || response.success === false) {
                    throw new Error(response?.error || 'No se pudo restaurar la selección de la playlist.');
                }
            }
            if (typeof sdk.playlist.setFocused === 'function' && savedFocus >= 0) {
                const response = await sdk.playlist.setFocused(activePlaylistIndex, savedFocus);
                if (!response || response.success === false) {
                    throw new Error(response?.error || 'No se pudo restaurar el foco de la playlist.');
                }
            }
        };

        const restorePlayback = async (path, rowIndex, subsong, state, position) => {
            if (!path || !Number.isInteger(rowIndex) || rowIndex < 0) {
                throw new Error('No se pudo identificar la fila para reanudar la reproducción.');
            }
            const playResponse = await sdk.playlist.playTrack(activePlaylistIndex, rowIndex);
            if (!playResponse || playResponse.success === false) {
                throw new Error(playResponse?.error || 'foobar2000 no pudo reanudar la pista después de enumerar.');
            }
            await waitForSeekablePlaybackTrack(sdk, path, subsong);
            if (position > 0) {
                const seekResponse = await sdk.player.seek(position);
                if (!seekResponse || seekResponse.success === false) {
                    throw new Error(seekResponse?.error || 'No se pudo restaurar la posición de reproducción.');
                }
            }
            if (state === 'paused') {
                const pauseResponse = await sdk.player.pause();
                if (!pauseResponse || pauseResponse.success === false) {
                    throw new Error(pauseResponse?.error || 'No se pudo restaurar el estado pausado.');
                }
            }
        };

        const readCurrentPlaylistSnapshot = async () => {
            const tracks = [];
            let start = 0;
            let total = 0;
            let contentVersion = '';
            do {
                const page = await invoke('playlist.getTracks', {
                    playlistGuid: activeGuid,
                    start,
                    count: 200,
                    formats: PLAYLIST_FORMATS
                });
                if (page.playlistGuid !== activeGuid
                    || !Array.isArray(page.tracks)
                    || typeof page.contentVersion !== 'string'
                    || !page.contentVersion) {
                    throw new Error('No se pudo obtener una instantánea verificable de la playlist.');
                }
                if (contentVersion && contentVersion !== page.contentVersion) {
                    throw new Error('La playlist cambió durante la lectura de sus filas. No se utilizarán índices desactualizados.');
                }
                contentVersion = page.contentVersion;
                total = Math.max(0, Number(page.total) || 0);
                tracks.push(...page.tracks);
                if (page.tracks.length === 0) break;
                start += page.tracks.length;
            } while (start < total);

            if (tracks.length !== total) {
                throw new Error('La lectura de la playlist quedó incompleta; no se utilizarán índices desactualizados.');
            }
            return { tracks, contentVersion };
        };

        try {
            if (!activeGuid || activePlaylistIndex < 0 || pendingPreview.playlistGuid !== activeGuid) {
                throw new Error('La playlist activa cambió desde que se abrió la vista previa. Vuelve a generarla.');
            }
            if (!sdk?.playlist?.removeTracks || !sdk?.playlist?.insertTracks
                || !sdk?.playlist?.playTrack || !sdk?.player?.getState) {
                throw new Error('El SDK de foobar2000 no ofrece todas las operaciones necesarias para aplicar la enumeración.');
            }

            const contextIdentity = pendingPreview.contextItem;
            const contextItem = items.find((row) =>
                Number(row.index) === Number(contextIdentity?.index)
                && String(row.handle || '') === String(contextIdentity?.handle || '')
                && normalizeMediaPath(row.absolutePath || row.path) === normalizeMediaPath(
                    contextIdentity?.absolutePath || contextIdentity?.path
                )
            );
            if (!contextItem) {
                throw new Error('La pista contextual ya no corresponde a la playlist actual. Vuelve a generar la vista previa.');
            }

            const freshAnalysis = analyzeFolderEnumeration(contextItem, items, {
                orderModified: isFolderPlaylistOrderModified(contextItem)
            });
            const freshPreview = buildEnumerationPreview(freshAnalysis, pendingPreview.action);
            const signature = (value) => JSON.stringify(value.changes.map((entry) => ({
                path: normalizeMediaPath(entry.path),
                newName: entry.newName,
                targetPath: normalizeMediaPath(entry.targetPath),
                rows: entry.rows.map((row) => ({
                    index: row.index,
                    subsong: row.subsong,
                    handle: row.handle
                }))
            })));
            if (signature(freshPreview) !== signature(pendingPreview)) {
                throw new Error('La playlist o los nombres cambiaron después de abrir la vista previa. Vuelve a revisarla.');
            }

            const currentRowsByIndex = new Map(items.map((row) => [Number(row.index), row]));
            for (const entry of freshPreview.changes) {
                if (!entry.rows.length) {
                    throw new Error('No hay una fila válida de playlist asociada a "' + entry.oldName + '".');
                }
                for (const identity of entry.rows) {
                    const liveRow = currentRowsByIndex.get(Number(identity.index));
                    if (!liveRow
                        || normalizeMediaPath(liveRow.absolutePath || liveRow.path) !== normalizeMediaPath(entry.path)
                        || (identity.handle && String(liveRow.handle || '') !== identity.handle)
                        || (Number(liveRow.subsong) || 0) !== identity.subsong) {
                        throw new Error('La identidad de la fila ' + identity.index + ' cambió. No se renombrará ningún archivo.');
                    }
                }
            }

            setEnumerationProgress({
                phase: 'preparing-playback',
                completed: 0,
                total: 1,
                message: 'Consultando la pista actual'
            });
            playbackSnapshot = await readFileOperationPlaybackSnapshot(sdk, playbackController);
            const activePlayingRow = items.find((row) => Number(row.index) === Number(playingItemIndex));
            const currentPlaybackPath = playbackSnapshot.currentTrackPath
                || activePlayingRow?.absolutePath
                || activePlayingRow?.path
                || '';
            const normalizedPlaybackPath = normalizeMediaPath(stripSubsongSuffix(currentPlaybackPath));
            const affectedPlaybackEntry = freshPreview.changes.find((entry) =>
                normalizeMediaPath(entry.path) === normalizedPlaybackPath
            );

            if (playbackSnapshot.state !== 'stopped' && affectedPlaybackEntry) {
                const positionResponse = await sdk.player.getPosition();
                if (!positionResponse || positionResponse.success === false) {
                    throw new Error(positionResponse?.error || 'No se pudo guardar la posición de reproducción.');
                }
                const positionPath = normalizeMediaPath(stripSubsongSuffix(
                    positionResponse.path || currentPlaybackPath
                ));
                if (normalizedPlaybackPath && positionPath && positionPath !== normalizedPlaybackPath) {
                    throw new Error(
                        'La pista activa cambió entre las consultas del reproductor. '
                        + 'No se modificará la enumeración para evitar reanudar otra canción.'
                    );
                }
                const positionSubsong = Number.isInteger(Number(positionResponse.subsong))
                    ? Number(positionResponse.subsong)
                    : 0;
                const playbackItem = findPlaybackPlaylistRow(
                    items,
                    positionResponse.path || currentPlaybackPath,
                    positionSubsong,
                    playingItemIndex,
                    playbackSnapshot.currentTrackHandle
                );
                if (!playbackItem) {
                    throw new Error(
                        'No se pudo asociar la pista activa con una fila única de la playlist. '
                        + 'No se modificará la enumeración ni se elegirá otra canción para reanudar.'
                    );
                }
                const playbackRow = affectedPlaybackEntry.rows.find((row) => (
                    row.index === Number(playbackItem.index)
                    && row.subsong === positionSubsong
                    && (!row.handle || !playbackItem.handle || row.handle === playbackItem.handle)
                ));
                if (!playbackRow) {
                    throw new Error(
                        'La fila de la pista activa no coincide con la carpeta que se va a enumerar. '
                        + 'No se modificará ningún archivo.'
                    );
                }
                playbackPosition = Number.isFinite(Number(positionResponse.position))
                    ? Math.max(0, Number(positionResponse.position))
                    : 0;
                playbackChange = {
                    sourcePath: affectedPlaybackEntry.path,
                    targetPath: affectedPlaybackEntry.targetPath,
                    rowIndex: Number(playbackItem.index),
                    handle: String(playbackItem.handle || ''),
                    subsong: positionSubsong,
                    state: playbackSnapshot.state
                };
                await stopPlaybackAndWaitForRelease(sdk);
                playbackWasStopped = true;
            }
            reportProgress({
                phase: 'preparing-playback',
                completed: 1,
                total: 1,
                message: playbackWasStopped
                    ? 'La pista afectada se detuvo y liberó correctamente'
                    : 'La reproducción no necesita detenerse'
            });

            const playlistBaselineSnapshot = await readCurrentPlaylistSnapshot();
            if (playlistBaselineSnapshot.tracks.length !== items.length) {
                throw new Error('La playlist cambió de tamaño antes del renombrado. Vuelve a generar la vista previa.');
            }
            const baselineRowsByIndex = new Map(playlistBaselineSnapshot.tracks.map((row) => [Number(row.index), row]));
            for (const entry of freshPreview.changes) {
                for (const identity of entry.rows) {
                    const baselineRow = baselineRowsByIndex.get(Number(identity.index));
                    if (!baselineRow
                        || normalizeMediaPath(baselineRow.absolutePath || baselineRow.path) !== normalizeMediaPath(entry.path)
                        || (identity.handle && String(baselineRow.handle || '') !== identity.handle)
                        || (Number(baselineRow.subsong) || 0) !== identity.subsong) {
                        throw new Error('La playlist cambió antes de guardar la secuencia original. No se renombrará ningún archivo.');
                    }
                }
            }

            transactionResult = await executeEnumerationTransaction(sdk, freshPreview, {
                playlistGuid: activeGuid,
                playlistIndex: activePlaylistIndex,
                playlistName: playlists.find((playlist) => playlist.guid === activeGuid)?.name || '',
                playlistTrackCount: playlistBaselineSnapshot.tracks.length,
                onProgress: reportProgress
            });
            if (transactionResult.state !== 'files-renamed') {
                throw new Error('El motor de renombrado no confirmó la actualización de los nombres.');
            }

            // Reconcile using the current playlist snapshot; never reuse the
            // preview's numeric indices after the filesystem rename.
            const playlistSnapshot = await readCurrentPlaylistSnapshot();
            const resolvedPlaylistRows = resolveEnumerationPlaylistRows(
                transactionResult.manifest.items,
                playlistSnapshot.tracks,
                {
                    allowMissing: true,
                    originalPlaylistTrackCount: transactionResult.manifest.playlistTrackCount
                }
            );
            await replaceEnumerationPlaylistRows(
                sdk,
                activeGuid,
                resolvedPlaylistRows.manifestItems,
                {
                    contentVersion: playlistSnapshot.contentVersion,
                    alreadyUpdatedIndices: resolvedPlaylistRows.alreadyUpdatedIndices,
                    originalPlaylistTrackCount: transactionResult.manifest.playlistTrackCount,
                    readPlaylistSnapshot: readCurrentPlaylistSnapshot,
                    onProgress: reportProgress
                }
            );

            reportProgress({
                phase: 'refreshing-library',
                completed: 0,
                total: 1,
                message: 'Actualizando Media Library'
            });
            const libraryResponse = await sdk.library.refresh();
            if (!libraryResponse || libraryResponse.success === false) {
                throw new Error(libraryResponse?.error || 'Los nombres cambiaron, pero Media Library no pudo actualizarse.');
            }

            const refreshedItems = await refreshPlaylist();
            const refreshedResolvedRows = resolveEnumerationPlaylistRows(
                transactionResult.manifest.items,
                refreshedItems,
                {
                    allowMissing: true,
                    originalPlaylistTrackCount: transactionResult.manifest.playlistTrackCount
                }
            );
            const expectedUpdatedRows = transactionResult.manifest.items.reduce(
                (total, file) => total + (Array.isArray(file.rows) ? file.rows.length : 0),
                0
            );
            if (refreshedResolvedRows.missingRows.length > 0
                || refreshedResolvedRows.alreadyUpdatedIndices.length !== expectedUpdatedRows) {
                throw new Error('La playlist no refleja el destino en todas las filas afectadas después de actualizar las referencias.');
            }
            if (playbackWasStopped && playbackChange) {
                const refreshedPlaybackRow = findPlaybackPlaylistRow(
                    refreshedItems,
                    playbackChange.targetPath,
                    playbackChange.subsong,
                    playbackChange.rowIndex,
                    playbackChange.handle
                );
                if (!refreshedPlaybackRow) {
                    throw new Error('No se pudo volver a identificar la fila de reproducción después de sincronizar la playlist.');
                }
                playbackChange.rowIndex = Number(refreshedPlaybackRow.index);
            }

            await restorePlaylistViewState();
            await markEnumerationTransactionCommitted(sdk, transactionResult.manifestPath);
            commitPlaylistOrderChanges();

            if (playbackWasStopped && playbackChange) {
                reportProgress({
                    phase: 'restoring-playback',
                    completed: 0,
                    total: 1,
                    currentFile: playbackChange.targetPath,
                    message: 'Reanudando la pista con su posición anterior'
                });
                try {
                    await restorePlayback(
                        playbackChange.targetPath,
                        playbackChange.rowIndex,
                        playbackChange.subsong,
                        playbackChange.state,
                        playbackPosition
                    );
                    reportProgress({
                        phase: 'restoring-playback',
                        completed: 1,
                        total: 1,
                        currentFile: playbackChange.targetPath,
                        message: 'Reproducción restaurada'
                    });
                } catch (playbackError) {
                    setActivityActionError(
                        'Enumeración aplicada; no se pudo restaurar la reproducción: '
                        + formatFileOperationError(playbackError)
                    );
                }
            }

            setEnumerationError('');
            setEnumerationPreview(null);
            reportProgress({
                phase: 'complete',
                completed: 1,
                total: 1,
                message: 'Enumeración aplicada correctamente'
            });
        } catch (error) {
            const getEnumerationTraceback = (failure) => {
                const tracebacks = [];
                const visited = new Set();
                let current = failure;
                while (current && !visited.has(current)) {
                    visited.add(current);
                    tracebacks.push(String(
                        current.stack
                        || ((current.name || 'Error') + ': ' + (current.message || String(current)))
                    ));
                    current = current.cause;
                }
                return tracebacks.join('\nCaused by:\n');
            };
            let failureReport = formatFileOperationError(error, 'No se pudo aplicar la enumeración.')
                + '\n\nTraceback:\n' + getEnumerationTraceback(error);
            // Publish the original failure as soon as rollback starts, so the
            // diagnostic is visible during name restoration, not only afterward.
            setEnumerationError(failureReport);
            if (transactionResult && ['files-renamed', 'completed'].includes(transactionResult.state)) {
                try {
                    reportProgress({
                        phase: 'rollback',
                        completed: 0,
                        total: transactionResult.changedFiles,
                        message: 'La sincronización falló; revirtiendo los nombres de archivo'
                    });
                    await rollbackCompletedEnumerationTransaction(
                        sdk,
                        transactionResult.manifestPath,
                        { onProgress: reportProgress }
                    );
                    // The file rollback may cause foobar2000 to remove or rewrite
                    // playlist references. Re-read the whole playlist and calculate
                    // each surviving row's current index before restoring anything.
                    const rollbackSnapshot = await readCurrentPlaylistSnapshot();
                    const rollbackRows = resolveEnumerationPlaylistRows(
                        transactionResult.manifest.items,
                        rollbackSnapshot.tracks,
                        {
                            allowMissing: true,
                            originalPlaylistTrackCount: transactionResult.manifest.playlistTrackCount
                        }
                    );
                    const pendingPathRestores = rollbackRows.manifestItems.flatMap((file) =>
                        file.rows
                            .filter((row) => row.missing
                                || row.currentPath === normalizeMediaPath(file.targetPath))
                            .map((row) => ({
                                index: row.missing ? row.index : row.currentIndex,
                                originalIndex: row.index,
                                handle: row.handle,
                                sourcePath: file.sourcePath,
                                targetPath: file.targetPath,
                                subsong: row.subsong,
                                removed: true,
                                inserted: !row.missing
                            }))
                    );
                    if (pendingPathRestores.length > 0) {
                        await restoreEnumerationPlaylistRows(
                            sdk,
                            activeGuid,
                            pendingPathRestores,
                            {
                                contentVersion: rollbackSnapshot.contentVersion,
                                originalPlaylistTrackCount: transactionResult.manifest.playlistTrackCount,
                                readPlaylistSnapshot: readCurrentPlaylistSnapshot,
                                onProgress: reportProgress
                            }
                        );
                    }
                    const verifiedRollbackSnapshot = await readCurrentPlaylistSnapshot();
                    const verifiedRollbackRows = resolveEnumerationPlaylistRows(
                        transactionResult.manifest.items,
                        verifiedRollbackSnapshot.tracks,
                        {
                            allowMissing: true,
                            originalPlaylistTrackCount: transactionResult.manifest.playlistTrackCount
                        }
                    );
                    if (verifiedRollbackRows.missingRows.length > 0
                        || verifiedRollbackRows.alreadyUpdatedIndices.length > 0) {
                        throw new Error('La playlist todavía no contiene todas las referencias originales después del rollback.');
                    }

                    const libraryRestore = await sdk.library.refresh();
                    if (!libraryRestore || libraryRestore.success === false) {
                        throw new Error(libraryRestore?.error || 'No se pudo actualizar Media Library después del rollback.');
                    }
                    const restoredItems = await refreshPlaylist();
                    if (playbackWasStopped && playbackChange) {
                        const restoredPlaybackRow = findPlaybackPlaylistRow(
                            restoredItems,
                            playbackChange.sourcePath,
                            playbackChange.subsong,
                            playbackChange.rowIndex,
                            playbackChange.handle
                        );
                        if (!restoredPlaybackRow) {
                            throw new Error('No se pudo volver a identificar la fila original de reproducción después del rollback.');
                        }
                        playbackChange.rowIndex = Number(restoredPlaybackRow.index);
                    }
                    await restorePlaylistViewState();
                    await markEnumerationRecoveryCommitted(sdk, transactionResult.manifestPath);
                    safeToResumeOriginal = true;
                } catch (rollbackError) {
                    const originalTraceback = getEnumerationTraceback(error);
                    const rollbackTraceback = getEnumerationTraceback(rollbackError);
                    error = new Error(
                        'La enumeración no pudo sincronizar la playlist y la recuperación requiere atención. '
                        + formatFileOperationError(error)
                        + ' Recuperación: '
                        + formatFileOperationError(rollbackError)
                    );
                    error.code = 'ENUMERATION_RECOVERY_REQUIRED';
                    failureReport = formatFileOperationError(error)
                        + '\n\nTraceback original:\n' + originalTraceback
                        + '\n\nTraceback de rollback:\n' + rollbackTraceback;
                    setEnumerationError(failureReport);
                }
            } else if (error?.code === 'ENUMERATION_ROLLED_BACK') {
                safeToResumeOriginal = true;
            } else if (!transactionResult && error?.code !== 'ENUMERATION_RECOVERY_REQUIRED') {
                safeToResumeOriginal = true;
            }

            if (playbackWasStopped && playbackChange && safeToResumeOriginal) {
                try {
                    await restorePlayback(
                        playbackChange.sourcePath,
                        playbackChange.rowIndex,
                        playbackChange.subsong,
                        playbackChange.state,
                        playbackPosition
                    );
                } catch (resumeError) {
                    error = new Error(
                        formatFileOperationError(error)
                        + ' Además, no se pudo reanudar la pista original: '
                        + formatFileOperationError(resumeError)
                    );
                    failureReport = formatFileOperationError(error)
                        + '\n\nTraceback:\n' + getEnumerationTraceback(error)
                        + '\n\nTraceback de reanudación:\n' + getEnumerationTraceback(resumeError);
                }
            }

            setEnumerationError(failureReport);
        } finally {
            setEnumerationBusy(false);
            enumerationOperationRef.current = false;
        }
    };

    const handleExecuteBulkCutPastePreview = async (result) => {
        const preview = bulkCutPastePreview;
        const selection = cutSelection;
        if (!preview || !selection || bulkCutPasteBusy) return;
        if (!result?.canProceed || !Array.isArray(result.readyRows) || result.readyRows.length === 0) {
            setBulkCutPasteError('No hay archivos listos para mover.');
            return;
        }
        if (activePlaylistGuid !== preview.targetPlaylistGuid
            || !isMediaLibrarySelectionPlaylist(preview.targetPlaylistGuid)) {
            setBulkCutPasteError('La playlist de destino cambió. Cierra la vista previa y vuelve a ejecutar Paste Selection.');
            return;
        }

        const confirmation = await requestConfirmation({
            title: 'Confirmar Cut/Paste masivo',
            message: 'Se moverán ' + result.readyRows.length + ' archivo(s) físico(s) a la carpeta de destino. '
                + result.blockedRows.length + ' archivo(s) bloqueado(s) permanecerán en origen. '
                + 'La operación conserva un manifiesto y ejecuta rollback ante errores.',
            details: preview.targetDirectory,
            confirmLabel: 'Mover archivos',
            cancelLabel: 'Cancelar',
            danger: true
        });
        if (!confirmation) return;
        if (activePlaylistGuidRef.current !== targetPlaylistGuid
            || !isMediaLibrarySelectionPlaylist(targetPlaylistGuid)
            || cutSelectionRef.current !== selection) {
            setBulkCutPasteError(
                'La playlist o la selección Cut cambió durante la confirmación. '
                + 'Vuelve a generar la vista previa antes de mover archivos.'
            );
            return;
        }

        setBulkCutPasteBusy(true);
        setBulkCutPasteError('');
        setBulkCutPasteProgress({
            phase: 'validating',
            completed: 0,
            total: result.readyRows.length,
            message: 'Comprobando playlist, reproducción y volumen'
        });

        let sdk;
        const sourcePlaylistGuid = String(preview.sourcePlaylistGuid || '');
        const sourceIsLibraryViewer = preview.sourceIsLibraryViewer === true;
        const sourcePlaylistIndex = getPlaylistIndex(sourcePlaylistGuid);
        const targetPlaylistGuid = String(preview.targetPlaylistGuid || '');
        const targetPlaylistIndex = getPlaylistIndex(targetPlaylistGuid);
        let sourcePlaylistSnapshot = null;
        let transactionResult = null;
        let playbackChange = null;
        let playbackPosition = 0;
        let playbackWasStopped = false;
        let syncResult = null;
        let rollbackSucceeded = false;
        const readyFiles = result.readyRows.map((row) => preview.files.find((file) =>
            normalizeMediaPath(file.path) === normalizeMediaPath(row.sourcePath)
        )).filter(Boolean);

        const reportProgress = (payload) => setBulkCutPasteProgress(payload);
        const readPlaylistSnapshot = async (playlistGuid) => {
            const tracks = [];
            let start = 0;
            let total = 0;
            let contentVersion = '';
            do {
                const page = await invoke('playlist.getTracks', {
                    playlistGuid,
                    start,
                    count: 200,
                    formats: PLAYLIST_FORMATS
                });
                if (page.playlistGuid !== playlistGuid
                    || !Array.isArray(page.tracks)
                    || typeof page.contentVersion !== 'string'
                    || !page.contentVersion) {
                    throw new Error('No se pudo obtener una instantánea verificable de la playlist ' + playlistGuid + '.');
                }
                if (contentVersion && contentVersion !== page.contentVersion) {
                    throw new Error('La playlist cambió durante su lectura; no se usarán índices desactualizados.');
                }
                contentVersion = page.contentVersion;
                total = Math.max(0, Number(page.total) || 0);
                tracks.push(...page.tracks);
                if (page.tracks.length === 0) break;
                start += page.tracks.length;
            } while (start < total);
            if (tracks.length !== total) {
                throw new Error('La instantánea de la playlist quedó incompleta.');
            }
            return { tracks, contentVersion };
        };

        const validateSourceSnapshot = (snapshot) => {
            if (!snapshot || !Array.isArray(snapshot.tracks)) {
                throw new Error('No existe una instantánea válida de la playlist de origen.');
            }
            for (const file of readyFiles) {
                for (const expected of file.playlistRows || []) {
                    const actual = snapshot.tracks.find((row) => Number(row.index) === Number(expected.index));
                    if (!actual
                        || normalizeMediaPath(getPlaylistPhysicalPath(actual)) !== normalizeMediaPath(file.path)
                        || normalizePlaylistSubsong(actual.subsong) !== normalizePlaylistSubsong(expected.subsong)
                        || (expected.handle && actual.handle && String(expected.handle) !== String(actual.handle))) {
                        throw new Error(
                            'La fila ' + expected.index + ' de "' + file.fileName
                            + '" cambió desde Cut Selection. No se moverá ningún archivo.'
                        );
                    }
                }
            }
        };

        const validateTarget = async () => {
            const snapshot = await readPlaylistSnapshot(targetPlaylistGuid);
            const matches = snapshot.tracks.filter((entry) => (
                normalizeMediaPath(getPlaylistPhysicalPath(entry)) === normalizeMediaPath(preview.targetPath)
                && (!preview.targetHandle || !entry.handle
                    || String(preview.targetHandle) === String(entry.handle))
            ));
            const row = matches.length === 1
                ? matches[0]
                : snapshot.tracks.find((entry) => (
                    Number(entry.index) === Number(preview.targetRowIndex)
                    && normalizeMediaPath(getPlaylistPhysicalPath(entry)) === normalizeMediaPath(preview.targetPath)
                ));
            if (!row) {
                throw new Error('La fila que identifica la carpeta destino cambió o ya no es única; vuelve a generar la vista previa.');
            }
            const directory = await sdk.file.getInfo(preview.targetDirectory);
            if (!directory || directory.success === false
                || directory.exists !== true || directory.isDirectory !== true) {
                throw new Error(directory?.error || 'La carpeta destino ya no existe.');
            }
            return Number(row.index);
        };

        const cuePhaseChecks = new Map();
        const validateCueDependencies = async (phase) => {
            if (!cuePhaseChecks.has(phase)) {
                cuePhaseChecks.set(phase, inspectBulkCutPasteCueDependencies(
                    sdk,
                    readyFiles,
                    { searchRoot: externalToolsConfig.internalBasePath }
                ).then((inspection) => {
                    if (inspection.errors.size > 0) {
                        const first = inspection.errors.entries().next().value;
                        throw new Error(first[1]);
                    }
                    return true;
                }));
            }
            await cuePhaseChecks.get(phase);
        };

        const validatePlaylistRows = async (item, phase) => {
            await validateCueDependencies(phase);
            if (sourceIsLibraryViewer) return;
            const snapshot = await readPlaylistSnapshot(sourcePlaylistGuid);
            const expectedRows = Array.isArray(item.playlistRows) ? item.playlistRows : [];
            if (!expectedRows.length) throw new Error('El manifiesto no conserva filas de playlist para ' + item.sourcePath);
            const candidates = snapshot.tracks.filter((row) => (
                normalizeMediaPath(getPlaylistPhysicalPath(row)) === normalizeMediaPath(item.sourcePath)
            ));
            if (candidates.length !== expectedRows.length) {
                throw new Error(
                    'La playlist ya no conserva todas las referencias de "' + item.sourcePath
                    + '". Se esperaban ' + expectedRows.length + ' y se encontraron ' + candidates.length + '.'
                );
            }
            const claimed = new Set();
            for (const expected of expectedRows) {
                const expectedSubsong = normalizePlaylistSubsong(expected.subsong);
                const sameSubsong = candidates.filter((row) => (
                    normalizePlaylistSubsong(row.subsong) === expectedSubsong
                    && !claimed.has(Number(row.index))
                ));
                let actual = expected.handle
                    ? sameSubsong.find((row) => String(row.handle || '') === String(expected.handle))
                    : null;
                if (!actual) {
                    actual = sameSubsong.find((row) => Number(row.index) === Number(expected.index)) || null;
                }
                if (!actual && sameSubsong.length === 1) actual = sameSubsong[0];
                if (!actual) {
                    throw new Error(
                        'No se pudo vincular inequívocamente la fila de subsong '
                        + expectedSubsong + ' de ' + item.sourcePath + '.'
                    );
                }
                claimed.add(Number(actual.index));
            }
        };

        const resolveCurrentSourceRepresentative = async (item) => {
            const snapshot = await readPlaylistSnapshot(sourcePlaylistGuid);
            const expected = (item.playlistRows || []).find((row) =>
                Number(row.index) === Number(item.representativeIndex)
            ) || item.playlistRows?.[0];
            if (!expected) throw new Error('No se encontró la fila representativa de ' + item.sourcePath);
            const candidates = snapshot.tracks.filter((row) => (
                normalizeMediaPath(getPlaylistPhysicalPath(row)) === normalizeMediaPath(item.sourcePath)
                && normalizePlaylistSubsong(row.subsong) === normalizePlaylistSubsong(expected.subsong)
            ));
            const representative = (expected.handle
                ? candidates.find((row) => String(row.handle || '') === String(expected.handle))
                : null) || candidates.find((row) => Number(row.index) === Number(expected.index))
                || (candidates.length === 1 ? candidates[0] : null);
            if (!representative) {
                throw new Error('No se pudo resolver la fila actual para consultar el volumen de ' + item.sourcePath);
            }
            return Number(representative.index);
        };

        const readSourceVolumeIdentity = async (item) => {
            if (sourceIsLibraryViewer) return item.volumeIdentity;
            if (sourcePlaylistIndex < 0) {
                throw new Error('No se pudo recuperar la identidad de playlist/volumen del origen.');
            }
            const currentIndex = await resolveCurrentSourceRepresentative(item);
            return readWindowsVolumeIdentity(sourcePlaylistIndex, currentIndex);
        };
        const readTargetVolumeIdentity = async () => {
            if (targetPlaylistIndex < 0) throw new Error('No se pudo identificar la playlist de destino.');
            const currentIndex = await validateTarget();
            return readWindowsVolumeIdentity(targetPlaylistIndex, currentIndex);
        };

        const restorePlayback = async (path, playlistGuid, rowIndex, subsong, state, position) => {
            if (!path || !playlistGuid || !Number.isInteger(rowIndex) || rowIndex < 0) {
                throw new Error('No se pudo reconstruir la identidad exacta de reproducción.');
            }
            const play = await sdk.playlist.playTrack(playlistGuid, rowIndex);
            if (!play || play.success === false) {
                throw new Error(play?.error || 'foobar2000 no pudo reanudar la pista después del movimiento.');
            }
            await waitForSeekablePlaybackTrack(sdk, path, subsong);
            if (position > 0) {
                const seek = await sdk.player.seek(position);
                if (!seek || seek.success === false) {
                    throw new Error(seek?.error || 'No se pudo restaurar la posición de reproducción.');
                }
            }
            if (state === 'paused') {
                const pause = await sdk.player.pause();
                if (!pause || pause.success === false) {
                    throw new Error(pause?.error || 'No se pudo restaurar el estado pausado.');
                }
            }
        };

        try {
            sdk = getFooSdk();
            if (!sourcePlaylistGuid || sourcePlaylistIndex < 0 || targetPlaylistIndex < 0) {
                throw new Error('No se pudo resolver la identidad actual de las playlists de origen y destino.');
            }
            if (!sourceIsLibraryViewer) {
                sourcePlaylistSnapshot = await readPlaylistSnapshot(sourcePlaylistGuid);
                validateSourceSnapshot(sourcePlaylistSnapshot);
            }
            await validateTarget();

            const playbackSnapshot = await readFileOperationPlaybackSnapshot(sdk, playbackController);
            if (playbackSnapshot.state !== 'stopped') {
                const position = await sdk.player.getPosition();
                if (!position || position.success === false) {
                    throw new Error(position?.error || 'No se pudo capturar la posición de reproducción.');
                }
                const playbackPath = String(position.path || playbackSnapshot.currentTrackPath || '');
                const playbackKey = normalizeMediaPath(stripSubsongSuffix(playbackPath));
                const snapshotPlaybackKey = normalizeMediaPath(stripSubsongSuffix(playbackSnapshot.currentTrackPath));
                if (snapshotPlaybackKey && playbackKey !== snapshotPlaybackKey) {
                    throw new Error('La pista activa cambió mientras se capturaba la posición. No se moverá ningún archivo.');
                }
                const movedFile = readyFiles.find((file) => normalizeMediaPath(file.path) === playbackKey);
                if (movedFile) {
                    const [currentIndex, playingPlaylist] = await Promise.all([
                        sdk.player.getCurrentTrackIndex(true),
                        sdk.player.getPlayingPlaylist()
                    ]);
                    if (!currentIndex || currentIndex.success === false
                        || !playingPlaylist || playingPlaylist.success === false) {
                        throw new Error('No se pudo identificar la playlist y fila exactas de la pista activa.');
                    }
                    const playingGuid = String(currentIndex.playlistGuid || playingPlaylist.playlistGuid || '');
                    const playingIndex = Number(currentIndex.index);
                    const subsong = Number.isInteger(Number(position.subsong)) ? Number(position.subsong) : 0;
                    if (!playingGuid || !Number.isInteger(playingIndex) || playingIndex < 0) {
                        throw new Error('El reproductor no devolvió el GUID y el índice de la pista activa.');
                    }
                    if (playingGuid !== sourcePlaylistGuid && playingGuid !== targetPlaylistGuid) {
                        throw new Error(
                            'La pista que se moverá se está reproduciendo desde otra playlist. '
                            + 'No se moverá para evitar perder la referencia exacta de reproducción.'
                        );
                    }
                    if (playingGuid === sourcePlaylistGuid && !sourceIsLibraryViewer) {
                        const expectedRow = movedFile.playlistRows.find((row) =>
                            Number(row.index) === playingIndex
                            && normalizePlaylistSubsong(row.subsong) === subsong
                        );
                        if (!expectedRow) {
                            throw new Error('La fila activa no coincide con la instantánea de Cut Selection.');
                        }
                    }
                    const positionKey = normalizeMediaPath(stripSubsongSuffix(position.path || playbackPath));
                    if (positionKey !== playbackKey) {
                        throw new Error('La identidad de reproducción cambió mientras se guardaba su posición.');
                    }
                    playbackChange = {
                        sourcePath: movedFile.path,
                        destinationPath: result.readyRows.find((row) =>
                            normalizeMediaPath(row.sourcePath) === playbackKey
                        )?.destinationPath || '',
                        playlistGuid: playingGuid,
                        originalIndex: playingIndex,
                        subsong,
                        state: playbackSnapshot.state,
                        handle: String(currentIndex.track?.handle || playbackSnapshot.currentTrackHandle || '')
                    };
                    playbackPosition = Math.max(0, Number(position.position) || 0);
                    await stopPlaybackAndWaitForRelease(sdk);
                    playbackWasStopped = true;
                }
            }

            reportProgress({
                phase: 'validating',
                completed: 0,
                total: readyFiles.length,
                message: 'Última validación de orígenes, CUE y carpeta destino'
            });

            transactionResult = await executeBulkCutPasteTransaction(sdk, preview, result, {
                sourcePlaylistGuid,
                sourcePlaylistIndex,
                sourcePlaylistName: String(preview.sourcePlaylistName || ''),
                sourceIsLibraryViewer,
                sourcePlaylistTrackCount: sourcePlaylistSnapshot?.tracks?.length ?? null,
                sourceFocusedIndex: Number(preview.sourceFocusedIndex),
                sourceSelectedIndices: preview.sourceSelectedIndices,
                readSourceVolumeIdentity,
                readTargetVolumeIdentity,
                validatePlaylistRows,
                validateTarget,
                onProgress: reportProgress
            });
            if (transactionResult.state !== 'files-moved') {
                throw new Error('El motor transaccional no confirmó todos los movimientos físicos.');
            }

            if (!sourceIsLibraryViewer) {
                const syncRead = () => readPlaylistSnapshot(sourcePlaylistGuid);
                syncResult = await synchronizeBulkCutPastePlaylist(sdk, transactionResult.manifest, {
                    readPlaylistSnapshot: syncRead,
                    onProgress: reportProgress
                });
            }

            reportProgress({
                phase: 'refreshing-library',
                completed: 0,
                total: 1,
                message: 'Actualizando Media Library'
            });
            const libraryResponse = await sdk.library.refresh();
            if (!libraryResponse || libraryResponse.success === false) {
                throw new Error(libraryResponse?.error || 'Los archivos se movieron, pero Media Library no pudo actualizarse.');
            }
            const refreshedItems = await refreshPlaylist();

            if (!sourceIsLibraryViewer && syncResult) {
                const restoredView = getBulkCutPasteRestoredSelection(
                    transactionResult.manifest,
                    syncResult.updates
                );
                const restoredSelectionIndices = new Set(restoredView.selectedIndices);
                (Array.isArray(preview.sourceSelectedIndices) ? preview.sourceSelectedIndices : []).forEach((rawIndex) => {
                    const originalIndex = Number(rawIndex);
                    if (!Number.isInteger(originalIndex) || originalIndex < 0) return;
                    const update = syncResult.updates.find((entry) => Number(entry.originalIndex) === originalIndex);
                    restoredSelectionIndices.add(update ? Number(update.index) : originalIndex);
                });
                if (typeof sdk.playlist.setSelection === 'function') {
                    const selectionResponse = await sdk.playlist.setSelection(
                        sourcePlaylistGuid,
                        Array.from(restoredSelectionIndices).sort((left, right) => left - right),
                        true
                    );
                    if (!selectionResponse || selectionResponse.success === false) {
                        throw new Error(selectionResponse?.error || 'No se pudo restaurar la selección de la playlist de origen.');
                    }
                }
                if (restoredView.focusedIndex >= 0 && typeof sdk.playlist.setFocused === 'function') {
                    const focusResponse = await sdk.playlist.setFocused(sourcePlaylistGuid, restoredView.focusedIndex);
                    if (!focusResponse || focusResponse.success === false) {
                        throw new Error(focusResponse?.error || 'No se pudo restaurar el foco de la playlist de origen.');
                    }
                }
            }

            await markBulkCutPasteTransactionCompleted(sdk, transactionResult.manifestPath);

            if (playbackWasStopped && playbackChange) {
                try {
                    let playbackRow = null;
                    if (playbackChange.playlistGuid === targetPlaylistGuid) {
                        playbackRow = findPlaybackPlaylistRow(
                            refreshedItems,
                            playbackChange.destinationPath,
                            playbackChange.subsong,
                            playbackChange.originalIndex,
                            playbackChange.handle
                        );
                    } else {
                        const snapshot = await readPlaylistSnapshot(playbackChange.playlistGuid);
                        playbackRow = findPlaybackPlaylistRow(
                            snapshot.tracks,
                            playbackChange.destinationPath,
                            playbackChange.subsong,
                            playbackChange.originalIndex,
                            playbackChange.handle
                        );
                    }
                    if (!playbackRow) {
                        throw new Error('No se encontró una única fila de reproducción después de sincronizar el movimiento.');
                    }
                    await restorePlayback(
                        playbackChange.destinationPath,
                        playbackChange.playlistGuid,
                        Number(playbackRow.index),
                        playbackChange.subsong,
                        playbackChange.state,
                        playbackPosition
                    );
                } catch (playbackError) {
                    setActivityActionError(
                        'Cut/Paste masivo completado; no se pudo reanudar la reproducción: '
                        + formatFileOperationError(playbackError)
                    );
                }
            }

            const blockedKeys = new Set(result.blockedRows.map((row) => normalizeMediaPath(row.sourcePath)));
            const remainingFiles = selection.files.filter((file) => blockedKeys.has(normalizeMediaPath(file.path)));
            bulkCutSelectionGenerationRef.current += 1;
            if (remainingFiles.length > 0) {
                setCutSelection({
                    ...selection,
                    files: remainingFiles,
                    fileCount: remainingFiles.length,
                    selectedRowCount: remainingFiles.reduce((total, file) => total + file.selectedRows.length, 0),
                    selectedRows: remainingFiles.flatMap((file) => file.selectedRows),
                    status: 'ready'
                });
            } else {
                setCutSelection(null);
            }
            setBulkCutPastePreview(null);
            setBulkCutPasteError('');
            reportProgress({
                phase: 'complete',
                completed: result.readyRows.length,
                total: result.readyRows.length,
                message: result.blockedRows.length > 0
                    ? 'Movimiento completado; los archivos bloqueados siguen en origen'
                    : 'Movimiento masivo completado'
            });
        } catch (error) {
            let failure = error;
            if (!transactionResult?.manifestPath && !error?.manifestPath) {
                // No manifest means the transaction failed before the first physical move.
                rollbackSucceeded = true;
            }
            if (!transactionResult?.manifestPath
                && error?.manifestPath
                && error.code === 'BULK_CUT_PASTE_ROLLED_BACK') {
                try {
                    const response = await sdk.file.read(error.manifestPath);
                    if (!response || response.success === false) {
                        throw new Error(response?.error || 'No se pudo leer el manifiesto del rollback automático.');
                    }
                    const rolledBackManifest = JSON.parse(response.content || '');
                    if (!sourceIsLibraryViewer) {
                        const restored = await restoreBulkCutPastePlaylist(sdk, rolledBackManifest, {
                            readPlaylistSnapshot: () => readPlaylistSnapshot(sourcePlaylistGuid),
                            onProgress: reportProgress
                        });
                        const restoredView = getBulkCutPasteRestoredSelection(rolledBackManifest, restored.updates);
                        if (typeof sdk.playlist.setSelection === 'function') {
                            await sdk.playlist.setSelection(sourcePlaylistGuid, restoredView.selectedIndices, true);
                        }
                        if (restoredView.focusedIndex >= 0 && typeof sdk.playlist.setFocused === 'function') {
                            await sdk.playlist.setFocused(sourcePlaylistGuid, restoredView.focusedIndex);
                        }
                    }
                    const libraryRestore = await sdk.library.refresh();
                    if (!libraryRestore || libraryRestore.success === false) {
                        throw new Error(libraryRestore?.error || 'No se pudo actualizar Media Library después del rollback automático.');
                    }
                    await refreshPlaylist();
                    rollbackSucceeded = true;
                } catch (rollbackError) {
                    try {
                        await markBulkCutPasteTransactionRecoveryRequired(
                            sdk,
                            error.manifestPath,
                            error,
                            rollbackError
                        );
                        const pending = await listBulkCutPasteRecoveryTransactions(sdk);
                        setBulkCutPasteRecoveryEntries(pending);
                        setBulkCutPasteRecoveryOpen(pending.length > 0);
                    } catch (manifestError) {
                        rollbackError = new Error(
                            formatFileOperationError(rollbackError)
                            + ' No se pudo actualizar el manifiesto: '
                            + formatFileOperationError(manifestError)
                        );
                    }
                    failure = new Error(
                        'El movimiento se revirtió físicamente, pero faltó reconciliar la playlist. '
                        + formatFileOperationError(rollbackError)
                    );
                    failure.code = 'BULK_CUT_PASTE_RECOVERY_REQUIRED';
                }
            } else if (!transactionResult?.manifestPath
                && error?.manifestPath
                && error.code === 'BULK_CUT_PASTE_RECOVERY_REQUIRED') {
                try {
                    const pending = await listBulkCutPasteRecoveryTransactions(sdk);
                    setBulkCutPasteRecoveryEntries(pending);
                    setBulkCutPasteRecoveryOpen(pending.length > 0);
                } catch (scanError) {
                    failure = new Error(
                        formatFileOperationError(error)
                        + ' No se pudo abrir el listado de recuperación: '
                        + formatFileOperationError(scanError)
                    );
                }
            }
            if (transactionResult?.state === 'files-moved' && transactionResult.manifestPath) {
                try {
                    reportProgress({
                        phase: 'rollback',
                        completed: 0,
                        total: transactionResult.movedFiles,
                        message: 'La sincronización falló; devolviendo los archivos a sus rutas originales'
                    });
                    await rollbackBulkCutPasteTransaction(sdk, transactionResult.manifestPath, {
                        onProgress: reportProgress
                    });
                    rollbackSucceeded = true;
                    if (!sourceIsLibraryViewer) {
                        const restored = await restoreBulkCutPastePlaylist(sdk, transactionResult.manifest, {
                            readPlaylistSnapshot: () => readPlaylistSnapshot(sourcePlaylistGuid),
                            onProgress: reportProgress
                        });
                        if (restored.updates.length > 0) {
                            const restoredView = getBulkCutPasteRestoredSelection(
                                transactionResult.manifest,
                                restored.updates
                            );
                            if (typeof sdk.playlist.setSelection === 'function') {
                                await sdk.playlist.setSelection(sourcePlaylistGuid, restoredView.selectedIndices, true);
                            }
                            if (restoredView.focusedIndex >= 0 && typeof sdk.playlist.setFocused === 'function') {
                                await sdk.playlist.setFocused(sourcePlaylistGuid, restoredView.focusedIndex);
                            }
                        }
                    }
                    const rollbackLibrary = await sdk.library.refresh();
                    if (!rollbackLibrary || rollbackLibrary.success === false) {
                        throw new Error(rollbackLibrary?.error || 'No se pudo actualizar Media Library después del rollback.');
                    }
                    await refreshPlaylist();
                } catch (rollbackError) {
                    try {
                        await markBulkCutPasteTransactionRecoveryRequired(
                            sdk,
                            transactionResult.manifestPath,
                            error,
                            rollbackError
                        );
                        const pending = await listBulkCutPasteRecoveryTransactions(sdk);
                        setBulkCutPasteRecoveryEntries(pending);
                        setBulkCutPasteRecoveryOpen(pending.length > 0);
                    } catch (manifestError) {
                        rollbackError = new Error(
                            (rollbackError?.message || String(rollbackError))
                            + ' Además, no se pudo actualizar el manifiesto: '
                            + (manifestError?.message || String(manifestError))
                        );
                    }
                    failure = new Error(
                        'La sincronización de Cut/Paste falló y la recuperación requiere atención. '
                        + formatFileOperationError(error) + ' Rollback: '
                        + formatFileOperationError(rollbackError)
                    );
                    failure.code = 'BULK_CUT_PASTE_RECOVERY_REQUIRED';
                }
            }

            if (playbackWasStopped && playbackChange && rollbackSucceeded) {
                try {
                    if (playbackChange.playlistGuid === sourcePlaylistGuid && !sourceIsLibraryViewer) {
                        const snapshot = await readPlaylistSnapshot(sourcePlaylistGuid);
                        const row = findPlaybackPlaylistRow(
                            snapshot.tracks,
                            playbackChange.sourcePath,
                            playbackChange.subsong,
                            playbackChange.originalIndex,
                            playbackChange.handle
                        );
                        if (!row) throw new Error('No se encontró la fila original para reanudar la reproducción.');
                        await restorePlayback(
                            playbackChange.sourcePath,
                            sourcePlaylistGuid,
                            Number(row.index),
                            playbackChange.subsong,
                            playbackChange.state,
                            playbackPosition
                        );
                    } else {
                        throw new Error('La reproducción pertenecía a Library Viewer Selection y la playlist virtual ya no contiene la ruta de origen.');
                    }
                } catch (resumeError) {
                    failure = new Error(
                        formatFileOperationError(failure)
                        + ' No se pudo reanudar la pista original: '
                        + formatFileOperationError(resumeError)
                    );
                }
            }
            setBulkCutPasteError(formatFileOperationError(failure, 'No se pudo completar Cut/Paste masivo.'));
        } finally {
            setBulkCutPasteBusy(false);
        }
    };

    const handleRecoverEnumerationTransaction = async (entry) => {
        if (!entry || enumerationRecoveryBusy) return;
        if (entry.state === 'invalid-manifest') {
            setEnumerationRecoveryError('El manifiesto no se puede interpretar. No se modificó ningún archivo.');
            return;
        }

        const confirmation = await requestConfirmation({
            title: 'Confirmar recuperación de enumeración',
            message: 'Se restaurarán los nombres originales de los archivos de esta transacción y se corregirán únicamente las referencias de la playlist que todavía apunten a los nombres nuevos.',
            details: entry.manifestPath,
            confirmLabel: 'Restaurar nombres originales',
            cancelLabel: 'Cancelar',
            danger: true
        });
        if (!confirmation) return;

        setEnumerationRecoveryBusy(true);
        setEnumerationRecoveryError('');
        setEnumerationRecoveryProgress({
            phase: 'validating',
            completed: 0,
            total: entry.changedFiles,
            message: 'Verificando playlist y archivos'
        });

        try {
            const sdk = getFooSdk();
            const manifestResponse = await sdk.file.read(entry.manifestPath);
            if (!manifestResponse || manifestResponse.success === false) {
                throw new Error(manifestResponse?.error || 'No se pudo leer el manifiesto de recuperación.');
            }
            let manifest;
            try {
                manifest = JSON.parse(manifestResponse.content || '');
            } catch {
                throw new Error('El manifiesto contiene JSON inválido.');
            }
            if (!Array.isArray(manifest.items) || manifest.items.length === 0) {
                throw new Error('El manifiesto no contiene los archivos necesarios para recuperar la transacción.');
            }

            const playlistGuid = String(manifest.playlistGuid || entry.playlistGuid || '');
            const playlist = playlists.find((candidate) => candidate.guid === playlistGuid);
            const playlistIndex = Number(playlist?.index ?? manifest.playlistIndex ?? entry.playlistIndex);
            if (!playlistGuid || !Number.isInteger(playlistIndex) || playlistIndex < 0) {
                throw new Error('No se encontró la playlist original de esta transacción.');
            }

            const readRecoveryPlaylistSnapshot = async () => {
                const tracks = [];
                let start = 0;
                let total = 0;
                let contentVersion = '';
                do {
                    const page = await invoke('playlist.getTracks', {
                        playlistGuid,
                        start,
                        count: 200,
                        formats: PLAYLIST_FORMATS
                    });
                    if (page.playlistGuid !== playlistGuid
                        || !Array.isArray(page.tracks)
                        || typeof page.contentVersion !== 'string'
                        || !page.contentVersion) {
                        throw new Error('No se pudo obtener una instantánea verificable de la playlist original.');
                    }
                    if (contentVersion && contentVersion !== page.contentVersion) {
                        throw new Error('La playlist cambió durante la lectura de recuperación.');
                    }
                    contentVersion = page.contentVersion;
                    total = Math.max(0, Number(page.total) || 0);
                    tracks.push(...page.tracks);
                    if (page.tracks.length === 0) break;
                    start += page.tracks.length;
                } while (start < total);
                if (tracks.length !== total) {
                    throw new Error('La lectura de la playlist quedó incompleta; no se usarán índices desactualizados.');
                }
                return { tracks, contentVersion };
            };

            const initialRecoverySnapshot = await readRecoveryPlaylistSnapshot();
            const initialRecoveryRows = resolveEnumerationPlaylistRows(
                manifest.items,
                initialRecoverySnapshot.tracks,
                {
                    allowMissing: true,
                    originalPlaylistTrackCount: manifest.playlistTrackCount,
                    inferOriginalPlaylistTrackCount: true
                }
            );
            const recoveryOriginalPlaylistTrackCount = initialRecoveryRows.originalPlaylistTrackCount;
            for (const file of initialRecoveryRows.manifestItems) {
                for (const row of file.rows) {
                    if (!row.missing
                        && row.currentPath === normalizeMediaPath(file.sourcePath)
                        && row.handle
                        && row.currentHandle
                        && row.handle !== row.currentHandle) {
                        throw new Error('La identidad de la fila ' + row.index + ' ya no coincide con el manifiesto.');
                    }
                }
            }

            const playbackSnapshot = await readFileOperationPlaybackSnapshot(sdk, playbackController);
            const activePath = normalizeMediaPath(stripSubsongSuffix(playbackSnapshot.currentTrackPath));
            const playbackAffected = manifest.items.some((file) =>
                activePath === normalizeMediaPath(file.sourcePath)
                || activePath === normalizeMediaPath(file.targetPath)
            );
            if (playbackSnapshot.state !== 'stopped' && playbackAffected) {
                throw new Error('La pista de esta transacción sigue reproduciéndose. Detén la reproducción antes de recuperar los nombres.');
            }

            const recovered = await recoverEnumerationTransaction(sdk, entry.manifestPath, {
                onProgress: setEnumerationRecoveryProgress
            });
            if (!['files-rolled-back', 'rolled-back', 'completed'].includes(recovered.state)) {
                throw new Error('La recuperación no confirmó la restauración de los nombres originales.');
            }

            const freshRecoverySnapshot = await readRecoveryPlaylistSnapshot();
            const freshRecoveryRows = resolveEnumerationPlaylistRows(
                manifest.items,
                freshRecoverySnapshot.tracks,
                {
                    allowMissing: true,
                    originalPlaylistTrackCount: recoveryOriginalPlaylistTrackCount
                }
            );
            const confirmedRowsToRestore = freshRecoveryRows.manifestItems.flatMap((file) =>
                file.rows
                    .filter((row) => row.missing
                        || row.currentPath === normalizeMediaPath(file.targetPath))
                    .map((row) => ({
                        index: row.missing ? row.index : row.currentIndex,
                        originalIndex: row.index,
                        handle: row.handle,
                        sourcePath: file.sourcePath,
                        targetPath: file.targetPath,
                        subsong: row.subsong,
                        removed: true,
                        inserted: !row.missing
                    }))
            );

            if (confirmedRowsToRestore.length > 0) {
                await restoreEnumerationPlaylistRows(
                    sdk,
                    playlistGuid,
                    confirmedRowsToRestore,
                    {
                        contentVersion: freshRecoverySnapshot.contentVersion,
                        originalPlaylistTrackCount: recoveryOriginalPlaylistTrackCount,
                        readPlaylistSnapshot: readRecoveryPlaylistSnapshot,
                        onProgress: setEnumerationRecoveryProgress
                    }
                );
            }

            const libraryResponse = await sdk.library.refresh();
            if (!libraryResponse || libraryResponse.success === false) {
                throw new Error(libraryResponse?.error || 'Los archivos se restauraron, pero Media Library no pudo actualizarse.');
            }

            const verifyRecoverySnapshot = await readRecoveryPlaylistSnapshot();
            const verifiedRecoveryRows = resolveEnumerationPlaylistRows(
                manifest.items,
                verifyRecoverySnapshot.tracks,
                {
                    allowMissing: true,
                    originalPlaylistTrackCount: recoveryOriginalPlaylistTrackCount
                }
            );
            if (verifiedRecoveryRows.missingRows.length > 0
                || verifiedRecoveryRows.alreadyUpdatedIndices.length > 0
                || verifiedRecoveryRows.manifestItems.some((file) =>
                    file.rows.some((row) => row.currentPath !== normalizeMediaPath(file.sourcePath)))) {
                throw new Error('La playlist todavía no coincide con todas las referencias originales del manifiesto.');
            }

            if (recovered.state === 'files-rolled-back') {
                await markEnumerationRecoveryCommitted(sdk, entry.manifestPath);
            }

            if (activePlaylistGuid === playlistGuid) {
                await refreshPlaylist();
            }

            setEnumerationRecoveryEntries((current) =>
                current.filter((candidate) => candidate.manifestPath !== entry.manifestPath)
            );
            setEnumerationRecoveryProgress({
                phase: 'complete',
                completed: entry.changedFiles,
                total: entry.changedFiles,
                message: 'Nombres originales y referencias de playlist restaurados'
            });
            setEnumerationRecoveryError('');
            if (enumerationRecoveryEntries.length <= 1) {
                setEnumerationRecoveryOpen(false);
            }
        } catch (error) {
            setEnumerationRecoveryError(formatFileOperationError(error, 'No se pudo recuperar la transacción.'));
        } finally {
            setEnumerationRecoveryBusy(false);
        }
    };

    const handleRecoverBulkCutPasteTransaction = async (entry) => {
        if (!entry || bulkCutPasteRecoveryBusy) return;
        if (entry.state === 'invalid-manifest') {
            setBulkCutPasteRecoveryError('El manifiesto no se puede interpretar. No se modificó ningún archivo.');
            return;
        }

        const confirmation = await requestConfirmation({
            title: 'Confirmar recuperación de Cut/Paste masivo',
            message: 'Se devolverán los archivos de esta transacción a sus rutas originales. Si una ruta está ocupada o la ubicación física es ambigua, la recuperación se detendrá sin sobrescribir.',
            details: entry.manifestPath,
            confirmLabel: 'Restaurar archivos originales',
            cancelLabel: 'Cancelar',
            danger: true
        });
        if (!confirmation) return;

        setBulkCutPasteRecoveryBusy(true);
        setBulkCutPasteRecoveryError('');
        setBulkCutPasteRecoveryProgress({
            phase: 'validating',
            completed: 0,
            total: entry.totalFiles,
            message: 'Verificando las ubicaciones físicas'
        });

        let recoveryStarted = false;
        try {
            const sdk = getFooSdk();
            const response = await sdk.file.read(entry.manifestPath);
            if (!response || response.success === false) {
                throw new Error(response?.error || 'No se pudo leer el manifiesto Cut/Paste.');
            }
            let manifest;
            try {
                manifest = JSON.parse(response.content || '');
            } catch {
                throw new Error('El manifiesto Cut/Paste contiene JSON inválido.');
            }
            if (!Array.isArray(manifest.items) || manifest.items.length === 0) {
                throw new Error('El manifiesto no contiene los archivos necesarios para recuperar la transacción.');
            }

            const playback = await readFileOperationPlaybackSnapshot(sdk, playbackController);
            const activePath = normalizeMediaPath(stripSubsongSuffix(playback.currentTrackPath));
            const playbackAffected = manifest.items.some((item) => (
                [item.sourcePath, item.stagingPath, item.destinationPath]
                    .some((path) => normalizeMediaPath(stripSubsongSuffix(path)) === activePath)
            ));
            if (playback.state !== 'stopped' && playbackAffected) {
                throw new Error('Una pista incluida en esta transacción sigue reproduciéndose. Detén la reproducción antes de recuperar los archivos.');
            }

            recoveryStarted = true;
            const recovered = await recoverBulkCutPasteTransaction(sdk, entry.manifestPath, {
                onProgress: setBulkCutPasteRecoveryProgress
            });
            if (recovered.state !== 'rolled-back' && recovered.state !== 'completed') {
                throw new Error('La recuperación no confirmó la restauración de las rutas originales.');
            }

            if (manifest.sourceIsLibraryViewer !== true) {
                const playlistGuid = String(manifest.sourcePlaylistGuid || '');
                if (!playlistGuid) throw new Error('El manifiesto no conserva el GUID de la playlist de origen.');
                const readRecoveryPlaylistSnapshot = async () => {
                    const tracks = [];
                    let start = 0;
                    let total = 0;
                    let contentVersion = '';
                    do {
                        const page = await invoke('playlist.getTracks', {
                            playlistGuid,
                            start,
                            count: 200,
                            formats: PLAYLIST_FORMATS
                        });
                        if (page.playlistGuid !== playlistGuid
                            || !Array.isArray(page.tracks)
                            || typeof page.contentVersion !== 'string'
                            || !page.contentVersion) {
                            throw new Error('No se pudo obtener una instantánea verificable para restaurar la playlist original.');
                        }
                        if (contentVersion && contentVersion !== page.contentVersion) {
                            throw new Error('La playlist cambió durante la recuperación; no se utilizarán índices desactualizados.');
                        }
                        contentVersion = page.contentVersion;
                        total = Math.max(0, Number(page.total) || 0);
                        tracks.push(...page.tracks);
                        if (page.tracks.length === 0) break;
                        start += page.tracks.length;
                    } while (start < total);
                    if (tracks.length !== total) throw new Error('La instantánea de recuperación quedó incompleta.');
                    return { tracks, contentVersion };
                };
                const restoredPlaylist = await restoreBulkCutPastePlaylist(sdk, manifest, {
                    readPlaylistSnapshot: readRecoveryPlaylistSnapshot,
                    onProgress: setBulkCutPasteRecoveryProgress
                });
                const restoredView = getBulkCutPasteRestoredSelection(manifest, restoredPlaylist.updates);
                if (typeof sdk.playlist.setSelection === 'function') {
                    const selectionResponse = await sdk.playlist.setSelection(
                        playlistGuid,
                        restoredView.selectedIndices,
                        true
                    );
                    if (!selectionResponse || selectionResponse.success === false) {
                        throw new Error(selectionResponse?.error || 'No se pudo restaurar la selección de la playlist original.');
                    }
                }
                if (restoredView.focusedIndex >= 0 && typeof sdk.playlist.setFocused === 'function') {
                    const focusResponse = await sdk.playlist.setFocused(playlistGuid, restoredView.focusedIndex);
                    if (!focusResponse || focusResponse.success === false) {
                        throw new Error(focusResponse?.error || 'No se pudo restaurar el foco de la playlist original.');
                    }
                }
            }

            const libraryResult = await sdk.library.refresh();
            if (!libraryResult || libraryResult.success === false) {
                throw new Error(libraryResult?.error || 'Los archivos se restauraron, pero Media Library no pudo actualizarse.');
            }
            await refreshPlaylist();

            setBulkCutPasteRecoveryEntries((current) => (
                current.filter((candidate) => candidate.manifestPath !== entry.manifestPath)
            ));
            setBulkCutPasteRecoveryProgress({
                phase: 'complete',
                completed: entry.totalFiles,
                total: entry.totalFiles,
                message: 'Archivos originales restaurados'
            });
            setBulkCutPasteRecoveryError('');
            if (bulkCutPasteRecoveryEntries.length <= 1) {
                setBulkCutPasteRecoveryOpen(false);
            }
        } catch (error) {
            if (recoveryStarted) {
                try {
                    const sdk = getFooSdk();
                    await markBulkCutPasteTransactionRecoveryRequired(sdk, entry.manifestPath, error, error);
                    const pending = await listBulkCutPasteRecoveryTransactions(sdk);
                    setBulkCutPasteRecoveryEntries(pending);
                } catch (manifestError) {
                    error = new Error(
                        formatFileOperationError(error)
                        + ' Además, no se pudo conservar el estado de recuperación: '
                        + formatFileOperationError(manifestError)
                    );
                }
            }
            setBulkCutPasteRecoveryError(formatFileOperationError(error, 'No se pudo recuperar la transacción Cut/Paste.'));
        } finally {
            setBulkCutPasteRecoveryBusy(false);
        }
    };

    const handleViewerArtworkContextMenu=(point,artwork)=>{
        const dataUrl=String(artwork?.dataUrl||'');
        const available=Boolean(artwork?.available&&dataUrl.startsWith('data:image/'));
        const requestId=++contextMenuRequestRef.current;
        setContextPopup({
            requestId,
            kind:'viewer-artwork',
            artwork:available?artwork:null,
            nodes:[createContextCommand(
                'viewer.copy-artwork',
                'Copy Artwork',
                available,
                'No hay una imagen de artwork disponible para copiar.'
            )],
            position:{left:Number(point?.x)||0,top:Number(point?.y)||0}
        });
    };


    const activateManagedPlaylist = useCallback(async (playlistGuid) => {
        const activated = await changePlaylist(playlistGuid);
        if (!activated) throw new Error('No se pudo activar la playlist seleccionada.');
    }, [changePlaylist]);

    const selectGlobalSpotlightItem = useCallback(async (item) => {
        const requestId = ++spotlightNavigationGenerationRef.current;
        const isCurrentRequest = () => (
            spotlightNavigationGenerationRef.current === requestId
        );

        if (!item || !String(item.handle || '').trim()) {
            throw new Error('El resultado de Spotlight no contiene una identidad nativa válida.');
        }

        setContentView('playlist');

        if (item.location?.kind === 'yearbook') {
            // Yearbook results always pass through exact ReFacets selection
            // and Library Viewer Selection, even if a personal playlist also
            // happens to contain the same handle.
            setSidebarView('library');
            setSidebarCollapsed(false);

            const controller = refacetsNavigationRef.current;
            if (typeof controller?.selectLocation !== 'function') {
                throw new Error('El controlador programático de ReFacets todavía no está disponible.');
            }

            const selection = await controller.selectLocation({
                directoryId: item.location.directoryId,
                shouldApply: isCurrentRequest
            });
            if (!isCurrentRequest() || selection?.stale) return { stale: true };
            if (selection?.trackCount === 0) {
                throw new Error('ReFacets no encontró pistas para el año y la subcarpeta del resultado.');
            }

            const playlistGuid = await spotlightNavigationService.findPlaylistGuidByName(
                LIBRARY_VIEWER_SELECTION_PLAYLIST_NAME
            );
            if (!playlistGuid) {
                throw new Error('No se encontró la playlist Library Viewer Selection después de actualizar ReFacets.');
            }

            await activateManagedPlaylist(playlistGuid);
            if (!isCurrentRequest()) return { stale: true };

            const located = await playTrackByIdentity(item);
            if (!located?.found) {
                throw new Error(
                    'La pista no apareció en Library Viewer Selection después de activar la subcarpeta. '
                    + 'No se usó el índice de la búsqueda global como sustituto.'
                );
            }
            return { success: true, route: 'yearbook', index: located.index };
        }

        // A non-Yearbook result has no Year/Subfolder facet. Clear any
        // previous ReFacets selection without rebuilding Library Viewer
        // Selection, then reuse the active playlist row or the helper playlist.
        setSidebarView('library');
        setSidebarCollapsed(false);
        const controller = refacetsNavigationRef.current;
        if (typeof controller?.clearLocation !== 'function') {
            throw new Error('El controlador de ReFacets todavía no puede limpiar los filtros para esta ubicación.');
        }
        const cleared = await controller.clearLocation({ shouldApply: isCurrentRequest });
        if (!isCurrentRequest() || cleared?.stale) return { stale: true };

        const activeMatch = await playTrackByIdentity(item);
        if (!isCurrentRequest()) return { stale: true };
        if (activeMatch?.found) return { success: true, route: 'active-playlist' };

        const auxiliary = await spotlightNavigationService.setSpotlightSearchTrack(item, {
            shouldApply: isCurrentRequest
        });
        if (!isCurrentRequest() || auxiliary?.stale) return { stale: true };

        await activateManagedPlaylist(auxiliary.playlistGuid);
        if (!isCurrentRequest()) return { stale: true };

        const located = await playTrackByIdentity(item);
        if (!located?.found) {
            throw new Error('No se pudo localizar la pista dentro de la playlist auxiliar Spotlight Search.');
        }
        return { success: true, route: 'auxiliary-playlist', index: located.index };
    }, [
        activateManagedPlaylist,
        playTrackByIdentity,
        spotlightNavigationService
    ]);

    useEffect(() => {
        const handleSettingsShortcut = (event) => {
            if (event.defaultPrevented || event.altKey || !(event.ctrlKey || event.metaKey)) return;
            if (event.key !== ',') return;
            event.preventDefault();
            setSettingsCenterSection('settings');
            setSettingsCenterOpen(true);
        };

        window.addEventListener('keydown', handleSettingsShortcut, true);
        const releaseSpotlightShortcut = startSpotlightShortcutController(
            () => setSpotlightOpen(true)
        );
        return () => {
            window.removeEventListener('keydown', handleSettingsShortcut, true);
            releaseSpotlightShortcut?.();
        };
    }, []);

    // All playback automations use the actual playing track identity. CUE entries
    // share a path, so the native subsong value must be part of change detection.
    const playingTrackPath = playbackController.currentTrackPath || '';
    const playingTrackSubsong = Number.isSafeInteger(Number(playbackController.currentTrack?.subsong))
        ? Number(playbackController.currentTrack.subsong)
        : null;
    const previousPlaybackStateRef = useRef(playbackController.playbackState);
    const previousPlayingTrackPathRef = useRef('');
    const previousPlayingSubsongRef = useRef(null);

    useEffect(() => {
        const previousPlaybackState = previousPlaybackStateRef.current;
        const previousTrackPath = previousPlayingTrackPathRef.current;
        const previousSubsong = previousPlayingSubsongRef.current;
        previousPlaybackStateRef.current = playbackController.playbackState;
        previousPlayingTrackPathRef.current = playingTrackPath;
        previousPlayingSubsongRef.current = playingTrackSubsong;

        if (!isDemoMode && shouldPublishPlaybackTrackChange({
            currentPath: playingTrackPath,
            previousPath: previousTrackPath,
            currentSubsong: playingTrackSubsong,
            previousSubsong,
            playbackState: playbackController.playbackState,
            previousPlaybackState
        })) {
            publishPlaybackTrackChanged(
                playbackController.currentTrack || playingTrackPath,
                { source: 'playback-controller' }
            );
        }
    }, [playingTrackPath, playingTrackSubsong, playbackController.playbackState, isDemoMode]);

    useEffect(() => {
        const unsubscribe = backgroundAutoPresetController.subscribe((snapshot) => {
            setBackgroundImageSrc(snapshot.imageSource || '');
        });
        setBackgroundImageSrc(backgroundAutoPresetController.getSnapshot().imageSource || '');
        const release = startBackgroundAutoPresetController(
            playbackController.currentTrack || playingTrackPath
        );
        return () => {
            unsubscribe();
            release?.();
        };
    }, []);

    const activePlaylist = playlists.find(
        (playlist) => playlist.guid === activePlaylistGuid
    );
    const selectedItemIndex = focusedItem >= 0 ? focusedItem : playingItemIndex;
    const selectedItem = items.find((item) => item.index === selectedItemIndex) || null;
    const playingItem = items.find((item) => item.index === playingItemIndex) || null;
    const selectedPlaylistIdentitySignature = selectedIndices.map((index) => {
        const item = items.find((entry) => Number(entry.index) === Number(index));
        if (!item) return 'missing:' + String(index);
        return [
            Number(item.index),
            String(item.handle || ''),
            String(item.absolutePath || item.path || ''),
            String(item.subsong ?? 0)
        ].join(String.fromCharCode(31));
    }).join(String.fromCharCode(30));
    const selectedPlaylistItems = useMemo(
        () => getSelectedPlaylistItems(items, selectedIndices).map((entry) => ({ ...entry })),
        [selectedPlaylistIdentitySignature]
    );
    const hasMultiSelection = selectedPlaylistItems.length > 1;
    const individualPropertiesEnabled = !propertiesCollapsed && !hasMultiSelection && !bulkTagEditorBusy;
    const {
        properties: trackProperties,
        loading: propertiesLoading,
        error: propertiesError
    } = useTrackProperties(activePlaylistGuid, selectedItemIndex, individualPropertiesEnabled);
    const {
        metadata: windowsFileMetadata,
        loading: windowsFileMetadataLoading,
        error: windowsFileMetadataError
    } = useWindowsFileMetadata(
        activePlaylist?.index,
        selectedItemIndex,
        individualPropertiesEnabled && Boolean(selectedItem)
    );

    const activityBarContext = useMemo(() => ({
        sidebarCollapsed,
        sidebarView,
        selectSidebarView,
        contentView,
        activePlaylistGuid,
        playlistManagerOpen,
        isDemoMode,
        externalTools: externalToolsConfig,
        externalToolsSettingsOpen,
        openExternalToolsSettings,
        toggleSidebar,
        toggleContentView,
        togglePlaylistManager,
        refreshPlaylist,
        openDiagnostics,
        openActivityBarManager,
        activityBarManagerOpen,
        openDspAutoPresetManager,
        dspAutoPresetManagerOpen
    }), [
        sidebarCollapsed,
        sidebarView,
        selectSidebarView,
        contentView,
        activePlaylistGuid,
        playlistManagerOpen,
        isDemoMode,
        externalToolsConfig,
        externalToolsSettingsOpen,
        openExternalToolsSettings,
        toggleSidebar,
        toggleContentView,
        togglePlaylistManager,
        refreshPlaylist,
        openDiagnostics,
        openActivityBarManager,
        activityBarManagerOpen,
        openDspAutoPresetManager,
        dspAutoPresetManagerOpen
    ]);

    const {
        dispatch: dispatchActivityBarAction,
        getActionState,
        getCatalog
    } = useActivityBarActions(activityBarContext, reportActivityActionError);

    const activityBarActionCatalog = getCatalog();

    const executeActivityBarAction = useCallback((actionId, payload) => {
        setActivityActionError('');
        return dispatchActivityBarAction(actionId, payload);
    }, [dispatchActivityBarAction]);

    function handlePointerDown(event) {
        if (sidebarCollapsed || event.button !== 0) return;

        draggingRef.current = true;
        event.currentTarget.setPointerCapture(event.pointerId);
        containerRef.current?.classList.add('resizing');
        event.preventDefault();
    }

    function handlePointerMove(event) {
        if (!draggingRef.current || !containerRef.current) return;

        const containerBounds = containerRef.current.getBoundingClientRect();
        const sidebar = containerRef.current.querySelector('.sidebar');
        if (!sidebar) return;

        const sidebarBounds = sidebar.getBoundingClientRect();
        setSidebarWidth(
            clampSidebarWidth(
                event.clientX - sidebarBounds.left,
                containerBounds.width
            )
        );
    }

    function stopDragging(event) {
        if (!draggingRef.current) return;
        if (event && event.pointerId !== undefined
            && event.currentTarget.hasPointerCapture(event.pointerId)) {
            event.currentTarget.releasePointerCapture(event.pointerId);
        }

        draggingRef.current = false;
        containerRef.current?.classList.remove('resizing');
    }

    function handleResizerKeyDown(event) {
        const step = event.shiftKey ? 40 : 10;
        let nextWidth = sidebarWidth;

        if (event.key === 'ArrowLeft') nextWidth -= step;
        else if (event.key === 'ArrowRight') nextWidth += step;
        else if (event.key === 'Home') nextWidth = MIN_SIDEBAR_WIDTH;
        else if (event.key === 'End') nextWidth = MAX_SIDEBAR_WIDTH;
        else return;

        event.preventDefault();
        const width = containerRef.current?.clientWidth || window.innerWidth;
        setSidebarWidth(clampSidebarWidth(nextWidth, width));
    }

    function handleResizerDoubleClick() {
        const width = containerRef.current?.clientWidth || window.innerWidth;
        setSidebarWidth(clampSidebarWidth(DEFAULT_SIDEBAR_WIDTH, width));
    }

    function handlePropertiesPointerDown(event) {
        if (propertiesCollapsed || event.button !== 0) return;

        propertiesDraggingRef.current = true;
        event.currentTarget.setPointerCapture(event.pointerId);
        containerRef.current?.classList.add('resizing-properties');
        event.preventDefault();
    }

    function handlePropertiesPointerMove(event) {
        if (!propertiesDraggingRef.current || !containerRef.current) return;

        const bounds = containerRef.current.getBoundingClientRect();
        setPropertiesWidth(
            clampPropertiesWidth(bounds.right - event.clientX, bounds.width)
        );
    }

    function stopPropertiesDragging(event) {
        if (!propertiesDraggingRef.current) return;
        if (event && event.pointerId !== undefined
            && event.currentTarget.hasPointerCapture(event.pointerId)) {
            event.currentTarget.releasePointerCapture(event.pointerId);
        }

        propertiesDraggingRef.current = false;
        containerRef.current?.classList.remove('resizing-properties');
    }

    function handlePropertiesResizerKeyDown(event) {
        const step = event.shiftKey ? 40 : 10;
        let nextWidth = propertiesWidth;

        if (event.key === 'ArrowLeft') nextWidth += step;
        else if (event.key === 'ArrowRight') nextWidth -= step;
        else if (event.key === 'Home') nextWidth = MIN_PROPERTIES_WIDTH;
        else if (event.key === 'End') nextWidth = MAX_PROPERTIES_WIDTH;
        else return;

        event.preventDefault();
        const width = containerRef.current?.clientWidth || window.innerWidth;
        setPropertiesWidth(clampPropertiesWidth(nextWidth, width));
    }

    function handlePropertiesResizerDoubleClick() {
        const width = containerRef.current?.clientWidth || window.innerWidth;
        setPropertiesWidth(clampPropertiesWidth(DEFAULT_PROPERTIES_WIDTH, width));
    }

    const menuActions = (
        <FoobarMenuActions
            contentView={contentView}
            propertiesVisible={!propertiesCollapsed}
            onToggleProperties={() => setPropertiesCollapsed((value) => !value)}
            onExecuteAction={executeActivityBarAction}
            onOpenSpotlight={openSpotlight}
            onOpenRecycleBin={openRecycleBin}
        />
    );
    const moveMenuActionsToTitlebar = menuPresentationMode === 'contextual' && standaloneHost;

    return (
        <div className="app-shell">
            <BackgroundLayer src={backgroundImageSrc} presentation={backgroundPresentation} />
            <CustomTitlebar
                currentTrackPath={playingTrackPath}
                playbackState={playbackController.playbackState}
                menuActions={moveMenuActionsToTitlebar ? menuActions : null}
                onOpenMenu={moveMenuActionsToTitlebar ? titlebarMenuTrigger : null}
                onStandaloneModeChange={setStandaloneHost}
            />
            <FoobarMenuBar
                isDemoMode={isDemoMode}
                contentView={contentView}
                propertiesVisible={!propertiesCollapsed}
                presentationMode={menuPresentationMode}
                showActions={!moveMenuActionsToTitlebar}
                contextualMenuInTitlebar={moveMenuActionsToTitlebar}
                hostModeResolved={standaloneHost !== null}
                onRegisterTitlebarMenuTrigger={registerTitlebarMenuTrigger}
                onToggleProperties={() => setPropertiesCollapsed((value) => !value)}
                onExecuteAction={executeActivityBarAction}
                onOpenSpotlight={openSpotlight}
            />
            <div
                ref={containerRef}
                className={'cui-container'
                    + (sidebarCollapsed ? ' sidebar-collapsed' : '')
                    + (propertiesCollapsed ? ' properties-collapsed' : '')}
                style={{
                    '--sidebar-width': sidebarWidth + 'px',
                    '--properties-width': propertiesWidth + 'px',
                    '--activity-panel-opacity': Math.round((backgroundPresentation.enabled === true && backgroundPresentation.applyToActivityPanels === true ? backgroundPresentation.activityPanelOpacity : 1) * 100) + '%'
                }}
            >
                <ActivityBar
                    buttons={activityBarConfig.buttons}
                    actionCatalog={activityBarActionCatalog}
                    onExecuteAction={executeActivityBarAction}
                    onOpenSettingsCenter={() => openSettingsCenter('settings')}
                    onOpenAppearance={openAppearanceSettings}
                    onOpenThemeAutoPresetManager={openThemeAutoPresetManager}
                    onOpenWindowsColorAutoPresetManager={openWindowsColorAutoPresetManager}
                    onOpenBackgroundAutoPresetManager={openBackgroundAutoPresetManager}
                    onOpenBackgroundLibrary={openBackgroundLibraryFromMenu}
                    onOpenDiagnostics={openSettingsDiagnostics}
                    onOpenSettingsBackup={openSettingsBackup}
                    onOpenWaveformCacheSettings={openWaveformCacheSettings}
                    onOpenDspAutoPresetManager={openDspAutoPresetManager}
                    onOpenActivityBarManager={openActivityBarManager}
                />

                <SettingsCenterDialog
                    open={settingsCenterOpen}
                    initialSection={settingsCenterSection}
                    onClose={closeSettingsCenter}
                    onOpenWindowsColorAutoPresetManager={openWindowsColorAutoPresetManager}
                    onOpenActivityBarManager={openActivityBarManager}
                    onOpenExternalToolsSettings={openExternalToolsSettings}
                    onOpenWaveformCacheSettings={openWaveformCacheSettings}
                    onOpenDspAutoPresetManager={openDspAutoPresetManager}
                    onOpenThemeAutoPresetManager={openThemeAutoPresetManager}
                    onOpenBackgroundAutoPresetManager={openBackgroundAutoPresetManager}
                    backgroundPresentation={backgroundPresentation}
                    onBackgroundPresentationChange={updateBackgroundPresentation}
                    onOpenBackgroundLibrary={openBackgroundLibraryFromMenu}
                    onOpenSettingsBackup={openSettingsBackup}
                    onOpenYearbook={() => selectSidebarView('yearbook')}
                    onOpenLibrary={() => {
                        setSidebarView('library');
                        setSidebarCollapsed(false);
                    }}
                    onOpenSpectrumSettings={openSpectrumSettings}
                    onOpenMultimediaDiagnostics={openDiagnostics}
                    menuPresentationMode={menuPresentationMode}
                    propertiesContextAction={propertiesContextAction}
                    onPropertiesContextActionChange={updatePropertiesContextAction}
                    onMenuPresentationModeChange={(value) => {
                        try {
                            setMenuPresentationMode(writeMenuPresentationMode(value));
                        } catch (error) {
                            console.error('[Settings] No se pudo guardar el modo de menú.', error);
                        }
                    }}
                />
                <BackgroundLibraryDialog open={backgroundLibraryOpen} themes={themeSnapshot.themes || []} activeThemeId={themeSnapshot.activeThemeId || 'default'} onClose={() => setBackgroundLibraryOpen(false)} />
                <AutoPresetAssignmentDialog open={Boolean(autoPresetAssignment)} type={autoPresetAssignment?.type} scope={autoPresetAssignment?.scope} path={autoPresetAssignment?.path} isDemoMode={isDemoMode} onClose={() => setAutoPresetAssignment(null)} />
                <WindowsColorAutoPresetManagerHost
                    open={windowsColorAutoPresetManagerOpen}
                    onClose={closeWindowsColorAutoPresetManager}
                />

                <ExternalToolsDialog
                    open={externalToolsSettingsOpen}
                    config={externalToolsConfig}
                    onClose={closeExternalToolsSettings}
                    onSave={saveExternalToolsConfig}
                />
                <SettingsBackupDialog
                    open={settingsBackupOpen}
                    onClose={closeSettingsBackup}
                />
                <WaveformCacheSettingsDialog
                    open={waveformCacheSettingsOpen}
                    cacheActions={waveformCacheActions}
                    progress={waveformCacheProgress}
                    onClose={closeWaveformCacheSettings}
                />
                <DspAutoPresetDialog
                    open={dspAutoPresetManagerOpen}
                    currentTrackPath={playingTrackPath}
                    isDemoMode={isDemoMode}
                    onClose={closeDspAutoPresetManager}
                />
                <ThemeAutoPresetDialog
                    open={themeAutoPresetManagerOpen}
                    currentTrackPath={playingTrackPath}
                    isDemoMode={isDemoMode}
                    onClose={closeThemeAutoPresetManager}
                />
                <BackgroundAutoPresetDialog
                    open={backgroundAutoPresetManagerOpen}
                    currentTrackPath={playingTrackPath}
                    currentSubsong={playingTrackSubsong ?? 0}
                    isDemoMode={isDemoMode}
                    onClose={closeBackgroundAutoPresetManager}
                    onOpenLibrary={openBackgroundLibraryFromMenu}
                />
                <SpotlightDialog
                    open={spotlightOpen}
                    items={items}
                    playingItemIndex={playingItemIndex}
                    playbackState={playbackState}
                    globalSearchService={globalSpotlightSearchService}
                    directoryCatalog={spotlightDirectoryCatalog}
                    onPlay={playItem}
                    onSelectGlobal={selectGlobalSpotlightItem}
                    onClose={closeSpotlight}
                />
                <ActivityBarManagerDialog
                    open={activityBarManagerOpen}
                    buttons={activityBarConfig.buttons}
                    actionCatalog={activityBarActionCatalog}
                    onClose={closeActivityBarManager}
                    onAddButton={addActivityBarButton}
                    onRemoveButton={removeActivityBarButton}
                    onUpdateButton={updateActivityBarButton}
                    onMoveButton={moveActivityBarButton}
                    onRestoreDefaults={restoreActivityBarDefaults}
                    onExportConfig={() => JSON.stringify(activityBarConfig, null, 2)}
                    onImportConfig={(json) => {
                        replaceActivityBarConfig(json);
                        setActivityActionError('');
                    }}
                />

                <Sidebar
                    visible={!sidebarCollapsed}
                    activeView={sidebarView}
                    externalTools={externalToolsConfig}
                    onOpenSettings={openExternalToolsSettings}
                    spectrumSettingsRequest={spectrumSettingsRequest}
                    playlists={playlists}
                    activePlaylistGuid={activePlaylistGuid}
                    onActivatePlaylist={activateManagedPlaylist}
                    onRefreshPlaylists={refreshPlaylist}
                    catalogRequested={spotlightOpen}
                    onDirectoryCatalogChange={handleDirectoryCatalogChange}
                    onReFacetsNavigationReady={handleReFacetsNavigationReady}
                    onBeforeFacetChange={confirmFacetNavigation}
                    onShareYear={shareYearFolder}
                    onAssignFolderRule={(type, path) => setAutoPresetAssignment({ type, scope: 'folder', path })}
                    onRenameSubfolder={handleRequestRenameSubfolder}
                />

                <div
                    className="sidebar-resizer"
                    role="separator"
                    aria-label="Cambiar ancho del panel lateral"
                    aria-orientation="vertical"
                    aria-valuemin={MIN_SIDEBAR_WIDTH}
                    aria-valuemax={MAX_SIDEBAR_WIDTH}
                    aria-valuenow={sidebarWidth}
                    tabIndex={sidebarCollapsed ? -1 : 0}
                    title="Arrastrar para cambiar el ancho"
                    onPointerDown={handlePointerDown}
                    onPointerMove={handlePointerMove}
                    onPointerUp={stopDragging}
                    onPointerCancel={stopDragging}
                    onLostPointerCapture={() => {
                        draggingRef.current = false;
                        containerRef.current?.classList.remove('resizing');
                    }}
                    onKeyDown={handleResizerKeyDown}
                    onDoubleClick={handleResizerDoubleClick}
                />

                {activityActionError && (
                    <div className="activitybar-action-error" role="alert">
                        <span>{activityActionError}</span>
                        <button
                            type="button"
                            aria-label="Cerrar aviso de error"
                            onClick={() => setActivityActionError('')}
                        >
                            ×
                        </button>
                    </div>
                )}

                <main className="main-playlist">
                    <section id="PlaylistPanel" aria-label="Playlist">
                        {isDemoMode && (
                            <div className="demo-notice">
                                Modo de demostración: los datos no proceden de foobar2000.
                            </div>
                        )}

                        <div className="playlist-content">
                            <div
                                className={'playlist-list-view' + (contentView === 'playlist' ? '' : ' is-hidden')}
                                aria-hidden={contentView !== 'playlist'}
                            >
                                <PlaylistTable
                                    items={items}
                                    totalItems={items.length}
                                    focusedItem={focusedItem}
                                    selectedIndices={selectedIndices}
                                    playingItemIndex={playingItemIndex}
                                    playbackState={playbackState}
                                    playlistGuid={activePlaylistGuid}
                                    scrollRequest={scrollRequest}
                                    cutItem={cutItem}
                                    cutSelection={cutSelection}
                                    playlistOrderModified={playlistOrderModified}
                                    enumerationHighlightPaths={enumerationHighlightPaths}
                                    selectionLocked={bulkTagEditorBusy}
                                    onSelect={selectItems}
                                    onPlay={playItem}
                                    onRename={handleRequestRenameFile}
                                    onReorder={async (nextItems) => {
                                        try {
                                            await reorderPlaylistItems(nextItems);
                                            setActivityActionError('');
                                        } catch (error) {
                                            setActivityActionError('Drag and Drop: ' + (error?.message || String(error)));
                                        }
                                    }}
                                    onContextMenu={(index, point, selectionIndices) => {
                                        void openPlaylistContextMenu(index, point, selectionIndices);
                                    }}
                                />
                            </div>
                            <MediaPlaybackProbe
                                viewMode={contentView}
                                diagnosticsOpen={diagnosticsOpen}
                                onCloseDiagnostics={() => setDiagnosticsOpen(false)}
                                onArtworkContextMenu={handleViewerArtworkContextMenu}
                            />
                        </div>

                    </section>
                </main>

                <div
                    className="properties-resizer"
                    role="separator"
                    aria-label="Cambiar ancho del panel de propiedades"
                    aria-orientation="vertical"
                    aria-valuemin={MIN_PROPERTIES_WIDTH}
                    aria-valuemax={MAX_PROPERTIES_WIDTH}
                    aria-valuenow={propertiesWidth}
                    tabIndex={propertiesCollapsed ? -1 : 0}
                    title="Arrastrar para cambiar el ancho"
                    onPointerDown={handlePropertiesPointerDown}
                    onPointerMove={handlePropertiesPointerMove}
                    onPointerUp={stopPropertiesDragging}
                    onPointerCancel={stopPropertiesDragging}
                    onLostPointerCapture={() => {
                        propertiesDraggingRef.current = false;
                        containerRef.current?.classList.remove('resizing-properties');
                    }}
                    onKeyDown={handlePropertiesResizerKeyDown}
                    onDoubleClick={handlePropertiesResizerDoubleClick}
                />

                <PropertiesPanel
                    selectedItem={selectedItem}
                    selectedItems={selectedPlaylistItems}
                    properties={trackProperties}
                    loading={propertiesLoading}
                    error={propertiesError}
                    fileMetadata={windowsFileMetadata}
                    fileMetadataLoading={windowsFileMetadataLoading}
                    fileMetadataError={windowsFileMetadataError}
                    playlistGuid={activePlaylistGuid}
                    playlistIndex={activePlaylist?.index}
                    bulkEditorBusy={bulkTagEditorBusy}
                    onBulkEditorBusyChange={setBulkTagEditorBusy}
                    onRefreshPlaylistItem={refreshPlaylistItem}
                    onValidateBulkSelection={({ selection, playlistGuid, playlistIndex }) => {
                        if (activePlaylistGuid !== playlistGuid) {
                            return 'La playlist activa cambió desde que abriste el editor.';
                        }
                        if (Number(activePlaylist?.index) !== Number(playlistIndex)) {
                            return 'El índice de la playlist activa cambió. Vuelve a abrir el editor.';
                        }
                        for (const original of selection) {
                            const current = items.find((entry) => Number(entry.index) === Number(original.index));
                            if (!current) return 'Ya no existe la fila ' + (Number(original.index) + 1) + ' de la selección.';
                            if (String(current.handle || '') !== String(original.handle || '')) {
                                return 'Cambió la identidad de la fila ' + (Number(original.index) + 1) + '.';
                            }
                            const originalPath = normalizeMediaPath(stripSubsongSuffix(original.absolutePath || original.path || ''));
                            const currentPath = normalizeMediaPath(stripSubsongSuffix(current.absolutePath || current.path || ''));
                            if (!originalPath || originalPath !== currentPath
                                || normalizePlaylistSubsong(original.subsong) !== normalizePlaylistSubsong(current.subsong)) {
                                return 'Cambió la ruta o subsong de la fila ' + (Number(original.index) + 1) + '.';
                            }
                        }
                        return true;
                    }}
                    onRefreshBulkPlaylistRows={async (changedResults, plans) => {
                        const changedKeys = new Set(changedResults.map((entry) => entry.key));
                        const completedPlans = plans.filter((plan) => changedKeys.has(plan.key));
                        const rowsToRefresh = new Map();
                        completedPlans.forEach((plan) => {
                            collectPlaylistPhysicalFileRows(items, plan.physicalPath).forEach((row) => {
                                rowsToRefresh.set(String(row.index) + '|' + String(row.handle), row);
                            });
                        });
                        const failures = [];
                        for (const row of rowsToRefresh.values()) {
                            try {
                                const refreshed = await refreshPlaylistItem({
                                    index: row.index,
                                    handle: row.handle
                                });
                                if (refreshed !== true) {
                                    failures.push('Fila ' + (row.index + 1) + ': no se confirmó la actualización.');
                                }
                            } catch (failure) {
                                failures.push('Fila ' + (row.index + 1) + ': '
                                    + (failure?.message || String(failure)));
                            }
                        }
                        if (failures.length) throw new Error(failures.join(' '));
                    }}
                />

                {contextPopup && (
                    <FoobarMenuPopup
                        key={contextPopup.requestId}
                        nodes={contextPopup.nodes}
                        position={contextPopup.position}
                        ariaLabel={contextPopup.kind==='playlist' ? 'Acciones de la canción' : 'Acciones del artwork'}
                        onRunCommand={runContextPopupCommand}
                        onClose={closeContextPopup}
                    />
                )}
                <RenameFileDialog
                    open={Boolean(renameFileItem)}
                    item={renameFileItem}
                    busy={renameFileBusy}
                    error={renameFileError}
                    onClose={() => { if (!renameFileBusy) { setRenameFileItem(null); setRenameFileError(''); } }}
                    onSubmit={handleRenameFileSubmit}
                />
                <RenameSubfolderDialog
                    open={Boolean(renameSubfolderRequest)}
                    directories={renameSubfolderRequest?.directories || []}
                    maps={renameSubfolderMaps}
                    mapErrors={renameSubfolderMapErrors}
                    mapsLoading={renameSubfolderMapsLoading}
                    busy={renameSubfolderBusy}
                    error={renameSubfolderError}
                    onClose={handleCloseRenameSubfolder}
                    onSubmit={handleRenameSubfolderSubmit}
                />
                <EnumerationOrderDecisionDialog
                    open={Boolean(moveEnumerationPrompt)}
                    fileName={moveEnumerationPrompt?.fileName || ''}
                    canRemove={Boolean(moveEnumerationPrompt)}
                    removeReason="Solo se quitará el prefijo numérico del archivo que estás moviendo; no se modificarán los demás archivos de ninguna carpeta."
                    onKeep={handleMoveEnumerationKeep}
                    onRemove={handleMoveEnumerationRemove}
                    onCancel={handleMoveEnumerationCancel}
                />
                <DuplicateEnumerationDialog
                    open={Boolean(enumerationDuplicateReview)}
                    folderPath={enumerationDuplicateReview?.folderPath || ''}
                    groups={enumerationDuplicateReview?.groups || []}
                    onClose={() => setEnumerationDuplicateReview(null)}
                />
                <EnumerationPreviewDialog
                    open={Boolean(enumerationPreview)}
                    preview={enumerationPreview}
                    busy={enumerationBusy}
                    progress={enumerationProgress}
                    error={enumerationError}
                    onClose={() => {
                        if (!enumerationBusy) {
                            setEnumerationPreview(null);
                            setEnumerationProgress(null);
                            setEnumerationError('');
                        }
                    }}
                    onExecute={handleEnumerationExecute}
                />
                <EnumerationRecoveryDialog
                    open={enumerationRecoveryOpen}
                    entries={enumerationRecoveryEntries}
                    busy={enumerationRecoveryBusy}
                    progress={enumerationRecoveryProgress}
                    error={enumerationRecoveryError}
                    onClose={() => {
                        if (!enumerationRecoveryBusy) setEnumerationRecoveryOpen(false);
                    }}
                    onRecover={handleRecoverEnumerationTransaction}
                />
                <BulkCutPastePreviewDialog
                    preview={bulkCutPastePreview}
                    busy={bulkCutPasteBusy}
                    progress={bulkCutPasteProgress}
                    error={bulkCutPasteError}
                    onExecute={handleExecuteBulkCutPastePreview}
                    onClose={() => {
                        if (!bulkCutPasteBusy) {
                            setBulkCutPastePreview(null);
                            setBulkCutPasteError('');
                        }
                    }}
                />
                <BulkCutPasteRecoveryDialog
                    open={bulkCutPasteRecoveryOpen && !enumerationRecoveryOpen}
                    entries={bulkCutPasteRecoveryEntries}
                    busy={bulkCutPasteRecoveryBusy}
                    progress={bulkCutPasteRecoveryProgress}
                    error={bulkCutPasteRecoveryError}
                    onClose={() => {
                        if (!bulkCutPasteRecoveryBusy) setBulkCutPasteRecoveryOpen(false);
                    }}
                    onRecover={handleRecoverBulkCutPasteTransaction}
                />
                <ConfirmationDialog
                    request={confirmationRequest}
                    onCancel={() => finishConfirmation(false)}
                    onConfirm={() => finishConfirmation(true)}
                />
            </div>
            <WaveformSeekbar
                onCacheControllerChange={handleWaveformCacheActionsChange}
                onCacheProgressChange={handleWaveformCacheProgressChange}
            />
            <PlaybackBar
                controller={playbackController}
                hasCurrentTrack={Boolean(playingItem || playbackController.currentTrack)}
                onFocusPlayingTrack={focusPlayingTrack}
            />
            <StatusBar
                message={status}
                playbackController={playbackController}
                playlists={playlists}
                activePlaylist={activePlaylist}
                items={items}
                selectedIndices={selectedIndices}
            />
        </div>
    );
}


export default function App() {
    return (
        <AppErrorBoundary>
            <AppContent />
        </AppErrorBoundary>
    );
}
