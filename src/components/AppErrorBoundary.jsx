import { Component } from 'react';

function normalizeError(value, fallback) {
    if (value instanceof Error) return value;
    if (value && typeof value === 'object') {
        const message = value.message || value.reason || fallback;
        const error = new Error(String(message));
        if (value.name) error.name = String(value.name);
        if (value.stack) error.stack = String(value.stack);
        error.code = value.code;
        error.operation = value.operation;
        return error;
    }
    return new Error(String(value || fallback));
}

function isArtworkRelatedFailure(error) {
    const details = [
        error?.message,
        error?.stack,
        error?.code,
        error?.operation
    ].filter(Boolean).join(' ').slice(0, 5000).toLowerCase();

    return /artwork|artwork\.js|getArtworkForTrack|inspectTrackFrontCover|showAudioArtwork|refreshArtworkForCurrentTrack|copyPlaylistArtwork|application\/octet-stream|image.*(decode|load|resource)/i.test(details);
}

function describeFailedMediaResource(target) {
    const tagName = String(target?.tagName || 'MEDIA').toUpperCase();
    const rawSource = target?.currentSrc || target?.src || '';
    const source = String(rawSource).startsWith('data:')
        ? String(rawSource).split(',', 1)[0] + ',[contenido omitido]'
        : String(rawSource).slice(0, 500);
    return { tagName, source };
}

async function copyTextToClipboard(text) {
    try {
        if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(text);
            return;
        }
    } catch {
        // Continue with the legacy clipboard path used by embedded WebView hosts.
    }

    if (typeof document === 'undefined') {
        throw new Error('El portapapeles no está disponible en este entorno.');
    }

    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    textarea.style.pointerEvents = 'none';
    document.body.appendChild(textarea);

    try {
        textarea.focus();
        textarea.select();
        const copied = document.execCommand('copy');
        if (!copied) {
            throw new Error('El navegador rechazó la operación de copia.');
        }
    } finally {
        textarea.remove();
    }
}

export default class AppErrorBoundary extends Component {
    constructor(props) {
        super(props);
        this.state = {
            error: null,
            source: '',
            sourceFile: '',
            lineNumber: null,
            columnNumber: null,
            componentStack: '',
            copying: false,
            copyStatus: ''
        };
    }

    static getDerivedStateFromError(error) {
        return { error: normalizeError(error, 'Error desconocido de React.') };
    }

    componentDidMount() {
        if (this.props.captureGlobalErrors === false) return;
        window.addEventListener('error', this.handleWindowError, true);
        window.addEventListener('unhandledrejection', this.handleUnhandledRejection);
    }

    componentWillUnmount() {
        if (this.props.captureGlobalErrors === false) return;
        window.removeEventListener('error', this.handleWindowError, true);
        window.removeEventListener('unhandledrejection', this.handleUnhandledRejection);
    }

    componentDidCatch(error, info) {
        console.error('[CrayonShell][runtime] React render failure', error, info?.componentStack || '');
        this.setState({
            error: normalizeError(error, 'Error desconocido de React.'),
            source: 'React render',
            componentStack: info?.componentStack || ''
        });
    }

    handleWindowError = (event) => {
        const targetTag = String(event.target?.tagName || '').toUpperCase();
        if (['IMG', 'VIDEO', 'AUDIO'].includes(targetTag)) {
            // Media element load/decode failures are handled by their local
            // onError handlers. They must never replace the application UI.
            console.warn('[CrayonShell][resource] Media resource failed to load', describeFailedMediaResource(event.target));
            return;
        }

        const error = normalizeError(
            event.error,
            event.message || 'Se produjo un error JavaScript no controlado.'
        );
        this.captureRuntimeError(error, {
            source: 'window.error',
            sourceFile: event.filename || '',
            lineNumber: Number.isFinite(event.lineno) && event.lineno > 0 ? event.lineno : null,
            columnNumber: Number.isFinite(event.colno) && event.colno > 0 ? event.colno : null
        });
    };

    handleUnhandledRejection = (event) => {
        const error = normalizeError(
            event.reason,
            'Se produjo una promesa rechazada sin controlar.'
        );
        if (isArtworkRelatedFailure(error)) {
            // Artwork requests are recoverable: keep the failure diagnostic,
            // but let the viewer/properties component render its local fallback.
            event.preventDefault();
            console.warn('[CrayonShell][runtime] Non-fatal artwork failure', error);
            return;
        }
        this.captureRuntimeError(error, { source: 'unhandledrejection' });
    };

    captureRuntimeError(error, details = {}) {
        console.error('[CrayonShell][runtime] Unhandled runtime failure', error, details);
        this.setState((state) => state.error ? null : { error, ...details });
    }

    handleRetrySection = () => {
        this.setState({
            error: null,
            source: '',
            sourceFile: '',
            lineNumber: null,
            columnNumber: null,
            componentStack: '',
            copying: false,
            copyStatus: ''
        });
    };

    buildErrorReport() {
        const {
            error,
            source,
            sourceFile,
            lineNumber,
            columnNumber,
            componentStack
        } = this.state;

        const details = [
            'CrayonShell — Información del error',
            `Fecha UTC: ${new Date().toISOString()}`,
            `URL: ${window.location.href}`,
            `Origen: ${source || 'No identificado'}`,
            `Tipo: ${error?.name || 'Error'}`,
            `Mensaje: ${error?.message || 'Error desconocido'}`
        ];

        if (sourceFile) details.push(`Archivo: ${sourceFile}`);
        if (lineNumber !== null) details.push(`Línea: ${lineNumber}`);
        if (columnNumber !== null) details.push(`Columna: ${columnNumber}`);
        if (error?.stack) details.push(`Stack:
${error.stack}`);
        if (componentStack) details.push(`Pila de componentes React:
${componentStack}`);

        return details.join('\n\n');
    }

    handleCopyErrorInfo = async () => {
        this.setState({ copying: true, copyStatus: '' });

        try {
            await copyTextToClipboard(this.buildErrorReport());
            this.setState({ copyStatus: 'Información del error copiada.' });
        } catch (error) {
            console.error('[CrayonShell][runtime] Could not copy error information.', error);
            this.setState({ copyStatus: 'No se pudo copiar. Selecciona y copia el texto manualmente.' });
        } finally {
            this.setState({ copying: false });
        }
    };

    render() {
        if (this.state.error) {
            const { error, componentStack, copying, copyStatus } = this.state;
            const diagnosticDetails = [
                error.stack || '',
                componentStack ? `Pila de componentes React:\n${componentStack}` : ''
            ].filter(Boolean).join('\n\n');

            if (this.props.fallbackMessage) {
                return (
                    <section className="app-section-failure" role="alert">
                        <strong>{this.props.fallbackTitle || 'Esta sección no está disponible'}</strong>
                        <span>{this.props.fallbackMessage}</span>
                        <details>
                            <summary>Detalles del error</summary>
                            <pre>{diagnosticDetails || error.message || 'Error desconocido'}</pre>
                        </details>
                        <button type="button" onClick={this.handleRetrySection}>
                            Reintentar sección
                        </button>
                    </section>
                );
            }

            return (
                <main className="app-runtime-failure" role="alert">
                    <section className="app-runtime-failure-panel">
                        <h1>CrayonShell no pudo continuar</h1>
                        <p>Se produjo un error durante la ejecución de la interfaz.</p>
                        <strong>{error.message || 'Error desconocido'}</strong>
                        {diagnosticDetails && <pre>{diagnosticDetails}</pre>}
                        <button
                            type="button"
                            onClick={this.handleCopyErrorInfo}
                            disabled={copying}
                        >
                            {copying ? 'Copiando…' : 'Copiar información del error'}
                        </button>
                        {copyStatus && <p role="status" aria-live="polite">{copyStatus}</p>}
                        <button type="button" onClick={() => window.location.reload()}>
                            Recargar CrayonShell
                        </button>
                    </section>
                </main>
            );
        }

        return this.props.children;
    }
}
