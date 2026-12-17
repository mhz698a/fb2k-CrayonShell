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
import {
    sanitizeWindowsColorDiagnosticValue,
    windowsColorAutoPresetDiagnostics
} from '../../features/windowsColorAutoPresets/windowsColorAutoPresetDiagnostics.js';
import '../../styles/windows-color-auto-preset-settings.css';

const SETTINGS_ID = 'windows.color-auto-presets';

function readSettings() {
    return normalizeWindowsColorAutoPresetSettings(
        settingsService.getSettings(SETTINGS_ID)
    );
}

function colorStatus(status) {
    if (status === 'available' || status === 'connected' || status === 'applied'
        || status === 'active' || status === 'restored' || status === 'ready'
        || status === 'disabled-for-light') {
        return 'ready';
    }
    if (status === 'unsupported' || status === 'external-conflict'
        || status === 'explorer-unavailable' || status === 'timeout'
        || status === 'deferred' || status === 'pending' || status === 'appearance-pending'
        || status === 'restore-pending' || status === 'restore-blocked'
        || status === 'recovery-pending' || status === 'discovered'
        || status === 'no-preset' || status === 'blocked') {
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
        'recovery-pending': 'Recuperación nativa pendiente',
        injecting: 'Conectando con Explorer',
        'waiting-for-taskbar': 'Esperando la barra de tareas',
        'external-conflict': 'Conflicto con TranslucentTB',
        'explorer-unavailable': 'Explorer no disponible',
        timeout: 'Tiempo de espera agotado',
        accepted: 'Solicitud enviada',
        active: 'Aplicado al tema activo',
        'restore-pending': 'Restauración pendiente',
        'restore-blocked': 'Restauración bloqueada',
        'disabled-for-light': 'Accent configurado (oculto en Inicio/barra)',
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

function destinationLabel(mode) {
    return mode === 'windows-light'
        ? 'Modo claro de Windows'
        : 'Color personalizado · Windows Accent';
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
    const [diagnosticSnapshot, setDiagnosticSnapshot] = useState(
        () => windowsColorAutoPresetDiagnostics.getSnapshot()
    );
    const [restoreBusy, setRestoreBusy] = useState(false);
    const [notice, setNotice] = useState('');
    const [error, setError] = useState('');

    useEffect(() => {
        const unsubscribeTheme = themeService.subscribe(setThemeSnapshot);
        const unsubscribeController = windowsColorAutoPresetController.subscribe(setControllerState);
        const unsubscribeDiagnostics = windowsColorAutoPresetDiagnostics.subscribe(setDiagnosticSnapshot);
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
            unsubscribeDiagnostics();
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

    function setDiagnosticLogging(enabled) {
        const next = windowsColorAutoPresetDiagnostics.setEnabled(enabled);
        setDiagnosticSnapshot(next);
        if (enabled) {
            windowsColorAutoPresetDiagnostics.record('diagnostic-session-start', {
                themeId: themeSnapshot.activeThemeId || null,
                activeRuleMode: settingsRef.current.presets?.[themeSnapshot.activeThemeId]?.mode || null,
                source: 'settings'
            });
            windowsColorAutoPresetController.sync().catch(() => undefined);
        }
    }

    function clearDiagnosticLog() {
        const next = windowsColorAutoPresetDiagnostics.clear();
        setDiagnosticSnapshot(next);
        setNotice('Registro diagnóstico vaciado.');
    }

    async function copyDiagnosticLog() {
        const snapshot = windowsColorAutoPresetDiagnostics.getSnapshot();
        const payload = sanitizeWindowsColorDiagnosticValue({
            schemaVersion: 1,
            exportedAt: new Date().toISOString(),
            loggingEnabled: snapshot.enabled,
            effectivePreset: {
                themeId: controllerState.themeId || activeTheme?.id || null,
                themeName: activeTheme?.name || null,
                mode: activeRule?.mode || null,
                color: activeColor,
                status: controllerState.status || null
            },
            bridge: {
                status: bridge.status || null,
                connected: bridge.connected === true,
                agentConnected: bridge.agentConnected === true,
                error: bridge.error || null,
                instanceId: bridge.instanceId || null
            },
            controller: controllerState,
            events: snapshot.events
        });
        const content = JSON.stringify(payload, null, 2);

        try {
            if (globalThis.navigator?.clipboard?.writeText) {
                await globalThis.navigator.clipboard.writeText(content);
            } else if (globalThis.document?.body && globalThis.document.createElement) {
                const textarea = globalThis.document.createElement('textarea');
                textarea.value = content;
                textarea.setAttribute('readonly', '');
                textarea.style.position = 'fixed';
                textarea.style.opacity = '0';
                globalThis.document.body.appendChild(textarea);
                textarea.select();
                const copied = globalThis.document.execCommand?.('copy') === true;
                globalThis.document.body.removeChild(textarea);
                if (!copied) throw new Error('El portapapeles no permitió copiar el diagnóstico.');
            } else {
                throw new Error('El portapapeles no está disponible en este WebView2.');
            }
            setError('');
            setNotice('Diagnóstico completo copiado al portapapeles.');
        } catch (failure) {
            setError(failure?.message || 'No se pudo copiar el diagnóstico.');
        }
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
        if (!controllerState.pendingRestore?.accent
            && !controllerState.pendingRestore?.taskbar
            && !controllerState.pendingRestore?.appearance) return;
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
            if (result.pendingRestore?.accent || result.pendingRestore?.taskbar
                || result.pendingRestore?.appearance) {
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
    const hasPendingRestore = pendingRestore.accent === true
        || pendingRestore.taskbar === true
        || pendingRestore.appearance === true;
    const bridge = controllerState.bridge || {};
    const capabilities = controllerState.capabilities || {};
    const activeRuleIsWindowsLight = activeRule?.mode === 'windows-light';
    const activeCapability = activeRule ? capabilities.accent : null;
    const activeSubsystem = activeRule ? controllerState.accent : null;
    const activeAppearance = activeRule ? controllerState.appearance : null;
    const checkedAt = controllerState.diagnosticsCheckedAt
        ? new Date(controllerState.diagnosticsCheckedAt).toLocaleString()
        : 'Sin ejecutar';
    const activeSubsystemMatches = Boolean(activeRule && !activeRuleIsWindowsLight && activeTheme
        && controllerState.themeId === activeTheme.id
        && activeSubsystem?.color === activeRule.color
        && activeAppearance?.status === 'applied'
        && activeAppearance?.mode === 'dark');
    const effectiveStatus = !settings.enabled
        ? 'disabled'
        : activeIsDefault ? 'default-theme'
            : activeRuleIsWindowsLight
                ? controllerState.status === 'unavailable' ? 'unavailable'
                    : controllerState.status === 'partial' || controllerState.status === 'error'
                        ? controllerState.status
                        : controllerState.themeId === activeTheme?.id
                            && activeAppearance?.status === 'applied'
                            && activeAppearance?.mode === 'light'
                            && activeSubsystem?.status === 'disabled-for-light'
                            && activeSubsystem?.color === activeRule.color ? 'active' : 'pending'
                : activeRule
                    ? activeSubsystemMatches
                        ? activeSubsystem?.status || controllerState.status
                        : ['error', 'partial', 'unavailable'].includes(controllerState.status)
                            ? controllerState.status : 'pending'
                    : 'no-preset';
    const activeColor = activeRule?.color
        ? normalizeWindowsColorHex(activeRule.color)
        : null;
    const diagnosticEvents = diagnosticSnapshot.events || [];

    return (
        <section className="windows-color-auto-preset-settings" aria-labelledby="WindowsColorAutoPresetsHeading">
            <div className="windows-color-auto-preset-heading">
                <div>
                    <strong id="WindowsColorAutoPresetsHeading">Windows Color Auto Presets</strong>
                    <span>Reglas de apariencia de Windows asociadas al tema efectivo de CrayonShell.</span>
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
                    <small>Al cambiar el tema, CrayonShell aplica la modalidad configurada. Un tema sin regla no modifica Windows; Default restaura el estado anterior.</small>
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
                        <strong>{destinationLabel(activeRule.mode)}</strong>
                        {(activeAppearance?.error || activeSubsystem?.error) && (
                            <small>{activeAppearance?.error || activeSubsystem?.error}</small>
                        )}
                        {!activeAppearance?.error && !activeSubsystem?.error && activeRuleIsWindowsLight && (
                            <small>
                                {activeAppearance?.status === 'applied'
                                    ? (activeSubsystem?.status === 'disabled-for-light'
                                        ? 'Windows está en modo claro nativo. Accent ' + activeColor.toUpperCase() + ' permanece aplicado y oculto en Inicio y la barra de tareas.'
                                        : 'Windows está utilizando su modo claro nativo, con barra clara y texto oscuro.')
                                    : statusLabel(activeAppearance?.status || effectiveStatus)}
                            </small>
                        )}
                        {!activeAppearance?.error && !activeSubsystem?.error && !activeRuleIsWindowsLight && (
                            <small>
                                Apariencia: {statusLabel(activeAppearance?.status || 'pending')} ·
                                Accent: {statusLabel(activeSubsystem?.status || effectiveStatus)}
                            </small>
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
                        <span>La comprobación es manual y no modifica Windows. Consulta Bridge, Windows Agent y los proveedores nativos de Appearance y Accent.</span>
                    </div>
                    <button type="button" onClick={() => void refreshDiagnostics()} disabled={diagnosticsBusy}>
                        <i className="fa fa-refresh" aria-hidden="true"/>
                        {diagnosticsBusy ? 'Consultando…' : 'Comprobar'}
                    </button>
                </div>
                <div className="windows-color-status-grid">
                    <StatusCard
                        title="Windows Bridge"
                        status={bridge.connected ? 'connected' : bridge.status || 'unknown'}
                        detail={bridge.error || (bridge.instanceId ? 'Instancia ' + bridge.instanceId.slice(0, 8) : '')}
                    />
                    <StatusCard
                        title="Windows Agent"
                        status={bridge.agentConnected ? 'connected' : bridge.connected ? 'unavailable' : 'unknown'}
                        detail={bridge.agentConnected ? 'Heartbeat confirmado' : ''}
                    />
                    <StatusCard
                        title="Windows Appearance"
                        status={capabilities.appearance?.status || 'unknown'}
                        detail={capabilities.appearance?.error || capabilities.appearance?.data?.provider || ''}
                    />
                    <StatusCard
                        title="Color de énfasis e Inicio/barra de tareas"
                        status={capabilities.accent?.status || 'unknown'}
                        detail={capabilities.accent?.error || capabilities.accent?.data?.provider || ''}
                    />

                </div>
                <p className="windows-color-diagnostics-time">Última comprobación: {checkedAt}</p>

                <div className="windows-color-log-controls">
                    <label className="windows-color-setting-toggle">
                        <input
                            type="checkbox"
                            checked={diagnosticSnapshot.enabled}
                            onChange={(event) => setDiagnosticLogging(event.currentTarget.checked)}
                        />
                        <span>
                            <strong>Registrar operaciones detalladas</strong>
                            <small>Registra evaluación del preset, tiempos HTTP/IPC, cada escritura y lectura del registro (incluidos los bytes de AccentPalette), rollback y notificaciones nativas. Desactivado por defecto.</small>
                        </span>
                    </label>
                    <div className="windows-color-log-actions">
                        <button type="button" onClick={() => void copyDiagnosticLog()}>
                            <i className="fa fa-copy" aria-hidden="true"/>
                            Copiar diagnóstico
                        </button>
                        <button type="button" onClick={clearDiagnosticLog} disabled={diagnosticEvents.length === 0}>
                            <i className="fa fa-trash" aria-hidden="true"/>
                            Vaciar registro
                        </button>
                    </div>
                </div>

                <div className="windows-color-log-heading">
                    <strong>Registro de operaciones</strong>
                    <span>{diagnosticEvents.length} / {diagnosticSnapshot.maxEvents} eventos · {diagnosticSnapshot.enabled ? 'Registro activo' : 'Registro detenido'}</span>
                </div>
                <div className="windows-color-log-list" aria-live="polite">
                    {diagnosticEvents.length === 0 ? (
                        <p className="windows-color-log-empty">
                            {diagnosticSnapshot.enabled
                                ? 'Esperando operaciones de Windows Color Auto Presets.'
                                : 'Activa el registro para capturar la próxima evaluación de preset y cada operación del Bridge.'}
                        </p>
                    ) : diagnosticEvents.slice(-80).reverse().map((entry) => (
                        <article className="windows-color-log-entry" key={entry.id}>
                            <div className="windows-color-log-entry-heading">
                                <strong>{entry.event}</strong>
                                <time dateTime={entry.timestamp}>
                                    {new Date(entry.timestamp).toLocaleTimeString(undefined, { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit', fractionalSecondDigits: 3 })}
                                </time>
                            </div>
                            <pre>{JSON.stringify(entry.details, null, 2)}</pre>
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
                                pendingRestore.taskbar ? 'Sesión anterior de Taskbar Tint' : null,
                                pendingRestore.appearance ? 'Windows Appearance' : null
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
