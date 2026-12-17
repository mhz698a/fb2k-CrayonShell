import { useEffect, useMemo, useRef, useState } from 'react';
import { HexColorPicker } from 'react-colorful';
import { normalizeWindowsColorAutoPresetSettings } from '../../features/windowsColorAutoPresets/windowsColorAutoPresetSettings.js';
import '../../styles/windows-color-auto-preset-manager-dialog.css';

const HEX_COLOR_PATTERN = /^#[0-9a-f]{6}$/i;
const INITIAL_RULE_COLOR = '#007acc';

function destinationLabel(mode) {
    return mode === 'windows-light'
        ? 'Modo claro de Windows'
        : 'Color personalizado · Windows Accent';
}

export default function WindowsColorAutoPresetManagerDialog({
    open = false,
    themes = [],
    activeThemeId = 'default',
    defaultThemeId = 'default',
    settings,
    onClose,
    onSave
}) {
    const dialogRef = useRef(null);
    const [draft, setDraft] = useState(() => normalizeWindowsColorAutoPresetSettings(settings));
    const [selectedThemeId, setSelectedThemeId] = useState('');
    const [error, setError] = useState('');

    useEffect(() => {
        const dialog = dialogRef.current;
        if (!dialog) return undefined;

        if (open) {
            setDraft(normalizeWindowsColorAutoPresetSettings(settings));
            setSelectedThemeId('');
            setError('');
            if (!dialog.open) dialog.showModal();
        } else if (dialog.open) {
            dialog.close();
        }
        return undefined;
    }, [open]);

    const themeById = useMemo(
        () => new Map(themes.map((theme) => [theme.id, theme])),
        [themes]
    );
    const activeTheme = themeById.get(activeThemeId);
    const availableThemes = useMemo(() => themes.filter((theme) => (
        theme.id !== 'default'
        && theme.id !== defaultThemeId
        && !draft.presets[theme.id]
    )), [themes, defaultThemeId, draft.presets]);
    const configuredThemes = useMemo(() => Object.entries(draft.presets).map(([themeId, rule]) => ({
        theme: themeById.get(themeId) || {
            id: themeId,
            name: 'Tema no disponible',
            builtIn: false
        },
        rule
    })), [draft.presets, themeById]);

    const hasChanges = JSON.stringify(draft) !== JSON.stringify(
        normalizeWindowsColorAutoPresetSettings(settings)
    );
    const ruleCount = Object.keys(draft.presets).length;
    const canAddTheme = availableThemes.some((theme) => theme.id === selectedThemeId);

    function addRule() {
        if (!canAddTheme) return;
        setDraft((current) => ({
            ...current,
            presets: {
                ...current.presets,
                [selectedThemeId]: {
                    mode: 'custom-color',
                    color: INITIAL_RULE_COLOR
                }
            }
        }));
        setSelectedThemeId('');
        setError('');
    }

    function updateRule(themeId, patch) {
        setDraft((current) => {
            const rule = current.presets[themeId];
            if (!rule) return current;
            return {
                ...current,
                presets: {
                    ...current.presets,
                    [themeId]: { ...rule, ...patch }
                }
            };
        });
        setError('');
    }

    function updateRuleMode(themeId, mode) {
        if (mode !== 'custom-color' && mode !== 'windows-light') return;
        setDraft((current) => {
            const rule = current.presets[themeId];
            if (!rule) return current;
            const color = HEX_COLOR_PATTERN.test(rule.color || '')
                ? rule.color.toLowerCase()
                : INITIAL_RULE_COLOR;
            const nextRule = { mode, color };
            return {
                ...current,
                presets: {
                    ...current.presets,
                    [themeId]: nextRule
                }
            };
        });
        setError('');
    }

    function removeRule(themeId) {
        setDraft((current) => {
            const presets = { ...current.presets };
            delete presets[themeId];
            return { ...current, presets };
        });
        setError('');
    }

    function handleSave() {
        setError('');
        try {
            const normalized = normalizeWindowsColorAutoPresetSettings(draft);
            const result = onSave?.(normalized);
            if (result === false) return;
            onClose?.();
        } catch (failure) {
            setError(failure?.message || 'No se pudieron validar las reglas de Windows.');
        }
    }

    return (
        <dialog
            ref={dialogRef}
            className="activitybar-manager-dialog windows-color-preset-manager-dialog"
            aria-labelledby="WindowsColorPresetManagerTitle"
            onCancel={(event) => {
                event.preventDefault();
                event.stopPropagation();
                onClose?.();
            }}
            onClick={(event) => {
                if (event.target === dialogRef.current) onClose?.();
            }}
        >
            <div className="activitybar-manager windows-color-preset-manager">
                <header className="activitybar-manager-heading">
                    <div>
                        <strong id="WindowsColorPresetManagerTitle">Administrador de Windows Color Auto Presets</strong>
                        <span>Configura cómo debe presentarse Windows cuando se active cada tema.</span>
                        <span className="windows-color-preset-current-theme">
                            Tema actual: {activeTheme?.name || activeThemeId || 'No disponible'}
                        </span>
                    </div>
                    <button
                        className="activitybar-manager-close"
                        type="button"
                        aria-label="Cerrar administrador de presets"
                        onClick={onClose}
                    >
                        ×
                    </button>
                </header>

                <div className="windows-color-preset-manager-toolbar">
                    <div className="windows-color-preset-manager-add">
                        <label>
                            <span>Añadir tema</span>
                            <select
                                value={selectedThemeId}
                                onChange={(event) => setSelectedThemeId(event.currentTarget.value)}
                            >
                                <option value="">Selecciona un tema…</option>
                                {availableThemes.map((theme) => (
                                    <option value={theme.id} key={theme.id}>
                                        {theme.name} · {theme.builtIn ? 'Integrado' : 'Personalizado'}
                                    </option>
                                ))}
                            </select>
                        </label>
                        <button
                            className="windows-color-preset-add-button"
                            type="button"
                            onClick={addRule}
                            disabled={!canAddTheme}
                        >
                            <i className="fa fa-plus" aria-hidden="true"/>
                            Añadir
                        </button>
                    </div>
                    <span>{ruleCount} {ruleCount === 1 ? 'tema configurado' : 'temas configurados'}</span>
                </div>

                <div className="windows-color-preset-manager-content">
                    <p className="windows-color-preset-manager-note">
                        Aquí solo aparecen los temas que agregues. Color personalizado establece primero
                        el modo oscuro nativo de Windows y aplica el Accent elegido en Inicio y la barra de
                        tareas. Modo claro conserva y aplica el Accent seleccionado en Windows, pero mantiene
                        desactivado ColorPrevalence para que no se muestre en Inicio ni en la barra de tareas.
                        Ambas modalidades restauran los valores originales al pasar a Default, a un tema sin regla
                        o al desactivar la función. No se modifica la preferencia independiente de barras de título
                        y bordes de ventana.
                    </p>

                    {configuredThemes.length === 0 ? (
                        <div className="windows-color-preset-empty">
                            Todavía no hay temas configurados. Añade uno desde el selector superior.
                        </div>
                    ) : configuredThemes.map(({ theme, rule }) => {
                        const isDefault = theme.id === 'default' || theme.id === defaultThemeId;
                        const isActive = theme.id === activeThemeId;
                        const ruleMode = rule.mode === 'windows-light' ? 'windows-light' : 'custom-color';
                        const hasValidRuleColor = HEX_COLOR_PATTERN.test(rule.color || '');

                        return (
                            <article
                                className={'windows-color-preset-theme-card'
                                    + (isActive ? ' is-active' : '')
                                    + (isDefault ? ' is-default' : '')}
                                key={theme.id}
                            >
                                <div className="windows-color-preset-theme-heading">
                                    <div>
                                        <strong>{theme.name}</strong>
                                        <span>{theme.builtIn ? 'Integrado' : 'Personalizado'} · {theme.id}</span>
                                    </div>
                                    <div className="windows-color-preset-theme-badges">
                                        {isActive && <span>Activo</span>}
                                        {isDefault && <span>Restaura Windows</span>}
                                    </div>
                                </div>

                                <div className="windows-color-preset-rule">
                                    <div className="windows-color-preset-rule-heading">
                                        <strong>Regla de Windows</strong>
                                        {!isDefault && (
                                            <span className="windows-color-preset-rule-destination">
                                                {destinationLabel(ruleMode)}
                                            </span>
                                        )}
                                    </div>

                                    {isDefault ? (
                                        <div className="windows-color-preset-no-rule">
                                            <span>El tema predeterminado efectivo no aplica colores; libera los cambios administrados.</span>
                                            <button type="button" onClick={() => removeRule(theme.id)}>
                                                <i className="fa fa-trash" aria-hidden="true"/>
                                                Eliminar regla antigua
                                            </button>
                                        </div>
                                    ) : (
                                        <div className="windows-color-preset-rule-editor">
                                            <label className="windows-color-preset-mode-field">
                                                <span>Modo de apariencia de Windows</span>
                                                <select
                                                    value={ruleMode}
                                                    onChange={(event) => updateRuleMode(theme.id, event.currentTarget.value)}
                                                    aria-label={'Modo de apariencia de Windows para ' + theme.name}
                                                >
                                                    <option value="custom-color">Usar Color personalizado</option>
                                                    <option value="windows-light">Usar modo claro de Windows</option>
                                                </select>
                                            </label>

                                            <div className="windows-color-preset-color-editor">
                                                <div className="windows-color-preset-color-picker">
                                                    <span>{ruleMode === 'windows-light' ? 'Color Accent de Windows' : 'Color personalizado'}</span>
                                                    <HexColorPicker
                                                        color={hasValidRuleColor ? rule.color : INITIAL_RULE_COLOR}
                                                        onChange={(color) => updateRule(theme.id, { color })}
                                                        aria-label={'Selector de Accent para ' + theme.name}
                                                    />
                                                    <span className="windows-color-preset-color-inputs">
                                                        <input
                                                            type="text"
                                                            value={rule.color || ''}
                                                            onChange={(event) => updateRule(theme.id, { color: event.currentTarget.value })}
                                                            placeholder="#RRGGBB"
                                                            maxLength={7}
                                                            spellCheck="false"
                                                            aria-label={'Valor hexadecimal de Accent para ' + theme.name}
                                                        />
                                                    </span>
                                                    {ruleMode === 'windows-light' && (
                                                        <small>Se aplicará como Accent interno de Windows, pero permanecerá oculto en Inicio y la barra de tareas.</small>
                                                    )}
                                                </div>
                                                <div
                                                    className="windows-color-preset-large-swatch"
                                                    style={{ backgroundColor: hasValidRuleColor ? rule.color : 'transparent' }}
                                                    aria-label={hasValidRuleColor ? 'Vista previa ' + rule.color : 'Color pendiente'}
                                                />
                                            </div>
                                            {ruleMode === 'windows-light' && (
                                                <div className="windows-color-preset-light-preview">
                                                    <span className="windows-color-preset-light-swatch" aria-hidden="true"/>
                                                    <div>
                                                        <strong>Barra de tareas blanca</strong>
                                                        <span>Windows usará su modo claro nativo, con texto e iconos oscuros. El Accent se conserva en el sistema, sin mostrarse en Inicio ni en la barra.</span>
                                                    </div>
                                                </div>
                                            )}

                                            <div className="windows-color-preset-rule-actions">
                                                <span>
                                                    {ruleMode === 'custom-color'
                                                        ? 'CrayonShell establecerá el modo oscuro nativo y, tras confirmarlo, aplicará este color con Windows Accent.'
                                                        : 'CrayonShell aplicará primero el Accent configurado manteniéndolo oculto en Inicio/barra y después activará el modo claro nativo de Windows.'}
                                                </span>
                                                <button
                                                    className="is-danger"
                                                    type="button"
                                                    onClick={() => removeRule(theme.id)}
                                                >
                                                    <i className="fa fa-trash" aria-hidden="true"/>
                                                    Eliminar tema
                                                </button>
                                            </div>
                                        </div>
                                    )}
                                </div>
                            </article>
                        );
                    })}
                </div>

                {error && <p className="windows-color-preset-manager-error" role="alert">{error}</p>}

                <footer className="windows-color-preset-manager-footer">
                    <button type="button" onClick={onClose}>Cancelar</button>
                    <button type="button" className="is-primary" onClick={handleSave} disabled={!hasChanges}>
                        Guardar cambios
                    </button>
                </footer>
            </div>
        </dialog>
    );
}
