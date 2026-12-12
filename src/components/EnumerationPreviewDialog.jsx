import { useEffect, useRef, useState } from 'react';
import '../styles/enumeration-preview-confirmation.css';
import { getFooSdk } from '../services/fooSdk.js';

const ACTION_DESCRIPTIONS = {
    create: 'Asigna numeración nueva en el orden actual de la playlist.',
    apply: 'Ajusta los números al orden manual actual de la playlist.',
    regenerate: 'Compacta los saltos y conserva el orden actual de las filas.',
    remove: 'Retira el prefijo numérico reconocido de cada archivo.'
};

const PHASE_LABELS = {
    validating: 'Validando archivos y destinos',
    'preparing-playback': 'Guardando el estado de reproducción',
    'staging': 'Preparando nombres temporales',
    finalizing: 'Aplicando nombres definitivos',
    'files-renamed': 'Actualizando las referencias de playlist y Media Library',
    'updating-playlist': 'Actualizando las filas de la playlist',
    'refreshing-library': 'Actualizando Media Library',
    'restoring-playback': 'Restaurando la reproducción',
    rollback: 'Revirtiendo los cambios',
    complete: 'Enumeración completada'
};

function getProgressPercent(progress) {
    if (!progress || !Number.isFinite(Number(progress.total)) || Number(progress.total) <= 0) return 0;
    return Math.max(0, Math.min(100, Math.round(
        (Number(progress.completed) / Number(progress.total)) * 100
    )));
}

export default function EnumerationPreviewDialog({
    open = false,
    preview = null,
    busy = false,
    progress = null,
    error = '',
    onClose,
    onExecute
}) {
    const dialogRef = useRef(null);
    const [confirmOpen, setConfirmOpen] = useState(false);
    const [copyStatus, setCopyStatus] = useState('');

    useEffect(() => {
        setCopyStatus('');
    }, [error, open]);

    const copyErrorReport = async () => {
        try {
            const response = await getFooSdk().clipboard.write(String(error || ''));
            if (!response || response.success === false) {
                throw new Error(response?.error || 'No se pudo escribir en el portapapeles.');
            }
            setCopyStatus('Informe y traceback copiados.');
        } catch (copyError) {
            setCopyStatus('No se pudo copiar el informe: ' + (copyError?.message || String(copyError)));
        }
    };

    useEffect(() => {
        const dialog = dialogRef.current;
        if (!dialog) return;
        if (open && !dialog.open) dialog.showModal();
        else if (!open && dialog.open) dialog.close();
    }, [open]);

    useEffect(() => {
        if (!open || busy) setConfirmOpen(false);
    }, [open, busy]);

    if (!preview) return null;

    const progressPercent = getProgressPercent(progress);
    const canExecute = preview.canExecute === true
        && preview.count > 0
        && (!preview.errors || preview.errors.length === 0)
        && typeof onExecute === 'function';

    return (
        <dialog
            ref={dialogRef}
            className="enumeration-preview-dialog"
            aria-labelledby="EnumerationPreviewDialogTitle"
            onCancel={(event) => {
                event.preventDefault();
                if (busy) return;
                if (confirmOpen) setConfirmOpen(false);
                else onClose?.();
            }}
            onClick={(event) => {
                if (busy) return;
                if (confirmOpen) {
                    if (event.target === event.currentTarget) setConfirmOpen(false);
                } else if (event.target === dialogRef.current) {
                    onClose?.();
                }
            }}
        >
            <div className="enumeration-preview-dialog-layout" aria-busy={busy}>
                <header>
                    <div>
                        <strong id="EnumerationPreviewDialogTitle">Vista previa · {preview.actionLabel}</strong>
                        <span>{preview.folderPath}</span>
                    </div>
                    <button type="button" aria-label="Cerrar" disabled={busy} onClick={onClose}>×</button>
                </header>

                <div className="enumeration-preview-content">
                    <p className="enumeration-preview-description">
                        {ACTION_DESCRIPTIONS[preview.action] || 'Revisión de los nombres propuestos.'}
                    </p>

                    <div className="enumeration-preview-summary" role="status">
                        <strong>{preview.count}</strong> archivo(s) cambiarían de nombre.
                        <span>{preview.unchangedCount} sin cambios</span>
                    </div>

                    {preview.count === 0 && (
                        <p className="enumeration-preview-empty">
                            No hay nombres que modificar dentro de esta carpeta con la acción seleccionada.
                        </p>
                    )}

                    {preview.errors?.length > 0 && (
                        <div className="enumeration-preview-errors" role="alert">
                            <strong>Hay nombres que requieren corrección</strong>
                            {preview.errors.map((entryError) => (
                                <p key={entryError.path}>{entryError.name}: {entryError.reason}</p>
                            ))}
                        </div>
                    )}

                    {error && (
                        <div className="enumeration-preview-errors" role="alert">
                            <strong>No se pudo completar la enumeración</strong>
                            <p style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{error}</p>
                            <div className="enumeration-preview-error-actions">
                                <button type="button" onClick={copyErrorReport}>
                                    Copiar informe y traceback
                                </button>
                                <span role="status" aria-live="polite">{copyStatus}</span>
                            </div>
                        </div>
                    )}

                    {busy && (
                        <section className="enumeration-progress" aria-live="polite">
                            <div className="enumeration-progress-heading">
                                <strong>{PHASE_LABELS[progress?.phase] || 'Procesando enumeración'}</strong>
                                <span>{progressPercent}%</span>
                            </div>
                            <progress max="100" value={progressPercent} />
                            <div className="enumeration-progress-detail">
                                <span>{progress?.message || 'Preparando la operación…'}</span>
                                {Number.isFinite(Number(progress?.total)) && Number(progress.total) > 0 && (
                                    <span>{Number(progress.completed) || 0} / {Number(progress.total)}</span>
                                )}
                            </div>
                            {progress?.currentFile && (
                                <code className="enumeration-progress-file">{progress.currentFile}</code>
                            )}
                            <p>La ventana no se puede cerrar mientras se modifica el sistema de archivos. No cierres foobar2000.</p>
                        </section>
                    )}

                    <div className="enumeration-preview-table-wrap">
                        <table className="enumeration-preview-table">
                            <thead>
                                <tr>
                                    <th>Nombre actual</th>
                                    <th aria-label="Cambio" />
                                    <th>Nombre propuesto</th>
                                </tr>
                            </thead>
                            <tbody>
                                {preview.entries.map((entry) => (
                                    <tr
                                        key={entry.path}
                                        className={(entry.changed ? 'is-changing ' : 'is-unchanged ')
                                            + (entry.validationError ? 'has-error' : '')}
                                    >
                                        <td title={entry.path}><code>{entry.oldName}</code></td>
                                        <td className="enumeration-preview-arrow" aria-hidden="true">
                                            {entry.changed ? '→' : '—'}
                                        </td>
                                        <td>
                                            <code>{entry.newName}</code>
                                            {entry.validationError && (
                                                <span className="enumeration-preview-row-error">{entry.validationError}</span>
                                            )}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>

                    <ul className="enumeration-preview-warnings">
                        {preview.warnings?.map((warning) => <li key={warning}>{warning}</li>)}
                    </ul>
                </div>

                <footer>
                    <span>{busy
                        ? 'No interrumpas foobar2000 durante esta operación.'
                        : 'Los archivos resaltados cambiarán de nombre al confirmar.'}</span>
                    <div className="enumeration-preview-actions">
                        <button type="button" disabled={busy} onClick={onClose}>Cerrar</button>
                        <button
                            type="button"
                            className="is-primary"
                            disabled={busy || !canExecute}
                            onClick={() => setConfirmOpen(true)}
                        >
                            {busy ? 'Procesando…' : 'Renombrar archivos'}
                        </button>
                    </div>
                </footer>
            </div>

            {confirmOpen && (
                <div
                    className="enumeration-confirmation-backdrop"
                    onClick={(event) => {
                        if (event.target === event.currentTarget) setConfirmOpen(false);
                    }}
                >
                    <section
                        className="enumeration-confirmation-dialog"
                        role="alertdialog"
                        aria-modal="true"
                        aria-labelledby="EnumerationConfirmationTitle"
                        aria-describedby="EnumerationConfirmationDescription"
                    >
                        <header>
                            <strong id="EnumerationConfirmationTitle">Confirmar renombrado</strong>
                        </header>
                        <div className="enumeration-confirmation-content">
                            <p id="EnumerationConfirmationDescription">
                                Se van a renombrar <strong>{preview.count}</strong> archivo(s) de esta carpeta.
                                CrayonShell guardará un manifiesto y podrá revertir los cambios si falla el proceso.
                            </p>
                            <code>{preview.folderPath}</code>
                        </div>
                        <footer>
                            <button
                                type="button"
                                onClick={() => setConfirmOpen(false)}
                                autoFocus
                            >
                                No, volver a la vista previa
                            </button>
                            <button
                                type="button"
                                className="is-primary"
                                onClick={() => {
                                    setConfirmOpen(false);
                                    onExecute?.();
                                }}
                            >
                                Sí, renombrar archivos
                            </button>
                        </footer>
                    </section>
                </div>
            )}
        </dialog>
    );
}
