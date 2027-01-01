import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { getFooSdk } from '../services/fooSdk.js';
import { themeService } from '../features/theme/index.js';
import { getPlaybackTrackContext } from '../features/playbackAutomation/playbackTrackContext.js';
import { syncThemeAutoPresetTrack } from '../features/themeAutoPreset/themeAutoPresetController.js';
import { createThemeAutoPresetRule, normalizeThemeAutoPresetPath, readThemeAutoPresetSettings, writeThemeAutoPresetSettings } from '../features/themeAutoPreset/themeAutoPresetSettings.js';
import { backgroundAutoPresetService, backgroundImageService, createBackgroundSongRule, createBackgroundSubfolderRule, normalizeBackgroundRulePath } from '../features/backgrounds/index.js';
import { createDspAutoPresetRule, normalizeDspRulePath, readDspAutoPresetSettings, writeDspAutoPresetSettings } from '../features/dspAutoPreset/dspAutoPresetSettings.js';
import { resolveDspPresetForTrack } from '../features/dspAutoPreset/dspPresetResolver.js';
import { syncDspAutoPresetTrack } from '../features/dspAutoPreset/dspAutoActivationController.js';
import { readClipboardImageAsBase64 } from '../features/backgrounds/clipboardImage.js';
import '../styles/auto-preset-assignment-dialog.css';
const LABELS = { theme: 'Tema', background: 'Fondo', dsp: 'DSP' };

const imageThumbnailCache = new Map();
const IMAGE_THUMBNAIL_CACHE_LIMIT = 96;

async function loadBackgroundThumbnail(reference) {
    const cached = imageThumbnailCache.get(reference);
    if (cached) return cached;

    const pending = (async () => {
        const source = await backgroundImageService.loadImageDataUrl(reference);
        return new Promise((resolve) => {
            try {
                const image = new Image();
                image.onload = () => {
                    try {
                        const maxEdge = 144;
                        const scale = Math.min(1, maxEdge / Math.max(image.naturalWidth, image.naturalHeight));
                        const canvas = document.createElement('canvas');
                        canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
                        canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
                        const context = canvas.getContext('2d');
                        if (!context) {
                            resolve(source);
                            return;
                        }
                        context.drawImage(image, 0, 0, canvas.width, canvas.height);
                        resolve(canvas.toDataURL('image/webp', 0.8));
                    } catch {
                        resolve(source);
                    }
                };
                image.onerror = () => resolve(source);
                image.src = source;
            } catch {
                resolve(source);
            }
        });
    })();

    imageThumbnailCache.set(reference, pending);
    while (imageThumbnailCache.size > IMAGE_THUMBNAIL_CACHE_LIMIT) {
        imageThumbnailCache.delete(imageThumbnailCache.keys().next().value);
    }

    try {
        return await pending;
    } catch (error) {
        imageThumbnailCache.delete(reference);
        throw error;
    }
}

function BackgroundOptionThumbnail({ reference, selected = false }) {
    const [source, setSource] = useState('');
    const [failed, setFailed] = useState(false);

    useEffect(() => {
        let active = true;
        setSource('');
        setFailed(false);
        if (!reference) return undefined;

        void loadBackgroundThumbnail(reference)
            .then((thumbnail) => {
                if (active) setSource(thumbnail);
            })
            .catch(() => {
                if (active) setFailed(true);
            });

        return () => {
            active = false;
        };
    }, [reference]);

    return (
        <span
            className={'auto-preset-background-thumbnail'
                + (selected ? ' is-selected' : '')
                + (failed ? ' is-unavailable' : '')}
            aria-hidden="true"
        >
            {source
                ? <img src={source} alt="" loading="lazy" />
                : <i className="fa fa-picture-o" aria-hidden="true" />}
        </span>
    );
}

export function CompactSelect({ options = [], value = '', disabled = false, placeholder = 'Selecciona…', onChange, maxListHeight, className = '', portal = false }) {
    const rootRef = useRef(null);
    const triggerRef = useRef(null);
    const listRef = useRef(null);
    const [open, setOpen] = useState(false);
    const [activeIndex, setActiveIndex] = useState(-1);
    const [listPlacement, setListPlacement] = useState({ side: 'below', maxHeight: 170, left: 0, top: 0, width: 0 });
    const [listPortalTarget, setListPortalTarget] = useState(null);
    const selectedIndex = options.findIndex(option => option.value === value);
    const imageOptions = options.some(option => Boolean(option.imageReference));
    const maximumListHeight = Number.isFinite(maxListHeight)
        ? Math.max(68, maxListHeight)
        : imageOptions ? 68 : 170;
    const selectedOption = selectedIndex >= 0 ? options[selectedIndex] : null;

    useLayoutEffect(() => {
        if (!open) return;
        const trigger = triggerRef.current;
        if (!trigger) return;

        const triggerBounds = trigger.getBoundingClientRect();
        const dialog = trigger.closest('dialog');
        const dialogBounds = dialog?.getBoundingClientRect();
        const viewportTop = dialogBounds?.top ?? 0;
        const viewportBottom = dialogBounds?.bottom ?? window.innerHeight;
        const edgeGap = 8;
        const spaceAbove = Math.max(0, triggerBounds.top - viewportTop - edgeGap);
        const spaceBelow = Math.max(0, viewportBottom - triggerBounds.bottom - edgeGap);
        const side = spaceBelow >= maximumListHeight || spaceBelow >= spaceAbove
            ? 'below'
            : 'above';
        const availableSpace = side === 'below' ? spaceBelow : spaceAbove;
        const maxHeight = Math.min(maximumListHeight, availableSpace);
        setListPlacement({
            side,
            maxHeight,
            left: triggerBounds.left,
            top: side === 'below'
                ? triggerBounds.bottom + 4
                : Math.max(viewportTop + edgeGap, triggerBounds.top - maxHeight - 4),
            width: triggerBounds.width
        });
        if (portal) setListPortalTarget(dialog || trigger.parentElement);
        else setListPortalTarget(null);
    }, [open, maximumListHeight, options.length, portal]);

    useEffect(() => {
        if (!open) return undefined;
        const dismiss = event => {
            if (rootRef.current?.contains(event.target) || listRef.current?.contains(event.target)) return;
            setOpen(false);
        };
        document.addEventListener('pointerdown', dismiss);
        return () => document.removeEventListener('pointerdown', dismiss);
    }, [open]);

    useEffect(() => {
        if (!open || !portal) return undefined;
        const closeOnViewportChange = (event) => {
            if (event.type === 'scroll' && listRef.current?.contains(event.target)) return;
            setOpen(false);
        };
        window.addEventListener('resize', closeOnViewportChange);
        window.addEventListener('scroll', closeOnViewportChange, true);
        return () => {
            window.removeEventListener('resize', closeOnViewportChange);
            window.removeEventListener('scroll', closeOnViewportChange, true);
        };
    }, [open, portal]);

    useEffect(() => {
        if (!open || activeIndex < 0) return;
        listRef.current?.children?.[activeIndex]?.scrollIntoView?.({ block: 'nearest' });
    }, [open, activeIndex]);

    function openOptions() {
        if (disabled || !options.length) return;
        setActiveIndex(selectedIndex >= 0 ? selectedIndex : 0);
        setOpen(true);
    }

    function choose(option) {
        onChange?.(option.value);
        setOpen(false);
        triggerRef.current?.focus();
    }

    function handleKeyDown(event) {
        if (event.key === 'ArrowDown') {
            event.preventDefault();
            if (!open) {
                openOptions();
                return;
            }
            setActiveIndex(index => Math.min(options.length - 1, Math.max(0, index + 1)));
        } else if (event.key === 'ArrowUp') {
            event.preventDefault();
            if (!open) {
                openOptions();
                return;
            }
            setActiveIndex(index => Math.max(0, index - 1));
        } else if (event.key === 'Enter' || event.key === ' ') {
            if (!open) {
                event.preventDefault();
                openOptions();
            } else if (options[activeIndex]) {
                event.preventDefault();
                choose(options[activeIndex]);
            }
        } else if (event.key === 'Escape' && open) {
            event.preventDefault();
            setOpen(false);
        }
    }

    return <div className={"auto-preset-compact-select" + (className ? " " + className : "")} ref={rootRef}>
        <button
            ref={triggerRef}
            type="button"
            className="auto-preset-compact-select-trigger"
            role="combobox"
            aria-haspopup="listbox"
            aria-expanded={open}
            aria-controls="AutoPresetCompactOptions"
            aria-activedescendant={open && activeIndex >= 0 ? 'AutoPresetCompactOption-' + activeIndex : undefined}
            disabled={disabled || options.length === 0}
            onClick={() => open ? setOpen(false) : openOptions()}
            onKeyDown={handleKeyDown}
        >
            <span className="auto-preset-compact-select-value">
                {selectedOption?.imageReference && (
                    <BackgroundOptionThumbnail reference={selectedOption.imageReference} selected />
                )}
                <span className="auto-preset-compact-select-label">{selectedOption?.label || placeholder}</span>
            </span>
            <i className="fa fa-angle-down" aria-hidden="true" />
        </button>
        {open && (() => {
            const menu = (
                <div
                    id="AutoPresetCompactOptions"
                    ref={listRef}
                    className={'auto-preset-compact-select-list'
                        + (listPlacement.side === 'above' ? ' is-above' : '')
                        + (portal ? ' is-portaled' : '')}
                    style={portal ? {
                        position: 'fixed',
                        left: listPlacement.left + 'px',
                        top: listPlacement.top + 'px',
                        right: 'auto',
                        bottom: 'auto',
                        width: listPlacement.width + 'px',
                        maxHeight: listPlacement.maxHeight + 'px',
                        zIndex: 1000
                    } : { maxHeight: listPlacement.maxHeight + 'px' }}
                    role="listbox"
                >
                    {options.map((option, index) => <button
                        id={'AutoPresetCompactOption-' + index}
                        key={option.value}
                        type="button"
                        role="option"
                        aria-selected={option.value === value}
                        className={'auto-preset-compact-select-option'
                            + (index === activeIndex ? ' is-active' : '')
                            + (option.value === value ? ' is-selected' : '')}
                        onMouseEnter={() => setActiveIndex(index)}
                        onClick={() => choose(option)}
                    >
                        <span className="auto-preset-compact-select-option-value">
                            {option.imageReference && <BackgroundOptionThumbnail reference={option.imageReference} />}
                            <span className="auto-preset-compact-select-option-label">{option.label}</span>
                        </span>
                        {option.value === value && <i className="fa fa-check" aria-hidden="true" />}
                    </button>)}
                </div>
            );
            return portal && listPortalTarget
                ? createPortal(menu, listPortalTarget)
                : menu;
        })()}
    </div>;
}
function AssignmentOptionList({ options = [], value = '', disabled = false, onChange, showImages = false, labelledBy }) {
    return (
        <div
            className="auto-preset-assignment-options"
            role="group"
            aria-labelledby={labelledBy}
        >
            {options.map((option) => {
                const selected = option.value === value;
                return (
                    <button
                        key={option.value}
                        type="button"
                        className={'auto-preset-assignment-option' + (selected ? ' is-selected' : '')}
                        aria-pressed={selected}
                        disabled={disabled}
                        onClick={() => onChange?.(option.value)}
                    >
                        <span className="auto-preset-assignment-option-main">
                            {showImages && option.imageReference && (
                                <BackgroundOptionThumbnail reference={option.imageReference} />
                            )}
                            <span className="auto-preset-assignment-option-label" title={option.label}>
                                {option.label}
                            </span>
                        </span>
                        <span className="auto-preset-assignment-option-state" aria-hidden="true">
                            {selected && <i className="fa fa-check" />}
                        </span>
                    </button>
                );
            })}
        </div>
    );
}

function check(result, operation) { if (!result || result.success === false) throw new Error(result?.error || ('No se pudo completar ' + operation + '.')); return result; }
export default function AutoPresetAssignmentDialog({ open = false, type = 'theme', scope = 'folder', path = '', isDemoMode = false, onClose }) {
    const dialogRef = useRef(null), [options,setOptions] = useState([]), [selectedValue,setSelectedValue] = useState('');
    const [loading,setLoading] = useState(false), [saving,setSaving] = useState(false), [error,setError] = useState('');
    const [importing,setImporting] = useState(false), [info,setInfo] = useState('');
    useEffect(() => { const d=dialogRef.current; if (!d) return; if(open&&!d.open)d.showModal(); else if(!open&&d.open)d.close(); },[open]);
    useEffect(() => {
        if(!open)return undefined; let active=true; setLoading(true);setSaving(false);setImporting(false);setError('');setInfo('');setOptions([]);setSelectedValue('');
        async function load() {
            try {
                if(isDemoMode)throw new Error('La asignación de Auto Presets requiere ejecutar CrayonShell dentro de foobar2000.');
                if(type==='theme'){
                    await themeService.initialize();await themeService.refreshSavedThemes();
                    const themes=themeService.getSnapshot().themes||[], config=readThemeAutoPresetSettings(), list=scope==='folder'?config.folderRules:config.trackRules;
                    const old=list.find(x=>normalizeThemeAutoPresetPath(x.path)===normalizeThemeAutoPresetPath(path));
                    if(active){setOptions(themes.map(x=>({value:x.id,label:x.name})));setSelectedValue(old?.themeId||themeService.getSnapshot().activeThemeId||themes[0]?.id||'');}
                } else if(type==='background'){
                    await backgroundAutoPresetService.initialize();const lib=await backgroundImageService.refreshLibrary(),config=backgroundAutoPresetService.getSnapshot();
                    const list=scope==='folder'?config.subfolderRules:config.songRules,old=list.find(x=>normalizeBackgroundRulePath(x.path)===normalizeBackgroundRulePath(path));
                    if(active){setOptions((lib.images||[]).map(x=>({value:x.reference,label:x.name,imageReference:x.reference})));setSelectedValue(old?.image||config.defaultImage||lib.images?.[0]?.reference||'');}
                } else if(type==='dsp'){
                    const res=check(await getFooSdk().dsp.getPresets(),'la consulta de DSP Presets'),presets=Array.isArray(res.presets)?res.presets:[];
                    const config=readDspAutoPresetSettings(),list=scope==='folder'?config.folderRules:config.trackRules,old=list.find(x=>normalizeDspRulePath(x.path)===normalizeDspRulePath(path));
                    if(active){setOptions(presets.map(x=>({value:String(x.name||''),label:String(x.name||'')})).filter(x=>x.value));setSelectedValue(old?.presetName||config.defaultPreset||presets[0]?.name||'');}
                } else throw new Error('Tipo de Auto Preset no reconocido.');
            } catch(e){if(active)setError(e?.message||'No se pudieron cargar las opciones.');}
            finally{if(active)setLoading(false);}
        }
        void load();return()=>{active=false;};
    },[open,type,scope,path,isDemoMode]);
    async function importBackgroundFromClipboard() {
        if (type !== 'background' || loading || saving || importing) return;

        // Read the clipboard directly from this button gesture before awaiting other work.
        const clipboardRead = readClipboardImageAsBase64();
        setImporting(true);
        setError('');
        setInfo('');

        try {
            const image = await clipboardRead;
            const result = await backgroundImageService.importClipboardImage(image.base64, image.size);
            const imported = result?.imported?.[0];
            if (!imported?.reference) {
                const detail = result?.failures?.map((failure) => failure.message).filter(Boolean).join(' ');
                throw new Error(detail || 'No se pudo importar una imagen desde el portapapeles.');
            }

            const library = await backgroundImageService.refreshLibrary();
            const nextOptions = (library.images || []).map((item) => ({
                value: item.reference,
                label: item.name,
                imageReference: item.reference
            }));
            if (!nextOptions.some((option) => option.value === imported.reference)) {
                throw new Error('La imagen se importó, pero no aparece en la Biblioteca de fondos al actualizarla.');
            }

            setOptions(nextOptions);
            setSelectedValue(imported.reference);
            setInfo('Imagen importada y seleccionada automáticamente.');
        } catch (failure) {
            setError(failure?.message || 'No se pudo importar la imagen del portapapeles.');
        } finally {
            setImporting(false);
        }
    }

    async function save(){
        if(loading||saving||!path||!selectedValue)return;setSaving(true);setError('');
        try{
            if(type==='theme'){
                const c=readThemeAutoPresetSettings(),key=scope==='folder'?'folderRules':'trackRules',rules=[...c[key]];
                const index=rules.findIndex(x=>normalizeThemeAutoPresetPath(x.path)===normalizeThemeAutoPresetPath(path));
                const rule=index>=0?{...rules[index],path,themeId:selectedValue}:createThemeAutoPresetRule(path,selectedValue);
                if(index>=0)rules[index]=rule;else rules.push(rule);
                writeThemeAutoPresetSettings({...c,[key]:rules});

                // A saved rule must be evaluated against the track that is already
                // playing; waiting for the next trackChanged event leaves the UI stale.
                const currentTrackPath = getPlaybackTrackContext()?.path || '';
                if (currentTrackPath) {
                    const syncResult = syncThemeAutoPresetTrack(currentTrackPath, { force: true });
                    if (syncResult?.status === 'error' || syncResult?.status === 'unavailable') {
                        throw new Error(
                            'La regla se guardó, pero no se pudo aplicar al contenido en reproducción: '
                            + (syncResult.error || 'controlador no disponible.')
                        );
                    }
                }
            } else if(type==='background'){
                const c=await backgroundAutoPresetService.initialize();
                if(scope==='folder'){
                    const old=c.subfolderRules.find(x=>normalizeBackgroundRulePath(x.path)===normalizeBackgroundRulePath(path));
                    await backgroundAutoPresetService.setSubfolderRule(old?{...old,path,image:selectedValue}:createBackgroundSubfolderRule(path,selectedValue));
                } else {
                    const old=c.songRules.find(x=>normalizeBackgroundRulePath(x.path)===normalizeBackgroundRulePath(path));
                    await backgroundAutoPresetService.setSongRule(old?{...old,path,image:selectedValue}:createBackgroundSongRule(path,selectedValue));
                }
            } else if(type==='dsp'){
                const c=readDspAutoPresetSettings(),key=scope==='folder'?'folderRules':'trackRules',rules=[...c[key]];
                const index=rules.findIndex(x=>normalizeDspRulePath(x.path)===normalizeDspRulePath(path));
                const rule=index>=0?{...rules[index],path,presetName:selectedValue}:createDspAutoPresetRule(path,selectedValue);
                if(index>=0)rules[index]=rule;else rules.push(rule);
                const updatedSettings = { ...c, [key]: rules };
                writeDspAutoPresetSettings(updatedSettings);

                // Re-evaluate the active song now, but only when this is the rule
                // that wins for the track already playing (an exact-song or deeper
                // folder rule must retain precedence over the rule being edited).
                const currentTrackPath = getPlaybackTrackContext()?.path || '';
                if (currentTrackPath) {
                    const resolved = resolveDspPresetForTrack(updatedSettings, currentTrackPath);
                    if (resolved.ruleId === rule.id) {
                        const syncResult = await syncDspAutoPresetTrack(currentTrackPath);
                        if (syncResult?.success === false) {
                            throw new Error(
                                'La regla se guardó, pero no se pudo aplicar al contenido en reproducción: '
                                + (syncResult.error || 'controlador no disponible.')
                            );
                        }
                    }
                }
            }
            onClose?.();
        }catch(e){setError(e?.message||'No se pudo guardar la regla.');}finally{setSaving(false);}
    }
    return <dialog ref={dialogRef} className="auto-preset-quick-dialog" aria-labelledby="AutoPresetQuickTitle"
        onCancel={e=>{e.preventDefault();if(!saving&&!importing)onClose?.();}} onClick={e=>{if(e.target===dialogRef.current&&!saving&&!importing)onClose?.();}}>
        <header><div><strong id="AutoPresetQuickTitle">Asignar {LABELS[type]||'Auto Preset'}</strong><span>Regla para {scope==='folder'?'carpeta':'canción'}</span></div>
            <button type="button" aria-label="Cerrar" onClick={onClose} disabled={saving||importing}>×</button></header>
        <div className="auto-preset-quick-content">
            {type === 'theme' || type === 'background' ? (
                <div className="auto-preset-assignment-field">
                    <span id="AutoPresetAssignmentOptionsLabel">
                        {type === 'theme' ? 'Tema' : 'Imagen de fondo'}
                    </span>
                    <AssignmentOptionList
                        options={options}
                        value={selectedValue}
                        disabled={loading || saving || importing}
                        onChange={setSelectedValue}
                        showImages={type === 'background'}
                        labelledBy="AutoPresetAssignmentOptionsLabel"
                    />
                </div>
            ) : (
                <label>
                    <span>DSP Preset</span>
                    <CompactSelect
                        options={options}
                        value={selectedValue}
                        disabled={loading || saving || importing || options.length === 0}
                        placeholder="Selecciona…"
                        onChange={setSelectedValue}
                    />
                </label>
            )}
            {type === 'background' && (
                <button
                    type="button"
                    className="auto-preset-quick-import"
                    onClick={() => void importBackgroundFromClipboard()}
                    disabled={loading||saving||importing}
                >
                    <i className="fa fa-clipboard" aria-hidden="true" />
                    {importing ? 'Importando…' : 'Importar desde portapapeles'}
                </button>
            )}
            <div className="auto-preset-quick-path"><span>Ruta</span><code title={path}>{path||'Ruta no disponible'}</code></div>
            {loading&&<p role="status">Cargando opciones…</p>}
            {!loading&&options.length===0&&!error&&<p role="status">{type==='background'?'No hay imágenes disponibles en la Biblioteca de fondos.':type==='dsp'?'foobar2000 no tiene DSP Presets disponibles.':'No hay temas disponibles.'}</p>}
            {info&&<p className="auto-preset-quick-info" role="status">{info}</p>}
            {error&&<p className="auto-preset-quick-error" role="alert">{error}</p>}
        </div>
        <footer><button type="button" onClick={onClose} disabled={saving||importing}>Cancelar</button>
            <button type="button" className="is-primary" onClick={()=>void save()} disabled={loading||saving||importing||!selectedValue||!path}>{saving?'Guardando…':'Guardar regla'}</button></footer>
    </dialog>;
}
