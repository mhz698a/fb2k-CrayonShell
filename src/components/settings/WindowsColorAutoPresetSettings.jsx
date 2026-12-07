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

function hexWithAlpha(color, alpha) {
    const normalized = normalizeWindowsColorHex(color);
    if (!normalized) return 'transparent';
    const red = Number.parseInt(normalized.slice(1, 3), 16);
    const green = Number.parseInt(normalized.slice(3, 5), 16);
    const blue = Number.parseInt(normalized.slice(5, 7), 16);
    return 'rgba(' + red + ', ' + green + ', ' + blue + ', ' + (alpha / 255) + ')';
}

function colorStatus(status) {
    if (status === 'available' || status === 'connected' || status === 'applied'
        || status === 'restored' || status === 'ready') {
        return 'ready';
    }
    if (status === 'unsupported' || status === 'deferred' || status === 'pending'
        || status === 'restore-pending' || status === 'discovered') {
        return 'warning';
    }
    if (status === 'error' || status === 'unavailable' || status === 'degraded'
        || status === 'invalid-descriptor' || status === 'invalid-color') {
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
        'restore-pending': 'Restauración pendiente',
        restored: 'Restaurado',
        inactive: 'Inactivo',
        disabled: 'Desactivado',
        'default-theme': 'Tema predeterminado',
        'invalid-color': 'Color no compatible',
        error: 'Error'
    };
    return labels[status] || status || 'Sin comprobar';
}

function capabilityDetail(capability) {
    if (!capability) return '';
    const data = capability.data && typeof capability.data === 'object'
        ? capability.data
        : {};
    const details = [
        data.provider,
        data.architecture,
        data.windowsBuild ? 'Windows build ' + data.windowsBuild : null,
        data.reason || data.message || capability.error,
        Number.isInteger(data.win32Error) ? 'Win32 ' + data.win32Error : null
    ].filter((value) => typeof value === 'string' && value.trim());
    return details.join(' · ');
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

export default function WindowsColorAutoPresetSettings() {
    const [settings, setSettings] = useState(readSettings);
    const settingsRef = useRef(settings);
    const [themeSnapshot, setThemeSnapshot] = useState(() => themeService.getSnapshot());
    const [controllerState, setControllerState] = useState(
        () => windowsColorAutoPresetController.getState()
    );
    const [diagnosticsBusy, setDiagnosticsBusy] = useState(false);
    const [restoreBusy, setRestoreBusy] = useState(false);
    const [notice, setNotice] = useState('');
    const [error, setError] = useState('');
    const [alphaDraft, setAlphaDraft] = useState(settings.taskbarAlpha);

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
                    setAlphaDraft(next.taskbarAlpha);
                } catch (failure) {
                    setError(failure?.message || 'No se pudieron leer los ajustes de Windows.');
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
            if (!options.quiet) setNotice('Preferencias guardadas.');
            return next;
        } catch (failure) {
            setError(failure?.message || 'No se pudieron guardar los ajustes de Windows.');
            return null;
        }
    }

    function updateSetting(key, value) {
        saveSettings({ ...settingsRef.current, [key]: value });
    }

    function selectColorMethod(method) {
        saveSettings({
            ...settingsRef.current,
            accentEnabled: method === 'accent',
            taskbarEnabled: method === 'taskbar'
        });
    }

    function updateOverride(field, themeId, color) {
        const overrides = { ...settingsRef.current[field] };
        if (color) overrides[themeId] = color.toLowerCase();
        else delete overrides[themeId];
        saveSettings({ ...settingsRef.current, [field]: overrides }, { quiet: true });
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
                : 'No se pudo establecer conexión con Windows Bridge. Los ajustes permanecen guardados.');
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
                setError('La restauración sigue pendiente. Conservamos la marca para volver a intentarlo cuando Windows Bridge esté disponible.');
            } else {
                setNotice('Windows fue restaurado y la sincronización automática quedó desactivada.');
            }
        } catch (failure) {
            setError(failure?.message || 'No se pudo restaurar Windows.');
        } finally {
            setRestoreBusy(false);
        }
    }

    function commitAlphaDraft() {
        const value = Number(alphaDraft);
        if (value !== settingsRef.current.taskbarAlpha) {
            saveSettings({ ...settingsRef.current, taskbarAlpha: value }, { quiet: true });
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
    const activeThemeAccent = activeIsDefault
        ? null
        : settings.accentColorOverrides[activeTheme?.id]
            || normalizeWindowsColorHex(activeTheme?.tokens?.accent);
    const activeTaskbarColor = activeIsDefault
        ? null
        : settings.taskbarColorOverrides[activeTheme?.id]
            || activeThemeAccent;
    const hasPendingRestore = controllerState.pendingRestore?.accent === true
        || controllerState.pendingRestore?.taskbar === true;
    const bridge = controllerState.bridge || {};
    const capabilities = controllerState.capabilities || {};
    const checkedAt = controllerState.diagnosticsCheckedAt
        ? new Date(controllerState.diagnosticsCheckedAt).toLocaleString()
        : 'Sin ejecutar';

    return (
        <section className="windows-color-auto-preset-settings" aria-labelledby="WindowsColorAutoPresetsHeading">
            <div className="windows-color-auto-preset-heading">
                <div>
                    <strong id="WindowsColorAutoPresetsHeading">Windows Color Auto Presets</strong>
                    <span>Sincroniza un único método de color de Windows con el tema efectivo de CrayonShell.</span>
                </div>
                <span className={'windows-color-status-pill is-' + colorStatus(
                    settings.enabled ? controllerState.status : 'disabled'
                )}>
                    {settings.enabled ? statusLabel(controllerState.status) : 'Desactivado'}
                </span>
            </div>

            <label className="windows-color-setting-toggle is-master">
                <input
                    type="checkbox"
                    checked={settings.enabled}
                    onChange={(event) => updateSetting('enabled', event.currentTarget.checked)}
                />
                <span>
                    <strong>Activar sincronización con Windows</strong>
                    <small>Al activarlo, el tema efectivo puede cambiar el color de énfasis y la barra de tareas. Al desactivarlo, CrayonShell restaura los cambios que tenga bajo su control.</small>
                </span>
            </label>

            <div className="windows-color-method-selector">
                <div className="windows-color-section-heading">
                    <div>
                        <strong>Método de color (solo uno activo)</strong>
                        <span>Accent Color y Taskbar Tint no se ejecutan a la vez. Cambiar de método restaura el anterior antes de aplicar el nuevo.</span>
                    </div>
                </div>
                <label className="windows-color-method-option">
                    <input
                        type="radio"
                        name="windows-color-auto-preset-method"
                        value="accent"
                        checked={settings.accentEnabled}
                        onChange={() => selectColorMethod('accent')}
                    />
                    <span>
                        <strong>Windows Accent Color</strong>
                        <small>Modifica el color de énfasis del usuario de Windows y lo restaura al perder el foco de foobar2000.</small>
                    </span>
                </label>
                <label className="windows-color-method-option">
                    <input
                        type="radio"
                        name="windows-color-auto-preset-method"
                        value="taskbar"
                        checked={settings.taskbarEnabled}
                        onChange={() => selectColorMethod('taskbar')}
                    />
                    <span>
                        <strong>Taskbar Tint</strong>
                        <small>Aplica el color directamente al fondo XAML de la barra de tareas mientras foobar2000 permanece ejecutándose.</small>
                    </span>
                </label>
            </div>

            <div className="windows-color-preview">
                <div className="windows-color-preview-heading">
                    <div>
                        <strong>Vista previa</strong>
                        <span>{activeTheme?.name || 'Tema no disponible'} · {settings.enabled ? 'Sincronización habilitada' : 'Solo visualización; Windows no se modifica'}</span>
                    </div>
                    {activeIsDefault && <span className="windows-color-preview-default">Default restaura Windows</span>}
                </div>
                {activeIsDefault || !activeTheme ? (
                    <p>El tema predeterminado libera los cambios de apariencia propiedad de CrayonShell.</p>
                ) : (
                    <div className="windows-color-preview-swatches">
                        {settings.accentEnabled ? (
                            <div>
                                <span className="windows-color-preview-swatch" style={{ backgroundColor: activeThemeAccent || 'transparent' }}/>
                                <span>Windows Accent Color · {activeThemeAccent || 'Token no compatible'}</span>
                            </div>
                        ) : (
                            <div>
                                <span
                                    className="windows-color-preview-swatch is-taskbar"
                                    style={{ backgroundColor: hexWithAlpha(activeTaskbarColor, settings.taskbarAlpha) }}
                                />
                                <span>Taskbar Tint · {activeTaskbarColor || 'Token no compatible'} · {Math.round(settings.taskbarAlpha / 255 * 100)}%</span>
                            </div>
                        )}
                    </div>
                )}
            </div>

            <div className="windows-color-appearance-controls">
                <div className="windows-color-section-heading">
                    <div>
                        <strong>Colores por tema</strong>
                        <span>Sin sobrescritura se utiliza el token Accent del tema. Taskbar Tint hereda el color Accent resuelto.</span>
                    </div>
                </div>
                <div className="windows-color-theme-list">
                    {themes.map((theme) => {
                        const isDefault = theme.id === 'default'
                            || theme.id === themeSnapshot.defaultThemeId;
                        const themeAccent = normalizeWindowsColorHex(theme.tokens?.accent) || '#007acc';
                        const accentOverride = settings.accentColorOverrides[theme.id] || '';
                        const taskbarOverride = settings.taskbarColorOverrides[theme.id] || '';
                        const resolvedAccent = accentOverride || themeAccent;
                        const resolvedTaskbar = taskbarOverride || resolvedAccent;
                        return (
                            <article className="windows-color-theme-row" key={theme.id}>
                                <div className="windows-color-theme-row-heading">
                                    <div>
                                        <span className="windows-color-theme-dot" style={{ backgroundColor: resolvedAccent }}/>
                                        <strong>{theme.name}</strong>
                                        <small>{theme.builtIn ? 'Integrado' : 'Personalizado'} · {theme.id}</small>
                                    </div>
                                    {isDefault && <span className="windows-color-preview-default">Restaura Windows</span>}
                                </div>
                                <div className="windows-color-theme-fields">
                                    <label>
                                        <span>Accent Color</span>
                                        <span className="windows-color-picker-row">
                                            <input
                                                type="color"
                                                value={resolvedAccent}
                                                disabled={isDefault}
                                                onChange={(event) => updateOverride(
                                                    'accentColorOverrides', theme.id, event.currentTarget.value
                                                )}
                                            />
                                            <code>{resolvedAccent}</code>
                                            <button
                                                type="button"
                                                disabled={isDefault || !accentOverride}
                                                onClick={() => updateOverride('accentColorOverrides', theme.id, '')}
                                            >
                                                Usar token Accent
                                            </button>
                                        </span>
                                    </label>
                                    <label>
                                        <span>Taskbar Tint</span>
                                        <span className="windows-color-picker-row">
                                            <input
                                                type="color"
                                                value={resolvedTaskbar}
                                                disabled={isDefault}
                                                onChange={(event) => updateOverride(
                                                    'taskbarColorOverrides', theme.id, event.currentTarget.value
                                                )}
                                            />
                                            <code>{resolvedTaskbar}</code>
                                            <button
                                                type="button"
                                                disabled={isDefault || !taskbarOverride}
                                                onClick={() => updateOverride('taskbarColorOverrides', theme.id, '')}
                                            >
                                                Heredar Accent
                                            </button>
                                        </span>
                                    </label>
                                </div>
                                {isDefault && (
                                    <small className="windows-color-theme-help">El tema predeterminado siempre restaura la apariencia anterior de Windows; sus sobrescrituras no se aplican.</small>
                                )}
                            </article>
                        );
                    })}
                </div>
            </div>

            <label className="windows-color-alpha-control">
                <span>
                    <strong>Opacidad de Taskbar Tint</strong>
                    <small>{Math.round(Number(alphaDraft) / 255 * 100)}% · alfa {alphaDraft}/255</small>
                </span>
                <input
                    type="range"
                    min="0"
                    max="255"
                    step="1"
                    value={alphaDraft}
                    onChange={(event) => setAlphaDraft(Number(event.currentTarget.value))}
                    onPointerUp={commitAlphaDraft}
                    onKeyUp={commitAlphaDraft}
                    onBlur={commitAlphaDraft}
                    disabled={!settings.taskbarEnabled}
                />
            </label>

            <div className="windows-color-diagnostics">
                <div className="windows-color-section-heading">
                    <div>
                        <strong>Estado y compatibilidad</strong>
                        <span>La consulta es manual. No se contacta con el servicio local mientras la función está desactivada, salvo para recuperar una sesión pendiente.</span>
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
                        title="Windows Accent Color"
                        status={capabilities.accent?.status || 'unknown'}
                        detail={capabilityDetail(capabilities.accent)}
                    />
                    <StatusCard
                        title="Taskbar Tint"
                        status={capabilities.taskbar?.status || 'unknown'}
                        detail={capabilityDetail(capabilities.taskbar)}
                    />
                </div>
                <p className="windows-color-diagnostics-time">Última comprobación: {checkedAt}</p>
                <div className="windows-color-subsystem-status">
                    <div>
                        <strong>Accent</strong>
                        <span className={'windows-color-status-pill is-' + colorStatus(controllerState.accent?.status)}>
                            {statusLabel(controllerState.accent?.status)}
                        </span>
                        {controllerState.accent?.error && <small>{controllerState.accent.error}</small>}
                    </div>
                    <div>
                        <strong>Taskbar</strong>
                        <span className={'windows-color-status-pill is-' + colorStatus(controllerState.taskbar?.status)}>
                            {statusLabel(controllerState.taskbar?.status)}
                        </span>
                        {controllerState.taskbar?.error && <small>{controllerState.taskbar.error}</small>}
                    </div>
                </div>
            </div>

            <div className="windows-color-recovery">
                <div>
                    <strong>Restauración de Windows</strong>
                    <small>
                        La restauración manual desactiva la sincronización y recupera únicamente los subsistemas que CrayonShell marcó como modificados.
                        {hasPendingRestore ? ' Hay una restauración pendiente.' : ' No hay cambios pendientes bajo control de CrayonShell.'}
                    </small>
                </div>
                <button
                    type="button"
                    className="is-warning"
                    disabled={!hasPendingRestore || restoreBusy}
                    onClick={() => void restoreWindowsState()}
                >
                    <i className="fa fa-undo" aria-hidden="true"/>
                    {restoreBusy ? 'Restaurando…' : 'Desactivar y restaurar Windows'}
                </button>
            </div>

            {!settings.enabled && (
                <p className="windows-color-safe-default">
                    La integración permanece desactivada. Los colores y preferencias se pueden preparar sin alterar Windows ni enviar solicitudes al servicio local.
                </p>
            )}
            {error && <p className="windows-color-inline-message is-error" role="alert">{error}</p>}
            {notice && <p className="windows-color-inline-message" role="status">{notice}</p>}
        </section>
    );
}
