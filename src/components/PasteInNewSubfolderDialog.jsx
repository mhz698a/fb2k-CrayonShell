import { useEffect, useMemo, useRef, useState } from 'react';
import { validateSubfolderName } from '../features/folderOperations/verboseFolderName.js';
import '../styles/paste-new-subfolder-dialog.css';

function getDirectoryKey(directory) {
    return String(directory?.id || (
        String(directory?.rootId || '') + '::' + String(directory?.pathId || '')
    ));
}

function getDirectoryName(directory) {
    return String(directory?.absolutePath || '').replace(/[\\/]+$/, '').split(/[\\/]/).pop() || '';
}

function getParentDirectory(path) {
    const value = String(path || '').replace(/\//g, '\\\\').replace(/[\\\\]+$/, '');
    const separator = value.lastIndexOf('\\\\');
    return separator >= 0 ? value.slice(0, separator + 1) : '';
}

function isNativeWindowsDirectory(path) {
    return /^[a-z]:\\\\/i.test(path) || /^\\\\\\\\[^\\\\]+\\\\[^\\\\]+/i.test(path);
}

export default function PasteInNewSubfolderDialog({
    open = false,
    directories = [],
    cutCount = 0,
    busy = false,
    error = '',
    onClose,
    onSubmit
}) {
    const dialogRef = useRef(null);
    const candidates = useMemo(() => (
        (Array.isArray(directories) ? directories : [])
            .filter((directory) => (
                directory?.absolutePath
                && directory?.rootId != null
                && directory?.pathId != null
                && Number(directory.trackCount) > 0
            ))
            .slice()
            .sort((left, right) => String(left.absolutePath).localeCompare(
                String(right.absolutePath),
                'es',
                { sensitivity: 'base', numeric: true }
            ))
    ), [directories]);

    const [directoryId, setDirectoryId] = useState('');
    const [folderName, setFolderName] = useState('');
    const selectedDirectory = useMemo(
        () => candidates.find((directory) => getDirectoryKey(directory) === directoryId) || null,
        [candidates, directoryId]
    );

    useEffect(() => {
        if (!open) return;
        setDirectoryId(candidates.length === 1 ? getDirectoryKey(candidates[0]) : '');
        setFolderName('');
    }, [open, candidates]);

    useEffect(() => {
        const dialog = dialogRef.current;
        if (!dialog) return;
        if (open && !dialog.open) dialog.showModal();
        else if (!open && dialog.open) dialog.close();
    }, [open]);

    const plan = useMemo(() => {
        if (!selectedDirectory) return { error: 'Selecciona la subcarpeta física de origen.' };
        const sourcePath = String(selectedDirectory.absolutePath || '').trim();
        if (!isNativeWindowsDirectory(sourcePath)) {
            return { error: 'La subcarpeta no tiene una ruta nativa de Windows válida.' };
        }
        let name;
        try {
            name = validateSubfolderName(folderName);
        } catch (failure) {
            return { error: failure?.message || String(failure) };
        }
        const parentPath = getParentDirectory(sourcePath);
        if (!parentPath) return { error: 'No se pudo resolver la carpeta padre de la subcarpeta seleccionada.' };
        const destinationDirectory = parentPath + name;
        if (destinationDirectory.length > 259) {
            return { error: 'La ruta de destino supera el límite de 259 caracteres.' };
        }
        return { parentPath, destinationDirectory };
    }, [selectedDirectory, folderName]);

    function submit(event) {
        event.preventDefault();
        if (busy || !plan.destinationDirectory || !selectedDirectory) return;
        onSubmit?.({
            directory: selectedDirectory,
            folderName: folderName.trim(),
            destinationDirectory: plan.destinationDirectory
        });
    }

    return (
        <dialog
            ref={dialogRef}
            className="paste-new-subfolder-dialog"
            aria-labelledby="PasteNewSubfolderTitle"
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
                        <strong id="PasteNewSubfolderTitle">Paste in new subfolder</strong>
                        <span>Crear una carpeta hermana y mover ahí los archivos de Cut Selection.</span>
                    </div>
                    <button type="button" aria-label="Cerrar" onClick={onClose} disabled={busy}>×</button>
                </header>

                <div className="paste-new-subfolder-content">
                    {candidates.length > 1 && (
                        <label className="paste-new-subfolder-field">
                            <span>Subcarpeta de referencia</span>
                            <select
                                value={directoryId}
                                onChange={(event) => setDirectoryId(event.currentTarget.value)}
                                disabled={busy}
                                required
                            >
                                <option value="">Selecciona la ruta física…</option>
                                {candidates.map((directory) => (
                                    <option key={getDirectoryKey(directory)} value={getDirectoryKey(directory)}>
                                        {String(directory.yearLabel || directory.yearValue || 'Sin año')}
                                        {' / '}
                                        {String(directory.subfolderLabel || getDirectoryName(directory))}
                                        {' — '}
                                        {directory.absolutePath}
                                    </option>
                                ))}
                            </select>
                        </label>
                    )}

                    {selectedDirectory && (
                        <div className="paste-new-subfolder-path">
                            <span>Subcarpeta seleccionada</span>
                            <code>{selectedDirectory.absolutePath}</code>
                        </div>
                    )}

                    <label className="paste-new-subfolder-field">
                        <span>Nombre de la nueva subcarpeta</span>
                        <input
                            autoFocus
                            value={folderName}
                            onChange={(event) => setFolderName(event.currentTarget.value)}
                            disabled={busy}
                            maxLength={255}
                            placeholder="Nombre de carpeta"
                            required
                        />
                    </label>

                    {plan.destinationDirectory && (
                        <div className="paste-new-subfolder-path">
                            <span>Destino</span>
                            <code>{plan.destinationDirectory}</code>
                        </div>
                    )}

                    <p className="paste-new-subfolder-hint">
                        Se creará al mismo nivel que la subcarpeta seleccionada. Si ya existe, solo se reutilizará
                        cuando esté vacía. No se combinarán archivos ni se eliminarán carpetas preexistentes.
                    </p>
                    <p className="paste-new-subfolder-selection">
                        Cut Selection: {Number(cutCount) || 0} {Number(cutCount) === 1 ? 'archivo físico' : 'archivos físicos'}.
                    </p>
                    {plan.error && <p className="paste-new-subfolder-error" role="alert">{plan.error}</p>}
                    {error && <p className="paste-new-subfolder-error" role="alert">{error}</p>}
                </div>

                <footer>
                    <button type="button" onClick={onClose} disabled={busy}>Cancelar</button>
                    <button type="submit" className="is-primary" disabled={busy || !plan.destinationDirectory || cutCount < 1}>
                        {busy ? 'Moviendo…' : 'Create and Paste'}
                    </button>
                </footer>
            </form>
        </dialog>
    );
}
