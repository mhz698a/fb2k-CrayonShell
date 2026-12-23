import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getFooSdk } from '../../services/fooSdk.js';
import mpcIconUrl from '../../../assets/mpc.ico';
import {
    createStructureService,
    createVerboseFolderMapsService
} from '../../features/structure/structureService.js';
import {
    resolveStructureFolderCaptionFromPath,
    resolveStructureYear
} from '../../features/structure/structureInfrastructure.js';
import { evaluateTitlebarTrackTitleFormat } from './titlebarTitleFormat.js';
import {
    formatTitlebarWindowCaptionParts,
    getPhysicalTitlebarHeight,
    getTitlebarWindowCaptionParts,
    isStandaloneWindowMode,
    readFullscreenState,
    readMaximizedState
} from './titlebarUtils.js';

function assertWindowSuccess(response, operation) {
    if (!response || response.success === false) {
        throw new Error(
            response?.error
            || ('El host no pudo ejecutar ' + operation + '.')
        );
    }
    return response;
}

function BrandMark({ onOpenMenu }) {
    const icon = (
        <img
            className="crayonshell-titlebar-mark-icon"
            src={mpcIconUrl}
            alt=""
            aria-hidden="true"
            draggable="false"
        />
    );

    if (typeof onOpenMenu !== 'function') return icon;

    return (
        <button
            type="button"
            className="crayonshell-titlebar-mark"
            aria-label="Abrir menú principal de foobar2000"
            title="Abrir menú principal de foobar2000"
            aria-haspopup="menu"
            data-foobar-menu-trigger="true"
            onClick={(event) => onOpenMenu(event.currentTarget)}
        >
            {icon}
        </button>
    );
}

/**
 * Owns the Standalone window chrome only. The component deliberately renders
 * nothing in DUI/CUI panel mode, leaving the panel layout untouched.
 */
export default function CustomTitlebar({
    currentTrackPath = '',
    playbackState = 'stopped',
    internalBasePath = '',
    infrastructureClassification = 'subfolder',
    menuActions = null,
    onOpenMenu = null,
    onStandaloneModeChange
}) {
    const [windowSdk, setWindowSdk] = useState(null);
    const [visible, setVisible] = useState(false);
    const [maximized, setMaximized] = useState(false);
    const [fullscreen, setFullscreen] = useState(false);
    const [structureSnapshot, setStructureSnapshot] = useState(null);
    const [verboseFolderMaps, setVerboseFolderMaps] = useState(null);
    const [formattedTrack, setFormattedTrack] = useState(null);
    const structureService = useMemo(() => createStructureService(), []);
    const verboseFolderMapsService = useMemo(() => createVerboseFolderMapsService(), []);
    const maximizeButtonRef = useRef(null);
    const nativeStateRef = useRef({
        sdk: null,
        originalTitlebarHeight: null,
        framelessApplied: false,
        unsubscribe: null
    });

    useEffect(() => {
        let active = true;
        let sdk = null;
        let restorePromise = null;

        function restoreNativeWindowShell() {
            if (restorePromise) return restorePromise;
            const state = nativeStateRef.current;
            if (!state.sdk?.ui || !state.framelessApplied) return Promise.resolve();

            state.framelessApplied = false;
            restorePromise = (async () => {
                try {
                    await state.sdk.ui.setMaximizeButtonRegion();
                    if (state.originalTitlebarHeight != null) {
                        await state.sdk.ui.setTitlebarHeight(state.originalTitlebarHeight);
                    }
                    await state.sdk.ui.setFrameless(false);
                } catch (error) {
                    console.warn('[CustomTitlebar] No se pudo restaurar el marco nativo.', error);
                }
            })();
            return restorePromise;
        }

        async function initializeWindowShell() {
            try {
                sdk = getFooSdk();
                if (typeof sdk.ui?.getMode !== 'function') {
                    throw new Error('El SDK no expone fb.ui.getMode().');
                }

                const mode = assertWindowSuccess(
                    await sdk.ui.getMode(),
                    'window.getMode'
                );

                if (!isStandaloneWindowMode(mode)) {
                    if (active) {
                        document.documentElement.dataset.crayonshellHostMode =
                            mode.mode || (mode.panelMode ? 'panel' : 'unknown');
                        setVisible(false);
                        onStandaloneModeChange?.(false);
                    }
                    return;
                }

                if (typeof sdk.ui.setFrameless !== 'function'
                    || typeof sdk.ui.setTitlebarHeight !== 'function'
                    || typeof sdk.ui.setMaximizeButtonRegion !== 'function') {
                    throw new Error('El SDK no dispone de todas las APIs de ventana en fb.ui.');
                }

                let originalHeight = null;
                if (typeof sdk.ui.getTitlebarHeight === 'function') {
                    const original = await sdk.ui.getTitlebarHeight();
                    if (original?.success !== false && Number.isFinite(original?.height)) {
                        originalHeight = original.height;
                    }
                }

                // Publish the restore information before mutating native window state.
                // Cleanup can then restore the frame even if the component unmounts mid-request.
                nativeStateRef.current.sdk = sdk;
                nativeStateRef.current.originalTitlebarHeight = originalHeight;
                nativeStateRef.current.framelessApplied = true;

                assertWindowSuccess(
                    await sdk.ui.setFrameless(true),
                    'window.setFrameless'
                );
                if (!active) {
                    await restoreNativeWindowShell();
                    return;
                }

                assertWindowSuccess(
                    await sdk.ui.setTitlebarHeight(
                        getPhysicalTitlebarHeight(window.devicePixelRatio)
                    ),
                    'window.setTitlebarHeight'
                );
                if (!active) {
                    await restoreNativeWindowShell();
                    return;
                }

                const initialState = typeof sdk.ui.getState === 'function'
                    ? await sdk.ui.getState()
                    : await sdk.ui.getTitlebarInfo();
                assertWindowSuccess(initialState, 'window.getState');

                if (!active) {
                    await restoreNativeWindowShell();
                    return;
                }
                setWindowSdk(sdk);
                setMaximized(readMaximizedState(initialState) === true);
                setFullscreen(readFullscreenState(initialState) === true);
                document.documentElement.dataset.crayonshellHostMode = 'standalone';
                setVisible(true);
                onStandaloneModeChange?.(true);

                if (typeof sdk.on === 'function') {
                    const unsubscribe = sdk.on('window:stateChanged', (payload = {}) => {
                        if (!active) return;
                        const nextMaximized = readMaximizedState(payload);
                        const nextFullscreen = readFullscreenState(payload);
                        if (nextMaximized !== null) setMaximized(nextMaximized);
                        if (nextFullscreen !== null) setFullscreen(nextFullscreen);
                    });
                    if (typeof unsubscribe === 'function') {
                        nativeStateRef.current.unsubscribe = unsubscribe;
                    }
                }
            } catch (error) {
                await restoreNativeWindowShell();

                if (active) {
                    console.warn('[CustomTitlebar] Se conserva el marco nativo de foobar2000.', error);
                    document.documentElement.dataset.crayonshellHostMode = 'standalone-fallback';
                    setVisible(false);
                    onStandaloneModeChange?.(false);
                }
            }
        }

        void initializeWindowShell();

        return () => {
            active = false;
            nativeStateRef.current.unsubscribe?.();
            nativeStateRef.current.unsubscribe = null;
            onStandaloneModeChange?.(false);

            void restoreNativeWindowShell();
        };
    }, []);

    useEffect(() => {
        if (!visible) {
            setVerboseFolderMaps(null);
            return undefined;
        }

        let active = true;
        void verboseFolderMapsService.load().then((result) => {
            if (active) setVerboseFolderMaps(result.snapshot?.maps || null);
        }).catch((error) => {
            if (!active) return;
            console.warn('[CustomTitlebar] No se pudieron cargar los mapas Verbose.', error);
            setVerboseFolderMaps(null);
        });

        return () => {
            active = false;
        };
    }, [visible, verboseFolderMapsService]);

    useEffect(() => {
        if (!visible || !currentTrackPath) {
            setStructureSnapshot(null);
            return undefined;
        }

        let active = true;
        setStructureSnapshot(null);
        void structureService.load().then((result) => {
            if (active) setStructureSnapshot(result.snapshot || null);
        });

        return () => {
            active = false;
        };
    }, [visible, currentTrackPath, structureService]);

    useEffect(() => {
        if (!visible
            || !currentTrackPath
            || (playbackState !== 'playing' && playbackState !== 'paused')) {
            setFormattedTrack(null);
            return undefined;
        }

        let active = true;
        setFormattedTrack(null);
        void evaluateTitlebarTrackTitleFormat(currentTrackPath, internalBasePath).then((result) => {
            if (active) setFormattedTrack(result);
        }).catch((error) => {
            if (!active) return;
            console.warn('[CustomTitlebar] No se pudo evaluar el title formatting de la pista reproducida.', error);
            setFormattedTrack(null);
        });

        return () => {
            active = false;
        };
    }, [visible, currentTrackPath, playbackState, internalBasePath]);

    const structureResolution = useMemo(
        () => resolveStructureYear(structureSnapshot?.infrastructure, formattedTrack?.year),
        [structureSnapshot, formattedTrack?.year]
    );
    const folderClassification = useMemo(() => {
        if (infrastructureClassification === 'domain') {
            return structureResolution?.domain ? '[' + structureResolution.domain + ']' : '';
        }
        if (infrastructureClassification === 'superdomain') {
            return structureResolution?.superdomain ? '[' + structureResolution.superdomain + ']' : '';
        }

        const isSubfolderClassification = (
            infrastructureClassification === 'subfolder'
            || infrastructureClassification === 'subfolder-business'
        );
        if (!isSubfolderClassification) {
            const value = structureResolution?.classifications?.[infrastructureClassification];
            if (value === undefined) return '';
            return '[' + String(value === null ? 'forbidden-non-existent' : value) + ']';
        }

        const mapType = infrastructureClassification === 'subfolder-business'
            ? 'business'
            : 'architecture';
        return resolveStructureFolderCaptionFromPath(
            formattedTrack?.path,
            structureResolution,
            verboseFolderMaps,
            mapType
        );
    }, [
        infrastructureClassification,
        formattedTrack?.path,
        structureResolution,
        verboseFolderMaps
    ]);
    const titlebarCaptionParts = useMemo(
        () => getTitlebarWindowCaptionParts({
            playbackState,
            formattedTrack,
            folderClassification
        }),
        [playbackState, formattedTrack, folderClassification]
    );
    const titlebarCaption = useMemo(
        () => formatTitlebarWindowCaptionParts(titlebarCaptionParts),
        [titlebarCaptionParts]
    );

    const reportMaximizeButtonRegion = useCallback(() => {
        const button = maximizeButtonRef.current;
        if (!visible || fullscreen || !button || !windowSdk?.ui?.setMaximizeButtonRegion) return;

        const bounds = button.getBoundingClientRect();
        if (bounds.width <= 0 || bounds.height <= 0) return;

        void windowSdk.ui.setMaximizeButtonRegion({
            x: bounds.left,
            y: bounds.top,
            width: bounds.width,
            height: bounds.height
        }).then((response) => {
            if (response?.success === false) {
                console.warn('[CustomTitlebar] Windows Snap Layouts no está disponible.', response.error);
            }
        }).catch((error) => {
            console.warn('[CustomTitlebar] No se pudo registrar la región de maximizar.', error);
        });
    }, [visible, fullscreen, windowSdk]);

    useEffect(() => {
        const button = maximizeButtonRef.current;
        if (!button || typeof ResizeObserver === 'undefined') return undefined;

        const observer = new ResizeObserver(reportMaximizeButtonRegion);
        observer.observe(button);
        window.addEventListener('resize', reportMaximizeButtonRegion);
        const frame = window.requestAnimationFrame(reportMaximizeButtonRegion);

        return () => {
            observer.disconnect();
            window.removeEventListener('resize', reportMaximizeButtonRegion);
            window.cancelAnimationFrame(frame);
        };
    }, [reportMaximizeButtonRegion]);

    useEffect(() => {
        if (!visible || !windowSdk?.ui?.setTitlebarHeight) return undefined;

        const updatePhysicalTitlebarHeight = () => {
            void windowSdk.ui.setTitlebarHeight(
                getPhysicalTitlebarHeight(window.devicePixelRatio)
            ).then((response) => {
                if (response?.success === false) {
                    console.warn('[CustomTitlebar] No se pudo ajustar la altura física.', response.error);
                }
            }).catch((error) => {
                console.warn('[CustomTitlebar] No se pudo ajustar la altura física.', error);
            });
        };

        window.addEventListener('resize', updatePhysicalTitlebarHeight);
        return () => window.removeEventListener('resize', updatePhysicalTitlebarHeight);
    }, [visible, windowSdk]);

    const minimizeWindow = useCallback(async () => {
        try {
            assertWindowSuccess(await windowSdk?.ui?.minimize(), 'window.minimize');
        } catch (error) {
            console.error('[CustomTitlebar] No se pudo minimizar la ventana.', error);
        }
    }, [windowSdk]);

    const toggleMaximizeWindow = useCallback(async () => {
        try {
            const response = assertWindowSuccess(
                await windowSdk?.ui?.toggleMaximize(),
                'window.toggleMaximize'
            );
            if (typeof response.maximized === 'boolean') setMaximized(response.maximized);
        } catch (error) {
            console.error('[CustomTitlebar] No se pudo maximizar la ventana.', error);
        }
    }, [windowSdk]);

    const closeWindow = useCallback(async () => {
        try {
            assertWindowSuccess(await windowSdk?.ui?.close(), 'window.close');
        } catch (error) {
            console.error('[CustomTitlebar] No se pudo cerrar la ventana.', error);
        }
    }, [windowSdk]);

    if (!visible) return null;

    return (
        <fb-titlebar
            className={'crayonshell-titlebar' + (fullscreen ? ' is-fullscreen' : '')}
            aria-label="Barra de título de CrayonShell"
        >
            <span slot="left" className="crayonshell-titlebar-brand">
                <BrandMark onOpenMenu={onOpenMenu} />
                <strong
                    className="crayonshell-titlebar-caption"
                    title={titlebarCaption}
                >
                    {titlebarCaption}
                </strong>
            </span>

            <span slot="right" className="crayonshell-titlebar-controls">
                {menuActions && (
                    <div className="crayonshell-titlebar-menu-actions">
                        {menuActions}
                    </div>
                )}
                <button
                    type="button"
                    className="crayonshell-window-button"
                    aria-label="Minimizar"
                    onClick={() => void minimizeWindow()}
                >
                    <span className="crayonshell-minimize-glyph" aria-hidden="true" />
                </button>
                <button
                    ref={maximizeButtonRef}
                    type="button"
                    className="crayonshell-window-button"
                    aria-label={maximized ? 'Restaurar' : 'Maximizar'}
                    onClick={() => void toggleMaximizeWindow()}
                >
                    {maximized
                        ? <span className="crayonshell-restore-glyph" aria-hidden="true" />
                        : <span className="crayonshell-maximize-glyph" aria-hidden="true" />}
                </button>
                <button
                    type="button"
                    className="crayonshell-window-button is-close"
                    aria-label="Cerrar"
                    onClick={() => void closeWindow()}
                >
                    <span className="crayonshell-close-glyph" aria-hidden="true" />
                </button>
            </span>
        </fb-titlebar>
    );
}
