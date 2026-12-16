import { useEffect, useRef } from 'react';

const STATE_LABELS = {
    prepared: 'Preparada; sin renombrados confirmados',
    running: 'Renombrado interrumpido',
    'files-renamed': 'Archivos renombrados; playlist pendiente',
    'recovery-required': 'Requiere recuperación',
    'rolling-back': 'Rollback interrumpido',
    'invalid-manifest': 'Manifiesto ilegible'
};

export default function EnumerationRecoveryDialog({
    open = false,
    entries = [],
    busy = false,
    progress = null,
    error = '',
    onClose,
    onRecover,
    onDelete
}) {
    const dialogRef = useRef(null);

    useEffect(() => {
        const dialog = dialogRef.current;
        if (!dialog) return;
        if (open && !dialog.open) dialog.showModal();
        else if (!open && dialog.open) dialog.close();
    }, [open]);

    const recoverableCount = entries.filter((entry) => entry.state !== 'invalid-manifest').length;

    return (
        <dialog
            ref={dialogRef}
            className="enumeration-recovery-dialog"
            aria-labelledby="EnumerationRecoveryDialogTitle"
            onCancel={(event) => {
                event.preventDefault();
                if (!busy) onClose?.();
            }}
            onClick={(event) => {
                if (!busy && event.target === dialogRef.current) onClose?.();
            }}
        >
            <div className="enumeration-recovery-layout" aria-busy={busy}>
                <header>
                    <div>
                        <strong id="EnumerationRecoveryDialogTitle">Recuperación de enumeración</strong>
                        <span>Hay operaciones anteriores que no llegaron a confirmar su estado final.</span>
                    </div>
                    <button type="button" disabled={busy} aria-label="Cerrar" onClick={onClose}>×</button>
                </header>

                <div className="enumeration-recovery-content">
                    <p>
                        La recuperación restaura los nombres físicos y reconcilia las referencias de la playlist.
                        Los manifiestos ilegibles no se interpretan; solo pueden enviarse a la Papelera.
                    </p>

                    {error && <div className="enumeration-preview-errors" role="alert">{error}</div>}

                    {entries.map((entry) => (
                        <section className="enumeration-recovery-entry" key={entry.manifestPath}>
                            <div className="enumeration-recovery-entry-heading">
                                <strong>{entry.action || 'Enumeración'} · {entry.changedFiles} archivo(s)</strong>
                                <span>{STATE_LABELS[entry.state] || entry.state}</span>
                            </div>
                            <code>{entry.manifestPath}</code>
                            {entry.playlistName && <span>Playlist: {entry.playlistName}</span>}
                            {entry.error && <p>{entry.error}</p>}
                            {entry.rollbackError && <p>{entry.rollbackError}</p>}
                            <div className="enumeration-recovery-actions">
                                {entry.requiresPhysicalRecovery === true && entry.state !== 'invalid-manifest' && (
                                    <button
                                        type="button"
                                        disabled={busy}
                                        onClick={() => onRecover?.(entry)}
                                    >
                                        Restaurar nombres originales
                                    </button>
                                )}
                                <button
                                    type="button"
                                    className="is-danger"
                                    disabled={busy}
                                    onClick={() => onDelete?.(entry)}
                                >
                                    Enviar manifiesto a Papelera
                                </button>
                            </div>
                            <p className="enumeration-recovery-delete-warning">
                                Eliminarlo no modifica archivos. Si todavía contiene información de recuperación,
                                perderla puede dejar archivos con nombres temporales o nuevos.
                            </p>
                        </section>
                    ))}

                    {busy && (
                        <div className="enumeration-progress" aria-live="polite">
                            <strong>{progress?.message || 'Recuperando nombres originales'}</strong>
                            {progress?.currentFile && <code className="enumeration-progress-file">{progress.currentFile}</code>}
                            <span>{Number(progress?.completed) || 0} / {Number(progress?.total) || 0}</span>
                        </div>
                    )}

                    <p className="enumeration-recovery-note">
                        Posponer mantiene intactos los manifiestos. CrayonShell volverá a revisar los estados
                        antes de permitir otra operación de enumeración.
                    </p>
                </div>

                <footer>
                    <span>{recoverableCount > 0
                        ? 'Las operaciones pendientes no se aplicarán hasta completar la recuperación.'
                        : 'Los manifiestos ilegibles requieren revisión manual.'}</span>
                    <button type="button" disabled={busy} onClick={onClose}>Posponer</button>
                </footer>
            </div>
        </dialog>
    );
}
