import { useEffect, useRef } from 'react';
import '../styles/duplicate-enumeration-dialog.css';

export default function DuplicateEnumerationDialog({
    open = false,
    folderPath = '',
    groups = [],
    onClose
}) {
    const dialogRef = useRef(null);

    useEffect(() => {
        const dialog = dialogRef.current;
        if (!dialog) return undefined;

        if (open && !dialog.open) dialog.showModal();
        else if (!open && dialog.open) dialog.close();

        return undefined;
    }, [open]);

    const close = () => onClose?.();

    return (
        <dialog
            ref={dialogRef}
            className="duplicate-enumeration-dialog"
            aria-labelledby="DuplicateEnumerationTitle"
            onCancel={(event) => {
                event.preventDefault();
                close();
            }}
            onClick={(event) => {
                if (event.target === event.currentTarget) close();
            }}
        >
            <div className="duplicate-enumeration-layout">
                <header>
                    <div>
                        <strong id="DuplicateEnumerationTitle">Enumeraciones duplicadas</strong>
                        <span>{groups.length} número(s) repetido(s) en esta carpeta</span>
                    </div>
                    <button type="button" aria-label="Cerrar" onClick={close}>×</button>
                </header>

                <div className="duplicate-enumeration-content">
                    <p>
                        Estos archivos comparten el mismo número de enumeración.
                        Corrige manualmente sus nombres para que cada archivo tenga un número único.
                        Esta herramienta no modifica ningún archivo.
                    </p>
                    <div className="duplicate-enumeration-folder">
                        <strong>Carpeta analizada</strong>
                        <code>{folderPath || 'Ruta no disponible'}</code>
                    </div>

                    {groups.length === 0 ? (
                        <p className="duplicate-enumeration-empty">No hay enumeraciones duplicadas.</p>
                    ) : groups.map((group) => (
                        <section className="duplicate-enumeration-group" key={group.number}>
                            <div className="duplicate-enumeration-group-heading">
                                <strong>Enumeración {String(group.number).padStart(2, '0')}.</strong>
                                <span>{group.files.length} archivos</span>
                            </div>
                            <ul>
                                {group.files.map((file) => (
                                    <li key={file.path}>
                                        <strong>{file.fileName}</strong>
                                        <code>{file.path}</code>
                                        {file.playlistRows?.length > 0 && (
                                            <span>Fila(s) de playlist: {file.playlistRows.join(', ')}</span>
                                        )}
                                    </li>
                                ))}
                            </ul>
                        </section>
                    ))}
                </div>

                <footer>
                    <span>Después de corregir los nombres, vuelve a abrir el menú contextual para actualizar el análisis.</span>
                    <button type="button" onClick={close}>Cerrar</button>
                </footer>
            </div>
        </dialog>
    );
}
