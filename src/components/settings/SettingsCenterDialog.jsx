import { useCallback, useEffect, useRef, useState } from 'react';
import { settingsService } from '../../features/settings/index.js';

const SECTIONS = Object.freeze([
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
        label: 'Abrir panel',
        callback: 'onOpenLibrary'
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
    onOpenMultimediaDiagnostics
}) {
    const dialogRef = useRef(null);
    const [section, setSection] = useState(initialSection);
    const [settingsSnapshot, setSettingsSnapshot] = useState(() => settingsService.getSnapshot());
    const [diagnosticsSnapshot, setDiagnosticsSnapshot] = useState(null);
    const [diagnosticsLoading, setDiagnosticsLoading] = useState(false);
    const [diagnosticsError, setDiagnosticsError] = useState('');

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
            onOpenLibrary
        }[action.callback]);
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
