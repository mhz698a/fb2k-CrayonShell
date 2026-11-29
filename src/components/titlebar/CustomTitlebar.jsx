import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getFooSdk } from '../../services/fooSdk.js';
import { createStructureService } from '../../features/structure/structureService.js';
import {
    extractStructureYearFromPath,
    resolveStructureFolderCaption,
    resolveStructurePath
} from '../../features/structure/structureInfrastructure.js';
import {
    formatTitlebarWindowCaptionParts,
    getPhysicalTitlebarHeight,
    getTitlebarTrackFolderName,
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

function getStructureResolution(snapshot, currentTrackPath, internalBasePath) {
    if (!snapshot?.infrastructure || !currentTrackPath || !internalBasePath) return null;
    try {
        return resolveStructurePath(
            snapshot.infrastructure,
            currentTrackPath,
            internalBasePath
        );
    } catch (error) {
        console.warn('[CustomTitlebar] No se pudo resolver la clasificación de Structure.', error);
        return null;
    }
}

function BrandMark() {
    return (
        <svg
            className="crayonshell-titlebar-mark"
            viewBox="0 0 24 24"
            aria-hidden="true"
            focusable="false"
        >
            <path d="M18.8 5.2A8.9 8.9 0 1 0 18.8 18.8" />
            <path d="M8 14.8 11.2 8l3.2 6.8" />
            <path d="M9.2 12.4h4" />
        </svg>
    );
}

/**
 * Owns the Standalone window chrome only. The component deliberately renders
 * nothing in DUI/CUI panel mode, leaving the panel layout untouched.
 */
export default function CustomTitlebar({
    externalToolsConfig,
    currentTrackPath = '',
    currentTrack = null,
    playbackState = 'stopped'
}) {
    const [windowSdk, setWindowSdk] = useState(null);
    const [visible, setVisible] = useState(false);
    const [maximized, setMaximized] = useState(false);
    const [fullscreen, setFullscreen] = useState(false);
    const [structureSnapshot, setStructureSnapshot] = useState(null);
    const maximizeButtonRef = useRef(null);
    const nativeStateRef = useRef({
        sdk: null,
        originalTitlebarHeight: null,
        framelessApplied: false,
        unsubscribe: null
    });

    const structureRepositoryPath = externalToolsConfig?.structureRepositoryPath || '';
    const internalBasePath = externalToolsConfig?.internalBasePath || '';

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
                }
            }
        }

        void initializeWindowShell();

        return () => {
            active = false;
            nativeStateRef.current.unsubscribe?.();
            nativeStateRef.current.unsubscribe = null;

            void restoreNativeWindowShell();
        };
    }, []);

    useEffect(() => {
        if (!visible || !structureRepositoryPath) {
            setStructureSnapshot(null);
            return undefined;
        }

        let active = true;
        const service = createStructureService({
            getRepositoryPath: () => structureRepositoryPath
        });

        void service.load().then((result) => {
            if (active) setStructureSnapshot(result.snapshot || null);
        });

        return () => {
            active = false;
        };
    }, [visible, structureRepositoryPath]);

    const structureResolution = useMemo(
        () => getStructureResolution(structureSnapshot, currentTrackPath, internalBasePath),
        [structureSnapshot, currentTrackPath, internalBasePath]
    );
    const trackYear = useMemo(
        () => extractStructureYearFromPath(currentTrackPath, internalBasePath),
        [currentTrackPath, internalBasePath]
    );
    const titlebarTrack = useMemo(
        () => currentTrack || (currentTrackPath ? { path: currentTrackPath } : null),
        [
            currentTrack?.absolutePath,
            currentTrack?.path,
            currentTrackPath
        ]
    );
    const trackFolderName = useMemo(
        () => getTitlebarTrackFolderName(titlebarTrack, currentTrackPath),
        [titlebarTrack, currentTrackPath]
    );
    const folderClassification = useMemo(
        () => resolveStructureFolderCaption(trackFolderName, structureResolution),
        [trackFolderName, structureResolution]
    );
    const titlebarCaptionParts = useMemo(
        () => getTitlebarWindowCaptionParts({
            playbackState,
            track: titlebarTrack,
            year: trackYear,
            folderClassification
        }),
        [playbackState, titlebarTrack, trackYear, folderClassification]
    );
    const titlebarCaption = useMemo(
        () => formatTitlebarWindowCaptionParts(titlebarCaptionParts),
        [titlebarCaptionParts]
    );

    useEffect(() => {
        if (!visible || !windowSdk?.ui?.setTitle) return;
        void windowSdk.ui.setTitle(titlebarCaption)
            .then((response) => {
                if (response?.success === false) {
                    console.warn('[CustomTitlebar] No se pudo actualizar el título nativo.', response.error);
                }
            })
            .catch((error) => {
                console.warn('[CustomTitlebar] No se pudo actualizar el título nativo.', error);
            });
    }, [visible, windowSdk, titlebarCaption]);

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
                <BrandMark />
                <strong
                    className="crayonshell-titlebar-caption"
                    title={titlebarCaption}
                >
                    {titlebarCaptionParts.year && (
                        <span className="crayonshell-titlebar-caption-year">
                            {titlebarCaptionParts.year}
                        </span>
                    )}
                    {titlebarCaptionParts.filename && (
                        <span className="crayonshell-titlebar-caption-filename">
                            {titlebarCaptionParts.filename}
                        </span>
                    )}
                    {titlebarCaptionParts.classification && (
                        <span className="crayonshell-titlebar-caption-classification">
                            {titlebarCaptionParts.classification}
                        </span>
                    )}
                    {titlebarCaptionParts.video && (
                        <span className="crayonshell-titlebar-caption-video">
                            {titlebarCaptionParts.video}
                        </span>
                    )}
                </strong>
            </span>

            <span slot="right" className="crayonshell-titlebar-controls">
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
