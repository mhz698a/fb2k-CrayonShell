import { useEffect, useRef } from 'react';

export default function ThemeActionDialog({
    open = false,
    mode = 'input',
    title = 'Administrar tema',
    description = '',
    label = 'Nombre',
    value = '',
    maxLength = 64,
    placeholder = '',
    confirmLabel = 'Aceptar',
    cancelLabel = 'Cancelar',
    danger = false,
    busy = false,
    error = '',
    onCancel,
    onConfirm
}) {
    const dialogRef = useRef(null);
    const inputRef = useRef(null);
    const cancelRef = useRef(onCancel);
    cancelRef.current = onCancel;

    useEffect(() => {
        if (!open) return undefined;

        const previousFocus = document.activeElement;
        const target = mode === 'input' ? inputRef.current : dialogRef.current;
        target?.focus();

        function handleKeyDown(event) {
            if (event.key === 'Escape') {
                event.preventDefault();
                cancelRef.current?.();
                return;
            }
            if (event.key !== 'Tab' || !dialogRef.current) return;

            const items = Array.from(dialogRef.current.querySelectorAll(
                'button:not(:disabled), input:not(:disabled), [tabindex="0"]'
            ));
            if (items.length === 0) {
                event.preventDefault();
                dialogRef.current.focus();
                return;
            }
            const first = items[0];
            const last = items[items.length - 1];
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
            if (previousFocus?.isConnected) previousFocus.focus();
        };
    }, [open, mode]);

    if (!open) return null;

    const handleSubmit = (event) => {
        event.preventDefault();
        if (busy) return;
        onConfirm?.(mode === 'input' ? inputRef.current?.value ?? value : undefined);
    };

    return (
        <div
            className="theme-action-modal-backdrop"
            role="presentation"
            onMouseDown={(event) => {
                if (event.target === event.currentTarget && !busy) onCancel?.();
            }}
        >
            <form
                ref={dialogRef}
                className="theme-action-modal"
                role="dialog"
                aria-modal="true"
                aria-labelledby="ThemeActionModalTitle"
                aria-describedby={description ? 'ThemeActionModalDescription' : undefined}
                tabIndex={-1}
                onSubmit={handleSubmit}
            >
                <header className="theme-action-modal-heading">
                    <strong id="ThemeActionModalTitle">{title}</strong>
                    <button type="button" aria-label="Cerrar" onClick={onCancel} disabled={busy}>×</button>
                </header>

                <div className="theme-action-modal-body">
                    {description && (
                        <p id="ThemeActionModalDescription">{description}</p>
                    )}
                    {mode === 'input' && (
                        <label className="theme-action-modal-field">
                            <span>{label}</span>
                            <input
                                ref={inputRef}
                                type="text"
                                defaultValue={value}
                                placeholder={placeholder}
                                maxLength={maxLength}
                                required
                                disabled={busy}
                            />
                        </label>
                    )}
                    {error && <p className="theme-action-modal-error" role="alert">{error}</p>}
                </div>

                <footer className="theme-action-modal-footer">
                    <button type="button" onClick={onCancel} disabled={busy}>{cancelLabel}</button>
                    <button type="submit" className={danger ? 'is-danger' : 'is-primary'} disabled={busy}>
                        {busy ? 'Procesando…' : confirmLabel}
                    </button>
                </footer>
            </form>
        </div>
    );
}
