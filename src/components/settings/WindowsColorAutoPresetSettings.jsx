import { useEffect, useRef, useState } from 'react';
import { settingsService } from '../../features/settings/index.js';
import { themeService } from '../../features/theme/index.js';
import {
    normalizeWindowsColorAutoPresetSettings
} from '../../features/windowsColorAutoPresets/windowsColorAutoPresetSettings.js';
import {
    windowsColorAutoPresetController
} from '../../features/windowsColorAutoPresets/windowsColorAutoPresetController.js';
import { normalizeWindowsColorHex } from '../../features/windowsColorAutoPresets/windowsColorValue.js';
import '../../styles/windows-color-auto-preset-settings.css';

const SETTINGS_ID = 'windows.color-auto-presets';

function readSettings() {
    return normalizeWindowsColorAutoPresetSettings(
        settingsService.getSettings(SETTINGS_ID)
    );
}

function colorStatus(status) {
    if (status === 'available' || status === 'connected' || status === 'applied'
        || status === 'active' || status === 'restored' || status === 'ready') {
        return 'ready';
    }
    if (status === 'unsupported' || status === 'external-conflict'
        || status === 'explorer-unavailable' || status === 'timeout'
        || status === 'deferred' || status === 'pending'
        || status === 'restore-pending' || status === 'discovered' || status === 'no-preset'
        || status === 'blocked') {
        return 'warning';
    }
    if (status === 'error' || status === 'unavailable' || status === 'degraded'
        || status === 'invalid-descriptor' || status === 'invalid-color'
        || status === 'partial') {
        return 'error';
    }
    return 'muted';
}

function statusLabel(status) {
    const labels = {
        idle: 'Sin iniciar',
        unknown: 'Sin comprobar',
        disconnected: 'Desconectado',
        connected: 'Conectado',
        discovered: 'Descriptor encontrado',
        unavailable: 'No disponible',
        degraded: 'Con problemas',
        'invalid-descriptor': 'Descriptor no válido',
        available: 'Compatible',
        unsupported: 'No compatible',
        applied: 'Aplicado',
        deferred: 'Pendiente por foco',
        pending: 'Pendiente',
        injecting: 'Conectando con Explorer',
        'waiting-for-taskbar': 'Esperando la barra de tareas',
        'external-conflict': 'Conflicto con TranslucentTB',
        'explorer-unavailable': 'Explorer no disponible',
        timeout: 'Tiempo de espera agotado',
        accepted: 'Solicitud enviada',
        active: 'Aplicado al tema activo',
        'restore-pending': 'Restauración pendiente',
        restored: 'Restaurado',
        inactive: 'Inactivo',
        disabled: 'Desactivado',
        'default-theme': 'Tema predeterminado',
        'no-preset': 'Sin regla para este tema',
        blocked: 'Bloqueado por restauración pendiente',
        partial: 'Requiere atención',
        error: 'Error'
    };
    return labels[status] || status || 'Sin comprobar';
}

function modeLabel(mode) {
    return mode === 'light-taskbar'
        ? 'Modo claro de Windows · barra blanca'
        : 'Color personalizado · modo oscuro';
}

async function copyTextToClipboard(value) {
    const clipboard = globalThis.navigator?.clipboard;
    if (typeof clipboard?.writeText === 'function') {
        await clipboard.writeText(value);
        return;
    }

    const textarea = document.createElement('textarea');
    textarea.value = value;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    let copied = false;
    try {
        copied = document.execCommand('copy');
    } finally {
        textarea.remove();
    }
    if (!copied) {
        throw new Error('Este WebView2 no permite copiar el diagnóstico al portapapeles.');
    }
}

function diagnosticLevelLabel(level) {
    if (level === 'error') return 'Error';
    if (level === 'warning') return 'Advertencia';
    return 'Información';
}

function formatDiagnosticTimestamp(value) {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? String(value || '—') : date.toLocaleString();
}

function StatusCard({ title, status, detail }) {
    return (
        <article className="windows-color-status-card">
            <div>
                <strong>{title}</strong>
                <span className={'windows-color-status-pill is-' + colorStatus(status)}>
                    {statusLabel(status)}
                </span>
            </div>
            {detail && <small>{detail}</small>}
        </article>
    );
}

export default function WindowsColorAutoPresetSettings({ onOpenManager } = {}) {
    const [settings, setSettings] = useState(readSettings);
    const settingsRef = useRef(settings);
    const [themeSnapshot, setThemeSnapshot] = useState(() => themeService.getSnapshot());
    const [controllerState, setControllerState] = useState(
        () => windowsColorAutoPresetController.getState()
    );
    const [diagnosticsBusy, setDiagnosticsBusy] = useState(false);
    const [diagnosticsCopyBusy, setDiagnosticsCopyBusy] = useState(false);
    const [restoreBusy, setRestoreBusy] = useState(false);
    const [notice, setNotice] = useState('');
    const [error, setError] = useState('');

    useEffect(() => {
        const unsubscribeTheme = themeService.subscribe(setThemeSnapshot);
        const unsubscribeController = windowsColorAutoPresetController.subscribe(setControllerState);
        const unsubscribeSettings = settingsService.subscribe((event) => {
            if (event?.type === 'settings-applied'
                && event.providerIds?.includes(SETTINGS_ID)) {
                try {
                    const next = readSettings();
                    settingsRef.current = next;
                    setSettings(next);
                } catch (failure) {
                    setError(failure?.message || 'No se pudieron leer las reglas de Windows.');
                }
            }
        });
        return () => {
            unsubscribeTheme();
            unsubscribeController();
            unsubscribeSettings();
        };
    }, []);


    function saveSettings(candidate, options = {}) {
        try {
            const next = normalizeWindowsColorAutoPresetSettings(candidate);
            settingsService.applySettings(SETTINGS_ID, next);
            settingsRef.current = next;
            setSettings(next);
            setError('');
            if (!options.quiet) setNotice('Configuración guardada.');
            return next;
        } catch (failure) {
            setError(failure?.message || 'No se pudo guardar la configuración de Windows.');
            return null;
        }
    }


    function updateEnabled(enabled) {
        saveSettings({ ...settingsRef.current, enabled });
    }

    async function refreshDiagnostics() {
        setDiagnosticsBusy(true);
        setError('');
        setNotice('');
        try {
            const result = await windowsColorAutoPresetController.refreshDiagnostics();
            setControllerState(result);
            setNotice(result.bridge?.connected
                ? 'Diagnóstico actualizado.'
                : 'Windows Bridge no está disponible. Las reglas permanecen guardadas.');
        } catch (failure) {
            setError(failure?.message || 'No se pudieron consultar los diagnósticos.');
        } finally {
            setDiagnosticsBusy(false);
        }
    }

    async function restoreWindowsState() {
        if (!controllerState.pendingRestore?.accent && !controllerState.pendingRestore?.taskbar) return;
        setRestoreBusy(true);
        setError('');
        setNotice('');
        try {
            const next = saveSettings({
                ...settingsRef.current,
                enabled: false
            }, { quiet: true });
            if (!next) return;
            const result = await windowsColorAutoPresetController.sync();
            setControllerState(result);
            if (result.pendingRestore?.accent || result.pendingRestore?.taskbar) {
                setError('La restauración sigue pendiente. Se conserva la marca para reintentarlo cuando Windows Bridge esté disponible.');
            } else {
                setNotice('Windows fue restaurado y la aplicación automática de reglas quedó desactivada.');
            }
        } catch (failure) {
            setError(failure?.message || 'No se pudo restaurar Windows.');
        } finally {
            setRestoreBusy(false);
        }
    }

    async function copyDiagnosticReport() {
        setDiagnosticsCopyBusy(true);
        setError('');
        setNotice('');
        try {
            const report = windowsColorAutoPresetController.createDiagnosticsReport();
            await copyTextToClipboard(report);
            setNotice('Diagnóstico completo copiado al portapapeles.');
        } catch (failure) {
            setError(failure?.message || 'No se pudo copiar el diagnóstico.');
        } finally {
            setDiagnosticsCopyBusy(false);
        }
    }

    function setDiagnosticCapture(enabled) {
        const next = windowsColorAutoPresetController.setDiagnosticsEnabled(enabled);
        setControllerState(next);
    }

    function clearDiagnosticEntries() {
        const next = windowsColorAutoPresetController.clearDiagnostics();
        setControllerState(next);
        setNotice('Registro de operaciones limpiado.');
        setError('');
    }

    const themes = themeSnapshot.themes || [];
    const activeTheme = themeSnapshot.activeTheme
        || themes.find((theme) => theme.id === themeSnapshot.activeThemeId)
        || null;
    const activeIsDefault = Boolean(activeTheme && (
        activeTheme.id === 'default'
        || activeTheme.id === themeSnapshot.defaultThemeId
    ));
    const activeRule = !activeIsDefault && activeTheme
        ? settings.presets[activeTheme.id] || null
        : null;
    const pendingRestore = controllerState.pendingRestore || {};
    const hasPendingRestore = pendingRestore.accent === true || pendingRestore.taskbar === true;
    const bridge = controllerState.bridge || {};
    const capabilities = controllerState.capabilities || {};
    const diagnosticEntries = Array.isArray(controllerState.diagnostics)
        ? controllerState.diagnostics : [];
    const diagnosticsEnabled = controllerState.diagnosticsEnabled !== false;
    const nativeCapabilities = capabilities.accent?.data?.capabilities || null;
    const nativeAppearanceStatus = capabilities.accent?.data?.status || null;
    const activeCapability = activeRule ? capabilities.accent : null;
    const activeSubsystem = activeRule ? controllerState.accent : null;
    const checkedAt = controllerState.diagnosticsCheckedAt
        ? new Date(controllerState.diagnosticsCheckedAt).toLocaleString()
        : 'Sin ejecutar';
    const activeSubsystemMatches = Boolean(activeRule && activeTheme
        && controllerState.themeId === activeTheme.id
        && activeSubsystem?.color === activeRule.color);
    const effectiveStatus = !settings.enabled
        ? 'disabled'
        : activeIsDefault ? 'default-theme'
            : activeRule
                ? activeSubsystemMatches
                    ? activeSubsystem?.status || controllerState.status
                    : controllerState.status === 'error' ? 'error' : 'pending'
                : 'no-preset';
    const activeColor = activeRule?.color
        ? normalizeWindowsColorHex(activeRule.color)
        : null;

    return (
        <section className="windows-color-auto-preset-settings" aria-labelledby="WindowsColorAutoPresetsHeading">
            <div className="windows-color-auto-preset-heading">
                <div>
                    <strong id="WindowsColorAutoPresetsHeading">Windows Color Auto Presets</strong>
                    <span>Modos de apariencia de Windows y color Accent manual asociados al tema efectivo de CrayonShell.</span>
                </div>
                <span className={'windows-color-status-pill is-' + colorStatus(effectiveStatus)}>
                    {statusLabel(effectiveStatus)}
                </span>
            </div>

            <label className="windows-color-setting-toggle is-master">
                <input
                    type="checkbox"
                    checked={settings.enabled}
                    onChange={(event) => updateEnabled(event.currentTarget.checked)}
                />
                <span>
                    <strong>Aplicar automáticamente las reglas guardadas</strong>
                    <small>Al cambiar el tema, CrayonShell aplica únicamente la regla asociada. Un tema sin regla no modifica Windows; Default restaura el estado anterior.</small>
                </span>
            </label>

            <div className="windows-color-current-rule">
                <div className="windows-color-current-rule-heading">
                    <div>
                        <strong>Tema efectivo</strong>
                        <span>{activeTheme?.name || 'Tema no disponible'}{activeIsDefault ? ' · restauración' : ''}</span>
                    </div>
                    {activeRule && activeColor && (
                        <div className="windows-color-current-swatch-wrap" title="Color manual de la regla de Windows">
                            <span className="windows-color-current-swatch" style={{ backgroundColor: activeColor }} aria-hidden="true"/>
                            <code>{activeColor.toUpperCase()}</code>
                        </div>
                    )}
                </div>
                {activeIsDefault ? (
                    <p>Default libera cualquier cambio que Windows Color Auto Presets tenga bajo su control.</p>
                ) : activeRule ? (
                    <div className="windows-color-current-rule-detail">
                        <strong>{modeLabel(activeRule.mode)}</strong>
                        {activeSubsystem?.error && <small>{activeSubsystem.error}</small>}
                        {!activeSubsystem?.error && (
                            <small>{statusLabel(effectiveStatus)}</small>
                        )}
                        {activeCapability?.error && <small>{activeCapability.error}</small>}
                    </div>
                ) : (
                    <p>Este tema no tiene una regla. Windows conservará su apariencia original mientras esté activo.</p>
                )}
            </div>

            <div className="windows-color-settings-actions">
                <button type="button" onClick={() => onOpenManager?.()}>
                    <i className="fa fa-sliders" aria-hidden="true"/>
                    Administrar presets por tema
                </button>
            </div>

            <div className="windows-color-diagnostics">
                <div className="windows-color-section-heading">
                    <div>
                        <strong>Estado de Windows Bridge</strong>
                        <span>La comprobación es manual y no aplica colores. Valida el servicio y el proveedor nativo de Windows Accent; no inicia ExplorerTAP.</span>
                    </div>
                    <button type="button" onClick={() => void refreshDiagnostics()} disabled={diagnosticsBusy}>
                        <i className="fa fa-refresh" aria-hidden="true"/>
                        {diagnosticsBusy ? 'Consultando…' : 'Comprobar'}
                    </button>
                </div>
                <div className="windows-color-status-grid">
                    <StatusCard
                        title="Windows Bridge"
                        status={bridge.status || (bridge.connected ? 'connected' : 'unknown')}
                        detail={bridge.error || (bridge.instanceId ? 'Instancia ' + bridge.instanceId.slice(0, 8) : '')}
                    />
                    <StatusCard
                        title="Windows Agent"
                        status={bridge.agentConnected ? 'connected' : bridge.connected ? 'unavailable' : 'unknown'}
                        detail={bridge.agentConnected
                            ? 'Heartbeat confirmado' + (bridge.agentProcessId ? ' · PID ' + bridge.agentProcessId : '')
                            : ''}
                    />
                    <StatusCard
                        title="Color de énfasis e Inicio/barra de tareas"
                        status={capabilities.accent?.status || 'unknown'}
                        detail={capabilities.accent?.error || [
                            nativeCapabilities?.provider || null,
                            nativeCapabilities?.windows?.build ? 'Windows build ' + nativeCapabilities.windows.build : null,
                            nativeCapabilities?.recoveryReady === true ? 'Journal listo'
                                : nativeCapabilities?.recoveryReady === false ? 'Journal no recuperado' : null
                        ].filter(Boolean).join(' · ')}
                    />
                </div>
                <details className="windows-color-native-diagnostics">
                    <summary>Lectura nativa devuelta por Windows Bridge</summary>
                    <pre>{JSON.stringify({
                        capabilities: nativeCapabilities,
                        appearanceStatus: nativeAppearanceStatus
                    }, null, 2)}</pre>
                </details>
                <p className="windows-color-diagnostics-time">Última comprobación: {checkedAt}</p>
            </div>

            <div className="windows-color-operation-log">
                <div className="windows-color-section-heading">
                    <div>
                        <strong>Registro de operaciones</strong>
                        <span>Secuencia de resolución del preset, conexión, peticiones al Bridge, respuestas nativas y restauraciones. Se conservan hasta 250 eventos.</span>
                    </div>
                    <span className={'windows-color-status-pill is-' + (diagnosticsEnabled ? 'ready' : 'muted')}>
                        {diagnosticsEnabled ? 'Capturando' : 'Pausado'}
                    </span>
                </div>
                <label className="windows-color-setting-toggle windows-color-diagnostics-toggle">
                    <input
                        type="checkbox"
                        checked={diagnosticsEnabled}
                        onChange={(event) => setDiagnosticCapture(event.currentTarget.checked)}
                    />
                    <span>
                        <strong>Activar registro de diagnóstico</strong>
                        <small>El registro se guarda localmente en este perfil. No incluye el token Bearer del Bridge.</small>
                    </span>
                </label>
                <div className="windows-color-operation-log-actions">
                    <span>{diagnosticEntries.length} eventos guardados · mostrando los últimos {Math.min(80, diagnosticEntries.length)}</span>
                    <div>
                        <button
                            type="button"
                            onClick={() => void copyDiagnosticReport()}
                            disabled={diagnosticsCopyBusy}
                        >
                            <i className="fa fa-copy" aria-hidden="true"/>
                            {diagnosticsCopyBusy ? 'Copiando…' : 'Copiar diagnóstico'}
                        </button>
                        <button
                            type="button"
                            onClick={clearDiagnosticEntries}
                            disabled={diagnosticEntries.length === 0}
                        >
                            <i className="fa fa-trash" aria-hidden="true"/>
                            Limpiar
                        </button>
                    </div>
                </div>
                <div className="windows-color-operation-log-list" aria-live="polite">
                    {diagnosticEntries.length === 0 ? (
                        <p className="windows-color-diagnostics-empty">
                            No hay eventos registrados. Activa la captura para registrar las siguientes operaciones.
                        </p>
                    ) : diagnosticEntries.slice(-80).reverse().map((entry, index) => (
                        <article
                            className={'windows-color-operation-log-entry is-' + (entry.level || 'info')}
                            key={(entry.timestamp || 'event') + '-' + index}
                        >
                            <div className="windows-color-operation-log-entry-heading">
                                <time dateTime={entry.timestamp}>{formatDiagnosticTimestamp(entry.timestamp)}</time>
                                <strong>{entry.event}</strong>
                                <span>{diagnosticLevelLabel(entry.level)}</span>
                            </div>
                            <pre>{JSON.stringify(entry.details || {}, null, 2)}</pre>
                        </article>
                    ))}
                </div>
            </div>

            {hasPendingRestore && (
                <div className="windows-color-recovery">
                    <div>
                        <strong>Restauración pendiente</strong>
                        <small>
                            {[
                                pendingRestore.accent ? 'Color de énfasis' : null,
                                pendingRestore.taskbar ? 'Sesión anterior de Taskbar Tint' : null
                            ].filter(Boolean).join(' y ')} aún pertenece a una sesión de CrayonShell.
                        </small>
                    </div>
                    <button
                        className="is-warning"
                        type="button"
                        onClick={() => void restoreWindowsState()}
                        disabled={restoreBusy}
                    >
                        <i className="fa fa-undo" aria-hidden="true"/>
                        {restoreBusy ? 'Restaurando…' : 'Desactivar y restaurar Windows'}
                    </button>
                </div>
            )}

            {notice && <p className="windows-color-inline-message" role="status">{notice}</p>}
            {error && <p className="windows-color-inline-message is-error" role="alert">{error}</p>}

        </section>
    );
}
