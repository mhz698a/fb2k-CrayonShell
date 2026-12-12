import { useEffect, useMemo, useRef, useState } from 'react';
import { backgroundImageService } from '../features/backgrounds/index.js';
import { themeService } from '../features/theme/index.js';
import {
    toBackgroundLibraryImageReference,
    toThemeBackgroundImageReference
} from '../features/theme/themePresets.js';
import '../styles/background-library.css';
import { readClipboardImageAsBase64 } from '../features/backgrounds/clipboardImage.js';

const DEFAULT_TARGET = '__default__';

function formatBytes(value) {
    const size = Number(value);
    if (!Number.isFinite(size) || size <= 0) return 'Tamaño desconocido';
    if (size < 1024 * 1024) return Math.round(size / 1024) + ' KB';
    return (size / (1024 * 1024)).toFixed(1) + ' MiB';
}

function formatModified(value) {
    if (!Number.isFinite(Number(value)) || Number(value) <= 0) return 'Fecha desconocida';
    return new Date(Number(value)).toLocaleString();
}

function BackgroundLibraryThumbnail({ reference }) {
    const [source, setSource] = useState('');

    useEffect(() => {
        let current = true;
        setSource('');
        void backgroundImageService.loadImageDataUrl(reference)
            .then((dataUrl) => {
                if (current) setSource(dataUrl || '');
            })
            .catch(() => {
                if (current) setSource('');
            });
        return () => {
            current = false;
        };
    }, [reference]);

    return (
        <span className="background-library-item-thumbnail" aria-hidden="true">
            {source
                ? <img src={source} alt="" loading="lazy" decoding="async" />
                : <i className="fa fa-picture-o" aria-hidden="true" />}
        </span>
    );
}

export default function BackgroundLibraryDialog({
    open = false,
    themes = [],
    activeThemeId = 'default',
    onClose
}) {
    const dialogRef = useRef(null);
    const [snapshot, setSnapshot] = useState(() => backgroundImageService.getSnapshot());
    const [target, setTarget] = useState(DEFAULT_TARGET);
    const [selectedReference, setSelectedReference] = useState('');
    const [previewSource, setPreviewSource] = useState('');
    const [busy, setBusy] = useState(false);
    const [message, setMessage] = useState('');
    const [error, setError] = useState('');
    const [pendingDelete, setPendingDelete] = useState('');

    const customThemes = useMemo(
        () => themes.filter((theme) => theme && !theme.builtIn),
        [themes]
    );
    const selectedTheme = customThemes.find((theme) => theme.id === target) || null;
    const orphanThemeIds = Object.keys(snapshot.settings.themeImages)
        .filter((themeId) => !customThemes.some((theme) => theme.id === themeId));
    const assignedReference = target === DEFAULT_TARGET
        ? snapshot.settings.defaultImage
        : selectedTheme?.backgroundImage
            ? toBackgroundLibraryImageReference(selectedTheme.backgroundImage)
            : snapshot.settings.themeImages[target] || '';
    const assignedImageAvailable = !assignedReference
        || snapshot.images.some((image) => image.reference === assignedReference);

    useEffect(() => {
        const dialog = dialogRef.current;
        if (!dialog) return undefined;

        if (open) {
            if (!dialog.open) dialog.showModal();
            setTarget(customThemes.some((theme) => theme.id === activeThemeId)
                ? activeThemeId
                : DEFAULT_TARGET);
            setMessage('');
            setError('');
            setPendingDelete('');
            void refresh();
        } else if (dialog.open) {
            dialog.close();
        }

        return undefined;
    }, [open, activeThemeId, customThemes]);

    useEffect(() => backgroundImageService.subscribe((next) => setSnapshot(next)), []);

    useEffect(() => {
        let current = true;
        if (!selectedReference) {
            setPreviewSource('');
            return () => { current = false; };
        }
        setPreviewSource('');
        void backgroundImageService.loadImageDataUrl(selectedReference)
            .then((source) => {
                if (current) setPreviewSource(source);
            })
            .catch((failure) => {
                if (current) {
                    setError(failure?.message || 'No se pudo abrir la vista previa de la imagen.');
                }
            });
        return () => { current = false; };
    }, [selectedReference]);

    async function refresh() {
        setBusy(true);
        setError('');
        try {
            const next = await backgroundImageService.refreshLibrary();
            setSnapshot(next);
            if (selectedReference
                && !next.images.some((item) => item.reference === selectedReference)) {
                setSelectedReference('');
            }
        } catch (failure) {
            setError(failure?.message || 'No se pudo consultar la biblioteca de fondos.');
        } finally {
            setBusy(false);
        }
    }

    async function handleImport() {
        setBusy(true);
        setError('');
        setMessage('');
        try {
            const result = await backgroundImageService.pickAndImport();
            if (result.canceled) return;
            const next = await backgroundImageService.refreshLibrary();
            setSnapshot(next);
            if (result.imported.length) {
                setSelectedReference(result.imported[0].reference);
                setMessage(result.imported.length + ' imagen'
                    + (result.imported.length === 1 ? ' importada.' : 'es importadas.'));
            }
            if (result.failures.length) {
                const detail = result.failures.map((failure) => (
                    failure.filename + ': ' + failure.message
                )).join(' ');
                setError(result.failures.length + ' archivo(s) no se pudieron importar. ' + detail);
            }
        } catch (failure) {
            setError(failure?.message || 'No se pudieron importar las imágenes.');
        } finally {
            setBusy(false);
        }
    }

    async function handleImportClipboard() {
        if (busy) return;
        // Start Clipboard API access in the direct button gesture, before awaiting anything.
        const clipboardRead = readClipboardImageAsBase64();
        setBusy(true);
        setError('');
        setMessage('');
        try {
            const image = await clipboardRead;
            const result = await backgroundImageService.importClipboardImage(image.base64, image.size);
            const next = await backgroundImageService.refreshLibrary();
            setSnapshot(next);
            const imported = result.imported[0];
            if (imported) {
                setSelectedReference(imported.reference);
                setPendingDelete('');
                setMessage('Imagen importada desde el portapapeles.');
            }
            if (result.failures.length) {
                setError(result.failures.map((failure) => failure.message).join(' '));
            }
        } catch (failure) {
            setError(failure?.message || 'No se pudo importar la imagen del portapapeles.');
        } finally {
            setBusy(false);
        }
    }

    async function handleAssign() {
        if (!selectedReference || busy) return;
        setBusy(true);
        setError('');
        setMessage('');
        try {
            if (target === DEFAULT_TARGET) {
                await backgroundImageService.setDefaultImage(selectedReference);
                setMessage('Imagen predeterminada actualizada.');
            } else {
                if (!selectedTheme) throw new Error('El tema seleccionado ya no está disponible.');
                const updatedTheme = await themeService.updateThemeDefinition({
                    ...selectedTheme,
                    backgroundImage: toThemeBackgroundImageReference(selectedReference)
                });
                await backgroundImageService.removeThemeImage(target);
                setMessage('Imagen asignada al tema ' + updatedTheme.name + '.');
            }
            setSnapshot(backgroundImageService.getSnapshot());
        } catch (failure) {
            setError(failure?.message || 'No se pudo asignar la imagen.');
        } finally {
            setBusy(false);
        }
    }

    async function handleClearAssignment() {
        if (!assignedReference || busy) return;
        setBusy(true);
        setError('');
        setMessage('');
        try {
            if (target === DEFAULT_TARGET) {
                await backgroundImageService.setDefaultImage('');
                setMessage('Imagen predeterminada retirada.');
            } else {
                if (!selectedTheme) throw new Error('El tema seleccionado ya no está disponible.');
                await themeService.updateThemeDefinition({
                    ...selectedTheme,
                    backgroundImage: ''
                });
                await backgroundImageService.removeThemeImage(target);
                setMessage('Imagen retirada del tema.');
            }
            setSnapshot(backgroundImageService.getSnapshot());
        } catch (failure) {
            setError(failure?.message || 'No se pudo retirar la asignación.');
        } finally {
            setBusy(false);
        }
    }

    async function handleDelete(reference) {
        if (busy) return;
        if (pendingDelete !== reference) {
            setPendingDelete(reference);
            setError('');
            return;
        }
        setBusy(true);
        setError('');
        setMessage('');
        try {
            await backgroundImageService.deleteImage(reference);
            setSelectedReference('');
            setPendingDelete('');
            await refresh();
            setMessage('Imagen enviada a la Papelera de reciclaje.');
        } catch (failure) {
            setError(failure?.message || 'No se pudo eliminar la imagen.');
        } finally {
            setBusy(false);
        }
    }

    function handleClose() {
        if (busy) return;
        onClose?.();
    }

    return (
        <dialog
            ref={dialogRef}
            className="background-library-dialog"
            aria-labelledby="BackgroundLibraryTitle"
            onCancel={(event) => {
                event.preventDefault();
                handleClose();
            }}
            onClose={onClose}
            onClick={(event) => {
                if (event.target === event.currentTarget) handleClose();
            }}
        >
            <header className="background-library-heading">
                <div>
                    <strong id="BackgroundLibraryTitle">Biblioteca de imágenes de fondo</strong>
                    <span>Una carpeta compartida para temas y reglas automáticas.</span>
                </div>
                <button type="button" aria-label="Cerrar biblioteca" onClick={handleClose} disabled={busy}>×</button>
            </header>

            <div className="background-library-path">
                <span>%profile%\\CrayonShell\\backgrounds</span>
                <span>{snapshot.images.length} imagen{snapshot.images.length === 1 ? '' : 'es'}</span>
            </div>

            <div className="background-library-toolbar">
                <button type="button" className="is-primary" onClick={() => void handleImport()} disabled={busy}>
                    <i className="fa fa-upload" aria-hidden="true" /> Importar imágenes
                </button>
                <button
                    type="button"
                    onClick={() => void handleImportClipboard()}
                    disabled={busy}
                    title="Importa la primera imagen PNG, JPEG o WebP disponible en el portapapeles"
                >
                    <i className="fa fa-clipboard" aria-hidden="true" /> Importar desde portapapeles
                </button>
                <button type="button" onClick={() => void refresh()} disabled={busy}>
                    <i className="fa fa-refresh" aria-hidden="true" /> Actualizar
                </button>
            </div>

            <section className="background-library-assignment" aria-label="Destino de la imagen">
                <label>
                    <span>Asignar imagen a</span>
                    <select value={target} onChange={(event) => {
                        setTarget(event.target.value);
                        setMessage('');
                        setError('');
                    }} disabled={busy}>
                        <option value={DEFAULT_TARGET}>Fondo predeterminado global</option>
                        {customThemes.map((theme) => (
                            <option key={theme.id} value={theme.id}>Tema: {theme.name}</option>
                        ))}
                        {orphanThemeIds.map((themeId) => (
                            <option key={themeId} value={themeId}>Tema no disponible: {themeId}</option>
                        ))}
                    </select>
                </label>
                {target !== DEFAULT_TARGET && !selectedTheme && !orphanThemeIds.includes(target) && (
                    <p>Los temas integrados no se pueden modificar. Duplica uno antes de asignarle una imagen.</p>
                )}
                {orphanThemeIds.includes(target) && (
                    <p>Esta asignación ya no corresponde a un tema disponible. Puedes retirar la referencia para liberar la imagen.</p>
                )}
                <div className="background-library-current">
                    <span>Asignación actual</span>
                    <code>{assignedReference || 'Sin imagen asignada'}</code>
                    {assignedReference && !assignedImageAvailable && (
                        <p className="background-library-inline-warning" role="status">
                            El tema conserva la referencia, pero el archivo no está disponible en la biblioteca compartida.
                        </p>
                    )}
                    {assignedReference && (
                        <button type="button" onClick={() => void handleClearAssignment()} disabled={busy}>
                            Quitar asignación
                        </button>
                    )}
                </div>
            </section>

            <div className="background-library-content">
                <section className="background-library-list" aria-label="Imágenes disponibles">
                    {snapshot.images.length === 0 ? (
                        <div className="background-library-empty">
                            {busy ? 'Consultando biblioteca…' : 'Todavía no hay imágenes importadas.'}
                        </div>
                    ) : snapshot.images.map((item) => (
                        <article
                            className={'background-library-item'
                                + (selectedReference === item.reference ? ' is-selected' : '')}
                            key={item.reference}
                        >
                            <button
                                type="button"
                                className="background-library-item-select"
                                onClick={() => {
                                    setSelectedReference(item.reference);
                                    setPendingDelete('');
                                    setError('');
                                }}
                                disabled={busy}
                            >
                                <BackgroundLibraryThumbnail reference={item.reference} />
                                <span className="background-library-item-details">
                                    <strong>{item.name}</strong>
                                    <span>{formatBytes(item.size)} · {formatModified(item.modified)}</span>
                                </span>
                            </button>
                            <button
                                type="button"
                                className="background-library-delete"
                                aria-label={'Eliminar ' + item.name}
                                title={pendingDelete === item.reference ? 'Confirmar eliminación' : 'Eliminar imagen'}
                                onClick={() => void handleDelete(item.reference)}
                                disabled={busy}
                            >
                                {pendingDelete === item.reference
                                    ? <i className="fa fa-check" aria-hidden="true" />
                                    : <i className="fa fa-trash" aria-hidden="true" />}
                            </button>
                        </article>
                    ))}
                </section>

                <aside className="background-library-preview">
                    <strong>Vista previa</strong>
                    {previewSource ? (
                        <img src={previewSource} alt="Vista previa de la imagen seleccionada" />
                    ) : (
                        <div className="background-library-preview-empty">
                            Selecciona una imagen de la biblioteca.
                        </div>
                    )}
                    {selectedReference && (
                        <code>{selectedReference}</code>
                    )}
                    <button
                        type="button"
                        className="is-primary"
                        onClick={() => void handleAssign()}
                        disabled={busy || !selectedReference || (target !== DEFAULT_TARGET && !selectedTheme)}
                    >
                        Usar esta imagen
                    </button>
                    {pendingDelete && (
                        <div className="background-library-delete-confirm" role="status">
                            Pulsa el icono de confirmación junto a la imagen para enviarla a la Papelera.
                            <button type="button" onClick={() => setPendingDelete('')} disabled={busy}>Cancelar</button>
                        </div>
                    )}
                </aside>
            </div>

            <div className="background-library-feedback" aria-live="polite">
                {error && <p className="is-error" role="alert">{error}</p>}
                {message && <p role="status">{message}</p>}
            </div>

            <footer className="background-library-footer">
                <span>PNG, JPEG y WebP · Máximo 20 MiB por imagen</span>
                <button type="button" onClick={handleClose} disabled={busy}>Cerrar</button>
            </footer>
        </dialog>
    );
}
