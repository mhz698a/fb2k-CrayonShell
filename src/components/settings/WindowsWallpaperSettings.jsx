import { useEffect, useState } from 'react';
import { settingsService } from '../../features/settings/index.js';
import { backgroundAutoPresetController } from '../../features/backgrounds/backgroundAutoPresetController.js';
import { windowsWallpaperController } from '../../features/windowsWallpaper/windowsWallpaperController.js';
import { windowsWallpaperBridgeService } from '../../features/windowsWallpaper/windowsWallpaperBridgeService.js';
import { normalizeWindowsWallpaperSettings } from '../../features/windowsWallpaper/windowsWallpaperSettings.js';
import '../../styles/windows-wallpaper-settings.css';

const SETTINGS_ID = 'windows.wallpaper';

const WALLPAPER_STATUS_LABELS = {
    idle: 'Esperando el primer estado de reproducción',
    disabled: 'Sincronización desactivada',
    applied: 'Fondo aplicado al escritorio de Windows',
    'fallback-color': 'Color de respaldo aplicado',
    'fallback-accent': 'Color Accent de CrayonShell aplicado como fondo',
    'fallback-accent-unavailable': 'No hay una regla de Color Accent para el tema activo',
    'fallback-restored': 'Fondo original de Windows restaurado',
    'external-conflict': 'Windows conservó un cambio externo',
    error: 'No se pudo sincronizar con Windows'
};

const BRIDGE_STATUS_LABELS = {
    disconnected: 'Sin conectar',
    connected: 'Bridge y agente conectados',
    degraded: 'Conexión degradada',
    unavailable: 'Agente no disponible'
};

const BACKGROUND_SOURCE_LABELS = {
    song: 'Regla de canción',
    subfolder: 'Regla de subcarpeta',
    theme: 'Fondo del tema',
    default: 'Fondo predeterminado',
    neutral: 'Sin imagen efectiva'
};

function readSettings() {
    return normalizeWindowsWallpaperSettings(settingsService.getSettings(SETTINGS_ID));
}

function formatCode(value) {
    if (value === null || value === undefined || value === '') return '—';
    const numeric = Number(value);
    if (!Number.isFinite(numeric)) return String(value);
    return numeric + ' (0x' + (numeric >>> 0).toString(16).toUpperCase().padStart(8, '0') + ')';
}

function formatTimestamp(value) {
    if (!value) return '—';
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString();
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

function createDiagnosticReport({ settings, background, sync, bridge }) {
    // The public Bridge snapshot deliberately omits the bearer token.
    return JSON.stringify({
        report: 'CrayonShell Windows Wallpaper',
        generatedAt: new Date().toISOString(),
        settings: {
            enabled: settings.enabled,
            fallbackMode: settings.fallbackMode,
            fallbackColor: settings.fallbackColor
        },
        effectiveBackground: {
            status: background.status,
            source: background.source,
            imageReference: background.imageReference,
            matchedPath: background.matchedPath,
            error: background.error
        },
        synchronization: sync,
        bridge: {
            status: bridge.status,
            connected: bridge.connected,
            agentConnected: bridge.agentConnected,
            phase: bridge.phase,
            descriptorStatus: bridge.descriptorStatus,
            descriptor: bridge.descriptor,
            descriptorError: bridge.descriptorError,
            systemHealth: bridge.systemHealth,
            agentHealth: bridge.agentHealth,
            wallpaperCapabilities: bridge.wallpaperCapabilities,
            wallpaperStatus: bridge.wallpaperStatus,
            activeRequest: bridge.activeRequest,
            lastRequest: bridge.lastRequest,
            lastError: bridge.lastError,
            diagnosticUpdatedAt: bridge.diagnosticUpdatedAt,
            updatedAt: bridge.updatedAt,
            requests: bridge.requests
        }
    }, null, 2);
}

function DiagnosticValue({ label, value, error = false }) {
    if (value === null || value === undefined || value === '') return null;
    return (
        <div className="windows-wallpaper-diagnostic-value">
            <span>{label}</span>
            <strong className={error ? 'is-error' : ''}>{String(value)}</strong>
        </div>
    );
}

export default function WindowsWallpaperSettings() {
    const [settings, setSettings] = useState(readSettings);
    const [message, setMessage] = useState('');
    const [error, setError] = useState('');
    const [diagnosticBusy, setDiagnosticBusy] = useState(false);
    const [copyBusy, setCopyBusy] = useState(false);
    const [syncState, setSyncState] = useState(() => windowsWallpaperController.getSnapshot());
    const [backgroundState, setBackgroundState] = useState(() => backgroundAutoPresetController.getSnapshot());
    const [bridgeState, setBridgeState] = useState(() => windowsWallpaperBridgeService.getSnapshot());

    useEffect(() => settingsService.subscribe((event) => {
        if (event?.type !== 'settings-applied' || !event.providerIds?.includes(SETTINGS_ID)) return;
        try {
            setSettings(readSettings());
            setError('');
        } catch (failure) {
            setError(failure?.message || 'No se pudieron leer los ajustes.');
        }
    }), []);

    useEffect(() => windowsWallpaperController.subscribe(setSyncState), []);
    useEffect(() => backgroundAutoPresetController.subscribe(setBackgroundState), []);
    useEffect(() => windowsWallpaperBridgeService.subscribe(setBridgeState), []);

    function save(patch) {
        try {
            const next = normalizeWindowsWallpaperSettings({ ...settings, ...patch });
            settingsService.applySettings(SETTINGS_ID, next);
            setSettings(next);
            setMessage('Configuración guardada.');
            setError('');
        } catch (failure) {
            setError(failure?.message || 'No se pudo guardar la configuración.');
        }
    }

    async function runDiagnostics() {
        setDiagnosticBusy(true);
        setMessage('');
        try {
            await windowsWallpaperBridgeService.diagnose();
            const snapshot = windowsWallpaperBridgeService.getSnapshot();
            if (snapshot.lastError) {
                setMessage('Diagnóstico completado con incidencias. Consulta el detalle de Bridge.');
            } else {
                setMessage('Diagnóstico completado.');
            }
        } catch (failure) {
            setError(failure?.message || 'No se pudo completar el diagnóstico.');
        } finally {
            setDiagnosticBusy(false);
        }
    }

    async function retrySync() {
        setMessage('');
        const result = await windowsWallpaperController.sync();
        setMessage(result?.status === 'error'
            ? 'La sincronización volvió a fallar. Se conservaron los detalles del error.'
            : 'Solicitud de sincronización procesada.');
    }

    async function copyDiagnostic() {
        setCopyBusy(true);
        setMessage('');
        setError('');
        try {
            const report = createDiagnosticReport({
                settings,
                background: backgroundAutoPresetController.getSnapshot() || backgroundState,
                sync: windowsWallpaperController.getSnapshot() || syncState,
                bridge: windowsWallpaperBridgeService.getSnapshot()
            });
            await copyTextToClipboard(report);
            setMessage('Diagnóstico completo copiado al portapapeles.');
        } catch (failure) {
            setError(failure?.message || 'No se pudo copiar el diagnóstico.');
        } finally {
            setCopyBusy(false);
        }
    }

    const lastError = bridgeState.lastError || syncState.errorDetails || null;
    const requests = [...(bridgeState.requests || [])].reverse().slice(0, 6);
    const systemHealth = bridgeState.systemHealth || {};
    const agentHealth = bridgeState.agentHealth || {};
    const wallpaperCapabilities = bridgeState.wallpaperCapabilities || {};
    const wallpaperStatus = bridgeState.wallpaperStatus || {};

    return (
        <section className="windows-wallpaper-settings">
            <label className="windows-wallpaper-toggle">
                <input
                    type="checkbox"
                    checked={settings.enabled}
                    onChange={(event) => save({ enabled: event.currentTarget.checked })}
                />
                <span>
                    <strong>Sincronizar fondo de escritorio de Windows</strong>
                    <small>Aplica al escritorio la imagen efectiva de CrayonShell. Desactivado por defecto.</small>
                </span>
            </label>

            <div className="windows-wallpaper-fallback">
                <label>
                    <span>Cuando no haya una imagen efectiva</span>
                    <select
                        value={settings.fallbackMode}
                        disabled={!settings.enabled}
                        onChange={(event) => save({ fallbackMode: event.currentTarget.value })}
                    >
                        <option value="restore">Restaurar el fondo original de Windows</option>
                        <option value="solid">Aplicar un color sólido</option>
                        <option value="accent">Usar el Color Accent establecido por las reglas de CrayonShell</option>
                    </select>
                </label>
                {settings.fallbackMode === 'accent' && (
                    <div className="windows-wallpaper-accent-fallback">
                        {syncState.accentColor ? (
                            <>
                                <span>Color de la regla aplicada</span>
                                <span className="windows-wallpaper-accent-swatch">
                                    <i style={{ backgroundColor: syncState.accentColor }} aria-hidden="true" />
                                    <code>{syncState.accentColor.toUpperCase()}</code>
                                </span>
                            </>
                        ) : (
                            <small>Se usa el color definido para el tema activo en Windows Color Auto Presets. Si ese tema no tiene una regla habilitada, se restaura el fondo original de Windows.</small>
                        )}
                    </div>
                )}
                {settings.fallbackMode === 'solid' && (
                    <label className="windows-wallpaper-color">
                        <span>Color de respaldo</span>
                        <input
                            type="color"
                            value={settings.fallbackColor}
                            disabled={!settings.enabled}
                            onChange={(event) => save({ fallbackColor: event.currentTarget.value })}
                        />
                        <code>{settings.fallbackColor.toUpperCase()}</code>
                    </label>
                )}
            </div>

            <div className="windows-wallpaper-diagnostics" aria-live="polite">
                <div>
                    <span>Preset efectivo</span>
                    <strong>
                        {backgroundState.status === 'error'
                            ? 'Error al resolver la imagen'
                            : backgroundState.status === 'active'
                                ? (BACKGROUND_SOURCE_LABELS[backgroundState.source] || 'Preset activo')
                                : BACKGROUND_SOURCE_LABELS.neutral}
                    </strong>
                    <small>Estado: {backgroundState.status || 'unknown'}</small>
                    {backgroundState.imageReference && <small>Referencia: {backgroundState.imageReference}</small>}
                    {backgroundState.matchedPath && <small>Coincidencia: {backgroundState.matchedPath}</small>}
                    {backgroundState.error && (
                        <small className="is-error">{backgroundState.error}</small>
                    )}
                </div>
                <div>
                    <span>Sincronización con Windows</span>
                    <strong className={syncState.status === 'error' || syncState.status === 'external-conflict' ? 'is-error' : ''}>
                        {WALLPAPER_STATUS_LABELS[syncState.status] || syncState.status || 'Sin estado'}
                    </strong>
                    <small>Última actualización: {formatTimestamp(syncState.updatedAt)}</small>
                    {syncState.accentColor && <small>Color aplicado: {syncState.accentColor.toUpperCase()}</small>}
                    {syncState.notice && <small>{syncState.notice}</small>}
                    {syncState.error && <small className="is-error">{syncState.error}</small>}
                    {syncState.errorCode && <small>Código: {syncState.errorCode}</small>}
                </div>
            </div>

            <div className="windows-wallpaper-diagnostic-actions">
                <button type="button" onClick={runDiagnostics} disabled={diagnosticBusy}>
                    {diagnosticBusy ? 'Diagnosticando…' : 'Ejecutar diagnóstico de Bridge'}
                </button>
                <button type="button" onClick={retrySync}>
                    Reintentar sincronización
                </button>
                <button type="button" onClick={copyDiagnostic} disabled={copyBusy}>
                    {copyBusy ? 'Copiando…' : 'Copiar diagnóstico'}
                </button>
            </div>
            <p className="windows-wallpaper-note">
                El reporte incluye el historial completo de solicitudes y puede contener rutas locales de archivos.
                No incluye el token de autenticación del Bridge.
            </p>

            <details className="windows-wallpaper-diagnostic-section" open={Boolean(lastError)}>
                <summary>Conexión y agente de Windows</summary>
                <div className="windows-wallpaper-diagnostic-grid">
                    <DiagnosticValue label="Estado de Bridge" value={BRIDGE_STATUS_LABELS[bridgeState.status] || bridgeState.status} error={bridgeState.status === 'unavailable' || bridgeState.status === 'degraded'} />
                    <DiagnosticValue label="Fase actual" value={bridgeState.phase} />
                    <DiagnosticValue label="Descriptor" value={bridgeState.descriptorStatus} error={bridgeState.descriptorStatus === 'error'} />
                    <DiagnosticValue label="Endpoint local" value={bridgeState.descriptor?.baseUrl} />
                    <DiagnosticValue label="PID del componente" value={bridgeState.descriptor?.pid} />
                    <DiagnosticValue label="Descriptor expira" value={formatTimestamp(bridgeState.descriptor?.expiresAt)} />
                    <DiagnosticValue label="Agente conectado" value={systemHealth.agentConnected === undefined ? 'Sin consultar' : (systemHealth.agentConnected ? 'Sí' : 'No')} error={systemHealth.agentConnected === false} />
                    <DiagnosticValue label="PID del agente" value={agentHealth.agentProcessId ?? systemHealth.agentProcessId} />
                    <DiagnosticValue label="Error de inicio del agente" value={formatCode(agentHealth.agentStartError ?? systemHealth.agentStartError)} error={Boolean(agentHealth.agentStartError ?? systemHealth.agentStartError)} />
                    <DiagnosticValue label="Última actualización" value={formatTimestamp(bridgeState.updatedAt)} />
                </div>
                {bridgeState.descriptorError?.message && (
                    <p className="windows-wallpaper-error">{bridgeState.descriptorError.message}</p>
                )}
            </details>

            <details className="windows-wallpaper-diagnostic-section">
                <summary>Estado del motor de fondo de Windows</summary>
                <div className="windows-wallpaper-diagnostic-grid">
                    <DiagnosticValue label="Motor compatible" value={wallpaperCapabilities.supported === undefined ? 'Sin consultar' : (wallpaperCapabilities.supported ? 'Sí' : 'No')} error={wallpaperCapabilities.supported === false} />
                    <DiagnosticValue label="Recuperación disponible" value={wallpaperCapabilities.recoveryReady === undefined ? 'Sin consultar' : (wallpaperCapabilities.recoveryReady ? 'Sí' : 'No')} error={wallpaperCapabilities.recoveryReady === false} />
                    <DiagnosticValue label="Por monitor" value={wallpaperCapabilities.perMonitor === undefined ? 'Sin consultar' : (wallpaperCapabilities.perMonitor ? 'Sí' : 'No')} />
                    <DiagnosticValue label="Monitores detectados" value={wallpaperCapabilities.monitorCount} />
                    <DiagnosticValue label="Estado actual" value={wallpaperStatus.state || 'Sin consultar'} error={wallpaperStatus.state === 'error' || wallpaperStatus.state === 'unsupported'} />
                    <DiagnosticValue label="HRESULT del motor" value={formatCode(wallpaperStatus.hresult ?? wallpaperCapabilities.hresult)} error={Boolean(wallpaperStatus.hresult ?? wallpaperCapabilities.hresult)} />
                    <DiagnosticValue label="Error Win32" value={formatCode(wallpaperStatus.win32Error)} error={Boolean(wallpaperStatus.win32Error)} />
                    <DiagnosticValue label="Cambios externos preservados" value={wallpaperStatus.externalChangesPreserved === undefined ? 'Sin consultar' : (wallpaperStatus.externalChangesPreserved ? 'Sí' : 'No')} />
                </div>
            </details>

            <details className="windows-wallpaper-diagnostic-section" open={Boolean(lastError)}>
                <summary>Último error y respuesta HTTP</summary>
                {lastError ? (
                    <>
                        <div className="windows-wallpaper-diagnostic-grid">
                            <DiagnosticValue label="Mensaje" value={lastError.message} error />
                            <DiagnosticValue label="Código" value={lastError.code} error />
                            <DiagnosticValue label="Fase" value={lastError.phase} />
                            <DiagnosticValue label="Solicitud" value={[lastError.method, lastError.endpoint].filter(Boolean).join(' ')} />
                            <DiagnosticValue label="HTTP" value={lastError.httpStatus} error={lastError.httpStatus >= 400} />
                            <DiagnosticValue label="Win32" value={formatCode(lastError.win32Error)} error={Boolean(lastError.win32Error)} />
                            <DiagnosticValue label="Error de inicio del agente" value={formatCode(lastError.agentStartError)} error={Boolean(lastError.agentStartError)} />
                            <DiagnosticValue label="PID del agente" value={lastError.agentProcessId} />
                            <DiagnosticValue label="HRESULT" value={formatCode(lastError.hresult)} error={Boolean(lastError.hresult)} />
                            <DiagnosticValue label="Estado devuelto" value={lastError.responseState} />
                        </div>
                        {lastError.responseBody && (
                            <pre className="windows-wallpaper-response-body">{lastError.responseBody}</pre>
                        )}
                    </>
                ) : (
                    <p className="windows-wallpaper-note">No hay errores registrados en esta sesión.</p>
                )}
            </details>

            <details className="windows-wallpaper-diagnostic-section">
                <summary>Historial reciente de solicitudes ({requests.length})</summary>
                {requests.length ? (
                    <div className="windows-wallpaper-request-list">
                        {requests.map((request) => (
                            <div className="windows-wallpaper-request" key={request.id}>
                                <div className="windows-wallpaper-request-heading">
                                    <strong>{request.method} {request.endpoint}</strong>
                                    <span className={request.ok ? '' : 'is-error'}>
                                        {request.httpStatus ?? 'Sin HTTP'}
                                    </span>
                                </div>
                                <small>
                                    {request.phase} · {request.durationMs ?? '—'} ms · {formatTimestamp(request.completedAt)}
                                </small>
                                {request.error?.message && (
                                    <small className="is-error">{request.error.message}</small>
                                )}
                                {request.responseBody && <code>{request.responseBody}</code>}
                            </div>
                        ))}
                    </div>
                ) : (
                    <p className="windows-wallpaper-note">Todavía no hay solicitudes registradas.</p>
                )}
            </details>

            <p className="windows-wallpaper-note">
                No modifica el color de énfasis, la barra de tareas ni la preferencia de Windows sobre barras de título y bordes.
                Al desactivarla, solicita restaurar el fondo original y Windows Bridge conserva los cambios externos del usuario.
                El diagnóstico consulta salud, capacidades y estado; no aplica ni cambia el fondo.
            </p>
            {message && <p className="windows-wallpaper-message" role="status">{message}</p>}
            {error && <p className="windows-wallpaper-error" role="alert">{error}</p>}
        </section>
    );
}
