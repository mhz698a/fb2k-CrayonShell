import { useEffect, useRef, useState } from 'react';
import { copyFileOperationTraceback } from '../features/fileOperations/fileOperationError.js';

export default function FileOperationErrorDialog({
    error = null,
    onClose,
    writeSystemClipboard
}) {
    const dialogRef = useRef(null);
    const [copying, setCopying] = useState(false);
    const [copyStatus, setCopyStatus] = useState('');

    useEffect(() => {
        const dialog = dialogRef.current;
        if (!dialog) return undefined;
        if (error) {
            if (!dialog.open) dialog.showModal();
            setCopying(false);
            setCopyStatus('');
        } else {
            if (dialog.open) dialog.close();
            setCopying(false);
            setCopyStatus('');
        }
        return undefined;
    }, [error]);

    async function copyTraceback() {
        if (copying || !error?.traceback) return;
        setCopying(true);
        setCopyStatus('');
        try {
            await copyFileOperationTraceback(error.traceback, { writeSystemClipboard });
            setCopyStatus('Traceback copiado al portapapeles.');
        } catch (failure) {
            setCopyStatus('No se pudo copiar: ' + (failure?.message || String(failure)));
        } finally {
            setCopying(false);
        }
    }

    return (
        <dialog
            ref={dialogRef}
            className="file-operation-error-dialog"
            role="alertdialog"
            aria-labelledby="FileOperationErrorTitle"
            aria-describedby="FileOperationErrorMessage"
            onCancel={(event) => {
                event.preventDefault();
                onClose?.();
            }}
            onClick={(event) => {
                if (event.target === dialogRef.current) onClose?.();
            }}
        >
            <header>
                <div>
                    <strong id="FileOperationErrorTitle">{error?.title || 'Error en operación de archivos'}</strong>
                    <span>{error?.operation || 'Cut/Paste'}</span>
                </div>
                <button type="button" aria-label="Cerrar" onClick={onClose}>×</button>
            </header>
            <div className="file-operation-error-content">
                <p id="FileOperationErrorMessage">{error?.message || 'La operación no se pudo completar.'}</p>
                <details open>
                    <summary>Traceback técnico</summary>
                    <pre>{error?.traceback || 'No hay traceback disponible.'}</pre>
                </details>
                {copyStatus && <div className="file-operation-error-copy-status" role="status" aria-live="polite">{copyStatus}</div>}
            </div>
            <footer>
                <button type="button" onClick={onClose}>Cerrar</button>
                <button type="button" className="is-primary" disabled={copying || !error?.traceback}
                    onClick={() => void copyTraceback()}>
                    {copying ? 'Copiando…' : 'Copiar traceback'}
                </button>
            </footer>
        </dialog>
    );
}
