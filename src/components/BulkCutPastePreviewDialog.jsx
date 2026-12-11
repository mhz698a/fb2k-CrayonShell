import { useEffect, useMemo, useRef, useState } from 'react';
import { buildBulkCutPastePreview } from '../features/fileOperations/bulkCutPastePreview.js';
import '../styles/bulk-cut-paste-preview.css';

export default function BulkCutPastePreviewDialog({
    preview = null,
    busy = false,
    progress = null,
    error = '',
    onClose,
    onExecute
}) {
    const dialogRef = useRef(null);
    const [numberingDecision, setNumberingDecision] = useState('keep');
    const result = useMemo(() => (
        preview
            ? buildBulkCutPastePreview(preview, numberingDecision)
            : null
    ), [preview, numberingDecision]);

    useEffect(() => {
        const dialog = dialogRef.current;
        if (!dialog) return;
        if (preview && !dialog.open) {
            setNumberingDecision('keep');
            dialog.showModal();
        } else if (!preview && dialog.open) {
            dialog.close();
        }
    }, [preview]);

    if (!preview || !result) return null;

    return (
        <dialog
            ref={dialogRef}
            className="bulk-cut-paste-preview-dialog"
            aria-labelledby="BulkCutPastePreviewTitle"
            onCancel={(event) => {
                event.preventDefault();
                onClose?.();
            }}
            onClick={(event) => {
                if (event.target === dialogRef.current) onClose?.();
            }}
        >
            <header className="bulk-cut-paste-preview-heading">
                <div>
                    <strong id="BulkCutPastePreviewTitle">Paste Selection · Vista previa</strong>
                    <span>{result.targetDirectory}</span>
                </div>
                <button type="button" aria-label="Cerrar vista previa" disabled={busy} onClick={onClose}>×</button>
            </header>

            <div className="bulk-cut-paste-preview-summary">
                <div>
                    <strong>{result.readyCount}</strong>
                    <span>Listos para mover</span>
                </div>
                <div>
                    <strong>{result.blockedCount}</strong>
                    <span>Bloqueados</span>
                </div>
                <p>
                    {result.canProceed
                        ? 'La ejecución podrá incluir únicamente los archivos válidos.'
                        : 'No hay archivos que puedan moverse con esta validación.'}
                </p>
            </div>

            {result.hasNumberedFiles && (
                <fieldset className="bulk-cut-paste-numbering">
                    <legend>Prefijos de enumeración</legend>
                    <label>
                        <input
                            type="radio"
                            disabled={busy}
                            name="bulk-cut-paste-numbering"
                            value="keep"
                            checked={numberingDecision === 'keep'}
                            onChange={() => setNumberingDecision('keep')}
                        />
                        Conservar los prefijos actuales
                    </label>
                    <label>
                        <input
                            type="radio"
                            disabled={busy}
                            name="bulk-cut-paste-numbering"
                            value="remove"
                            checked={numberingDecision === 'remove'}
                            onChange={() => setNumberingDecision('remove')}
                        />
                        Quitar los prefijos reconocidos
                    </label>
                    <small>La decisión se aplica a todos los archivos numerados del lote.</small>
                </fieldset>
            )}

            <div className="bulk-cut-paste-preview-table-wrap">
                <table className="bulk-cut-paste-preview-table">
                    <thead>
                        <tr>
                            <th>Archivo de origen</th>
                            <th>Destino propuesto</th>
                            <th>Validación</th>
                        </tr>
                    </thead>
                    <tbody>
                        {result.files.map((row) => (
                            <tr key={row.key}>
                                <td>
                                    <strong>{row.sourceName}</strong>
                                    <small>{row.sourcePath}</small>
                                </td>
                                <td>
                                    <strong>{row.destinationName || '—'}</strong>
                                    <small>{row.destinationPath || 'No disponible'}</small>
                                </td>
                                <td>
                                    <span className={'bulk-cut-paste-row-status is-' + row.status}>
                                        {row.status === 'ready' ? 'Listo' : 'Bloqueado'}
                                    </span>
                                    {row.reasons.length > 0 && (
                                        <ul>
                                            {row.reasons.map((reason, index) => (
                                                <li key={index}>{reason}</li>
                                            ))}
                                        </ul>
                                    )}
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>

            {error && <div className="enumeration-preview-errors" role="alert">{error}</div>}
            {busy && (
                <div className="enumeration-progress" aria-live="polite">
                    <strong>{progress?.message || 'Moviendo archivos seleccionados'}</strong>
                    {progress?.currentFile && <code className="enumeration-progress-file">{progress.currentFile}</code>}
                    <span>{Number(progress?.completed) || 0} / {Number(progress?.total) || 0}</span>
                </div>
            )}

            <footer className="bulk-cut-paste-preview-footer">
                <span>
                    Solo se moverán los archivos marcados como Listo. Los bloqueados permanecerán en origen.
                    La operación usa manifiesto y rollback.
                </span>
                <button type="button" disabled={busy} onClick={onClose}>Cerrar</button>
                <button
                    type="button"
                    className="is-primary"
                    disabled={busy || !result.canProceed}
                    onClick={() => onExecute?.(result)}
                >
                    {busy ? 'Moviendo…' : 'Mover archivos'}
                </button>
            </footer>
        </dialog>
    );
}
