import { useEffect, useMemo, useRef, useState } from 'react';
import { themeService } from '../../features/theme/index.js';
import {
    createThemeAutoPresetRule,
    getThemeTrackDirectory,
    normalizeThemeAutoPresetSettings,
    normalizeThemeAutoPresetPath,
    readThemeAutoPresetSettings,
    writeThemeAutoPresetSettings
} from '../../features/themeAutoPreset/themeAutoPresetSettings.js';
import {
    getThemeAutoPresetState,
    subscribeThemeAutoPresetState,
    syncThemeAutoPresetTrack
} from '../../features/themeAutoPreset/themeAutoPresetController.js';

const SOURCE_LABELS = Object.freeze({
    track: 'Canción exacta',
    folder: 'Carpeta contenedora',
    default: 'Tema predeterminado',
    manual: 'Tema elegido manualmente',
    disabled: 'Reglas desactivadas',
    external: 'Cambio manual externo'
});

function FaIcon({ name }) {
    return <i className={'fa fa-' + name} aria-hidden="true" />;
}

function isLocalTrackPath(path) {
    const normalized = normalizeThemeAutoPresetPath(path);
    return /^[a-z]:\\/i.test(normalized) || normalized.startsWith('\\\\');
}

function RuleRow({ rule, themes, onChange, onRemove }) {
    const sortedThemes = useMemo(
        () => [...themes].sort((left, right) => left.name.localeCompare(right.name)),
        [themes]
    );

    return (
        <div className={'theme-auto-preset-rule' + (rule.enabled ? '' : ' is-disabled')}>
            <label className="theme-auto-preset-rule-path">
                <span>Ruta</span>
                <input
                    type="text"
                    value={rule.path}
                    aria-label="Ruta de la regla"
                    onChange={(event) => onChange({ path: event.currentTarget.value })}
                />
            </label>
            <label className="theme-auto-preset-rule-theme">
                <span>Tema</span>
                <select
                    value={rule.themeId}
                    aria-label="Tema de la regla"
                    onChange={(event) => onChange({ themeId: event.currentTarget.value })}
                >
                    {sortedThemes.map((theme) => (
                        <option key={theme.id} value={theme.id}>{theme.name}</option>
                    ))}
                </select>
            </label>
            <label className="theme-auto-preset-rule-priority">
                <span>Prioridad</span>
                <input
                    type="number"
                    min="-1000"
                    max="1000"
                    step="1"
                    value={rule.priority}
                    aria-label="Prioridad de la regla"
                    onChange={(event) => onChange({
                        priority: event.currentTarget.value === ''
                            ? 0
                            : Number(event.currentTarget.value)
                    })}
                />
            </label>
            <label className="theme-auto-preset-rule-enabled" title="Activar o desactivar esta regla">
                <input
                    type="checkbox"
                    checked={rule.enabled}
                    onChange={(event) => onChange({ enabled: event.currentTarget.checked })}
                />
                <span>Activa</span>
            </label>
            <button
                type="button"
                className="theme-auto-preset-icon-button is-danger"
                title="Eliminar regla"
                aria-label="Eliminar regla"
                onClick={onRemove}
            >
                <FaIcon name="trash" />
            </button>
        </div>
    );
}

export default function ThemeAutoPresetDialog({
    open,
    currentTrackPath = '',
    isDemoMode = false,
    onClose
}) {
    const dialogRef = useRef(null);
    const [config, setConfig] = useState(() => readThemeAutoPresetSettings());
    const [themeSnapshot, setThemeSnapshot] = useState(() => themeService.getSnapshot());
    const [controllerState, setControllerState] = useState(() => getThemeAutoPresetState());
    const [activeTrackPath, setActiveTrackPath] = useState(currentTrackPath);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');
    const [info, setInfo] = useState('');
    const [activeTab, setActiveTab] = useState('folder');

    useEffect(() => {
        if (!open) return undefined;
        setConfig(readThemeAutoPresetSettings());
        setActiveTab('folder');
        setThemeSnapshot(themeService.getSnapshot());
        setControllerState(getThemeAutoPresetState());
        setError('');
        setInfo('');
        return undefined;
    }, [open]);

    useEffect(() => {
        if (open && currentTrackPath) setActiveTrackPath(currentTrackPath);
    }, [open, currentTrackPath]);

    useEffect(() => themeService.subscribe(setThemeSnapshot), []);
    useEffect(() => subscribeThemeAutoPresetState(setControllerState), []);

    useEffect(() => {
        const dialog = dialogRef.current;
        if (!dialog) return;
        if (open && !dialog.open) dialog.showModal();
        else if (!open && dialog.open) dialog.close();
    }, [open]);

    const themes = useMemo(
        () => themeSnapshot.themes.filter((theme) => theme && theme.id),
        [themeSnapshot.themes]
    );
    const themeNames = useMemo(
        () => new Map(themes.map((theme) => [theme.id, theme.name])),
        [themes]
    );

    function updateRule(kind, id, patch) {
        setConfig((current) => ({
            ...current,
            [kind]: current[kind].map((rule) => (
                rule.id === id ? { ...rule, ...patch } : rule
            ))
        }));
    }

    function addRule(kind) {
        if (!isLocalTrackPath(activeTrackPath)) {
            setError('La canción actual no tiene una ruta local absoluta válida.');
            return;
        }
        const path = kind === 'folder'
            ? getThemeTrackDirectory(activeTrackPath)
            : activeTrackPath;
        if (!path) {
            setError('No se pudo resolver la ruta local de la canción actual.');
            return;
        }

        const selectedThemeId = themeSnapshot.activeThemeId
            || themeSnapshot.defaultThemeId
            || themes[0]?.id;
        if (!selectedThemeId) {
            setError('No hay temas disponibles para asignar a la regla.');
            return;
        }

        const duplicate = config[kind === 'folder' ? 'folderRules' : 'trackRules'].some((rule) => (
            normalizeThemeAutoPresetPath(rule.path) === normalizeThemeAutoPresetPath(path)
            && rule.themeId === selectedThemeId
        ));
        if (duplicate) {
            setError('Ya existe una regla con esa ruta y ese tema. Puedes editarla en la lista.');
            return;
        }

        setError('');
        setInfo('');
        const key = kind === 'folder' ? 'folderRules' : 'trackRules';
        setConfig((current) => ({
            ...current,
            [key]: [...current[key], createThemeAutoPresetRule(path, selectedThemeId)]
        }));
    }

    function removeRule(kind, id) {
        setConfig((current) => ({
            ...current,
            [kind]: current[kind].filter((rule) => rule.id !== id)
        }));
    }

    function save() {
        setSaving(true);
        setError('');
        setInfo('');
        try {
            const normalized = normalizeThemeAutoPresetSettings(config);
            for (const rule of [...normalized.folderRules, ...normalized.trackRules]) {
                if (!themeNames.has(rule.themeId)) {
                    throw new Error('El tema "' + rule.themeId + '" asignado a una regla ya no existe.');
                }
            }
            writeThemeAutoPresetSettings(normalized);
            setConfig(normalized);
            let applyError = '';
            if (activeTrackPath && !isDemoMode) {
                const result = syncThemeAutoPresetTrack(activeTrackPath, { force: true });
                if (result?.status === 'error' || result?.status === 'unavailable') {
                    applyError = result.error || 'El controlador automático no está disponible.';
                }
            }
            if (applyError) {
                setInfo('Las reglas se guardaron, pero no se pudo aplicar el tema: ' + applyError);
            } else {
                onClose?.();
            }
        } catch (saveError) {
            setError(saveError?.message || String(saveError));
        } finally {
            setSaving(false);
        }
    }

    const currentThemeName = controllerState.activeThemeName
        || themeSnapshot.activeTheme?.name
        || '—';
    const sourceLabel = SOURCE_LABELS[controllerState.activationSource] || 'Sin resolución automática';

    return (
        <dialog
            ref={dialogRef}
            className="theme-auto-preset-dialog"
            aria-labelledby="ThemeAutoPresetTitle"
            onCancel={(event) => {
                event.preventDefault();
                if (!saving) onClose?.();
            }}
            onClose={onClose}
        >
            <div className="theme-auto-preset">
                <header className="theme-auto-preset-heading">
                    <div>
                        <strong id="ThemeAutoPresetTitle">Administrador de Theme Auto-Presets</strong>
                        <span>Asigna temas automáticamente al reproducir una canción o una carpeta</span>
                    </div>
                    <button
                        type="button"
                        className="theme-auto-preset-icon-button"
                        aria-label="Cerrar administrador"
                        onClick={onClose}
                        disabled={saving}
                    >
                        <FaIcon name="times" />
                    </button>
                </header>

                <div className="theme-auto-preset-status" aria-live="polite">
                    <div>
                        <span>Tema aplicado</span>
                        <strong>{currentThemeName}</strong>
                    </div>
                    <div>
                        <span>Origen</span>
                        <strong>{sourceLabel}</strong>
                    </div>
                    {controllerState.matchedPath && (
                        <div className="theme-auto-preset-status-path" title={controllerState.matchedPath}>
                            <span>Coincidencia</span>
                            <strong>{controllerState.matchedPath}</strong>
                        </div>
                    )}
                </div>

                <div className="theme-auto-preset-body">
                    {isDemoMode && (
                        <div className="theme-auto-preset-message is-warning">
                            La aplicación automática requiere reproducir una pista local dentro de foobar2000.
                        </div>
                    )}
                    {error && <div className="theme-auto-preset-message is-error" role="alert">{error}</div>}
                    {info && <div className="theme-auto-preset-message" role="status">{info}</div>}

                    <section className="theme-auto-preset-section">
                    <label className="theme-auto-preset-global-toggle">
                        <input
                            type="checkbox"
                            checked={config.enabled}
                            onChange={(event) => setConfig((current) => ({
                                ...current,
                                enabled: event.currentTarget.checked
                            }))}
                        />
                        <span>
                            <strong>Activar Theme Auto-Presets</strong>
                            <small>Al desactivarlo, se utiliza el tema predeterminado de CrayonShell.</small>
                        </span>
                    </label>
                    <div className="theme-auto-preset-resolution-order">
                        Orden de resolución: canción exacta → carpeta contenedora más profunda → tema predeterminado
                    </div>
                </section>

                    <nav className="theme-auto-preset-tabs" role="tablist" aria-label="Categoría de reglas">
                        <button
                            id="theme-auto-preset-folder-tab"
                            type="button"
                            role="tab"
                            aria-selected={activeTab === 'folder'}
                            aria-controls="theme-auto-preset-folder-panel"
                            className={activeTab === 'folder' ? 'is-active' : ''}
                            onClick={() => setActiveTab('folder')}
                        >
                            <FaIcon name="folder-open" />
                            Carpetas
                            <span>{config.folderRules.length}</span>
                        </button>
                        <button
                            id="theme-auto-preset-track-tab"
                            type="button"
                            role="tab"
                            aria-selected={activeTab === 'track'}
                            aria-controls="theme-auto-preset-track-panel"
                            className={activeTab === 'track' ? 'is-active' : ''}
                            onClick={() => setActiveTab('track')}
                        >
                            <FaIcon name="music" />
                            Canciones
                            <span>{config.trackRules.length}</span>
                        </button>
                    </nav>

                    {activeTab === 'folder' ? (
                        <section
                            className="theme-auto-preset-section theme-auto-preset-tab-panel"
                            id="theme-auto-preset-folder-panel"
                            role="tabpanel"
                            aria-labelledby="theme-auto-preset-folder-tab"
                        >
                            <div className="theme-auto-preset-section-heading">
                                <div>
                                    <strong>Reglas por carpeta</strong>
                                    <span>Se aplica a las canciones dentro de la carpeta y sus subcarpetas.</span>
                                </div>
                                <span className="theme-auto-preset-count">{config.folderRules.length}</span>
                            </div>
                            <div className="theme-auto-preset-rules">
                                {config.folderRules.length === 0 && (
                                    <div className="theme-auto-preset-empty">No hay reglas por carpeta.</div>
                                )}
                                {config.folderRules.map((rule) => (
                                    <RuleRow
                                        key={rule.id}
                                        rule={rule}
                                        themes={themes}
                                        onChange={(patch) => updateRule('folderRules', rule.id, patch)}
                                        onRemove={() => removeRule('folderRules', rule.id)}
                                    />
                                ))}
                            </div>
                            <button
                                type="button"
                                className="theme-auto-preset-add"
                                disabled={saving || themes.length === 0 || !getThemeTrackDirectory(activeTrackPath)}
                                title={getThemeTrackDirectory(activeTrackPath) || 'No hay una canción local en reproducción'}
                                onClick={() => addRule('folder')}
                            >
                                <FaIcon name="folder-open" /> Agregar carpeta de la canción actual
                            </button>
                        </section>
                    ) : (
                        <section
                            className="theme-auto-preset-section theme-auto-preset-tab-panel"
                            id="theme-auto-preset-track-panel"
                            role="tabpanel"
                            aria-labelledby="theme-auto-preset-track-tab"
                        >
                            <div className="theme-auto-preset-section-heading">
                                <div>
                                    <strong>Reglas por canción</strong>
                                    <span>Una coincidencia exacta tiene prioridad sobre cualquier carpeta.</span>
                                </div>
                                <span className="theme-auto-preset-count">{config.trackRules.length}</span>
                            </div>
                            <div className="theme-auto-preset-rules">
                                {config.trackRules.length === 0 && (
                                    <div className="theme-auto-preset-empty">No hay reglas por canción.</div>
                                )}
                                {config.trackRules.map((rule) => (
                                    <RuleRow
                                        key={rule.id}
                                        rule={rule}
                                        themes={themes}
                                        onChange={(patch) => updateRule('trackRules', rule.id, patch)}
                                        onRemove={() => removeRule('trackRules', rule.id)}
                                    />
                                ))}
                            </div>
                            <button
                                type="button"
                                className="theme-auto-preset-add"
                                disabled={saving || themes.length === 0 || !isLocalTrackPath(activeTrackPath)}
                                title={activeTrackPath || 'No hay una canción local en reproducción'}
                                onClick={() => addRule('track')}
                            >
                                <FaIcon name="music" /> Agregar canción actual
                            </button>
                            {activeTrackPath && (
                                <div className="theme-auto-preset-current-path" title={activeTrackPath}>
                                    En reproducción: {activeTrackPath}
                                </div>
                            )}
                        </section>
                    )}

                </div>

                <footer className="theme-auto-preset-footer">
                    <span>{themes.length} temas disponibles · {config.folderRules.length + config.trackRules.length} reglas</span>
                    <div>
                        <button type="button" className="theme-auto-preset-secondary" onClick={onClose} disabled={saving}>
                            Cancelar
                        </button>
                        <button
                            type="button"
                            className="theme-auto-preset-primary"
                            disabled={saving || themes.length === 0}
                            onClick={save}
                        >
                            <FaIcon name="save" /> Guardar cambios
                        </button>
                    </div>
                </footer>
            </div>
        </dialog>
    );
}
