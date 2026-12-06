import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { RgbaColorPicker } from 'react-colorful';
import { THEME_COLOR_TOKEN_KEYS, THEME_TOKEN_DEFINITIONS } from '../../features/theme/index.js';
import { filterThemeTokenDefinitions } from '../../features/theme/themeTokenSearch.js';
import { createThemeTokenEditorDraft } from '../../features/theme/themeEditorDraft.js';

const CATEGORY_LABELS = Object.freeze({
    colors: 'Colores',
    typography: 'Tipografía',
    spacing: 'Espaciado',
    controls: 'Controles',
    shape: 'Forma',
    effects: 'Efectos',
    motion: 'Movimiento'
});

function parseHexColor(value) {
    const match = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(value || '');
    if (!match) return null;
    const raw = match[1];
    const expanded = raw.length <= 4
        ? raw.split('').map((character) => character + character).join('')
        : raw;
    return {
        red: Number.parseInt(expanded.slice(0, 2), 16),
        green: Number.parseInt(expanded.slice(2, 4), 16),
        blue: Number.parseInt(expanded.slice(4, 6), 16),
        alpha: expanded.length === 8 ? Number.parseInt(expanded.slice(6, 8), 16) / 255 : 1
    };
}

function parseCssColor(value) {
    const text = String(value || '').trim();
    const hex = parseHexColor(text);
    if (hex) return hex;

    const rgb = /^rgba?\(\s*([\d.]+)%?\s*,\s*([\d.]+)%?\s*,\s*([\d.]+)%?\s*(?:,\s*([\d.]+)\s*)?\)$/i.exec(text);
    if (rgb) {
        const isPercent = text.includes('%');
        return {
            red: Math.max(0, Math.min(255, Number(rgb[1]) * (isPercent ? 2.55 : 1))),
            green: Math.max(0, Math.min(255, Number(rgb[2]) * (isPercent ? 2.55 : 1))),
            blue: Math.max(0, Math.min(255, Number(rgb[3]) * (isPercent ? 2.55 : 1))),
            alpha: rgb[4] === undefined ? 1 : Math.max(0, Math.min(1, Number(rgb[4])))
        };
    }

    const hsl = /^hsla?\(\s*(-?[\d.]+)(?:deg)?\s*,\s*([\d.]+)%\s*,\s*([\d.]+)%\s*(?:,\s*([\d.]+)\s*)?\)$/i.exec(text);
    if (hsl) {
        const hue = ((Number(hsl[1]) % 360) + 360) % 360 / 360;
        const saturation = Math.max(0, Math.min(1, Number(hsl[2]) / 100));
        const lightness = Math.max(0, Math.min(1, Number(hsl[3]) / 100));
        const channel = (offset) => {
            const k = (offset + hue * 12) % 12;
            const a = saturation * Math.min(lightness, 1 - lightness);
            return lightness - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
        };
        return {
            red: channel(0) * 255,
            green: channel(8) * 255,
            blue: channel(4) * 255,
            alpha: hsl[4] === undefined ? 1 : Math.max(0, Math.min(1, Number(hsl[4])))
        };
    }
    return null;
}

function toRgbaColor(value) {
    const color = parseCssColor(value) || {
        red: 128,
        green: 128,
        blue: 128,
        alpha: 1
    };
    return {
        r: Math.round(color.red),
        g: Math.round(color.green),
        b: Math.round(color.blue),
        a: Math.max(0, Math.min(1, color.alpha))
    };
}

function toRgbaText(value) {
    const color = parseCssColor(value);
    if (!color) return String(value ?? '');
    return 'rgba(' + [
        Math.round(color.red),
        Math.round(color.green),
        Math.round(color.blue),
        Number(color.alpha.toFixed(3))
    ].join(', ') + ')';
}

function updatePickedColor(color) {
    return 'rgba(' + [
        Math.round(color.r),
        Math.round(color.g),
        Math.round(color.b),
        Number(Math.max(0, Math.min(1, color.a)).toFixed(3))
    ].join(', ') + ')';
}

export default function ThemeTokenEditorDialog({
    open = false,
    theme,
    busy = false,
    error = '',
    onCancel,
    onSave,
    onSaveMetadata,
    onPreview,
    onColorPickerOpenChange
}) {
    const [draft, setDraft] = useState(null);
    const [activeCategory, setActiveCategory] = useState('colors');
    const [searchQuery, setSearchQuery] = useState('');
    const [activeColorToken, setActiveColorToken] = useState(null);
    const [metadataMessage, setMetadataMessage] = useState('');
    const dialogRef = useRef(null);
    const colorDialogRef = useRef(null);
    const activeColorTokenRef = useRef(null);
    const colorPickerTriggerRef = useRef(null);
    const restoreColorPickerFocusRef = useRef(false);
    const previousFocusRef = useRef(null);
    const onPreviewRef = useRef(onPreview);
    const onCancelRef = useRef(onCancel);
    const busyRef = useRef(busy);
    onPreviewRef.current = onPreview;
    onCancelRef.current = onCancel;
    busyRef.current = busy;
    activeColorTokenRef.current = activeColorToken;

    const categories = useMemo(() => {
        const values = [...new Set(THEME_TOKEN_DEFINITIONS.map((item) => item.category))];
        return values.map((id) => ({
            id,
            label: CATEGORY_LABELS[id] || id
        }));
    }, []);

    const isSearching = searchQuery.trim().length > 0;
    const visibleTokens = useMemo(
        () => isSearching
            ? filterThemeTokenDefinitions(THEME_TOKEN_DEFINITIONS, searchQuery, CATEGORY_LABELS)
            : THEME_TOKEN_DEFINITIONS.filter((item) => item.category === activeCategory),
        [activeCategory, isSearching, searchQuery]
    );

    useEffect(() => {
        if (!open || !theme) {
            setDraft(null);
            setSearchQuery('');
            setActiveColorToken(null);
            onColorPickerOpenChange?.(false);
            return;
        }
        const initialDraft = createThemeTokenEditorDraft(theme);
        const colorKeys = new Set(THEME_COLOR_TOKEN_KEYS);
        const tokens = Object.fromEntries(Object.entries(initialDraft.tokens).map(([key, value]) => (
            [key, colorKeys.has(key) ? toRgbaText(value) : value]
        )));
        setDraft({ ...initialDraft, tokens });
        setActiveCategory('colors');
        setSearchQuery('');
        setActiveColorToken(null);
    }, [open, theme?.id]);

    useEffect(() => {
        if (!activeColorToken || !draft) {
            onColorPickerOpenChange?.(false);
            if (!activeColorToken && restoreColorPickerFocusRef.current) {
                restoreColorPickerFocusRef.current = false;
                const trigger = colorPickerTriggerRef.current;
                if (trigger?.isConnected) trigger.focus({ preventScroll: true });
            }
            return undefined;
        }
        const dialog = colorDialogRef.current;
        if (dialog && !dialog.open) dialog.showModal();
        onColorPickerOpenChange?.(true);
        return () => {
            if (dialog?.open) dialog.close();
            onColorPickerOpenChange?.(false);
        };
    }, [activeColorToken, onColorPickerOpenChange]);

    useEffect(() => {
        if (!open || !draft) return;
        try {
            onPreviewRef.current?.(draft);
        } catch {
            // An invalid intermediate input remains editable; validation happens on save.
        }
    }, [open, draft]);

    useEffect(() => {
        if (!open) return undefined;
        previousFocusRef.current = document.activeElement;
        dialogRef.current?.focus();

        function handleKeyDown(event) {
            if (event.key === 'Escape' && !busyRef.current) {
                event.preventDefault();
                if (activeColorTokenRef.current) closeColorPicker();
                else onCancelRef.current?.();
                return;
            }
            if (activeColorTokenRef.current) return;
            if (event.key !== 'Tab' || !dialogRef.current) return;

            const controls = Array.from(dialogRef.current.querySelectorAll(
                'button:not(:disabled), input:not(:disabled), [tabindex="0"]'
            ));
            if (controls.length === 0) {
                event.preventDefault();
                dialogRef.current.focus();
                return;
            }
            const first = controls[0];
            const last = controls[controls.length - 1];
            if (event.shiftKey && document.activeElement === first) {
                event.preventDefault();
                last.focus();
            } else if (!event.shiftKey && document.activeElement === last) {
                event.preventDefault();
                first.focus();
            }
        }

        document.addEventListener('keydown', handleKeyDown);
        return () => {
            document.removeEventListener('keydown', handleKeyDown);
            const previous = previousFocusRef.current;
            if (previous?.isConnected) previous.focus();
        };
    }, [open]);

    if (!open || !draft) return null;

    function updateToken(key, value) {
        setDraft((current) => ({
            ...current,
            tokens: { ...current.tokens, [key]: value }
        }));
    }

    async function saveMetadata() {
        if (busy || typeof onSaveMetadata !== 'function') return;
        setMetadataMessage('');
        try {
            await onSaveMetadata(draft);
            setMetadataMessage('Información guardada.');
        } catch {
            setMetadataMessage('');
        }
    }

    function openColorPicker(tokenKey, trigger) {
        colorPickerTriggerRef.current = trigger || null;
        restoreColorPickerFocusRef.current = false;
        setActiveColorToken(tokenKey);
    }

    function closeColorPicker() {
        restoreColorPickerFocusRef.current = true;
        setActiveColorToken(null);
    }

    return (
        <>
        <div
            className={`theme-token-editor-backdrop${activeColorToken ? ' is-suspended' : ''}`}
            aria-hidden={Boolean(activeColorToken)}
            role="presentation"
            onMouseDown={(event) => {
                if (event.target === event.currentTarget && !busy) onCancel?.();
            }}
        >
            <section
                ref={dialogRef}
                className="theme-token-editor-modal"
                role="dialog"
                aria-modal="true"
                aria-labelledby="ThemeTokenEditorTitle"
                tabIndex={-1}
            >
                <header className="theme-token-editor-heading">
                    <div>
                        <strong id="ThemeTokenEditorTitle">Editar tema: {draft.name}</strong>
                        <span>Los cambios se previsualizan en la interfaz mientras editas.</span>
                    </div>
                    <button type="button" aria-label="Cerrar editor" onClick={onCancel} disabled={busy}>×</button>
                </header>

                <div className="theme-token-editor-meta">
                    <label>
                        <span>Nombre</span>
                        <input
                            value={draft.name}
                            maxLength={64}
                            onChange={(event) => {
                                setDraft((current) => ({
                                    ...current,
                                    name: event.target.value
                                }));
                                setMetadataMessage('');
                            }}
                        />
                    </label>
                    <label>
                        <span>Descripción</span>
                        <input
                            value={draft.description}
                            maxLength={180}
                            onChange={(event) => {
                                setDraft((current) => ({
                                    ...current,
                                    description: event.target.value
                                }));
                                setMetadataMessage('');
                            }}
                        />
                    </label>
                    <div className="theme-token-editor-meta-actions">
                        <button type="button" onClick={() => void saveMetadata()}
                            disabled={busy || !draft.name.trim() || typeof onSaveMetadata !== 'function'}>
                            Guardar
                        </button>
                    </div>
                </div>

                <div className="theme-token-editor-search">
                    <label htmlFor="ThemeTokenSearch">
                        <span>Buscar token</span>
                        <input
                            id="ThemeTokenSearch"
                            type="search"
                            value={searchQuery}
                            placeholder="Nombre, tipo o categoría"
                            spellCheck={false}
                            aria-controls="ThemeTokenEditorList"
                            onChange={(event) => setSearchQuery(event.target.value)}
                        />
                    </label>
                    <span className="theme-token-editor-search-status" role="status" aria-live="polite">
                        {isSearching
                            ? visibleTokens.length + (visibleTokens.length === 1 ? ' coincidencia' : ' coincidencias')
                            : THEME_TOKEN_DEFINITIONS.length + ' tokens disponibles'}
                    </span>
                </div>

                <div className={`theme-token-editor-content${isSearching ? ' is-searching' : ''}`}>
                    <nav className="theme-token-editor-categories" aria-label="Categorías de tokens">
                        {categories.map((category) => (
                            <button
                                key={category.id}
                                type="button"
                                className={activeCategory === category.id ? 'is-active' : ''}
                                aria-pressed={activeCategory === category.id}
                                onClick={() => {
                                    setActiveCategory(category.id);
                                    if (category.id !== 'colors') setActiveColorToken(null);
                                }}
                            >
                                {category.label}
                            </button>
                        ))}
                    </nav>

                    <div className="theme-token-editor-list" id="ThemeTokenEditorList" aria-label="Tokens del tema">
                        {visibleTokens.length === 0 ? (
                            <p className="theme-token-editor-empty">
                                No se encontraron tokens que coincidan con «{searchQuery}».
                            </p>
                        ) : visibleTokens.map((definition) => {
                            const value = draft.tokens[definition.key];
                            const isColor = definition.type === 'color';
                            return (
                                <label className="theme-token-editor-item" key={definition.key}>
                                    <span className="theme-token-editor-label">
                                        <strong>{definition.key}</strong>
                                        <small>{isSearching
                                            ? (CATEGORY_LABELS[definition.category] || definition.category) + ' · ' + definition.type
                                            : definition.type}</small>
                                    </span>
                                    {isColor ? (
                                        <span className="theme-token-editor-color-control">
                                                <span
                                                    className="theme-token-color-preview"
                                                    style={{ backgroundColor: value }}
                                                    title="Vista previa del color"
                                                    aria-label={'Vista previa ' + definition.key}
                                                />
                                                <input
                                                    className="theme-token-value theme-token-rgba-value"
                                                    type="text"
                                                    value={toRgbaText(value)}
                                                    spellCheck={false}
                                                    aria-label={'Código RGBA para ' + definition.key}
                                                    placeholder="rgba(0, 0, 0, 1)"
                                                    onChange={(event) => {
                                                        const inputValue = event.target.value;
                                                        updateToken(definition.key, parseCssColor(inputValue)
                                                            ? toRgbaText(inputValue)
                                                            : inputValue);
                                                    }}
                                                />
                                                <button
                                                    type="button"
                                                    className="theme-token-picker-trigger"
                                                    aria-expanded={activeColorToken === definition.key}
                                                    onClick={(event) => {
                                                        if (activeColorToken === definition.key) closeColorPicker();
                                                        else openColorPicker(definition.key, event.currentTarget);
                                                    }}
                                                >
                                                    {activeColorToken === definition.key ? 'Cerrar' : 'Editar color'}
                                                </button>
                                            </span>
                                    ) : (
                                        <input
                                            className="theme-token-value"
                                            type="text"
                                            inputMode={definition.type === 'font-weight' || definition.type === 'line-height'
                                                ? 'decimal'
                                                : 'text'}
                                            value={String(value ?? '')}
                                            spellCheck={false}
                                            aria-label={'Valor para ' + definition.key}
                                            onChange={(event) => updateToken(
                                                definition.key,
                                                definition.type === 'font-weight' || definition.type === 'line-height'
                                                    ? Number(event.target.value)
                                                    : event.target.value
                                            )}
                                        />
                                    )}
                                </label>
                            );
                        })}
                    </div>
                </div>

                <div className="theme-token-editor-feedback-slot" aria-live="polite">
                    {error && <p className="theme-token-editor-error" role="alert">{error}</p>}
                </div>

                <footer className="theme-token-editor-footer">
                    <span className="theme-token-editor-metadata-status" role="status" aria-live="polite">
                        {metadataMessage}
                    </span>
                    <div className="theme-token-editor-footer-actions">
                        <button type="button" onClick={onCancel} disabled={busy}>Cancelar</button>
                        <button
                            type="button"
                            className="is-primary"
                            disabled={busy || !draft.name.trim()}
                            onClick={() => onSave?.(draft)}
                        >
                            {busy ? 'Guardando…' : 'Guardar tema'}
                        </button>
                    </div>
                </footer>
            </section>
        </div>
        {activeColorToken && typeof document !== 'undefined' && createPortal(
            <dialog
                ref={colorDialogRef}
                className="theme-color-editor-dialog"
                aria-labelledby="ThemeColorEditorTitle"
                onCancel={(event) => {
                    event.preventDefault();
                    closeColorPicker();
                }}
            >
                <div className="theme-color-editor-dialog-content">
                    <header className="theme-color-editor-dialog-heading">
                        <div>
                            <strong id="ThemeColorEditorTitle">Editar color: {activeColorToken}</strong>
                            <span>El resto de la interfaz permanece visible mientras previsualizas este color.</span>
                        </div>
                        <button type="button" onClick={closeColorPicker} autoFocus>
                            Cerrar
                        </button>
                    </header>
                    <div className="theme-color-editor-dialog-body">
                        <div className="theme-color-editor-value">
                            <span
                                className="theme-token-color-preview"
                                style={{ backgroundColor: draft.tokens[activeColorToken] }}
                                aria-label="Vista previa del color"
                            />
                            <input
                                className="theme-token-value theme-token-rgba-value"
                                type="text"
                                value={toRgbaText(draft.tokens[activeColorToken])}
                                spellCheck={false}
                                aria-label="Código RGBA"
                                onChange={(event) => {
                                    const inputValue = event.target.value;
                                    updateToken(activeColorToken, parseCssColor(inputValue)
                                        ? toRgbaText(inputValue)
                                        : inputValue);
                                }}
                            />
                        </div>
                        <RgbaColorPicker
                            color={toRgbaColor(draft.tokens[activeColorToken])}
                            onChange={(color) => updateToken(
                                activeColorToken,
                                updatePickedColor(color)
                            )}
                        />
                    </div>
                </div>
            </dialog>,
            document.body
        )}
        </>
    );
}
