import { useEffect, useRef } from 'react';

const STATE_LABELS = {
    prepared: 'Preparada; no hay movimiento confirmado',
    running: 'Movimiento interrumpido',
    'files-moved': 'Archivos movidos; sincronización pendiente',
    'rolling-back': 'Rollback interrumpido',
    'recovery-required': 'Requiere recuperación',
    'invalid-manifest': 'Manifiesto ilegible'
};

export default function BulkCutPasteRecoveryDialog({
    open = false,
    entries = [],
    busy = false,
    progress = null,
    error = '',
    onClose,
    onRecover
}) {
    const dialogRef = useRef(null);

    useEffect(() => {
        const dialog = dialogRef.current;
        if (!dialog) return;
        if (open && !dialog.open) dialog.showModal();
        else if (!open && dialog.open) dialog.close();
    }, [open]);

    return (
        <dialog
            ref={dialogRef}
            className="enumeration-recovery-dialog bulk-cut-paste-recovery-dialog"
            aria-labelledby="BulkCutPasteRecoveryTitle"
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
                        <strong id="BulkCutPasteRecoveryTitle">Recuperación de Cut/Paste masivo</strong>
                        <span>Se detectaron operaciones de movimiento que no llegaron a un estado final confirmado.</span>
                    </div>
                    <button type="button" disabled={busy} aria-label="Cerrar" onClick={onClose}>×</button>
                </header>

                <div className="enumeration-recovery-content">
                    <p>
                        Restaurar devuelve cada archivo a su ruta original. La operación comprueba las ubicaciones
                        físicas antes de tocar archivos; si encuentra una ruta ambigua, se detiene sin sobrescribir.
                    </p>

                    {error && <div className="enumeration-preview-errors" role="alert">{error}</div>}

                    {entries.map((entry) => (
                        <section className="enumeration-recovery-entry" key={entry.manifestPath}>
                            <div className="enumeration-recovery-entry-heading">
                                <strong>Cut/Paste · {entry.movedFiles} de {entry.totalFiles} archivo(s) movidos</strong>
                                <span>{STATE_LABELS[entry.state] || entry.state}</span>
                            </div>
                            <code>{entry.manifestPath}</code>
                            {entry.error && <p>{entry.error}</p>}
                            {entry.rollbackError && <p>{entry.rollbackError}</p>}
                            <button
                                type="button"
                                disabled={busy || entry.state === 'invalid-manifest'}
                                onClick={() => onRecover?.(entry)}
                            >
                                Restaurar archivos originales
                            </button>
                        </section>
                    ))}

                    {busy && (
                        <div className="enumeration-progress" aria-live="polite">
                            <strong>{progress?.message || 'Recuperando archivos originales'}</strong>
                            {progress?.currentFile && <code className="enumeration-progress-file">{progress.currentFile}</code>}
                            <span>{Number(progress?.completed) || 0} / {Number(progress?.total) || 0}</span>
                        </div>
                    )}

                    <p className="enumeration-recovery-note">
                        Posponer conserva los manifiestos. CrayonShell volverá a comprobarlos al iniciar otra playlist.
                    </p>
                </div>

                <footer>
                    <span>Los archivos con estado ambiguo requieren revisión manual y no se modificarán automáticamente.</span>
                    <button type="button" disabled={busy} onClick={onClose}>Posponer</button>
                </footer>
            </div>
        </dialog>
    );
}
