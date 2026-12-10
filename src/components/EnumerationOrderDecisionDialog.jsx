import { useEffect, useRef } from 'react';

export default function EnumerationOrderDecisionDialog({
    open = false,
    fileName = '',
    canRemove = false,
    removeReason = '',
    onKeep,
    onRemove,
    onCancel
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
            className="enumeration-order-decision-dialog"
            aria-labelledby="EnumerationOrderDecisionTitle"
            onCancel={(event) => {
                event.preventDefault();
                onCancel?.();
            }}
            onClick={(event) => {
                if (event.target === dialogRef.current) onCancel?.();
            }}
        >
            <div className="enumeration-order-decision-layout">
                <header>
                    <div>
                        <strong id="EnumerationOrderDecisionTitle">Mover archivo numerado</strong>
                        <span>{fileName}</span>
                    </div>
                    <button type="button" aria-label="Cancelar movimiento" onClick={onCancel}>×</button>
                </header>

                <div className="enumeration-order-decision-content">
                    <p>
                        Vas a mover este archivo a otra subcarpeta y ya tiene un prefijo de numeración
                        reconocido. ¿Deseas conservar el prefijo o quitarlo del archivo que estás moviendo?
                    </p>
                    {removeReason && (
                        <p className="enumeration-order-decision-note">{removeReason}</p>
                    )}
                </div>

                <footer>
                    <button type="button" onClick={onCancel}>Cancelar movimiento</button>
                    <button type="button" onClick={onKeep}>Conservar numeración</button>
                    <button
                        type="button"
                        className="is-primary"
                        disabled={!canRemove}
                        title={!canRemove ? removeReason : 'Abrir la vista previa para quitar la numeración de la carpeta.'}
                        onClick={onRemove}
                    >
                        Quitar numeración
                    </button>
                </footer>
            </div>
        </dialog>
    );
}
