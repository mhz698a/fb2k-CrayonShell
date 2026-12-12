function formatUnknownError(error) {
    if (error instanceof Error) return error;
    if (error && typeof error === 'object') {
        const normalized = new Error(String(error.message || error.error || 'Error no identificado.'));
        if (error.name) normalized.name = String(error.name);
        if (error.stack) normalized.stack = String(error.stack);
        if (error.code) normalized.code = String(error.code);
        if (error.reason) normalized.reason = String(error.reason);
        if (error.details) normalized.details = error.details;
        if (error.cause) normalized.cause = error.cause;
        if (error.rollbackError) normalized.rollbackError = error.rollbackError;
        return normalized;
    }
    return new Error(String(error || 'Error no identificado.'));
}

function redactDiagnosticValue(value, key = '', depth = 0) {
    if (/token|authorization|password|secret|credential/i.test(key)) return '[REDACTED]';
    if (depth > 6) return '[MAX_DEPTH]';
    if (value instanceof Error) {
        return {
            name: value.name,
            message: value.message,
            code: value.code || undefined,
            stack: value.stack || undefined
        };
    }
    if (Array.isArray(value)) {
        return value.map((item) => redactDiagnosticValue(item, '', depth + 1));
    }
    if (value && typeof value === 'object') {
        return Object.fromEntries(Object.entries(value).map(([childKey, childValue]) => [
            childKey,
            redactDiagnosticValue(childValue, childKey, depth + 1)
        ]));
    }
    if (typeof value === 'string') return value;
    if (typeof value === 'number' || typeof value === 'boolean' || value === null) return value;
    return String(value);
}

function appendErrorChain(lines, error, label = 'Error', seen = new Set()) {
    if (!error || seen.has(error)) return;
    const normalized = formatUnknownError(error);
    seen.add(error);
    lines.push(label + ': ' + normalized.name);
    lines.push('Mensaje: ' + normalized.message);
    if (normalized.code) lines.push('Código: ' + String(normalized.code));
    if (normalized.reason) lines.push('Motivo: ' + String(normalized.reason));
    if (normalized.stack) lines.push('Stack:\n' + normalized.stack);
    if (normalized.details) {
        lines.push('Detalles:');
        try {
            lines.push(JSON.stringify(redactDiagnosticValue(normalized.details), null, 2));
        } catch (serializationError) {
            lines.push('No se pudieron serializar los detalles: '
                + String(serializationError?.message || serializationError));
        }
    }
    if (normalized.cause) {
        lines.push('');
        appendErrorChain(lines, normalized.cause, 'Causa', seen);
    }
    if (normalized.rollbackError) {
        lines.push('');
        appendErrorChain(lines, normalized.rollbackError, 'Error durante rollback', seen);
    }
}

export function buildFileOperationTraceback({
    operation = 'File operation',
    error,
    context = {},
    timestamp = new Date().toISOString(),
    url = ''
} = {}) {
    const normalized = formatUnknownError(error);
    const lines = [
        'CrayonShell — Traceback de operación',
        'Fecha UTC: ' + String(timestamp),
        'Operación: ' + String(operation),
        'URL: ' + String(url || 'No disponible'),
        ''
    ];

    appendErrorChain(lines, normalized);
    lines.push('');
    lines.push('Contexto:');
    try {
        lines.push(JSON.stringify(redactDiagnosticValue(context), null, 2));
    } catch (serializationError) {
        lines.push('No se pudo serializar el contexto: ' + String(serializationError?.message || serializationError));
    }

    return lines.join('\n');
}

export async function copyFileOperationTraceback(text, options = {}) {
    const value = String(text || '');
    if (!value) throw new TypeError('No hay un traceback para copiar.');

    const writeSystemClipboard = options.writeSystemClipboard;
    if (typeof writeSystemClipboard === 'function') {
        try {
            await writeSystemClipboard(value);
            return true;
        } catch {
            // Try the browser clipboard and then the legacy WebView clipboard path.
        }
    }

    const clipboard = options.clipboard ?? globalThis.navigator?.clipboard;
    if (clipboard && typeof clipboard.writeText === 'function') {
        try {
            await clipboard.writeText(value);
            return true;
        } catch {
            // The host may block Clipboard API access; try execCommand below.
        }
    }

    const documentObject = options.document ?? globalThis.document;
    if (!documentObject?.createElement || !documentObject?.body) {
        throw new Error('El portapapeles no está disponible en este entorno.');
    }

    const textarea = documentObject.createElement('textarea');
    textarea.value = value;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    textarea.style.pointerEvents = 'none';
    documentObject.body.appendChild(textarea);
    try {
        textarea.focus();
        textarea.select();
        if (!documentObject.execCommand('copy')) {
            throw new Error('El navegador rechazó la operación de copia.');
        }
    } finally {
        textarea.remove();
    }
    return true;
}
