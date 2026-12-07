import { useEffect, useMemo, useRef, useState } from 'react';
import { normalizeWindowsColorAutoPresetSettings } from '../../features/windowsColorAutoPresets/windowsColorAutoPresetSettings.js';
import '../../styles/windows-color-auto-preset-manager-dialog.css';

const HEX_COLOR_PATTERN = /^#[0-9a-f]{6}$/i;
const INITIAL_RULE_COLOR = '#007acc';

function destinationLabel(target) {
    return target === 'accent' ? 'Color de énfasis de Windows' : 'Barra de tareas';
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
                    target: 'taskbar',
                    color: INITIAL_RULE_COLOR,
                    alpha: 255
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
                        <span>Añade únicamente los temas que necesiten una regla de color para Windows.</span>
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
                        Aquí solo aparecen los temas que agregues. Los tokens del tema no se leen ni intervienen
                        en el color de Windows: cada regla conserva el color manual, el destino y la opacidad elegidos.
                        El tema Default siempre restaura el estado anterior.
                    </p>

                    {configuredThemes.length === 0 ? (
                        <div className="windows-color-preset-empty">
                            Todavía no hay temas configurados. Añade uno desde el selector superior.
                        </div>
                    ) : configuredThemes.map(({ theme, rule }) => {
                        const isDefault = theme.id === 'default' || theme.id === defaultThemeId;
                        const isActive = theme.id === activeThemeId;
                        const hasValidRuleColor = HEX_COLOR_PATTERN.test(rule.color);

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
                                                {destinationLabel(rule.target)}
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
                                            <label>
                                                <span>Aplicar el color a</span>
                                                <select
                                                    value={rule.target}
                                                    onChange={(event) => updateRule(theme.id, { target: event.currentTarget.value })}
                                                >
                                                    <option value="taskbar">Barra de tareas</option>
                                                    <option value="accent">Color de énfasis de Windows</option>
                                                </select>
                                            </label>

                                            <div className="windows-color-preset-color-editor">
                                                <label>
                                                    <span>Color elegido</span>
                                                    <span className="windows-color-preset-color-inputs">
                                                        <input
                                                            type="color"
                                                            value={hasValidRuleColor ? rule.color : INITIAL_RULE_COLOR}
                                                            onChange={(event) => updateRule(theme.id, { color: event.currentTarget.value })}
                                                            aria-label={'Selector de color para ' + theme.name}
                                                        />
                                                        <input
                                                            type="text"
                                                            value={rule.color}
                                                            onChange={(event) => updateRule(theme.id, { color: event.currentTarget.value })}
                                                            placeholder="#RRGGBB"
                                                            maxLength={7}
                                                            spellCheck="false"
                                                            aria-label={'Valor hexadecimal para ' + theme.name}
                                                        />
                                                    </span>
                                                </label>
                                                <div
                                                    className="windows-color-preset-large-swatch"
                                                    style={{ backgroundColor: hasValidRuleColor ? rule.color : 'transparent' }}
                                                    aria-label={hasValidRuleColor ? 'Vista previa ' + rule.color : 'Color pendiente'}
                                                />
                                            </div>

                                            {rule.target === 'taskbar' && (
                                                <label className="windows-color-preset-alpha">
                                                    <span>
                                                        <strong>Opacidad de la barra</strong>
                                                        <small>{Math.round(Number(rule.alpha) / 255 * 100)}% · alfa {rule.alpha}/255</small>
                                                    </span>
                                                    <input
                                                        type="range"
                                                        min="0"
                                                        max="255"
                                                        step="1"
                                                        value={rule.alpha}
                                                        onChange={(event) => updateRule(theme.id, { alpha: Number(event.currentTarget.value) })}
                                                    />
                                                </label>
                                            )}

                                            <div className="windows-color-preset-rule-actions">
                                                <span>Se aplicará al activar este tema efectivo, con la sincronización habilitada.</span>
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
