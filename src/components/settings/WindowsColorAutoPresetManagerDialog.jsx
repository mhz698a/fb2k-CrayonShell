import { useEffect, useMemo, useRef, useState } from 'react';
import { THEME_COLOR_TOKEN_KEYS } from '../../features/theme/index.js';
import { normalizeWindowsColorAutoPresetSettings } from '../../features/windowsColorAutoPresets/windowsColorAutoPresetSettings.js';
import '../../styles/windows-color-auto-preset-manager-dialog.css';

const HEX_COLOR_PATTERN = /^#[0-9a-f]{6}$/i;

function tokenLabel(key) {
    return key.replace(/([A-Z])/g, ' $1').replace(/^./, (value) => value.toUpperCase());
}

function getThemeTokens(theme) {
    return THEME_COLOR_TOKEN_KEYS
        .filter((key) => theme?.tokens?.[key] !== undefined && theme?.tokens?.[key] !== null)
        .map((key) => ({ key, value: String(theme.tokens[key]) }));
}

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
    const [search, setSearch] = useState('');
    const [error, setError] = useState('');

    useEffect(() => {
        const dialog = dialogRef.current;
        if (!dialog) return undefined;

        if (open) {
            setDraft(normalizeWindowsColorAutoPresetSettings(settings));
            setSearch('');
            setError('');
            if (!dialog.open) dialog.showModal();
        } else if (dialog.open) {
            dialog.close();
        }
        return undefined;
    }, [open]);

    const visibleThemes = useMemo(() => {
        const query = search.trim().toLocaleLowerCase();
        if (!query) return themes;
        return themes.filter((theme) => (
            String(theme.name || '').toLocaleLowerCase().includes(query)
            || String(theme.id || '').toLocaleLowerCase().includes(query)
        ));
    }, [themes, search]);

    const hasChanges = JSON.stringify(draft) !== JSON.stringify(
        normalizeWindowsColorAutoPresetSettings(settings)
    );
    const ruleCount = Object.keys(draft.presets).length;

    function addRule(themeId) {
        setDraft((current) => ({
            ...current,
            presets: {
                ...current.presets,
                [themeId]: { target: 'taskbar', color: '', alpha: 255 }
            }
        }));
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
                        <span>Define una regla manual por tema. Cada regla elige un destino y un color independiente de los tokens.</span>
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
                    <label>
                        <span>Buscar tema</span>
                        <input
                            type="search"
                            value={search}
                            onChange={(event) => setSearch(event.currentTarget.value)}
                            placeholder="Nombre o ID del tema"
                        />
                    </label>
                    <span>{ruleCount} {ruleCount === 1 ? 'regla guardada' : 'reglas guardadas'}</span>
                </div>

                <div className="windows-color-preset-manager-content">
                    <p className="windows-color-preset-manager-note">
                        Los tokens se muestran como referencia visual. No se copian ni se usan automáticamente:
                        el color que guardes aquí será el que reciba Windows. Cada tema puede tener una sola regla
                        activa, dirigida al color de énfasis o a la barra de tareas.
                    </p>

                    {visibleThemes.length === 0 ? (
                        <div className="windows-color-preset-empty">No hay temas que coincidan con la búsqueda.</div>
                    ) : visibleThemes.map((theme) => {
                        const isDefault = theme.id === 'default' || theme.id === defaultThemeId;
                        const isActive = theme.id === activeThemeId;
                        const rule = draft.presets[theme.id] || null;
                        const tokens = getThemeTokens(theme);
                        const hasValidRuleColor = Boolean(rule && HEX_COLOR_PATTERN.test(rule.color));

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

                                <details className="windows-color-preset-token-details" open>
                                    <summary>Tokens de color del tema ({tokens.length})</summary>
                                    <div className="windows-color-preset-token-grid">
                                        {tokens.map((token) => (
                                            <div className="windows-color-preset-token" key={token.key} title={token.key}>
                                                <span
                                                    className="windows-color-preset-token-swatch"
                                                    style={{ backgroundColor: token.value }}
                                                />
                                                <span>
                                                    <strong>{tokenLabel(token.key)}</strong>
                                                    <code>{token.value}</code>
                                                </span>
                                            </div>
                                        ))}
                                    </div>
                                </details>

                                <div className="windows-color-preset-rule">
                                    <div className="windows-color-preset-rule-heading">
                                        <strong>Regla de Windows</strong>
                                        {rule && (
                                            <span className="windows-color-preset-rule-destination">
                                                {destinationLabel(rule.target)}
                                            </span>
                                        )}
                                    </div>

                                    {isDefault ? (
                                        <>
                                            <p>El tema predeterminado efectivo siempre restaura el estado anterior. No admite una regla de aplicación.</p>
                                            {rule && (
                                                <div className="windows-color-preset-no-rule">
                                                    <span>Se encontró una regla antigua para este tema predeterminado.</span>
                                                    <button type="button" onClick={() => removeRule(theme.id)}>
                                                        <i className="fa fa-trash" aria-hidden="true"/>
                                                        Eliminar regla antigua
                                                    </button>
                                                </div>
                                            )}
                                        </>
                                    ) : !rule ? (
                                        <div className="windows-color-preset-no-rule">
                                            <span>Sin regla. Este tema no cambiará la apariencia de Windows.</span>
                                            <button type="button" onClick={() => addRule(theme.id)}>
                                                <i className="fa fa-plus" aria-hidden="true"/>
                                                Añadir regla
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
                                                            value={hasValidRuleColor ? rule.color : '#007acc'}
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
                                                <span>El cambio se aplicará al guardar y activar la sincronización.</span>
                                                <button
                                                    className="is-danger"
                                                    type="button"
                                                    onClick={() => removeRule(theme.id)}
                                                >
                                                    <i className="fa fa-trash" aria-hidden="true"/>
                                                    Eliminar regla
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
