import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { settingsService } from '../../features/settings/index.js';
import {
    DEFAULT_PLAYLIST_DISPLAY_SETTINGS,
    PLAYLIST_DISPLAY_TEMPLATE_FIELDS,
    TITLEBAR_INFRASTRUCTURE_CLASSIFICATION_OPTIONS,
    normalizePlaylistDisplaySettings
} from '../../features/playlist/playlistDisplaySettings.js';
import {
    createStructureService,
    getStructureClassificationOptions
} from '../../features/structure/index.js';
import {
    backgroundImageService,
    DEFAULT_BACKGROUND_PRESENTATION,
    normalizeBackgroundPresentation
} from '../../features/backgrounds/index.js';
import { themeService, THEME_TOKEN_DEFINITIONS, normalizeThemeDefinition, serializeThemeDefinition } from '../../features/theme/index.js';
import { toBackgroundLibraryImageReference, toThemeBackgroundImageReference } from '../../features/theme/themePresets.js';
import { withWindowsColorAutoPresetRule } from '../../features/windowsColorAutoPresets/windowsColorAutoPresetSettings.js';
import { readClipboardImageAsBase64 } from '../../features/backgrounds/clipboardImage.js';
import { CompactSelect as BackgroundImageComboBox } from '../AutoPresetAssignmentDialog.jsx';
import { readThemeArchive } from '../../features/theme/themeArchive.js';
import ThemeActionDialog from './ThemeActionDialog.jsx';
import ThemeTokenEditorDialog from './ThemeTokenEditorDialog.jsx';
import WindowsColorAutoPresetSettings from './WindowsColorAutoPresetSettings.jsx';
import WindowsWallpaperSettings from './WindowsWallpaperSettings.jsx';
import '../../styles/background-presentation-settings.css';
import '../../styles/playlist-display-settings.css';

const SECTIONS = Object.freeze([
    { id: 'settings', label: 'Configuración', icon: 'sliders' },
    { id: 'playlist', label: 'Playlist', icon: 'list-alt' },
    { id: 'appearance', label: 'Apariencia', icon: 'paint-brush' },
    { id: 'windows-colors', label: 'Windows Color', icon: 'windows' },
    { id: 'windows-wallpaper', label: 'Windows Wallpaper', icon: 'picture-o' },
    { id: 'diagnostics', label: 'Diagnósticos', icon: 'stethoscope' },
    { id: 'backup', label: 'Respaldo', icon: 'archive' }
]);

const MODULE_ACTIONS = Object.freeze({
    activitybar: {
        label: 'Administrar',
        callback: 'onOpenActivityBarManager'
    },
    'external-tools': {
        label: 'Configurar',
        callback: 'onOpenExternalToolsSettings'
    },
    'yearbook.explorer': {
        label: 'Abrir panel',
        callback: 'onOpenYearbook'
    },
    refacets: {
        label: 'Abrir panel',
        callback: 'onOpenLibrary'
    },
    spectrum: {
        label: 'Configurar',
        callback: 'onOpenSpectrumSettings'
    },
    'waveform.cache': {
        label: 'Administrar',
        callback: 'onOpenWaveformCacheSettings'
    },
    'dsp.auto-preset': {
        label: 'Configurar',
        callback: 'onOpenDspAutoPresetManager'
    },
    'theme.auto-preset': {
        label: 'Administrar',
        callback: 'onOpenThemeAutoPresetManager'
    }
});

const MODULE_HINTS = Object.freeze({
    'core.ui': 'Incluye el estado del Sidebar, propiedades, ReFacets y el modo de menú tradicional/contextual compacto.',
    activitybar: 'Accesos directos, acciones disponibles, orden e iconos.',
    'external-tools': 'Ejecutables, scripts, raíces de trabajo y ubicación de Structure.',
    'yearbook.explorer': 'Estado de expansión del explorador y su raíz de trabajo.',
    refacets: 'Presentación, selección de filtros y proporción del panel.',
    spectrum: 'Visualizador de audio, sensibilidad, FFT, colores manuales y sincronización con el tema global.',
    'waveform.cache': 'Presupuesto de almacenamiento y mantenimiento de cachés.',
    'dsp.auto-preset': 'Preset predeterminado y reglas automáticas por carpeta o canción.',
    'theme.auto-preset': 'Tema predeterminado y reglas automáticas de apariencia por carpeta o canción.',
});

function FaIcon({ name }) {
    return <i className={'fa fa-' + name} aria-hidden="true" />;
}

async function getThemeBackgroundImportWarning(theme) {
    if (!theme?.backgroundImage) return '';
    try {
        const reference = toBackgroundLibraryImageReference(theme.backgroundImage);
        await backgroundImageService.loadImageDataUrl(reference);
        return '';
    } catch (error) {
        return ' La referencia de fondo se conservó, pero la imagen no está disponible o no se pudo validar en '
            + '%profile%\\CrayonShell\\backgrounds (' + (error?.message || 'error desconocido') + '). '
            + 'Copia el archivo correspondiente a esa carpeta para recuperar el fondo.';
    }
}

function formatDiagnosticValue(value) {
    if (value === null || value === undefined || value === '') return '—';
    if (typeof value === 'boolean') return value ? 'Sí' : 'No';
    if (typeof value === 'number') return String(value);
    if (typeof value === 'string') return value;
    return JSON.stringify(value);
}

function formatDiagnosticLabel(value) {
    return String(value)
        .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
        .replace(/^./, (character) => character.toLocaleUpperCase());
}

function formatCheckedAt(value) {
    if (!value) return 'Sin ejecutar';
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

export default function SettingsCenterDialog({
    open,
    initialSection = 'settings',
    onClose,
    onOpenActivityBarManager,
    onOpenExternalToolsSettings,
    onOpenWaveformCacheSettings,
    onOpenDspAutoPresetManager,
    onOpenThemeAutoPresetManager,
    onOpenBackgroundAutoPresetManager,
    onOpenWindowsColorAutoPresetManager,
    onOpenBackgroundLibrary,
    propertiesContextAction = 'native',
    onPropertiesContextActionChange,
    backgroundPresentation: backgroundPresentationInput = DEFAULT_BACKGROUND_PRESENTATION,
    onBackgroundPresentationChange,
    onOpenSettingsBackup,
    onOpenYearbook,
    onOpenLibrary,
    onOpenSpectrumSettings,
    onOpenMultimediaDiagnostics,
    menuPresentationMode = 'traditional',
    onMenuPresentationModeChange
}) {
    // Normalize legacy or hot-reload-preserved state before rendering numeric controls.
    const backgroundPresentation = normalizeBackgroundPresentation(backgroundPresentationInput);
    const dialogRef = useRef(null);
    const [section, setSection] = useState(initialSection);
    const [settingsSnapshot, setSettingsSnapshot] = useState(() => settingsService.getSnapshot());
    const [diagnosticsSnapshot, setDiagnosticsSnapshot] = useState(null);
    const [diagnosticsLoading, setDiagnosticsLoading] = useState(false);
    const [diagnosticsError, setDiagnosticsError] = useState('');
    const [themeSnapshot, setThemeSnapshot] = useState(() => themeService.getSnapshot());
    const [themeBusy, setThemeBusy] = useState(false);
    const [themeMessage, setThemeMessage] = useState('');
    const [editingTheme, setEditingTheme] = useState(null);
    const [themeColorPickerOpen, setThemeColorPickerOpen] = useState(false);
    const [themeActionDialog, setThemeActionDialog] = useState(null);
    const [pendingThemeImport, setPendingThemeImport] = useState(null);
    const [pendingThemeImportOptions, setPendingThemeImportOptions] = useState(null);
    const [themeClipboardJson, setThemeClipboardJson] = useState('');
    const [themeClipboardDialogOpen, setThemeClipboardDialogOpen] = useState(false);
    const [themeClipboardError, setThemeClipboardError] = useState('');
    const [themeClipboardImageOptions, setThemeClipboardImageOptions] = useState([]);
    const [themeClipboardImageReference, setThemeClipboardImageReference] = useState('');
    const [themeClipboardImageLoading, setThemeClipboardImageLoading] = useState(false);
    const [themeClipboardImageImporting, setThemeClipboardImageImporting] = useState(false);
    const [themeClipboardImageError, setThemeClipboardImageError] = useState('');
    const [themeClipboardImageStatus, setThemeClipboardImageStatus] = useState('');
    const [themeClipboardWindowsAccentEnabled, setThemeClipboardWindowsAccentEnabled] = useState(false);
    const [themeClipboardWindowsAccentMode, setThemeClipboardWindowsAccentMode] = useState('dark-accent');
    const [themeClipboardWindowsAccentColor, setThemeClipboardWindowsAccentColor] = useState('#007acc');
    const [themeClipboardApplyOnImport, setThemeClipboardApplyOnImport] = useState(true);
    const [themeJsonCopyStatus, setThemeJsonCopyStatus] = useState({ themeId: '', message: '' });
    const themeClipboardDialogRef = useRef(null);
    const structureService = useMemo(() => createStructureService(), []);
    const [structureClassificationOptions, setStructureClassificationOptions] = useState([]);
    const [structureClassificationLoading, setStructureClassificationLoading] = useState(false);
    const [structureClassificationError, setStructureClassificationError] = useState('');
    const [playlistDisplayDraft, setPlaylistDisplayDraft] = useState(() => ({ ...DEFAULT_PLAYLIST_DISPLAY_SETTINGS }));
    const [playlistDisplayBusy, setPlaylistDisplayBusy] = useState(false);
    const [playlistDisplayMessage, setPlaylistDisplayMessage] = useState('');
    const [playlistDisplayError, setPlaylistDisplayError] = useState('');
    const [playlistFieldsDialogOpen, setPlaylistFieldsDialogOpen] = useState(false);
    const [playlistFieldsCopyStatus, setPlaylistFieldsCopyStatus] = useState('');
    const playlistFieldsDialogRef = useRef(null);
    const [backgroundPresentationError, setBackgroundPresentationError] = useState('');
    const themeImportRef = useRef(null);
    const themeClipboardPreview = useMemo(() => {
        const source = String(themeClipboardJson || '').trim();
        if (!source) return { theme: null, error: '' };

        try {
            const parsed = JSON.parse(source);
            if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
                throw new TypeError('La definición del tema debe ser un objeto JSON.');
            }

            const requestedId = String(parsed.id || '').trim();
            const isValidId = /^[a-z0-9](?:[a-z0-9_-]{0,38}[a-z0-9])?$/i.test(requestedId);
            const requestedName = typeof parsed.name === 'string' ? parsed.name.trim() : '';
            const definition = {
                ...parsed,
                id: isValidId ? requestedId : 'clipboard-preview',
                name: requestedName && requestedName.length <= 64
                    ? requestedName
                    : 'Tema importado',
                ...(themeClipboardImageReference
                    ? { backgroundImage: toThemeBackgroundImageReference(themeClipboardImageReference) }
                    : {})
            };
            return { theme: normalizeThemeDefinition(definition), error: '' };
        } catch (error) {
            return {
                theme: null,
                error: error?.message || 'El JSON todavía no permite generar una vista previa.'
            };
        }
    }, [themeClipboardJson, themeClipboardImageReference]);

    const refreshSettings = useCallback(() => {
        setSettingsSnapshot(settingsService.getSnapshot());
    }, []);

    const refreshDiagnostics = useCallback(async () => {
        setDiagnosticsLoading(true);
        setDiagnosticsError('');
        try {
            const result = await settingsService.collectDiagnostics();
            setDiagnosticsSnapshot(result);
        } catch (error) {
            setDiagnosticsError(error?.message || 'No se pudieron consultar los diagnósticos.');
        } finally {
            setDiagnosticsLoading(false);
        }
    }, []);

    useEffect(() => {
        const dialog = dialogRef.current;
        if (!dialog) return;

        if (open) {
            setSection(SECTIONS.some((item) => item.id === initialSection)
                ? initialSection
                : 'settings');
            refreshSettings();
            if (!dialog.open) dialog.showModal();
        } else if (dialog.open) {
            dialog.close();
        }
    }, [open, initialSection, refreshSettings]);


    useEffect(() => {
        if (!open || section !== 'playlist') return undefined;

        let active = true;
        setStructureClassificationLoading(true);
        setStructureClassificationError('');

        void structureService.load().then((result) => {
            if (!active) return;
            const infrastructure = result.snapshot?.infrastructure || null;
            setStructureClassificationOptions(getStructureClassificationOptions(infrastructure));
            if (!infrastructure && result.error) {
                setStructureClassificationError(result.error);
            }
        }).catch((error) => {
            if (active) {
                setStructureClassificationError(
                    error?.message || 'No se pudieron cargar las clasificaciones de infraestructura.'
                );
            }
        }).finally(() => {
            if (active) setStructureClassificationLoading(false);
        });

        return () => {
            active = false;
        };
    }, [open, section, structureService]);

    useEffect(() => {
        if (!open || section !== 'playlist') return;
        try {
            setPlaylistDisplayDraft(settingsService.getSettings('playlist.display'));
            setPlaylistDisplayMessage('');
            setPlaylistDisplayError('');
        } catch (error) {
            setPlaylistDisplayError(error?.message || 'No se pudo cargar el formato de playlist.');
        }
    }, [open, section]);

    useEffect(() => {
        if (!playlistFieldsDialogOpen) return undefined;
        const dialog = playlistFieldsDialogRef.current;
        dialog?.focus();

        const closeOnEscape = (event) => {
            if (event.key === 'Escape') setPlaylistFieldsDialogOpen(false);
        };
        document.addEventListener('keydown', closeOnEscape);
        return () => document.removeEventListener('keydown', closeOnEscape);
    }, [playlistFieldsDialogOpen]);

    useEffect(() => {
        const dialog = themeClipboardDialogRef.current;
        if (!dialog) return;
        if (themeClipboardDialogOpen && !dialog.open) dialog.showModal();
        else if (!themeClipboardDialogOpen && dialog.open) dialog.close();
    }, [themeClipboardDialogOpen]);

    useEffect(() => {
        if (!open || section !== 'appearance') setThemeClipboardDialogOpen(false);
    }, [open, section]);

    useEffect(() => {
        if (!themeClipboardDialogOpen) return undefined;
        let active = true;
        setThemeClipboardImageLoading(true);
        setThemeClipboardImageError('');
        void backgroundImageService.refreshLibrary()
            .then((snapshot) => {
                if (!active) return;
                setThemeClipboardImageOptions((snapshot.images || []).map((item) => ({
                    value: item.reference,
                    label: item.name,
                    imageReference: item.reference
                })));
            })
            .catch((error) => {
                if (active) setThemeClipboardImageError(
                    error?.message || 'No se pudo cargar la Biblioteca de fondos.'
                );
            })
            .finally(() => {
                if (active) setThemeClipboardImageLoading(false);
            });
        return () => { active = false; };
    }, [themeClipboardDialogOpen]);

    useEffect(() => themeService.subscribe(setThemeSnapshot), []);

    useEffect(() => {
        if (open && section === 'appearance') {
            void themeService.refreshSavedThemes()
                .then(() => themeService.migrateLegacyThemeImages())
                .then(() => setThemeSnapshot(themeService.getSnapshot()))
                .catch((error) => {
                    setThemeMessage(error?.message || 'No se pudieron actualizar los temas y sus fondos.');
                });
        } else if (open && section === 'windows-colors') {
            void themeService.refreshSavedThemes()
                .then(() => setThemeSnapshot(themeService.getSnapshot()))
                .catch((error) => {
                    setThemeMessage(error?.message || 'No se pudieron actualizar los temas.');
                });
        }
    }, [open, section]);

    useEffect(() => {
        if (open && section === 'diagnostics') {
            void refreshDiagnostics();
        }
    }, [open, section, refreshDiagnostics]);

    function navigateTo(callback) {
        onClose?.();
        callback?.();
    }

    function updateBackgroundPresentation(patch) {
        const current = backgroundPresentation || DEFAULT_BACKGROUND_PRESENTATION;
        const next = {
            ...current,
            ...patch,
            position: {
                ...(current.position || DEFAULT_BACKGROUND_PRESENTATION.position),
                ...(patch.position || {})
            }
        };
        setBackgroundPresentationError('');
        try {
            const result = onBackgroundPresentationChange?.(next);
            if (result && typeof result.then === 'function') {
                result.catch((error) => setBackgroundPresentationError(
                    error?.message || 'No se pudieron guardar las preferencias de fondo.'
                ));
            }
        } catch (error) {
            setBackgroundPresentationError(
                error?.message || 'No se pudieron guardar las preferencias de fondo.'
            );
        }
    }

    function handleModuleAction(providerId) {
        const action = MODULE_ACTIONS[providerId];
        if (!action) return;
        navigateTo({
            onOpenActivityBarManager,
            onOpenExternalToolsSettings,
            onOpenWaveformCacheSettings,
            onOpenDspAutoPresetManager,
            onOpenYearbook,
            onOpenLibrary,
            onOpenSpectrumSettings
        }[action.callback]);
    }

    async function handleSavePlaylistDisplay() {
        setPlaylistDisplayBusy(true);
        setPlaylistDisplayMessage('');
        setPlaylistDisplayError('');
        try {
            const saved = await settingsService.applySettings(
                'playlist.display',
                normalizePlaylistDisplaySettings(playlistDisplayDraft)
            );
            setPlaylistDisplayDraft(saved);
            setPlaylistDisplayMessage('Ajustes de playlist guardados.');
        } catch (error) {
            setPlaylistDisplayError(error?.message || 'No se pudieron guardar los ajustes de playlist.');
        } finally {
            setPlaylistDisplayBusy(false);
        }
    }

    function handleResetPlaylistDisplay() {
        setPlaylistDisplayDraft({ ...DEFAULT_PLAYLIST_DISPLAY_SETTINGS });
        setPlaylistDisplayMessage('');
        setPlaylistDisplayError('');
    }

    async function handleCopyPlaylistField(token) {
        const value = String(token || '');
        if (!value) return;

        try {
            let copied = false;
            if (typeof navigator !== 'undefined' && typeof navigator.clipboard?.writeText === 'function') {
                try {
                    await navigator.clipboard.writeText(value);
                    copied = true;
                } catch {
                    // Fall back to the legacy copy command when clipboard permissions are unavailable.
                }
            }

            if (!copied) {
                const temporaryInput = document.createElement('textarea');
                temporaryInput.value = value;
                temporaryInput.setAttribute('readonly', '');
                temporaryInput.style.position = 'fixed';
                temporaryInput.style.opacity = '0';
                document.body.appendChild(temporaryInput);
                try {
                    temporaryInput.select();
                    copied = document.execCommand('copy');
                } finally {
                    temporaryInput.remove();
                }
            }

            if (!copied) throw new Error('El portapapeles no está disponible en este WebView2.');
            setPlaylistFieldsCopyStatus('Copiado: ' + value);
        } catch (error) {
            setPlaylistFieldsCopyStatus(error?.message || 'No se pudo copiar el campo.');
        }
    }

    async function handleThemeSelection(themeId) {
        setThemeBusy(true);
        setThemeMessage('');
        try {
            await settingsService.applySettings('theme.active', { activeThemeId: themeId });
            setThemeSnapshot(themeService.getSnapshot());
        } catch (error) {
            setThemeMessage(error?.message || 'No se pudo aplicar el tema.');
        } finally {
            setThemeBusy(false);
        }
    }

    async function runThemeAction(action, message) {
        setThemeBusy(true);
        setThemeMessage('');
        try {
            await action();
            setThemeSnapshot(themeService.getSnapshot());
            setThemeMessage(message);
            return true;
        } catch (error) {
            setThemeMessage(error?.message || 'No se pudo completar la operación.');
            return false;
        } finally {
            setThemeBusy(false);
        }
    }

    function handleCreateTheme() {
        setThemeActionDialog({
            action: 'create', mode: 'input', title: 'Crear tema',
            description: 'Se creará una copia del tema activo para personalizarla.',
            label: 'Nombre del tema', value: '', confirmLabel: 'Crear'
        });
        setThemeMessage('');
    }

    function handleDuplicateTheme(theme) {
        setThemeActionDialog({
            action: 'duplicate', theme, mode: 'input', title: 'Duplicar tema',
            description: 'La copia tendrá un identificador propio y no modificará el tema de origen.',
            label: 'Nombre de la copia', value: theme.name + ' (copia)', confirmLabel: 'Duplicar'
        });
        setThemeMessage('');
    }

    function handleRenameTheme(theme) {
        setThemeActionDialog({
            action: 'rename', theme, mode: 'input', title: 'Renombrar tema',
            description: 'El identificador y el archivo del tema permanecerán sin cambios.',
            label: 'Nuevo nombre', value: theme.name, confirmLabel: 'Guardar'
        });
        setThemeMessage('');
    }

    function handleDeleteTheme(theme) {
        setThemeActionDialog({
            action: 'delete', theme, mode: 'confirm', title: 'Eliminar tema',
            description: 'El tema "' + theme.name + '" se enviará a la Papelera de reciclaje. Esta acción no afecta a los temas integrados.',
            confirmLabel: 'Enviar a la Papelera', danger: true
        });
        setThemeMessage('');
    }

    async function handleConfirmThemeAction(value) {
        const action = themeActionDialog;
        if (!action) return;
        setThemeBusy(true);
        setThemeMessage('');
        try {
            let message = '';
            if (action.action === 'create') {
                const theme = await themeService.createTheme(value);
                message = 'Tema creado: ' + theme.name;
            } else if (action.action === 'duplicate') {
                const theme = await themeService.duplicateTheme(action.theme.id, value);
                message = 'Tema duplicado: ' + theme.name;
            } else if (action.action === 'rename') {
                const theme = await themeService.renameTheme(action.theme.id, value);
                message = 'Tema renombrado: ' + theme.name;
            } else if (action.action === 'delete') {
                await themeService.deleteTheme(action.theme.id);
                message = 'Tema eliminado: ' + action.theme.name;
                try {
                    await backgroundImageService.removeThemeImage(action.theme.id);
                } catch (cleanupError) {
                    message += '. No se pudo limpiar su referencia de fondo: '
                        + (cleanupError?.message || 'error desconocido');
                }
            } else if (action.action === 'import') {
                const imported = await themeService.importThemeDefinition(pendingThemeImport, { newId: value });
                const windowsRuleMessage = await saveClipboardThemeWindowsAccentRule(
                    imported.id,
                    pendingThemeImportOptions
                );
                const applyImportedTheme = pendingThemeImportOptions?.applyOnImport !== false;
                if (applyImportedTheme) {
                    await settingsService.applySettings('theme.active', { activeThemeId: imported.id });
                }
                message = 'Tema importado' + (applyImportedTheme ? ' y activado: ' : ': ') + imported.name
                    + (applyImportedTheme ? '' : '. Puedes activarlo después desde la cuadrícula de temas.')
                    + await getThemeBackgroundImportWarning(imported)
                    + windowsRuleMessage;
            } else if (action.action === 'import-missing-id') {
                const imported = await themeService.importThemeDefinition({
                    ...pendingThemeImport,
                    id: value
                });
                const windowsRuleMessage = await saveClipboardThemeWindowsAccentRule(
                    imported.id,
                    pendingThemeImportOptions
                );
                const applyImportedTheme = pendingThemeImportOptions?.applyOnImport !== false;
                if (applyImportedTheme) {
                    await settingsService.applySettings('theme.active', { activeThemeId: imported.id });
                }
                message = 'Tema importado' + (applyImportedTheme ? ' y activado: ' : ': ') + imported.name
                    + (applyImportedTheme ? '' : '. Puedes activarlo después desde la cuadrícula de temas.')
                    + await getThemeBackgroundImportWarning(imported)
                    + windowsRuleMessage;
            }
            setThemeSnapshot(themeService.getSnapshot());
            setThemeMessage(message);
            setThemeActionDialog(null);
            if (pendingThemeImportOptions) {
                setThemeClipboardJson('');
                setThemeClipboardImageReference('');
            }
            setPendingThemeImport(null);
            setPendingThemeImportOptions(null);
        } catch (error) {
            setThemeActionDialog((current) => current
                ? { ...current, error: error?.message || 'No se pudo completar la operación.' }
                : current);
        } finally {
            setThemeBusy(false);
        }
    }

    function handleCancelThemeAction() {
        if (themeBusy) return;
        setThemeActionDialog(null);
        setPendingThemeImport(null);
        setPendingThemeImportOptions(null);
    }

    function handleEditTheme(theme) {
        setThemeMessage('');
        setEditingTheme({ ...theme, tokens: { ...theme.tokens } });
    }

    async function handleSaveThemeEdits(draft) {
        const saved = await runThemeAction(
            () => themeService.updateThemeDefinition(draft),
            'Tema actualizado: ' + draft.name
        );
        if (saved) {
            themeService.cancelThemePreview();
            setEditingTheme(null);
        }
    }

    async function handleSaveThemeMetadata(draft) {
        setThemeBusy(true);
        setThemeMessage('');
        try {
            const saved = await themeService.updateThemeDefinition(draft);
            themeService.previewThemeDefinition(saved);
            setThemeSnapshot(themeService.getSnapshot());
            setEditingTheme({ ...saved, tokens: { ...saved.tokens } });
            return saved;
        } catch (error) {
            setThemeMessage(error?.message || 'No se pudo guardar la información del tema.');
            throw error;
        } finally {
            setThemeBusy(false);
        }
    }

    function handleCancelThemeEditor() {
        themeService.cancelThemePreview();
        setEditingTheme(null);
        setThemeMessage('');
    }

    function handleSetDefaultTheme(theme) {
        void runThemeAction(() => themeService.setDefaultTheme(theme.id), 'Tema predeterminado actualizado.');
    }

    async function handleThemeExport(themeOverride = null) {
        setThemeBusy(true);
        setThemeMessage('');
        try {
            const theme = themeOverride || themeService.getSnapshot().activeTheme;
            if (!theme) throw new Error('No hay un tema activo que se pueda exportar.');
            const json = serializeThemeDefinition(theme);
            const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
            const filename = `CrayonShell-Theme-${theme.id}.json`;
            const url = URL.createObjectURL(blob);
            const anchor = document.createElement('a');
            anchor.href = url;
            anchor.download = filename;
            document.body.appendChild(anchor);
            anchor.click();
            anchor.remove();
            window.setTimeout(() => URL.revokeObjectURL(url), 1000);
            setThemeMessage('Tema exportado: ' + filename + (theme.backgroundImage
                ? '. La imagen se administra por separado; copia también su archivo desde %profile%\\CrayonShell\\backgrounds.'
                : ''));
        } catch (error) {
            setThemeMessage(error?.message || 'No se pudo exportar el tema.');
        } finally {
            setThemeBusy(false);
        }
    }

    async function handleThemeImport(event) {
        const file = event.target.files?.[0];
        event.target.value = '';
        if (!file) return;

        setThemeBusy(true);
        setThemeMessage('');
        try {
            if (file.size > 256 * 1024) {
                throw new Error('El archivo de tema supera el límite de 256 KB.');
            }
            const isZip = file.name.toLocaleLowerCase().endsWith('.zip');
            const definition = isZip
                ? await readThemeArchive(await file.arrayBuffer())
                : JSON.parse(await file.text());
            let imported;
            try {
                imported = await themeService.importThemeDefinition(definition);
            } catch (error) {
                if (error?.code !== 'THEME_ID_CONFLICT') throw error;
                const suggestedId = (String(definition.id || 'tema-importado')
                    .toLocaleLowerCase()
                    .replace(/[^a-z0-9_-]+/g, '-')
                    .replace(/^-+|-+$/g, '')
                    .slice(0, 31) || 'tema') + '-importado';
                setPendingThemeImport(definition);
                setPendingThemeImportOptions(null);
                setThemeActionDialog({
                    action: 'import', mode: 'input', title: 'Identificador de tema duplicado',
                    description: 'Ya existe un tema con ese identificador. Asigna uno nuevo para importar sin sobrescribir el existente.',
                    label: 'Nuevo identificador', value: suggestedId, maxLength: 40, confirmLabel: 'Importar'
                });
                return;
            }
            await settingsService.applySettings('theme.active', { activeThemeId: imported.id });
            setThemeSnapshot(themeService.getSnapshot());
            setThemeMessage('Tema importado y activado: ' + imported.name
                + await getThemeBackgroundImportWarning(imported));
        } catch (error) {
            setThemeMessage(error?.message || 'No se pudo importar el tema.');
        } finally {
            setThemeBusy(false);
        }
    }

    async function handleCopyThemeJson(theme) {
        if (!theme) return;
        setThemeJsonCopyStatus({ themeId: theme.id, message: 'Copiando JSON…' });
        try {
            const json = serializeThemeDefinition(theme);
            let copied = false;

            if (typeof navigator !== 'undefined' && typeof navigator.clipboard?.writeText === 'function') {
                try {
                    await navigator.clipboard.writeText(json);
                    copied = true;
                } catch {
                    // Use the legacy copy command when WebView2 clipboard permissions are unavailable.
                }
            }

            if (!copied) {
                const temporaryInput = document.createElement('textarea');
                temporaryInput.value = json;
                temporaryInput.setAttribute('readonly', '');
                temporaryInput.style.position = 'fixed';
                temporaryInput.style.opacity = '0';
                document.body.appendChild(temporaryInput);
                try {
                    temporaryInput.select();
                    copied = document.execCommand('copy');
                } finally {
                    temporaryInput.remove();
                }
            }

            if (!copied) throw new Error('El portapapeles no está disponible en este WebView2.');
            setThemeJsonCopyStatus({ themeId: theme.id, message: 'JSON copiado al portapapeles.' });
        } catch (error) {
            setThemeJsonCopyStatus({
                themeId: theme.id,
                message: error?.message || 'No se pudo copiar el JSON del tema.'
            });
        }
    }

    async function handlePasteThemeJson() {
        setThemeClipboardError('');
        try {
            if (typeof navigator === 'undefined' || typeof navigator.clipboard?.readText !== 'function') {
                throw new Error('El portapapeles de texto no está disponible en este WebView2.');
            }
            const text = await navigator.clipboard.readText();
            if (!String(text || '').trim()) throw new Error('El portapapeles no contiene texto.');
            if (text.length > 256 * 1024) throw new Error('El JSON del tema supera el límite de 256 KB.');
            setThemeClipboardJson(text);
        } catch (error) {
            setThemeClipboardError(error?.message || 'No se pudo leer el portapapeles.');
        }
    }

    function handleOpenThemeClipboardDialog() {
        setThemeClipboardError('');
        setThemeClipboardImageReference('');
        setThemeClipboardImageError('');
        setThemeClipboardImageStatus('');
        setThemeClipboardWindowsAccentEnabled(false);
        setThemeClipboardWindowsAccentMode('dark-accent');
        setThemeClipboardWindowsAccentColor('#007acc');
        setThemeClipboardApplyOnImport(true);
        setThemeClipboardDialogOpen(true);
    }

    async function handleImportThemeBackgroundFromClipboard() {
        // Read synchronously from the click gesture before awaiting clipboard access.
        const clipboardRead = readClipboardImageAsBase64();
        setThemeClipboardImageImporting(true);
        setThemeClipboardImageError('');
        setThemeClipboardImageStatus('');
        try {
            const clipboardImage = await clipboardRead;
            const result = await backgroundImageService.importClipboardImage(
                clipboardImage.base64,
                clipboardImage.size
            );
            const imported = result?.imported?.[0];
            if (!imported?.reference) {
                const detail = result?.failures?.map((failure) => failure.message).filter(Boolean).join(' ');
                throw new Error(detail || 'No se pudo importar una imagen desde el portapapeles.');
            }

            const snapshot = await backgroundImageService.refreshLibrary();
            const options = (snapshot.images || []).map((item) => ({
                value: item.reference,
                label: item.name,
                imageReference: item.reference
            }));
            if (!options.some((option) => option.value === imported.reference)) {
                throw new Error('La imagen se importó, pero no aparece en la Biblioteca de fondos.');
            }

            setThemeClipboardImageOptions(options);
            setThemeClipboardImageReference(imported.reference);
            setThemeClipboardImageStatus('Imagen importada y seleccionada automáticamente.');
        } catch (error) {
            setThemeClipboardImageError(
                error?.message || 'No se pudo importar la imagen del portapapeles.'
            );
        } finally {
            setThemeClipboardImageImporting(false);
        }
    }

    async function saveClipboardThemeWindowsAccentRule(themeId, options) {
        if (!options?.addWindowsAccentRule) return '';
        try {
            const next = withWindowsColorAutoPresetRule(
                settingsService.getSettings('windows.color-auto-presets'),
                themeId,
                {
                    mode: options.windowsAccentMode || 'dark-accent',
                    color: options.windowsAccentColor || '#007acc'
                }
            );
            await settingsService.applySettings('windows.color-auto-presets', next);
            const rule = next.presets[String(themeId || '').trim().toLowerCase()];
            const modeLabel = rule.mode === 'light-taskbar'
                ? 'Usar modo claro de Windows'
                : 'Usar Color personalizado';
            return ' También se agregó y habilitó la regla de Windows Color Auto Presets ('
                + modeLabel + ', ' + rule.color.toUpperCase() + ').';
        } catch (error) {
            return ' No se pudo guardar la regla de Windows Color Auto Presets: '
                + (error?.message || 'error desconocido') + '.';
        }
    }

    async function handleImportThemeClipboard() {
        setThemeBusy(true);
        setThemeClipboardError('');
        try {
            if (themeClipboardJson.length > 256 * 1024) {
                throw new Error('El JSON del tema supera el límite de 256 KB.');
            }
            const definition = JSON.parse(themeClipboardJson);
            if (!definition || typeof definition !== 'object' || Array.isArray(definition)) {
                throw new TypeError('La definición del tema debe ser un objeto JSON.');
            }

            const importDefinition = themeClipboardImageReference
                ? { ...definition, backgroundImage: toThemeBackgroundImageReference(themeClipboardImageReference) }
                : definition;
            const importOptions = {
                addWindowsAccentRule: themeClipboardWindowsAccentEnabled,
                windowsAccentMode: themeClipboardWindowsAccentMode,
                windowsAccentColor: themeClipboardWindowsAccentColor,
                applyOnImport: themeClipboardApplyOnImport
            };
            const hasId = typeof importDefinition.id === 'string' && importDefinition.id.trim() !== '';
            if (!hasId) {
                const suggestedId = (String(importDefinition.name || 'tema')
                    .normalize('NFD')
                    .replace(/[\u0300-\u036f]/g, '')
                    .toLocaleLowerCase()
                    .replace(/[^a-z0-9_-]+/g, '-')
                    .replace(/^-+|-+$/g, '')
                    .slice(0, 32) || 'tema');
                setPendingThemeImport(importDefinition);
                setPendingThemeImportOptions(importOptions);
                setThemeActionDialog({
                    action: 'import-missing-id',
                    mode: 'input',
                    title: 'Añadir identificador al tema',
                    description: 'El JSON no contiene un campo id. Asigna uno para guardarlo como tema independiente.',
                    label: 'ID del tema',
                    value: suggestedId,
                    maxLength: 40,
                    confirmLabel: 'Guardar e importar'
                });
                setThemeClipboardDialogOpen(false);
                return;
            }

            let imported;
            try {
                imported = await themeService.importThemeDefinition(importDefinition);
            } catch (error) {
                if (error?.code !== 'THEME_ID_CONFLICT') throw error;
                const suggestedId = (String(importDefinition.id)
                    .toLocaleLowerCase()
                    .replace(/[^a-z0-9_-]+/g, '-')
                    .replace(/^-+|-+$/g, '')
                    .slice(0, 31) || 'tema') + '-importado';
                setPendingThemeImport(importDefinition);
                setPendingThemeImportOptions(importOptions);
                setThemeActionDialog({
                    action: 'import',
                    mode: 'input',
                    title: 'Identificador de tema duplicado',
                    description: 'Ya existe un tema con ese identificador. Asigna uno nuevo para importar sin sobrescribir el existente.',
                    label: 'Nuevo identificador',
                    value: suggestedId,
                    maxLength: 40,
                    confirmLabel: 'Importar'
                });
                setThemeClipboardDialogOpen(false);
                return;
            }

            const windowsRuleMessage = await saveClipboardThemeWindowsAccentRule(imported.id, importOptions);
            if (importOptions.applyOnImport) {
                await settingsService.applySettings('theme.active', { activeThemeId: imported.id });
            }
            setThemeSnapshot(themeService.getSnapshot());
            setThemeClipboardJson('');
            setThemeClipboardDialogOpen(false);
            setPendingThemeImport(null);
            setPendingThemeImportOptions(null);
            setThemeMessage('Tema importado' + (importOptions.applyOnImport ? ' y activado: ' : ': ') + imported.name
                + (importOptions.applyOnImport ? '' : '. Puedes activarlo después desde la cuadrícula de temas.')
                + await getThemeBackgroundImportWarning(imported)
                + windowsRuleMessage);
        } catch (error) {
            setThemeClipboardError(error?.message || 'No se pudo importar el JSON del portapapeles.');
        } finally {
            setThemeBusy(false);
        }
    }

    const providers = settingsSnapshot?.providers || [];
    const diagnostics = diagnosticsSnapshot?.providers || [];

    return (
        <>
        <dialog
            ref={dialogRef}
            className={'activitybar-manager-dialog settings-center-dialog'
                + (themeColorPickerOpen ? ' is-theme-color-picker-suspended' : '')}
            aria-labelledby="SettingsCenterTitle"
            onCancel={(event) => {
                event.preventDefault();
                onClose?.();
            }}
            onClose={onClose}
            onClick={(event) => {
                if (event.target === event.currentTarget) onClose?.();
            }}
        >
            <div className="settings-center">
                <header className="activitybar-manager-heading settings-center-heading">
                    <div>
                        <strong id="SettingsCenterTitle">Configuración de CrayonShell</strong>
                        <span>Preferencias, módulos y estado de las integraciones.</span>
                    </div>
                    <button
                        className="activitybar-manager-close"
                        type="button"
                        aria-label="Cerrar configuración"
                        onClick={onClose}
                    >
                        ×
                    </button>
                </header>

                <div className="settings-center-body">
                    <nav className="settings-center-navigation" aria-label="Secciones de configuración">
                        {SECTIONS.map((item) => (
                            <button
                                key={item.id}
                                type="button"
                                className={section === item.id ? 'is-active' : ''}
                                aria-current={section === item.id ? 'page' : undefined}
                                onClick={() => setSection(item.id)}
                            >
                                <FaIcon name={item.icon}/>
                                <span>{item.label}</span>
                            </button>
                        ))}
                    </nav>

                    <main className="settings-center-content">
                        {section === 'playlist' && (
                            <section className="settings-center-page playlist-display-settings" aria-labelledby="PlaylistDisplaySettingsHeading">
                                <div className="settings-center-page-heading">
                                    <div>
                                        <strong id="PlaylistDisplaySettingsHeading">Presentación de la playlist</strong>
                                        <span>Modifica el contenido de la primera y segunda línea de cada canción.</span>
                                    </div>
                                </div>
                                <label className="settings-center-menu-presentation">
                                    <input
                                        type="checkbox"
                                        checked={menuPresentationMode === 'contextual'}
                                        onChange={(event) => onMenuPresentationModeChange?.(
                                            event.target.checked ? 'contextual' : 'traditional'
                                        )}
                                    />
                                    <span>
                                        <strong>Usar menú contextual compacto</strong>
                                        <small>
                                            Agrupa los menús principales en un desplegable. En Standalone,
                                            las acciones rápidas se colocan a la izquierda de los controles de ventana.
                                        </small>
                                    </span>
                                </label>

                                <label className="settings-center-menu-presentation">
                                    <span>
                                        <strong>Acción Properties del menú de canciones</strong>
                                        <small>El diálogo nativo de foobar2000 se conserva como opción predeterminada.</small>
                                    </span>
                                    <select value={propertiesContextAction}
                                        onChange={(event) => onPropertiesContextActionChange?.(event.currentTarget.value)}>
                                        <option value="native">Properties de foobar2000 (predeterminado)</option>
                                        <option value="panel">Panel de propiedades de CrayonShell</option>
                                    </select>
                                </label>

                                <label className="settings-center-menu-presentation">
                                    <span>
                                        <strong>Clasificación de infraestructura de la titlebar</strong>
                                        <small>
                                            Decide qué clasificación acompaña al año y al archivo reproducido.
                                            Las propiedades se leen de infrastructure.json. Architecture es el mapa predeterminado; Business muestra sus etiquetas alternativas.
                                            {structureClassificationLoading && ' Cargando clasificaciones…'}
                                            {!structureClassificationLoading && structureClassificationError
                                                ? ' ' + structureClassificationError
                                                : ''}
                                        </small>
                                    </span>
                                    <select
                                        value={playlistDisplayDraft.titlebarInfrastructureClassification}
                                        disabled={playlistDisplayBusy}
                                        onChange={(event) => {
                                            const value = event.currentTarget.value;
                                            setPlaylistDisplayDraft((current) => ({
                                                ...current,
                                                titlebarInfrastructureClassification: value
                                            }));
                                        }}
                                    >
                                        {TITLEBAR_INFRASTRUCTURE_CLASSIFICATION_OPTIONS.map((option) => (
                                            <option key={option.value} value={option.value}>{option.label}</option>
                                        ))}
                                        {structureClassificationOptions.length > 0 && (
                                            <optgroup label="Clasificaciones de infraestructura">
                                                {structureClassificationOptions.map((option) => (
                                                    <option key={option.value} value={option.value}>{option.label}</option>
                                                ))}
                                            </optgroup>
                                        )}
                                        {playlistDisplayDraft.titlebarInfrastructureClassification
                                            && !TITLEBAR_INFRASTRUCTURE_CLASSIFICATION_OPTIONS.some(
                                                (option) => option.value === playlistDisplayDraft.titlebarInfrastructureClassification
                                            )
                                            && !structureClassificationOptions.some(
                                                (option) => option.value === playlistDisplayDraft.titlebarInfrastructureClassification
                                            )
                                            && (
                                                <option value={playlistDisplayDraft.titlebarInfrastructureClassification}>
                                                    {playlistDisplayDraft.titlebarInfrastructureClassification} (no disponible)
                                                </option>
                                            )}
                                    </select>
                                </label>

                                <label className="playlist-display-settings-field">
                                    <span>Primera línea</span>
                                    <textarea rows={3} maxLength={1024} value={playlistDisplayDraft.firstLine}
                                        disabled={playlistDisplayBusy}
                                        onChange={(event) => setPlaylistDisplayDraft((current) => ({ ...current, firstLine: event.target.value }))} />
                                </label>
                                <label className="playlist-display-settings-field">
                                    <span>Segunda línea</span>
                                    <textarea rows={3} maxLength={1024} value={playlistDisplayDraft.secondLine}
                                        disabled={playlistDisplayBusy}
                                        onChange={(event) => setPlaylistDisplayDraft((current) => ({ ...current, secondLine: event.target.value }))} />
                                </label>
                                <div className="playlist-display-settings-toolbar">
                                    <button
                                        type="button"
                                        className="playlist-display-fields-trigger"
                                        onClick={() => setPlaylistFieldsDialogOpen(true)}
                                        disabled={playlistDisplayBusy}
                                    >
                                        Campos disponibles
                                    </button>
                                    <span>Los campos desconocidos se conservan como texto.</span>
                                </div>
                                {playlistDisplayError && <p className="settings-center-error" role="alert">{playlistDisplayError}</p>}
                                {playlistDisplayMessage && <p className="settings-center-status" role="status">{playlistDisplayMessage}</p>}
                                <div className="playlist-display-settings-actions">
                                    <button type="button" className="playlist-display-reset" onClick={handleResetPlaylistDisplay} disabled={playlistDisplayBusy}>
                                        Restaurar valores predeterminados
                                    </button>
                                    <button type="button" className="playlist-display-save is-primary" onClick={() => void handleSavePlaylistDisplay()} disabled={playlistDisplayBusy}>
                                        {playlistDisplayBusy ? 'Guardando…' : 'Guardar ajustes'}
                                    </button>
                                </div>

                                {playlistFieldsDialogOpen && (
                                    <div
                                        className="playlist-display-fields-backdrop"
                                        onClick={(event) => {
                                            if (event.target === event.currentTarget) setPlaylistFieldsDialogOpen(false);
                                        }}
                                    >
                                        <section
                                            ref={playlistFieldsDialogRef}
                                            className="playlist-display-fields-dialog"
                                            role="dialog"
                                            aria-modal="true"
                                            aria-labelledby="PlaylistDisplayFieldsTitle"
                                            tabIndex={-1}
                                        >
                                            <header>
                                                <div>
                                                    <strong id="PlaylistDisplayFieldsTitle">Campos de formato disponibles</strong>
                                                    <span>Usa cualquiera de estos nombres entre llaves en la primera o segunda línea.</span>
                                                </div>
                                                <button
                                                    type="button"
                                                    className="playlist-display-fields-close"
                                                    aria-label="Cerrar campos disponibles"
                                                    onClick={() => setPlaylistFieldsDialogOpen(false)}
                                                >
                                                    ×
                                                </button>
                                            </header>
                                            <div className="playlist-display-fields-list">
                                                {PLAYLIST_DISPLAY_TEMPLATE_FIELDS.map((field) => (
                                                    <div className="playlist-display-fields-row" key={field.token}>
                                                        <code>{field.token}</code>
                                                        <span>{field.label}</span>
                                                        <button
                                                            type="button"
                                                            className="playlist-display-field-copy"
                                                            aria-label={'Copiar ' + field.token}
                                                            title={'Copiar ' + field.token}
                                                            onClick={() => void handleCopyPlaylistField(field.token)}
                                                        >
                                                            <FaIcon name="copy" />
                                                            <span>Copiar</span>
                                                        </button>
                                                    </div>
                                                ))}
                                            </div>
                                            {playlistFieldsCopyStatus && (
                                                <div className="playlist-display-fields-copy-status" role="status" aria-live="polite">
                                                    {playlistFieldsCopyStatus}
                                                </div>
                                            )}
                                            <footer>
                                                <button type="button" onClick={() => setPlaylistFieldsDialogOpen(false)}>
                                                    Cerrar
                                                </button>
                                            </footer>
                                        </section>
                                    </div>
                                )}
                            </section>
                        )}

                        {section === 'appearance' && (
                            <section className="settings-center-page" aria-labelledby="SettingsAppearanceHeading">
                                <div className="settings-center-page-heading">
                                    <div>
                                        <strong id="SettingsAppearanceHeading">Tema de la interfaz</strong>
                                        <span>
                                            El tema activo se sincroniza con el respaldo global.
                                            Los archivos de temas personalizados se almacenan por separado.
                                        </span>
                                    </div>
                                    <span className="settings-center-theme-active-label">
                                        Activo: {themeSnapshot.activeTheme?.name || 'Default'}
                                    </span>
                                </div>

                                <section className="background-presentation-settings" aria-labelledby="BackgroundPresentationHeading">
                                    <div className="background-presentation-settings-heading">
                                        <div>
                                            <strong id="BackgroundPresentationHeading">Fondos visuales</strong>
                                            <span>Preferencias globales guardadas en el respaldo de configuración.</span>
                                        </div>
                                    </div>
                                    <label className="background-presentation-toggle">
                                        <input
                                            type="checkbox"
                                            checked={backgroundPresentation.enabled !== false}
                                            onChange={(event) => updateBackgroundPresentation({ enabled: event.currentTarget.checked })}
                                        />
                                        <span>
                                            <strong>Mostrar imagen de fondo</strong>
                                            <small>Desactiva la presentación sin eliminar imágenes, reglas ni asignaciones.</small>
                                        </span>
                                    </label>
                                    <label className="background-presentation-toggle">
                                        <input
                                            type="checkbox"
                                            checked={backgroundPresentation.applyToActivityPanels === true}
                                            disabled={backgroundPresentation.enabled === false}
                                            onChange={(event) => updateBackgroundPresentation({
                                                applyToActivityPanels: event.currentTarget.checked
                                            })}
                                        />
                                        <span>
                                            <strong>Aplicar imagen a ActivityBar y sus paneles</strong>
                                            <small>Permite ver la imagen de fondo a través de la barra y los paneles laterales. Desactivado conserva el aspecto sólido anterior.</small>
                                        </span>
                                    </label>
                                    <div className="background-presentation-grid">
                                        <label className="background-presentation-field">
                                            <span>Ajuste de imagen</span>
                                            <select
                                                value={backgroundPresentation.fit}
                                                disabled={backgroundPresentation.enabled === false}
                                                onChange={(event) => updateBackgroundPresentation({ fit: event.currentTarget.value })}
                                            >
                                                <option value="cover">Cubrir el área (Cover)</option>
                                                <option value="contain">Contener imagen (Contain)</option>
                                            </select>
                                        </label>
                                        <label className="background-presentation-field">
                                            <span>Opacidad <strong>{Math.round(backgroundPresentation.opacity * 100)}%</strong></span>
                                            <input
                                                type="range" min="0" max="100" step="1"
                                                value={Math.round(backgroundPresentation.opacity * 100)}
                                                disabled={backgroundPresentation.enabled === false}
                                                onChange={(event) => updateBackgroundPresentation({ opacity: Number(event.currentTarget.value) / 100 })}
                                            />
                                        </label>
                                        <label className="background-presentation-field">
                                            <span>Zoom de imagen <strong>{Math.round(backgroundPresentation.zoom * 100)}%</strong></span>
                                            <input
                                                type="range" min="100" max="300" step="5"
                                                value={Math.round(backgroundPresentation.zoom * 100)}
                                                disabled={backgroundPresentation.enabled === false}
                                                onChange={(event) => updateBackgroundPresentation({ zoom: Number(event.currentTarget.value) / 100 })}
                                            />
                                        </label>
                                        <label className="background-presentation-field">
                                            <span>Opacidad de paneles ActivityBar <strong>{Math.round(backgroundPresentation.activityPanelOpacity * 100)}%</strong></span>
                                            <input
                                                type="range" min="0" max="100" step="1"
                                                value={Math.round(backgroundPresentation.activityPanelOpacity * 100)}
                                                disabled={backgroundPresentation.enabled === false || backgroundPresentation.applyToActivityPanels !== true}
                                                onChange={(event) => updateBackgroundPresentation({ activityPanelOpacity: Number(event.currentTarget.value) / 100 })}
                                            />
                                        </label>
                                        <label className="background-presentation-field">
                                            <span>Desenfoque <strong>{backgroundPresentation.blur} px</strong></span>
                                            <input
                                                type="range" min="0" max="12" step="0.5"
                                                value={backgroundPresentation.blur}
                                                disabled={backgroundPresentation.enabled === false}
                                                onChange={(event) => updateBackgroundPresentation({ blur: Number(event.currentTarget.value) })}
                                            />
                                        </label>
                                        <label className="background-presentation-field">
                                            <span>Superposición oscura <strong>{Math.round(backgroundPresentation.overlayOpacity * 100)}%</strong></span>
                                            <input
                                                type="range" min="0" max="65" step="1"
                                                value={Math.round(backgroundPresentation.overlayOpacity * 100)}
                                                disabled={backgroundPresentation.enabled === false}
                                                onChange={(event) => updateBackgroundPresentation({ overlayOpacity: Number(event.currentTarget.value) / 100 })}
                                            />
                                        </label>
                                        <label className="background-presentation-field">
                                            <span>Posición horizontal <strong>{backgroundPresentation.position.x}%</strong></span>
                                            <input
                                                type="range" min="0" max="100" step="1"
                                                value={backgroundPresentation.position.x}
                                                disabled={backgroundPresentation.enabled === false}
                                                onChange={(event) => updateBackgroundPresentation({ position: { x: Number(event.currentTarget.value) } })}
                                            />
                                        </label>
                                        <label className="background-presentation-field">
                                            <span>Posición vertical <strong>{backgroundPresentation.position.y}%</strong></span>
                                            <input
                                                type="range" min="0" max="100" step="1"
                                                value={backgroundPresentation.position.y}
                                                disabled={backgroundPresentation.enabled === false}
                                                onChange={(event) => updateBackgroundPresentation({ position: { y: Number(event.currentTarget.value) } })}
                                            />
                                        </label>
                                    </div>
                                    {backgroundPresentationError && (
                                        <p className="settings-center-inline-error" role="alert">{backgroundPresentationError}</p>
                                    )}
                                    <p className="background-presentation-order">
                                        Resolución automática: canción → subcarpeta en reproducción → imagen del tema activo → fondo predeterminado.
                                    </p>
                                </section>


                                <div className="settings-center-theme-files">
                                    <div>
                                        <strong>Administración de temas</strong>
                                        <span>%profile%\CrayonShell\themes</span>
                                    </div>
                                    <div className="settings-center-theme-file-actions">
                                        <button type="button" disabled={themeBusy} onClick={handleCreateTheme}><FaIcon name="plus"/> Crear tema</button>
                                        <button
                                            type="button"
                                            disabled={themeBusy}
                                            onClick={() => void handleThemeExport()}
                                        >
                                            <FaIcon name="download"/> Exportar tema activo (.json)
                                        </button>
                                        <button
                                            type="button"
                                            disabled={themeBusy}
                                            onClick={() => themeImportRef.current?.click()}
                                        >
                                            <FaIcon name="upload"/> Importar JSON o ZIP anterior
                                        </button>
                                        <input
                                            ref={themeImportRef}
                                            className="settings-center-theme-file-input"
                                            type="file"
                                            accept=".zip,.json,application/zip,application/json"
                                            onChange={(event) => void handleThemeImport(event)}
                                        />
                                    </div>
                                </div>

                                <div className="settings-center-theme-files">
                                    <div>
                                        <strong>Importar tema desde el portapapeles</strong>
                                        <span>Pega, revisa y modifica el JSON de un tema antes de importarlo.</span>
                                    </div>
                                    <div className="settings-center-theme-file-actions">
                                        <button
                                            type="button"
                                            disabled={themeBusy}
                                            onClick={handleOpenThemeClipboardDialog}
                                        >
                                            <FaIcon name="clipboard"/> Abrir importador de portapapeles
                                        </button>
                                    </div>
                                </div>

                                <div className="settings-center-theme-files">
                                    <div>
                                        <strong>Theme Auto-Presets</strong>
                                        <span>Aplica un tema según la canción o la carpeta que se está reproduciendo.</span>
                                    </div>
                                    <div className="settings-center-theme-file-actions">
                                        <button type="button" onClick={onOpenThemeAutoPresetManager}>
                                            <FaIcon name="magic"/> Administrar reglas automáticas
                                        </button>
                                    </div>
                                </div>

                                <div className="settings-center-theme-files">
                                    <div>
                                        <strong>Background Auto-Presets</strong>
                                        <span>Asigna fondos por canción y subcarpeta. La imagen del tema activo y la predeterminada funcionan como fallback.</span>
                                    </div>
                                    <div className="settings-center-theme-file-actions">
                                        <button type="button" onClick={() => navigateTo(onOpenBackgroundAutoPresetManager)}>
                                            <FaIcon name="image"/> Administrar fondos automáticos
                                        </button>
                                    </div>
                                </div>

                                <div className="settings-center-theme-files">
                                    <div>
                                        <strong>Biblioteca de imágenes de fondo</strong>
                                        <span>Administra imágenes compartidas para temas y reglas de Background Auto-Presets.</span>
                                    </div>
                                    <div className="settings-center-theme-file-actions">
                                        <button type="button" disabled={themeBusy}
                                            onClick={() => onOpenBackgroundLibrary?.()}>
                                            <FaIcon name="picture-o"/> Administrar imágenes
                                        </button>
                                    </div>
                                </div>

                                <div className="settings-center-theme-grid">
                                    {themeSnapshot.themes.map((theme) => (
                                        <article
                                            className={'settings-center-theme-card'
                                                + (theme.active ? ' is-active' : '')}
                                            key={theme.id}
                                        >
                                            <div className="settings-center-theme-card-heading">
                                                <strong>{theme.name}</strong>
                                                <span>{theme.builtIn ? 'Integrado' : 'Personalizado'}</span>
                                            </div>
                                            <div className="settings-center-theme-swatches" aria-hidden="true">
                                                {[
                                                    theme.tokens.appBackground,
                                                    theme.tokens.panelBackground,
                                                    theme.tokens.textPrimary,
                                                    theme.tokens.accent
                                                ].map((color, index) => (
                                                    <span
                                                        key={index}
                                                        style={{ backgroundColor: color }}
                                                    />
                                                ))}
                                            </div>
                                            <p>{theme.description || theme.id}</p>
                                            <div className="settings-center-theme-card-actions">
                                                <button type="button" disabled={themeBusy || theme.active}
                                                    onClick={() => void handleThemeSelection(theme.id)}>
                                                    {theme.active ? 'Tema activo' : 'Aplicar'}
                                                </button>
                                                <button type="button" disabled={themeBusy}
                                                    onClick={() => handleSetDefaultTheme(theme)}>
                                                    {theme.isDefault ? 'Predeterminado' : 'Predeterminar'}
                                                </button>
                                                <button type="button" disabled={themeBusy}
                                                    onClick={() => void handleThemeExport(theme)}>
                                                    <FaIcon name="download"/> JSON
                                                </button>
                                                <button type="button"
                                                    onClick={() => void handleCopyThemeJson(theme)}
                                                    title="Copiar el JSON completo para compartirlo o modificarlo con una IA">
                                                    <FaIcon name="copy"/> Copiar JSON
                                                </button>
                                                {theme.builtIn && (
                                                    <button type="button" disabled={themeBusy}
                                                        onClick={() => void runThemeAction(
                                                            () => themeService.restoreBuiltInTheme(theme.id),
                                                            'Tema integrado restaurado.'
                                                        )}>
                                                        Restaurar original
                                                    </button>
                                                )}
                                                {!theme.builtIn && (
                                                    <>
                                                        <button type="button" disabled={themeBusy} onClick={() => handleEditTheme(theme)}>Editar</button>
                                                        <button type="button" disabled={themeBusy} onClick={() => handleRenameTheme(theme)}>Renombrar</button>
                                                        <button type="button" disabled={themeBusy} onClick={() => handleDuplicateTheme(theme)}>Duplicar</button>
                                                        <button type="button" disabled={themeBusy} className="is-danger" onClick={() => handleDeleteTheme(theme)}>Eliminar</button>
                                                    </>
                                                )}
                                            </div>
                                            {themeJsonCopyStatus.themeId === theme.id && (
                                                <span className="settings-center-theme-copy-status" role="status" aria-live="polite">
                                                    {themeJsonCopyStatus.message}
                                                </span>
                                            )}
                                        </article>
                                    ))}
                                </div>

                                <dialog
                                    ref={themeClipboardDialogRef}
                                    className="settings-center-theme-clipboard-dialog"
                                    aria-labelledby="ThemeClipboardImportTitle"
                                    onCancel={(event) => {
                                        event.preventDefault();
                                        event.stopPropagation();
                                        if (!themeBusy && !themeClipboardImageImporting) setThemeClipboardDialogOpen(false);
                                    }}
                                    onClick={(event) => {
                                        if (event.target === event.currentTarget
                                            && !themeBusy && !themeClipboardImageImporting) {
                                            setThemeClipboardDialogOpen(false);
                                        }
                                    }}
                                    onClose={(event) => event.stopPropagation()}
                                >
                                    <header>
                                        <div>
                                            <strong id="ThemeClipboardImportTitle">Importar tema desde el portapapeles</strong>
                                            <span>Pega el JSON, asocia un fondo y configura opcionalmente Windows Accent Color antes de importarlo.</span>
                                        </div>
                                        <button
                                            type="button"
                                            aria-label="Cerrar importador"
                                            onClick={() => setThemeClipboardDialogOpen(false)}
                                            disabled={themeBusy || themeClipboardImageImporting}
                                        >
                                            ×
                                        </button>
                                    </header>
                                    <div className="settings-center-theme-clipboard-content">
                                        <textarea
                                            className="theme-clipboard-json-editor"
                                            rows={12}
                                            maxLength={256 * 1024}
                                            value={themeClipboardJson}
                                            disabled={themeBusy}
                                            spellCheck={false}
                                            placeholder='{"id":"mi-tema","name":"Mi tema","tokens":{...}}'
                                            onChange={(event) => setThemeClipboardJson(event.target.value)}
                                        />
                                        {themeClipboardError && (
                                            <p className="settings-center-inline-error" role="alert">{themeClipboardError}</p>
                                        )}
                                        {themeClipboardPreview.theme ? (
                                            <article className="settings-center-theme-card theme-clipboard-theme-preview">
                                                <div className="settings-center-theme-card-heading">
                                                    <strong>{themeClipboardPreview.theme.name}</strong>
                                                    <span>Vista previa</span>
                                                </div>
                                                <div className="settings-center-theme-swatches" aria-label="Paleta de colores del tema">
                                                    {[
                                                        themeClipboardPreview.theme.tokens.appBackground,
                                                        themeClipboardPreview.theme.tokens.panelBackground,
                                                        themeClipboardPreview.theme.tokens.textPrimary,
                                                        themeClipboardPreview.theme.tokens.accent
                                                    ].map((color, index) => (
                                                        <span
                                                            key={index}
                                                            style={{ backgroundColor: color }}
                                                            title={color}
                                                        />
                                                    ))}
                                                </div>
                                                <p>{themeClipboardPreview.theme.description || 'Paleta del tema importado.'}</p>
                                            </article>
                                        ) : (
                                            <p className="theme-clipboard-preview-status" role="status">
                                                {themeClipboardPreview.error
                                                    ? 'Vista previa no disponible: ' + themeClipboardPreview.error
                                                    : 'Pega un JSON para mostrar la paleta del tema.'}
                                            </p>
                                        )}

                                        <section className="theme-clipboard-import-option-section" aria-labelledby="ThemeClipboardImageHeading">
                                            <div className="theme-clipboard-import-option-heading">
                                                <div>
                                                    <strong id="ThemeClipboardImageHeading">Imagen de fondo</strong>
                                                    <small>La imagen elegida reemplazará la referencia del JSON. «Conservar fondo del JSON» mantiene su valor actual.</small>
                                                </div>
                                            </div>
                                            <label className="theme-clipboard-image-field">
                                                <span>Imagen para el tema</span>
                                                <BackgroundImageComboBox
                                                    options={[
                                                        { value: '', label: 'Conservar fondo del JSON' },
                                                        ...themeClipboardImageOptions
                                                    ]}
                                                    value={themeClipboardImageReference}
                                                    disabled={themeBusy || themeClipboardImageLoading || themeClipboardImageImporting}
                                                    placeholder="Conservar fondo del JSON"
                                                    maxListHeight={250}
                                                    className="theme-clipboard-image-select"
                                                    portal
                                                    onChange={setThemeClipboardImageReference}
                                                />
                                            </label>
                                            <div className="theme-clipboard-image-actions">
                                                <button
                                                    type="button"
                                                    onClick={() => void handleImportThemeBackgroundFromClipboard()}
                                                    disabled={themeBusy || themeClipboardImageImporting}
                                                >
                                                    <FaIcon name="clipboard"/> 
                                                    {themeClipboardImageImporting ? 'Importando imagen…' : 'Importar imagen desde el portapapeles'}
                                                </button>
                                                {themeClipboardImageLoading && <small role="status">Actualizando Biblioteca de fondos…</small>}
                                                {themeClipboardImageStatus && <small className="is-success" role="status">{themeClipboardImageStatus}</small>}
                                                {themeClipboardImageError && <small className="is-error" role="alert">{themeClipboardImageError}</small>}
                                            </div>
                                        </section>

                                        <section className="theme-clipboard-import-option-section" aria-labelledby="ThemeClipboardWindowsHeading">
                                            <label className="theme-clipboard-windows-toggle">
                                                <input
                                                    type="checkbox"
                                                    checked={themeClipboardWindowsAccentEnabled}
                                                    disabled={themeBusy}
                                                    onChange={(event) => setThemeClipboardWindowsAccentEnabled(event.currentTarget.checked)}
                                                />
                                                <span>
                                                    <strong id="ThemeClipboardWindowsHeading">Añadir regla de Windows Color Auto Presets</strong>
                                                    <small>La regla quedará asociada al tema importado y se habilitará la aplicación automática. Puedes elegir cómo debe verse Windows.</small>
                                                </span>
                                            </label>
                                            <fieldset
                                                className="theme-clipboard-windows-mode"
                                                disabled={themeBusy || !themeClipboardWindowsAccentEnabled}
                                            >
                                                <legend>Modo de Windows</legend>
                                                <label className={themeClipboardWindowsAccentMode === 'dark-accent' ? 'is-selected' : ''}>
                                                    <input
                                                        type="radio"
                                                        name="themeClipboardWindowsAccentMode"
                                                        value="dark-accent"
                                                        checked={themeClipboardWindowsAccentMode === 'dark-accent'}
                                                        onChange={() => setThemeClipboardWindowsAccentMode('dark-accent')}
                                                    />
                                                    <span>
                                                        <strong>Usar Color personalizado</strong>
                                                        <small>Windows en modo oscuro; el Accent elegido se aplica como tinte de la barra de tareas.</small>
                                                    </span>
                                                </label>
                                                <label className={themeClipboardWindowsAccentMode === 'light-taskbar' ? 'is-selected' : ''}>
                                                    <input
                                                        type="radio"
                                                        name="themeClipboardWindowsAccentMode"
                                                        value="light-taskbar"
                                                        checked={themeClipboardWindowsAccentMode === 'light-taskbar'}
                                                        onChange={() => setThemeClipboardWindowsAccentMode('light-taskbar')}
                                                    />
                                                    <span>
                                                        <strong>Usar modo claro de Windows</strong>
                                                        <small>Barra de tareas blanca con texto negro; el Accent se conserva para otras superficies compatibles.</small>
                                                    </span>
                                                </label>
                                            </fieldset>
                                            <label className="theme-clipboard-accent-color-field">
                                                <span>Color de énfasis de Windows</span>
                                                <span className="theme-clipboard-accent-color-input">
                                                    <input
                                                        type="color"
                                                        value={themeClipboardWindowsAccentColor}
                                                        disabled={themeBusy || !themeClipboardWindowsAccentEnabled}
                                                        onChange={(event) => setThemeClipboardWindowsAccentColor(event.currentTarget.value)}
                                                    />
                                                    <code>{themeClipboardWindowsAccentColor.toUpperCase()}</code>
                                                </span>
                                                <small className="theme-clipboard-accent-color-help">
                                                    {themeClipboardWindowsAccentMode === 'light-taskbar'
                                                        ? 'Se guarda el Accent elegido sin teñir la barra de tareas.'
                                                        : 'Se aplica el Accent elegido a la barra de tareas.'}
                                                </small>
                                            </label>
                                        </section>
                                    </div>
                                    <footer>
                                        <label className="theme-clipboard-apply-on-import">
                                            <input
                                                type="checkbox"
                                                checked={themeClipboardApplyOnImport}
                                                disabled={themeBusy || themeClipboardImageImporting}
                                                onChange={(event) => setThemeClipboardApplyOnImport(event.currentTarget.checked)}
                                            />
                                            <span>
                                                <strong>Aplicar el tema al importarlo</strong>
                                                <small>Desmárcalo para guardarlo y activarlo después.</small>
                                            </span>
                                        </label>
                                        <button
                                            type="button"
                                            onClick={() => void handlePasteThemeJson()}
                                            disabled={themeBusy || themeClipboardImageImporting}
                                        >
                                            <FaIcon name="clipboard"/> Pegar JSON
                                        </button>
                                        <button
                                            type="button"
                                            className="is-primary"
                                            disabled={themeBusy || themeClipboardImageImporting || !themeClipboardJson.trim()}
                                            onClick={() => void handleImportThemeClipboard()}
                                        >
                                            <FaIcon name="plus"/> Guardar tema editado
                                        </button>
                                    </footer>
                                </dialog>

                                {themeSnapshot.lastError && (
                                    <p className="settings-center-inline-error" role="status">
                                        {themeSnapshot.lastError}
                                    </p>
                                )}
                                {themeSnapshot.backgroundMigrationWarnings?.length > 0 && (
                                    <p className="settings-center-theme-message" role="status">
                                        {themeSnapshot.backgroundMigrationWarnings.join(' ')}
                                    </p>
                                )}
                                {themeMessage && (
                                    <p className="settings-center-theme-message" role="status">
                                        {themeMessage}
                                    </p>
                                )}
                                <p className="settings-center-theme-note">
                                    Importa un archivo JSON de tema de CrayonShell. Guardar un tema requiere permiso FileWrite del host de foo_ui_webview2.
                                </p>
                            </section>
                        )}

                        {section === 'windows-colors' && (
                            <section className="settings-center-page" aria-labelledby="SettingsWindowsColorHeading">
                                <div className="settings-center-page-heading">
                                    <div>
                                        <strong id="SettingsWindowsColorHeading">Windows Color Auto Presets</strong>
                                        <span>Elige un único método para sincronizar la apariencia de Windows con el tema efectivo de CrayonShell.</span>
                                    </div>
                                </div>
                                <WindowsColorAutoPresetSettings
                                    onOpenManager={onOpenWindowsColorAutoPresetManager}
                                />
                            </section>
                        )}

                        {section === 'windows-wallpaper' && (
                            <section className="settings-center-page" aria-labelledby="SettingsWindowsWallpaperHeading">
                                <div className="settings-center-page-heading">
                                    <div>
                                        <strong id="SettingsWindowsWallpaperHeading">Windows Desktop Wallpaper</strong>
                                        <span>Sincronización opcional del fondo efectivo de CrayonShell con el escritorio de Windows.</span>
                                    </div>
                                </div>
                                <WindowsWallpaperSettings />
                            </section>
                        )}

                        {section === 'settings' && (
                            <section className="settings-center-page" aria-labelledby="SettingsModulesHeading">
                                <div className="settings-center-page-heading">
                                    <div>
                                        <strong id="SettingsModulesHeading">Módulos registrados</strong>
                                        <span>
                                            {providers.length} proveedores de configuración activos.
                                            Cada módulo conserva su editor y su almacenamiento.
                                        </span>
                                    </div>
                                    <button type="button" onClick={refreshSettings} title="Actualizar lista">
                                        <FaIcon name="refresh"/> Actualizar
                                    </button>
                                </div>

                                {providers.length === 0 ? (
                                    <div className="settings-center-empty">
                                        No hay proveedores de configuración registrados.
                                    </div>
                                ) : (
                                    <div className="settings-center-module-grid">
                                        {providers.map((provider) => {
                                            const action = MODULE_ACTIONS[provider.id];
                                            const hint = MODULE_HINTS[provider.id] || provider.description;
                                            return (
                                                <article className="settings-center-module" key={provider.id}>
                                                    <div className="settings-center-module-heading">
                                                        <strong>{provider.label}</strong>
                                                        <span className={provider.status === 'ready'
                                                            ? 'is-ready'
                                                            : 'is-error'}>
                                                            {provider.status === 'ready' ? 'Disponible' : 'Error'}
                                                        </span>
                                                    </div>
                                                    <p>{hint || provider.description}</p>
                                                    {provider.status === 'error' && (
                                                        <p className="settings-center-inline-error">{provider.error}</p>
                                                    )}
                                                    {action && (
                                                        <button
                                                            type="button"
                                                            onClick={() => handleModuleAction(provider.id)}
                                                        >
                                                            {action.label}
                                                        </button>
                                                    )}
                                                </article>
                                            );
                                        })}
                                    </div>
                                )}
                            </section>
                        )}

                        {section === 'diagnostics' && (
                            <section className="settings-center-page" aria-labelledby="SettingsDiagnosticsHeading">
                                <div className="settings-center-page-heading">
                                    <div>
                                        <strong id="SettingsDiagnosticsHeading">Diagnósticos del sistema</strong>
                                        <span>
                                            Consulta el estado de las fuentes y servicios registrados.
                                            La comprobación solo se ejecuta al entrar aquí o al actualizar.
                                        </span>
                                    </div>
                                    <button
                                        type="button"
                                        disabled={diagnosticsLoading}
                                        onClick={() => void refreshDiagnostics()}
                                    >
                                        <FaIcon name="refresh"/>
                                        {diagnosticsLoading ? 'Consultando…' : 'Actualizar'}
                                    </button>
                                </div>

                                {diagnosticsError && (
                                    <div className="settings-center-inline-error" role="alert">
                                        {diagnosticsError}
                                    </div>
                                )}

                                {!diagnosticsLoading && diagnostics.length === 0 && !diagnosticsError && (
                                    <div className="settings-center-empty">
                                        No hay proveedores de diagnóstico registrados.
                                    </div>
                                )}

                                <div className="settings-center-diagnostics-list">
                                    {diagnostics.map((provider) => {
                                        const data = provider.data && typeof provider.data === 'object'
                                            ? provider.data
                                            : {};
                                        const state = data.status || provider.status;
                                        const stateLabel = state === 'available' || state === 'ready'
                                            ? 'Disponible'
                                            : state === 'stale'
                                                ? 'Datos anteriores'
                                                : 'Requiere atención';
                                        return (
                                            <article className="settings-center-diagnostic" key={provider.id}>
                                                <div className="settings-center-diagnostic-heading">
                                                    <div>
                                                        <strong>{provider.label}</strong>
                                                        <span>{provider.description}</span>
                                                    </div>
                                                    <span className={'settings-center-diagnostic-state is-' + (
                                                        state === 'available' || state === 'ready'
                                                            ? 'ready'
                                                            : state === 'stale'
                                                                ? 'stale'
                                                                : 'error'
                                                    )}>
                                                        {stateLabel}
                                                    </span>
                                                </div>
                                                {(provider.error || data.error) && (
                                                    <p className="settings-center-inline-error">
                                                        {provider.error || data.error}
                                                    </p>
                                                )}
                                                <dl>
                                                    {Object.entries(data)
                                                        .filter(([key, value]) => key !== 'error'
                                                            && value !== null
                                                            && value !== undefined
                                                            && value !== '')
                                                        .map(([key, value]) => (
                                                            <div key={key}>
                                                                <dt>{formatDiagnosticLabel(key)}</dt>
                                                                <dd>{formatDiagnosticValue(value)}</dd>
                                                            </div>
                                                        ))}
                                                </dl>
                                                <small>Comprobado: {formatCheckedAt(provider.checkedAt)}</small>
                                            </article>
                                        );
                                    })}
                                </div>

                                <div className="settings-center-secondary-action">
                                    <span>El diagnóstico multimedia se mantiene separado porque incluye inspección de reproducción y eventos del WebView.</span>
                                    <button type="button" onClick={() => navigateTo(onOpenMultimediaDiagnostics)}>
                                        Abrir diagnóstico multimedia
                                    </button>
                                </div>
                            </section>
                        )}

                        {section === 'backup' && (
                            <section className="settings-center-page" aria-labelledby="SettingsBackupHeading">
                                <div className="settings-center-page-heading">
                                    <div>
                                        <strong id="SettingsBackupHeading">Respaldo global</strong>
                                        <span>
                                            Exporta o restaura los ajustes registrados por los módulos.
                                            Los diagnósticos, cachés y estados temporales no se incluyen.
                                        </span>
                                    </div>
                                </div>
                                <article className="settings-center-backup-card">
                                    <FaIcon name="archive"/>
                                    <div>
                                        <strong>Respaldo de configuración</strong>
                                        <span>Archivo JSON versionado con vista previa antes de importar y protección para rutas dependientes del equipo.</span>
                                    </div>
                                    <button type="button" onClick={() => navigateTo(onOpenSettingsBackup)}>
                                        Abrir respaldo
                                    </button>
                                </article>
                            </section>
                        )}
                    </main>
                </div>

                <footer className="settings-center-footer">
                    <span>Configuración centralizada · {providers.length} módulos</span>
                    <button type="button" onClick={onClose}>Cerrar</button>
                </footer>
            </div>
        <ThemeTokenEditorDialog
            open={Boolean(editingTheme)}
            theme={editingTheme}
            busy={themeBusy}
            error={themeMessage}
            onCancel={handleCancelThemeEditor}
            onSave={handleSaveThemeEdits}
            onSaveMetadata={handleSaveThemeMetadata}
            onPreview={(draft) => themeService.previewThemeDefinition(draft)}
            onColorPickerOpenChange={setThemeColorPickerOpen}
        />
        <ThemeActionDialog
            open={Boolean(themeActionDialog)}
            mode={themeActionDialog?.mode}
            title={themeActionDialog?.title}
            description={themeActionDialog?.description}
            label={themeActionDialog?.label}
            value={themeActionDialog?.value}
            maxLength={themeActionDialog?.maxLength}
            confirmLabel={themeActionDialog?.confirmLabel}
            danger={themeActionDialog?.danger}
            busy={themeBusy}
            error={themeActionDialog?.error}
            onCancel={handleCancelThemeAction}
            onConfirm={handleConfirmThemeAction}
        />
        </dialog>
        </>
    );
}
