import { useEffect, useId, useRef } from 'react';

export default function ConfirmationDialog({
    request = null,
    onCancel,
    onConfirm
}) {
    const dialogRef = useRef(null);
    const cancelButtonRef = useRef(null);
    const cancelHandlerRef = useRef(onCancel);
    const confirmHandlerRef = useRef(onConfirm);
    const titleId = useId();
    const messageId = useId();

    cancelHandlerRef.current = onCancel;
    confirmHandlerRef.current = onConfirm;

    useEffect(() => {
        const dialog = dialogRef.current;
        if (!dialog) return undefined;

        if (!request) {
            if (dialog.open) dialog.close();
            return undefined;
        }

        const previousFocus = document.activeElement;
        if (!dialog.open) dialog.showModal();
        cancelButtonRef.current?.focus();

        function handleKeyDown(event) {
            if (event.key === 'Escape') {
                event.preventDefault();
                if (!request.busy) cancelHandlerRef.current?.();
                return;
            }
            if (event.key !== 'Tab' || !dialogRef.current) return;

            const controls = Array.from(dialogRef.current.querySelectorAll(
                'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])'
            )).filter((element) => element.getAttribute('aria-hidden') !== 'true');

            if (controls.length === 0) {
                event.preventDefault();
                dialogRef.current.focus();
                return;
            }

            const first = controls[0];
            const last = controls[controls.length - 1];
            if (event.shiftKey && document.activeElement === first) {
                event.preventDefault();
                last.focus();
            } else if (!event.shiftKey && document.activeElement === last) {
                event.preventDefault();
                first.focus();
            }
        }

        document.addEventListener('keydown', handleKeyDown);
        return () => {
            document.removeEventListener('keydown', handleKeyDown);
            if (dialog.open) dialog.close();
            // Restore focus to the control that opened the confirmation, which
            // may belong to another still-open CrayonShell modal.
            if (previousFocus?.isConnected) previousFocus.focus();
        };
    }, [request]);

    if (!request) return null;

    const busy = request.busy === true;

    return (
        <dialog
            ref={dialogRef}
            className="confirmation-dialog"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby={titleId}
            aria-describedby={messageId}
            onCancel={(event) => {
                event.preventDefault();
                if (!busy) cancelHandlerRef.current?.();
            }}
            onClick={(event) => {
                if (event.target === dialogRef.current && !busy) {
                    cancelHandlerRef.current?.();
                }
            }}
        >
            <header className="confirmation-dialog-heading">
                <strong id={titleId}>{request.title || 'Confirmar acción'}</strong>
                <button
                    type="button"
                    aria-label="Cerrar"
                    disabled={busy}
                    onClick={() => cancelHandlerRef.current?.()}
                >
                    ×
                </button>
            </header>

            <div className="confirmation-dialog-body">
                <p id={messageId}>{request.message || '¿Deseas continuar?'}</p>
                {request.details && <code>{request.details}</code>}
            </div>

            <footer className="confirmation-dialog-footer">
                <button
                    ref={cancelButtonRef}
                    type="button"
                    disabled={busy}
                    onClick={() => cancelHandlerRef.current?.()}
                >
                    {request.cancelLabel || 'Cancelar'}
                </button>
                <button
                    type="button"
                    className={request.danger === true ? 'is-danger' : 'is-primary'}
                    disabled={busy}
                    onClick={() => confirmHandlerRef.current?.()}
                >
                    {busy ? 'Procesando…' : (request.confirmLabel || 'Confirmar')}
                </button>
            </footer>
        </dialog>
    );
}
