import { useEffect, useState } from 'react';
import { settingsService } from '../../features/settings/index.js';
import { backgroundAutoPresetController } from '../../features/backgrounds/backgroundAutoPresetController.js';
import { windowsWallpaperController } from '../../features/windowsWallpaper/windowsWallpaperController.js';
import { normalizeWindowsWallpaperSettings } from '../../features/windowsWallpaper/windowsWallpaperSettings.js';
import '../../styles/windows-wallpaper-settings.css';

const SETTINGS_ID = 'windows.wallpaper';

const WALLPAPER_STATUS_LABELS = {
    idle: 'Esperando el primer estado de reproducción',
    disabled: 'Sincronización desactivada',
    applied: 'Fondo aplicado al escritorio de Windows',
    'fallback-color': 'Color de respaldo aplicado',
    'fallback-restored': 'Fondo original de Windows restaurado',
    'external-conflict': 'Windows conservó un cambio externo',
    error: 'No se pudo sincronizar con Windows'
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

export default function WindowsWallpaperSettings() {
    const [settings, setSettings] = useState(readSettings);
    const [message, setMessage] = useState('');
    const [error, setError] = useState('');
    const [syncState, setSyncState] = useState(() => windowsWallpaperController.getSnapshot());
    const [backgroundState, setBackgroundState] = useState(() => backgroundAutoPresetController.getSnapshot());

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
                    </select>
                </label>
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
                    {backgroundState.error && (
                        <small className="is-error">{backgroundState.error}</small>
                    )}
                </div>
                <div>
                    <span>Sincronización con Windows</span>
                    <strong className={syncState.status === 'error' || syncState.status === 'external-conflict' ? 'is-error' : ''}>
                        {WALLPAPER_STATUS_LABELS[syncState.status] || syncState.status || 'Sin estado'}
                    </strong>
                    {syncState.error && (
                        <small className="is-error">{syncState.error}</small>
                    )}
                </div>
            </div>

            <p className="windows-wallpaper-note">
                No modifica el color de énfasis, la barra de tareas ni la preferencia de Windows sobre barras de título y bordes.
                Al desactivarla, solicita restaurar el fondo original y Windows Bridge conserva los cambios externos del usuario.
            </p>
            {message && <p className="windows-wallpaper-message" role="status">{message}</p>}
            {error && <p className="windows-wallpaper-error" role="alert">{error}</p>}
        </section>
    );
}
