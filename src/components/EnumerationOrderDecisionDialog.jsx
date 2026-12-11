import { useEffect, useRef } from 'react';

export default function EnumerationOrderDecisionDialog({
    open = false,
    fileName = '',
    batchCount = 1,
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
                        <strong id="EnumerationOrderDecisionTitle">
                            {Number(batchCount) > 1 ? 'Mover archivos numerados' : 'Mover archivo numerado'}
                        </strong>
                        <span>{Number(batchCount) > 1
                            ? Number(batchCount) + ' archivos en la selección'
                            : fileName}</span>
                    </div>
                    <button type="button" aria-label="Cancelar movimiento" onClick={onCancel}>×</button>
                </header>

                <div className="enumeration-order-decision-content">
                    <p>
                        {Number(batchCount) > 1
                            ? 'Uno o más archivos del lote tienen un prefijo de numeración reconocido. La decisión se aplicará a todos los archivos numerados del lote. ¿Deseas conservar los prefijos o quitarlos?'
                            : 'Vas a mover este archivo a otra subcarpeta y ya tiene un prefijo de numeración reconocido. ¿Deseas conservar el prefijo o quitarlo del archivo que estás moviendo?'}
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
                        title={!canRemove ? removeReason : Number(batchCount) > 1
                            ? 'Quitar prefijos solo de los archivos numerados de esta selección.'
                            : 'Quitar el prefijo solo del archivo movido.'}
                        onClick={onRemove}
                    >
                        Quitar numeración
                    </button>
                </footer>
            </div>
        </dialog>
    );
}
