import { useEffect, useMemo, useRef, useState } from 'react';
import { HexColorPicker } from 'react-colorful';
import { normalizeWindowsColorAutoPresetSettings } from '../../features/windowsColorAutoPresets/windowsColorAutoPresetSettings.js';
import '../../styles/windows-color-auto-preset-manager-dialog.css';

const HEX_COLOR_PATTERN = /^#[0-9a-f]{6}$/i;
const INITIAL_RULE_COLOR = '#007acc';

function modeLabel(mode) {
    return mode === 'light-taskbar'
        ? 'Usar modo claro de Windows'
        : 'Usar Color personalizado';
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
                    mode: 'dark-accent',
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
                        <span>Añade únicamente los temas que necesiten una regla de color para Windows.</span>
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
                        Aquí solo aparecen los temas que agregues. Cada regla conserva un Accent elegido manualmente
                        y selecciona cómo debe verse Windows: modo oscuro con Accent visible en la barra de tareas,
                        o modo claro con barra blanca y texto negro mientras el Accent se conserva para otras
                        superficies compatibles. No se modifica la preferencia independiente de barras de título y
                        bordes de ventana. Los tokens del tema no intervienen en el color y Default restaura el
                        estado anterior de Windows.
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
                                                {modeLabel(rule.mode)}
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
                                            <div
                                                className="windows-color-preset-mode-selector"
                                                role="radiogroup"
                                                aria-label={'Modo de apariencia de Windows para ' + theme.name}
                                            >
                                                <label className={rule.mode === 'dark-accent' ? 'is-selected' : ''}>
                                                    <input
                                                        type="radio"
                                                        name={'windows-color-mode-' + theme.id}
                                                        value="dark-accent"
                                                        checked={rule.mode === 'dark-accent'}
                                                        onChange={() => updateRule(theme.id, { mode: 'dark-accent' })}
                                                    />
                                                    <span>
                                                        <strong>Usar Color personalizado</strong>
                                                        <small>Windows en modo oscuro; el Accent elegido se muestra en la barra de tareas.</small>
                                                    </span>
                                                </label>
                                                <label className={rule.mode === 'light-taskbar' ? 'is-selected' : ''}>
                                                    <input
                                                        type="radio"
                                                        name={'windows-color-mode-' + theme.id}
                                                        value="light-taskbar"
                                                        checked={rule.mode === 'light-taskbar'}
                                                        onChange={() => updateRule(theme.id, { mode: 'light-taskbar' })}
                                                    />
                                                    <span>
                                                        <strong>Usar modo claro de Windows</strong>
                                                        <small>Barra de tareas blanca con texto negro; el Accent se conserva en otras superficies compatibles.</small>
                                                    </span>
                                                </label>
                                            </div>
                                            <div className="windows-color-preset-color-editor">
                                                <div className="windows-color-preset-color-picker">
                                                    <span>Color elegido</span>
                                                    <HexColorPicker
                                                        color={hasValidRuleColor ? rule.color : INITIAL_RULE_COLOR}
                                                        onChange={(color) => updateRule(theme.id, { color })}
                                                        aria-label={'Selector de color para ' + theme.name}
                                                    />
                                                    <span className="windows-color-preset-color-inputs">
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
                                                </div>
                                                <div
                                                    className="windows-color-preset-large-swatch"
                                                    style={{ backgroundColor: hasValidRuleColor ? rule.color : 'transparent' }}
                                                    aria-label={hasValidRuleColor ? 'Vista previa ' + rule.color : 'Color pendiente'}
                                                />
                                            </div>

                                            <div className="windows-color-preset-rule-actions">
                                                <span>
                                                    {rule.mode === 'light-taskbar'
                                                        ? 'Al activar este tema, Windows usará modo claro y mantendrá el Accent fuera del tinte de la barra de tareas.'
                                                        : 'Al activar este tema, Windows usará modo oscuro y aplicará el Accent elegido a la barra de tareas.'}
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
