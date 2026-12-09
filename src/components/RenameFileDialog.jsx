import { useEffect, useMemo, useRef, useState } from 'react';
import { buildRenameTarget, getNativeFileNameParts } from '../features/fileOperations/fileName.js';

export default function RenameFileDialog({
    open = false,
    item = null,
    busy = false,
    error = '',
    onClose,
    onSubmit
}) {
    const dialogRef = useRef(null);
    const [baseName, setBaseName] = useState('');
    const path = String(item?.absolutePath || item?.path || '');
    const parts = useMemo(() => {
        try { return getNativeFileNameParts(path); } catch { return null; }
    }, [path]);
    const plan = useMemo(() => {
        if (!parts) return { error: 'La pista no tiene una ruta local válida.' };
        try { return { value: buildRenameTarget(path, baseName) }; }
        catch (failure) { return { error: failure?.message || String(failure) }; }
    }, [path, baseName, parts]);

    useEffect(() => {
        if (!open) return;
        setBaseName(parts?.baseName || '');
    }, [open, path, parts?.baseName]);

    useEffect(() => {
        const dialog = dialogRef.current;
        if (!dialog) return;
        if (open && !dialog.open) dialog.showModal();
        else if (!open && dialog.open) dialog.close();
    }, [open]);

    function submit(event) {
        event.preventDefault();
        if (busy || !plan.value) return;
        onSubmit?.(plan.value);
    }

    return (
        <dialog
            ref={dialogRef}
            className="rename-file-dialog"
            aria-labelledby="RenameFileDialogTitle"
            onCancel={(event) => {
                event.preventDefault();
                if (!busy) onClose?.();
            }}
            onClick={(event) => {
                if (event.target === dialogRef.current && !busy) onClose?.();
            }}
        >
            <form onSubmit={submit}>
                <header>
                    <div>
                        <strong id="RenameFileDialogTitle">Rename File</strong>
                        <span>El archivo conservará su extensión original.</span>
                    </div>
                    <button type="button" aria-label="Cerrar" onClick={onClose} disabled={busy}>×</button>
                </header>
                <div className="rename-file-dialog-content">
                    <label>
                        <span>Nombre</span>
                        <input
                            autoFocus
                            value={baseName}
                            onChange={(event) => setBaseName(event.currentTarget.value)}
                            disabled={busy || !parts}
                            maxLength={255}
                        />
                    </label>
                    <div className="rename-file-extension">
                        <span>Extensión</span>
                        <code>{parts?.extension || '(sin extensión)'}</code>
                    </div>
                    <div className="rename-file-preview">
                        <span>Nombre resultante</span>
                        <code>{plan.value?.newName || '—'}</code>
                    </div>
                    {!busy && plan.error && <p className="rename-file-error" role="alert">{plan.error}</p>}
                    {error && <p className="rename-file-error" role="alert">{error}</p>}
                </div>
                <footer>
                    <button type="button" onClick={onClose} disabled={busy}>Cancelar</button>
                    <button type="submit" className="is-primary" disabled={busy || !plan.value}>
                        {busy ? 'Renombrando…' : 'Renombrar'}
                    </button>
                </footer>
            </form>
        </dialog>
    );
}
