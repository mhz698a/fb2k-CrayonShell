import { useEffect, useMemo, useRef, useState } from 'react';
import {
    backgroundAutoPresetService,
    backgroundImageService,
    createBackgroundSongRule,
    createBackgroundSubfolderRule,
    normalizeBackgroundRulePath
} from '../../features/backgrounds/index.js';
import { themeService } from '../../features/theme/index.js';
import { toBackgroundLibraryImageReference } from '../../features/theme/themePresets.js';
import { getThemeTrackDirectory, normalizeThemeAutoPresetPath } from '../../features/themeAutoPreset/themeAutoPresetSettings.js';
import '../../styles/background-auto-preset.css';

function FaIcon({ name }) {
    return <i className={'fa fa-' + name} aria-hidden="true" />;
}

let nextImagePickerId = 0;
const imageThumbnailCache = new Map();
const IMAGE_THUMBNAIL_CACHE_LIMIT = 128;

async function loadImageThumbnail(reference) {
    const cached = imageThumbnailCache.get(reference);
    if (cached) {
        imageThumbnailCache.delete(reference);
        imageThumbnailCache.set(reference, cached);
        return cached;
    }

    const source = await backgroundImageService.loadImageDataUrl(reference);
    const thumbnail = await new Promise((resolve) => {
        try {
            const image = new Image();
            image.onload = () => {
                try {
                    const maxEdge = 256;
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

    imageThumbnailCache.set(reference, thumbnail);
    while (imageThumbnailCache.size > IMAGE_THUMBNAIL_CACHE_LIMIT) {
        imageThumbnailCache.delete(imageThumbnailCache.keys().next().value);
    }
    return thumbnail;
}

function ImageThumbnail({ image, rootRef, className = '' }) {
    const elementRef = useRef(null);
    const [source, setSource] = useState('');
    const [failed, setFailed] = useState(false);

    useEffect(() => {
        let current = true;
        let observer = null;
        setSource('');
        setFailed(false);

        if (!image?.reference) return undefined;

        const load = () => {
            void loadImageThumbnail(image.reference)
                .then((dataUrl) => {
                    if (current) setSource(dataUrl);
                })
                .catch(() => {
                    if (current) setFailed(true);
                });
        };

        if (rootRef?.current && typeof IntersectionObserver === 'function') {
            observer = new IntersectionObserver((entries) => {
                if (entries.some((entry) => entry.isIntersecting)) {
                    observer?.disconnect();
                    load();
                }
            }, {
                root: rootRef.current,
                rootMargin: '72px'
            });
            if (elementRef.current) observer.observe(elementRef.current);
        } else {
            load();
        }

        return () => {
            current = false;
            observer?.disconnect();
        };
    }, [image?.reference, rootRef]);

    return (
        <span
            ref={elementRef}
            className={'background-auto-preset-image-thumbnail' + (className ? ' ' + className : '') + (failed ? ' is-unavailable' : '')}
            aria-hidden="true"
        >
            {source
                ? <img src={source} alt="" loading="lazy" />
                : <FaIcon name="picture-o" />}
        </span>
    );
}

function ImagePicker({ images, value, onChange, disabled, ariaLabel, rootRef, placeholder = 'Seleccionar imagen' }) {
    const wrapperRef = useRef(null);
    const triggerRef = useRef(null);
    const listRef = useRef(null);
    const optionRefs = useRef(new Map());
    const listIdRef = useRef('');
    const [expanded, setExpanded] = useState(false);
    const [activeIndex, setActiveIndex] = useState(0);

    if (!listIdRef.current) {
        nextImagePickerId += 1;
        listIdRef.current = 'background-auto-preset-image-list-' + nextImagePickerId;
    }

    const selectedIndex = images.findIndex((image) => image.reference === value);
    const selectedImage = selectedIndex >= 0 ? images[selectedIndex] : null;
    const selectedLabel = selectedImage?.name || (value ? 'Imagen no disponible' : placeholder);
    const isDisabled = Boolean(disabled || (!images.length && !value));

    useEffect(() => {
        if (!expanded) return undefined;
        const handlePointerDown = (event) => {
            if (!wrapperRef.current?.contains(event.target)) setExpanded(false);
        };
        document.addEventListener('pointerdown', handlePointerDown);
        return () => document.removeEventListener('pointerdown', handlePointerDown);
    }, [expanded]);

    useEffect(() => {
        if (!expanded) return;
        optionRefs.current.get(activeIndex)?.focus();
    }, [expanded, activeIndex]);

    function toggleExpanded() {
        if (isDisabled) return;
        if (expanded) {
            setExpanded(false);
            return;
        }
        setActiveIndex(selectedIndex >= 0 ? selectedIndex : 0);
        setExpanded(true);
    }

    function chooseImage(image) {
        onChange(image.reference);
        setExpanded(false);
        triggerRef.current?.focus();
    }

    function handleKeyDown(event) {
        if (event.key === 'Escape' && expanded) {
            event.preventDefault();
            event.stopPropagation();
            setExpanded(false);
            triggerRef.current?.focus();
            return;
        }

        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            if (!images.length || isDisabled) return;
            event.preventDefault();
            const direction = event.key === 'ArrowDown' ? 1 : -1;
            if (!expanded) {
                setActiveIndex(selectedIndex >= 0 ? selectedIndex : 0);
                setExpanded(true);
                return;
            }
            setActiveIndex((current) => (
                (current + direction + images.length) % images.length
            ));
            return;
        }

        if (!expanded || !images.length) return;
        if (event.key === 'Home') {
            event.preventDefault();
            setActiveIndex(0);
        } else if (event.key === 'End') {
            event.preventDefault();
            setActiveIndex(images.length - 1);
        }
    }

    return (
        <div
            ref={wrapperRef}
            className={'background-auto-preset-image-combobox' + (expanded ? ' is-expanded' : '')}
            onKeyDown={handleKeyDown}
            onBlur={(event) => {
                if (!wrapperRef.current?.contains(event.relatedTarget)) setExpanded(false);
            }}
        >
            <button
                ref={triggerRef}
                type="button"
                role="combobox"
                className="background-auto-preset-image-trigger"
                aria-label={ariaLabel}
                aria-haspopup="listbox"
                aria-expanded={expanded}
                aria-controls={listIdRef.current}
                disabled={isDisabled}
                onClick={toggleExpanded}
            >
                <ImageThumbnail image={selectedImage} rootRef={rootRef} className="is-selected" />
                <span className="background-auto-preset-image-trigger-label" title={selectedLabel}>
                    {selectedLabel}
                </span>
                <FaIcon name={expanded ? 'chevron-up' : 'chevron-down'} />
            </button>

            {expanded && (
                <div
                    id={listIdRef.current}
                    ref={listRef}
                    className="background-auto-preset-image-options"
                    role="listbox"
                    aria-label={ariaLabel}
                    tabIndex={-1}
                >
                    {images.length === 0 ? (
                        <div className="background-auto-preset-image-options-empty">
                            No hay imágenes disponibles.
                        </div>
                    ) : images.map((image, index) => (
                        <button
                            key={image.reference}
                            ref={(element) => {
                                if (element) optionRefs.current.set(index, element);
                                else optionRefs.current.delete(index);
                            }}
                            type="button"
                            role="option"
                            aria-selected={image.reference === value}
                            className={'background-auto-preset-image-option' + (image.reference === value ? ' is-selected' : '')}
                            tabIndex={activeIndex === index ? 0 : -1}
                            onClick={() => chooseImage(image)}
                        >
                            <ImageThumbnail image={image} rootRef={listRef} />
                            <span className="background-auto-preset-image-option-meta">
                                <strong title={image.name}>{image.name}</strong>
                                {image.width && image.height && (
                                    <small>{image.width} × {image.height} px</small>
                                )}
                            </span>
                        </button>
                    ))}
                </div>
            )}
        </div>
    );
}

function isLocalTrackPath(path) {
    const normalized = normalizeThemeAutoPresetPath(path);
    return /^[a-z]:\\/i.test(normalized) || normalized.startsWith('\\\\');
}

function formatRulePath(rule, kind) {
    return kind === 'song' && rule.subsong > 0
        ? rule.path + ' · CUE #' + rule.subsong
        : rule.path;
}

function RuleRow({ rule, kind, images, busy, rootRef, onChange, onRemove }) {
    return (
        <article className={'background-auto-preset-rule' + (rule.enabled ? '' : ' is-disabled')}>
            <div className="background-auto-preset-rule-main">
                <strong title={rule.path}>{formatRulePath(rule, kind)}</strong>
                <div className="background-auto-preset-image-field">
                    <span>Imagen</span>
                    <ImagePicker
                        images={images}
                        value={rule.image}
                        rootRef={rootRef}
                        ariaLabel={'Imagen para ' + rule.path}
                        disabled={busy}
                        onChange={(reference) => onChange({ image: reference })}
                    />
                </div>
            </div>
            <label className="background-auto-preset-rule-enabled">
                <input
                    type="checkbox"
                    checked={rule.enabled}
                    disabled={busy}
                    onChange={(event) => onChange({ enabled: event.currentTarget.checked })}
                />
                <span>Activa</span>
            </label>
            <button
                type="button"
                className="background-auto-preset-icon-button is-danger"
                title="Eliminar regla"
                aria-label="Eliminar regla"
                disabled={busy}
                onClick={onRemove}
            >
                <FaIcon name="trash" />
            </button>
        </article>
    );
}

export default function BackgroundAutoPresetDialog({
    open,
    currentTrackPath = '',
    currentSubsong = 0,
    isDemoMode = false,
    onClose,
    onOpenLibrary
}) {
    const dialogRef = useRef(null);
    const managerRef = useRef(null);
    const [settings, setSettings] = useState(() => backgroundAutoPresetService.getSnapshot());
    const [library, setLibrary] = useState(() => backgroundImageService.getSnapshot());
    const [themeSnapshot, setThemeSnapshot] = useState(() => themeService.getSnapshot());
    const [selectedImage, setSelectedImage] = useState('');
    const [activeTab, setActiveTab] = useState('subfolder');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [message, setMessage] = useState('');

    const currentDirectory = useMemo(
        () => getThemeTrackDirectory(currentTrackPath),
        [currentTrackPath]
    );
    const normalizedTrackPath = normalizeBackgroundRulePath(currentTrackPath);
    const activeSongRule = settings.songRules.find((rule) => (
        normalizeBackgroundRulePath(rule.path) === normalizedTrackPath
        && rule.subsong === Math.max(0, Number(currentSubsong) || 0)
    ));
    const activeFolderRule = settings.subfolderRules.find((rule) => (
        normalizeBackgroundRulePath(rule.path) === normalizeBackgroundRulePath(currentDirectory)
    ));
    const activeTheme = themeSnapshot.activeTheme;
    let activeThemeImage = '';
    try {
        activeThemeImage = toBackgroundLibraryImageReference(activeTheme?.backgroundImage);
    } catch {
        activeThemeImage = '';
    }

    useEffect(() => {
        const dialog = dialogRef.current;
        if (!dialog) return;
        if (open && !dialog.open) dialog.showModal();
        else if (!open && dialog.open) dialog.close();
    }, [open]);

    useEffect(() => {
        if (!open) return undefined;
        let current = true;
        setError('');
        setMessage('');
        setActiveTab('subfolder');
        setThemeSnapshot(themeService.getSnapshot());
        void Promise.all([
            backgroundAutoPresetService.initialize(),
            backgroundImageService.refreshLibrary()
        ]).then(([nextSettings, nextLibrary]) => {
            if (!current) return;
            setSettings(nextSettings);
            setLibrary(nextLibrary);
            setSelectedImage((previous) => (
                previous && nextLibrary.images.some((image) => image.reference === previous)
                    ? previous
                    : nextSettings.defaultImage
                        || (activeThemeImage && nextLibrary.images.some((image) => image.reference === activeThemeImage)
                            ? activeThemeImage
                            : nextLibrary.images[0]?.reference || '')
            ));
        }).catch((failure) => {
            if (current) setError(failure?.message || 'No se pudo cargar la configuración de fondos.');
        });
        return () => { current = false; };
    }, [open]);

    useEffect(() => backgroundAutoPresetService.subscribe(setSettings), []);
    useEffect(() => backgroundImageService.subscribe(setLibrary), []);
    useEffect(() => themeService.subscribe(setThemeSnapshot), []);

    async function runAction(action, successMessage) {
        setBusy(true);
        setError('');
        setMessage('');
        try {
            const next = await action();
            if (next && typeof next === 'object') setSettings(next);
            else setSettings(backgroundAutoPresetService.getSnapshot());
            setMessage(successMessage);
        } catch (failure) {
            setError(failure?.message || 'No se pudo guardar la regla de fondo.');
        } finally {
            setBusy(false);
        }
    }

    function addSongRule() {
        if (!isLocalTrackPath(currentTrackPath)) {
            setError('La canción actual no tiene una ruta local absoluta válida.');
            return;
        }
        if (!selectedImage) {
            setError('Importa o selecciona una imagen antes de crear una regla.');
            return;
        }
        const subsong = Math.max(0, Number(currentSubsong) || 0);
        const existing = settings.songRules.find((rule) => (
            normalizeBackgroundRulePath(rule.path) === normalizedTrackPath
            && rule.subsong === subsong
        ));
        const rule = existing
            ? { ...existing, image: selectedImage, enabled: true }
            : createBackgroundSongRule(currentTrackPath, selectedImage, { subsong });
        void runAction(
            () => backgroundAutoPresetService.setSongRule(rule),
            existing ? 'Se actualizó el fondo de la canción actual.' : 'Se agregó una regla para la canción actual.'
        );
    }

    function addFolderRule() {
        if (!currentDirectory) {
            setError('No se pudo resolver una carpeta local para la canción en reproducción.');
            return;
        }
        if (!selectedImage) {
            setError('Importa o selecciona una imagen antes de crear una regla.');
            return;
        }
        const existing = settings.subfolderRules.find((rule) => (
            normalizeBackgroundRulePath(rule.path) === normalizeBackgroundRulePath(currentDirectory)
        ));
        const rule = existing
            ? { ...existing, image: selectedImage, enabled: true }
            : createBackgroundSubfolderRule(currentDirectory, selectedImage);
        void runAction(
            () => backgroundAutoPresetService.setSubfolderRule(rule),
            existing ? 'Se actualizó el fondo de la subcarpeta actual.' : 'Se agregó una regla para la subcarpeta actual.'
        );
    }

    function changeRule(kind, rule, patch) {
        const updated = { ...rule, ...patch };
        void runAction(
            () => kind === 'song'
                ? backgroundAutoPresetService.setSongRule(updated)
                : backgroundAutoPresetService.setSubfolderRule(updated),
            'Regla actualizada.'
        );
    }

    function removeRule(kind, id) {
        void runAction(
            () => kind === 'song'
                ? backgroundAutoPresetService.removeSongRule(id)
                : backgroundAutoPresetService.removeSubfolderRule(id),
            'Regla eliminada.'
        );
    }

    function openImageLibrary() {
        onClose?.();
        onOpenLibrary?.();
    }

    const themeImageName = library.images.find((image) => image.reference === activeThemeImage)?.name
        || (activeThemeImage ? 'Referencia no disponible' : 'Sin imagen asociada');
    const defaultImageName = library.images.find((image) => image.reference === settings.defaultImage)?.name
        || (settings.defaultImage ? 'Referencia no disponible' : 'Sin imagen predeterminada');

    return (
        <dialog
            ref={dialogRef}
            className="background-auto-preset-dialog"
            aria-labelledby="BackgroundAutoPresetTitle"
            onCancel={(event) => {
                event.preventDefault();
                if (!busy) onClose?.();
            }}
            onClose={onClose}
        >
            <div ref={managerRef} className="background-auto-preset-manager">
                <header className="background-auto-preset-heading">
                    <div>
                        <strong id="BackgroundAutoPresetTitle">Administrador de Background Auto-Presets</strong>
                        <span>Fondos automáticos independientes de DSP Auto-Presets y Theme Auto-Presets</span>
                    </div>
                    <button
                        type="button"
                        aria-label="Cerrar administrador"
                        title="Cerrar"
                        disabled={busy}
                        onClick={onClose}
                    ><FaIcon name="times" /></button>
                </header>

                <div className="background-auto-preset-priority">
                    <strong>Orden de prioridad:</strong> canción exacta → subcarpeta contenedora más profunda → imagen del tema activo → imagen predeterminada
                </div>

                {isDemoMode && (
                    <p className="background-auto-preset-message is-warning">
                        Las reglas de canción y subcarpeta se aplican cuando foobar2000 reproduce una pista local.
                    </p>
                )}
                {error && <p className="background-auto-preset-message is-error" role="alert">{error}</p>}
                {message && <p className="background-auto-preset-message" role="status">{message}</p>}

                <section className="background-auto-preset-section">
                    <label className="background-auto-preset-toggle">
                        <input
                            type="checkbox"
                            checked={settings.autoPresetsEnabled}
                            disabled={busy}
                            onChange={(event) => void runAction(
                                () => backgroundAutoPresetService.setEnabled(event.currentTarget.checked),
                                event.currentTarget.checked
                                    ? 'Reglas de canción y subcarpeta activadas.'
                                    : 'Reglas de canción y subcarpeta desactivadas; se mantienen los fondos del tema y predeterminado.'
                            )}
                        />
                        <span>
                            <strong>Activar reglas por canción y subcarpeta</strong>
                            <small>Al desactivarlas, continúan disponibles la imagen del tema activo y la predeterminada.</small>
                        </span>
                    </label>
                </section>

                <section className="background-auto-preset-section background-auto-preset-fallbacks">
                    <div>
                        <span>Tema activo · {activeTheme?.name || 'Default'}</span>
                        <strong>{themeImageName}</strong>
                    </div>
                    <div>
                        <span>Fondo predeterminado global</span>
                        <strong>{defaultImageName}</strong>
                    </div>
                    <button type="button" onClick={openImageLibrary} disabled={busy}>
                        <FaIcon name="picture-o" /> Administrar imágenes asociadas
                    </button>
                    <small>La imagen del tema se define en cada tema personalizado. La imagen predeterminada se administra desde la misma biblioteca.</small>
                </section>

                <div className="background-auto-preset-tabs" role="tablist" aria-label="Tipo de reglas de fondo">
                    <button
                        id="background-auto-preset-tab-subfolders"
                        type="button"
                        role="tab"
                        aria-selected={activeTab === 'subfolder'}
                        aria-controls="background-auto-preset-panel-subfolders"
                        data-background-auto-preset-tab="subfolder"
                        tabIndex={activeTab === 'subfolder' ? 0 : -1}
                        className={activeTab === 'subfolder' ? 'is-active' : ''}
                        onClick={() => setActiveTab('subfolder')}
                        onKeyDown={(event) => {
                            if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
                            event.preventDefault();
                            const nextTab = event.key === 'Home' ? 'subfolder'
                                : event.key === 'End' ? 'song'
                                    : activeTab === 'subfolder' ? 'song' : 'subfolder';
                            setActiveTab(nextTab);
                            event.currentTarget.parentElement
                                ?.querySelector('[data-background-auto-preset-tab="' + nextTab + '"]')
                                ?.focus();
                        }}
                    >
                        Subcarpetas <span>{settings.subfolderRules.length}</span>
                    </button>
                    <button
                        id="background-auto-preset-tab-songs"
                        type="button"
                        role="tab"
                        aria-selected={activeTab === 'song'}
                        aria-controls="background-auto-preset-panel-songs"
                        data-background-auto-preset-tab="song"
                        tabIndex={activeTab === 'song' ? 0 : -1}
                        className={activeTab === 'song' ? 'is-active' : ''}
                        onClick={() => setActiveTab('song')}
                        onKeyDown={(event) => {
                            if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
                            event.preventDefault();
                            const nextTab = event.key === 'Home' ? 'subfolder'
                                : event.key === 'End' ? 'song'
                                    : activeTab === 'subfolder' ? 'song' : 'subfolder';
                            setActiveTab(nextTab);
                            event.currentTarget.parentElement
                                ?.querySelector('[data-background-auto-preset-tab="' + nextTab + '"]')
                                ?.focus();
                        }}
                    >
                        Canciones <span>{settings.songRules.length}</span>
                    </button>
                </div>

                {activeTab === 'subfolder' ? (
                    <section
                        id="background-auto-preset-panel-subfolders"
                        className="background-auto-preset-section background-auto-preset-tab-panel"
                        role="tabpanel"
                        aria-labelledby="background-auto-preset-tab-subfolders"
                    >
                        <div className="background-auto-preset-section-heading">
                            <div>
                                <strong>Reglas por subcarpeta</strong>
                                <span>Se utiliza únicamente la regla de la carpeta contenedora más profunda.</span>
                            </div>
                            <span>{settings.subfolderRules.length}</span>
                        </div>
                        <div className="background-auto-preset-rules">
                            {settings.subfolderRules.length === 0
                                ? <div className="background-auto-preset-empty">No hay reglas por subcarpeta.</div>
                                : settings.subfolderRules.map((rule) => (
                                    <RuleRow
                                        key={rule.id}
                                        rule={rule}
                                        kind="folder"
                                        images={library.images}
                                        busy={busy}
                                        rootRef={managerRef}
                                        onChange={(patch) => changeRule('folder', rule, patch)}
                                        onRemove={() => removeRule('folder', rule.id)}
                                    />
                                ))}
                        </div>
                        <button
                            type="button"
                            className="background-auto-preset-add"
                            disabled={busy || !currentDirectory || !library.images.length}
                            title={currentDirectory || 'No hay una subcarpeta local en reproducción'}
                            onClick={addFolderRule}
                        >
                            <FaIcon name="folder-open" /> Agregar subcarpeta actual
                        </button>
                        {currentDirectory && <code className="background-auto-preset-current-path">{currentDirectory}</code>}
                    </section>
                ) : (
                    <section
                        id="background-auto-preset-panel-songs"
                        className="background-auto-preset-section background-auto-preset-tab-panel"
                        role="tabpanel"
                        aria-labelledby="background-auto-preset-tab-songs"
                    >
                        <div className="background-auto-preset-section-heading">
                            <div>
                                <strong>Reglas por canción</strong>
                                <span>Admite identidad CUE: una regla diferente para cada subsong del mismo archivo.</span>
                            </div>
                            <span>{settings.songRules.length}</span>
                        </div>
                        <div className="background-auto-preset-rules">
                            {settings.songRules.length === 0
                                ? <div className="background-auto-preset-empty">No hay reglas por canción.</div>
                                : settings.songRules.map((rule) => (
                                    <RuleRow
                                        key={rule.id}
                                        rule={rule}
                                        kind="song"
                                        images={library.images}
                                        busy={busy}
                                        rootRef={managerRef}
                                        onChange={(patch) => changeRule('song', rule, patch)}
                                        onRemove={() => removeRule('song', rule.id)}
                                    />
                                ))}
                        </div>
                        <button
                            type="button"
                            className="background-auto-preset-add"
                            disabled={busy || !isLocalTrackPath(currentTrackPath) || !library.images.length}
                            title={currentTrackPath || 'No hay una canción local en reproducción'}
                            onClick={addSongRule}
                        >
                            <FaIcon name="music" /> Agregar canción actual
                        </button>
                        {currentTrackPath && <code className="background-auto-preset-current-path">{currentTrackPath}</code>}
                    </section>
                )}

                <section className="background-auto-preset-section">
                    <div className="background-auto-preset-image-picker">
                        <span>Imagen para nuevas reglas</span>
                        <ImagePicker
                            images={library.images}
                            value={selectedImage}
                            rootRef={managerRef}
                            ariaLabel="Imagen para nuevas reglas"
                            placeholder="Seleccionar imagen para nuevas reglas"
                            disabled={busy || library.images.length === 0}
                            onChange={setSelectedImage}
                        />
                    </div>
                    {library.images.length === 0 && (
                        <p className="background-auto-preset-empty">La biblioteca está vacía. Importa una imagen para crear reglas por canción o subcarpeta.</p>
                    )}
                    <button type="button" onClick={openImageLibrary} disabled={busy}>
                        <FaIcon name="upload" /> Importar o administrar imágenes
                    </button>
                </section>

                <footer className="background-auto-preset-footer">
                    <span>{settings.songRules.length + settings.subfolderRules.length} reglas · {library.images.length} imágenes en biblioteca</span>
                    <button type="button" onClick={onClose} disabled={busy}>Cerrar</button>
                </footer>
            </div>
        </dialog>
    );
}
