import { useEffect, useRef } from 'react';

const ACTION_DESCRIPTIONS = {
    create: 'Asigna numeración nueva en el orden actual de la playlist.',
    apply: 'Ajusta los números al orden manual actual de la playlist.',
    regenerate: 'Compacta los saltos y conserva el orden actual de las filas.',
    remove: 'Retira el prefijo numérico reconocido de cada archivo.'
};

export default function EnumerationPreviewDialog({ open = false, preview = null, onClose }) {
    const dialogRef = useRef(null);

    useEffect(() => {
        const dialog = dialogRef.current;
        if (!dialog) return;
        if (open && !dialog.open) dialog.showModal();
        else if (!open && dialog.open) dialog.close();
    }, [open]);

    if (!preview) return null;

    return (
        <dialog
            ref={dialogRef}
            className="enumeration-preview-dialog"
            aria-labelledby="EnumerationPreviewDialogTitle"
            onCancel={(event) => {
                event.preventDefault();
                onClose?.();
            }}
            onClick={(event) => {
                if (event.target === dialogRef.current) onClose?.();
            }}
        >
            <div className="enumeration-preview-dialog-layout">
                <header>
                    <div>
                        <strong id="EnumerationPreviewDialogTitle">Vista previa · {preview.actionLabel}</strong>
                        <span>{preview.folderPath}</span>
                    </div>
                    <button type="button" aria-label="Cerrar" onClick={onClose}>×</button>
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
                            {preview.errors.map((error) => (
                                <p key={error.path}>{error.name}: {error.reason}</p>
                            ))}
                        </div>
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
                    <span>Los archivos afectados están resaltados en la playlist.</span>
                    <button type="button" className="is-primary" onClick={onClose}>Cerrar</button>
                </footer>
            </div>
        </dialog>
    );
}
