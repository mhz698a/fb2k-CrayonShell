import { useEffect, useRef } from 'react';

export default function EnumerationOrderDecisionDialog({
    open = false,
    fileName = '',
    canRemove = false,
    removeReason = '',
    onKeep,
    onRemove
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
                onKeep?.();
            }}
            onClick={(event) => {
                if (event.target === dialogRef.current) onKeep?.();
            }}
        >
            <div className="enumeration-order-decision-layout">
                <header>
                    <div>
                        <strong id="EnumerationOrderDecisionTitle">La pista tiene enumeración</strong>
                        <span>{fileName}</span>
                    </div>
                    <button type="button" aria-label="Conservar enumeración" onClick={onKeep}>×</button>
                </header>

                <div className="enumeration-order-decision-content">
                    <p>
                        Has cambiado la posición de esta pista en la playlist. ¿Deseas conservar
                        la numeración actual de los archivos o quitar la enumeración de toda la carpeta?
                    </p>
                    {!canRemove && removeReason && (
                        <p className="enumeration-order-decision-note">{removeReason}</p>
                    )}
                </div>

                <footer>
                    <button type="button" onClick={onKeep}>Conservar enumeración</button>
                    <button
                        type="button"
                        className="is-primary"
                        disabled={!canRemove}
                        title={!canRemove ? removeReason : 'Abrir la vista previa para quitar la numeración de la carpeta.'}
                        onClick={onRemove}
                    >
                        Quitar enumeración
                    </button>
                </footer>
            </div>
        </dialog>
    );
}
