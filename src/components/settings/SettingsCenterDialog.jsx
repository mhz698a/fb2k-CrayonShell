import { useCallback, useEffect, useRef, useState } from 'react';
import { settingsService } from '../../features/settings/index.js';
import { themeService, THEME_TOKEN_DEFINITIONS } from '../../features/theme/index.js';
import { createThemeArchive, readThemeArchive } from '../../features/theme/themeArchive.js';

const SECTIONS = Object.freeze([
    { id: 'appearance', label: 'Apariencia', icon: 'paint-brush' },
    { id: 'settings', label: 'Configuración', icon: 'sliders' },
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
    }
});

const MODULE_HINTS = Object.freeze({
    'core.ui': 'Se ajusta desde los divisores y controles de visibilidad de la interfaz.',
    activitybar: 'Accesos directos, acciones disponibles, orden e iconos.',
    'external-tools': 'Ejecutables, scripts, raíces de trabajo y ubicación de Structure.',
    'yearbook.explorer': 'Estado de expansión del explorador y su raíz de trabajo.',
    refacets: 'Presentación, selección de filtros y proporción del panel.',
    spectrum: 'Visualizador de audio, sensibilidad, FFT y presentación.',
    'waveform.cache': 'Presupuesto de almacenamiento y mantenimiento de cachés.',
    'dsp.auto-preset': 'Preset predeterminado y reglas automáticas por carpeta o canción.'
});

function FaIcon({ name }) {
    return <i className={'fa fa-' + name} aria-hidden="true" />;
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
    onOpenSettingsBackup,
    onOpenYearbook,
    onOpenLibrary,
    onOpenSpectrumSettings,
    onOpenMultimediaDiagnostics
}) {
    const dialogRef = useRef(null);
    const [section, setSection] = useState(initialSection);
    const [settingsSnapshot, setSettingsSnapshot] = useState(() => settingsService.getSnapshot());
    const [diagnosticsSnapshot, setDiagnosticsSnapshot] = useState(null);
    const [diagnosticsLoading, setDiagnosticsLoading] = useState(false);
    const [diagnosticsError, setDiagnosticsError] = useState('');
    const [themeSnapshot, setThemeSnapshot] = useState(() => themeService.getSnapshot());
    const [themeBusy, setThemeBusy] = useState(false);
    const [themeMessage, setThemeMessage] = useState('');
    const [editingThemeDraft, setEditingThemeDraft] = useState(null);
    const themeImportRef = useRef(null);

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

    useEffect(() => themeService.subscribe(setThemeSnapshot), []);

    useEffect(() => {
        if (open && section === 'appearance') {
            void themeService.refreshSavedThemes().then(setThemeSnapshot);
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
        const name = window.prompt('Nombre del nuevo tema:');
        if (name?.trim()) void runThemeAction(() => themeService.createTheme(name.trim()), 'Tema creado: ' + name.trim());
    }

    function handleDuplicateTheme(theme) {
        const name = window.prompt('Nombre de la copia:', theme.name + ' (copia)');
        if (name?.trim()) void runThemeAction(() => themeService.duplicateTheme(theme.id, name.trim()), 'Tema duplicado.');
    }

    function handleRenameTheme(theme) {
        const name = window.prompt('Nuevo nombre:', theme.name);
        if (name?.trim() && name.trim() !== theme.name) void runThemeAction(() => themeService.renameTheme(theme.id, name.trim()), 'Tema renombrado.');
    }

    function handleDeleteTheme(theme) {
        if (window.confirm('Enviar "' + theme.name + '" a la Papelera de reciclaje?')) {
            void runThemeAction(() => themeService.deleteTheme(theme.id), 'Tema eliminado.');
        }
    }

    function handleEditTheme(theme) {
        setEditingThemeDraft({ ...theme, tokens: { ...theme.tokens } });
    }

    async function handleSaveThemeEdits() {
        if (!editingThemeDraft) return;
        const saved = await runThemeAction(
            () => themeService.updateThemeDefinition(editingThemeDraft),
            'Tema actualizado: ' + editingThemeDraft.name
        );
        if (saved) setEditingThemeDraft(null);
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
            const archive = createThemeArchive(theme);
            const blob = new Blob([archive], { type: 'application/zip' });
            const url = URL.createObjectURL(blob);
            const anchor = document.createElement('a');
            anchor.href = url;
            anchor.download = theme.id + '.zip';
            document.body.appendChild(anchor);
            anchor.click();
            anchor.remove();
            window.setTimeout(() => URL.revokeObjectURL(url), 1000);
            setThemeMessage('Tema exportado: ' + theme.name + '.zip');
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
                if (!/ID/.test(error?.message || '')) throw error;
                const suggestedId = String(definition.id || 'tema-importado')
                    .toLocaleLowerCase()
                    .replace(/[^a-z0-9_-]+/g, '-')
                    .replace(/^-+|-+$/g, '') + '-importado';
                const newId = window.prompt(
                    'El ID "' + definition.id + '" ya existe. Asigna un ID nuevo para importar sin sobrescribir.',
                    suggestedId
                );
                if (!newId?.trim()) throw new Error('Importación cancelada: no se asignó un ID nuevo.');
                imported = await themeService.importThemeDefinition(definition, { newId });
            }
            await settingsService.applySettings('theme.active', {
                activeThemeId: imported.id
            });
            setThemeSnapshot(themeService.getSnapshot());
            setThemeMessage('Tema importado y activado: ' + imported.name);
        } catch (error) {
            setThemeMessage(error?.message || 'No se pudo importar el tema.');
        } finally {
            setThemeBusy(false);
        }
    }

    const providers = settingsSnapshot?.providers || [];
    const diagnostics = diagnosticsSnapshot?.providers || [];

    return (
        <dialog
            ref={dialogRef}
            className="activitybar-manager-dialog settings-center-dialog"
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
                                                    <FaIcon name="download"/> ZIP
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
                                        </article>
                                    ))}
                                </div>

                                {editingThemeDraft && (
                                    <section className="settings-center-theme-editor" aria-label="Editor de tema">
                                        <div className="settings-center-page-heading">
                                            <div>
                                                <strong>Editar tema: {editingThemeDraft.id}</strong>
                                                <span>Los valores se validan contra el esquema tipado de 107 tokens.</span>
                                            </div>
                                            <button type="button" onClick={() => setEditingThemeDraft(null)}>Cancelar</button>
                                        </div>
                                        <label className="settings-center-theme-edit-field">
                                            Nombre
                                            <input value={editingThemeDraft.name} maxLength={64}
                                                onChange={(event) => setEditingThemeDraft((current) => ({ ...current, name: event.target.value }))} />
                                        </label>
                                        <label className="settings-center-theme-edit-field">
                                            Descripción
                                            <input value={editingThemeDraft.description || ''} maxLength={180}
                                                onChange={(event) => setEditingThemeDraft((current) => ({ ...current, description: event.target.value }))} />
                                        </label>
                                        <details className="settings-center-theme-token-list">
                                            <summary>Tokens visuales ({THEME_TOKEN_DEFINITIONS.length})</summary>
                                            {THEME_TOKEN_DEFINITIONS.map((definition) => (
                                                <label className="settings-center-theme-token" key={definition.key}>
                                                    <span>{definition.key}<small>{definition.category} · {definition.type}</small></span>
                                                    <input value={String(editingThemeDraft.tokens[definition.key] ?? '')}
                                                        spellCheck={false}
                                                        onChange={(event) => setEditingThemeDraft((current) => ({
                                                            ...current,
                                                            tokens: {
                                                                ...current.tokens,
                                                                [definition.key]: definition.type === 'font-weight' || definition.type === 'line-height'
                                                                    ? Number(event.target.value)
                                                                    : event.target.value
                                                            }
                                                        }))} />
                                                </label>
                                            ))}
                                        </details>
                                        <button type="button" disabled={themeBusy || !editingThemeDraft.name.trim()}
                                            onClick={() => void handleSaveThemeEdits()}>
                                            <FaIcon name="save"/> Guardar cambios
                                        </button>
                                    </section>
                                )}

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
                                            <FaIcon name="download"/> Exportar tema activo (.zip)
                                        </button>
                                        <button
                                            type="button"
                                            disabled={themeBusy}
                                            onClick={() => themeImportRef.current?.click()}
                                        >
                                            <FaIcon name="upload"/> Importar ZIP o JSON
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

                                {themeSnapshot.lastError && (
                                    <p className="settings-center-inline-error" role="status">
                                        {themeSnapshot.lastError}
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
        </dialog>
    );
}
