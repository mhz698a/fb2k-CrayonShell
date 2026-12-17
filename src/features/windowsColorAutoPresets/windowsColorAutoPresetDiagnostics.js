const STORAGE_KEY = 'crayonshell.windowsColorAutoPresets.diagnostics.v1';
const MAX_EVENTS = 240;
const MAX_DETAIL_DEPTH = 5;
const MAX_DETAIL_ARRAY_ITEMS = MAX_EVENTS;
const SENSITIVE_KEY_PATTERN = /(^path$|token|authorization|secret|password|descriptor|file.?path|folder.?path|full.?path|base.?url|profile.?path|command.?line|credential)/i;
const WINDOWS_PATH_PATTERN = /(?:[A-Za-z]:\\|\\\\)[^\r\n"'<>]+/g;
const URL_PATTERN = /\bhttps?:\/\/[^\s"'<>]+/gi;
const TOKEN_PATTERN = /\b[A-Za-z0-9_-]{43}\b/g;

function getStorage(storageOverride) {
    if (storageOverride !== undefined) return storageOverride;
    try {
        return globalThis.localStorage || null;
    } catch {
        return null;
    }
}

function sanitizeText(value) {
    return String(value)
        .replace(WINDOWS_PATH_PATTERN, '[ruta omitida]')
        .replace(URL_PATTERN, '[URL omitida]')
        .replace(TOKEN_PATTERN, '[credencial omitida]')
        .slice(0, 1600);
}

export function sanitizeWindowsColorDiagnosticValue(value, depth = 0) {
    if (depth > MAX_DETAIL_DEPTH) return '[profundidad omitida]';
    if (value === null || value === undefined) return value ?? null;
    if (typeof value === 'string') return sanitizeText(value);
    if (typeof value === 'number') return Number.isFinite(value) ? value : String(value);
    if (typeof value === 'boolean') return value;
    if (typeof value !== 'object') return sanitizeText(value);
    if (Array.isArray(value)) {
        return value.slice(0, MAX_DETAIL_ARRAY_ITEMS).map((item) =>
            sanitizeWindowsColorDiagnosticValue(item, depth + 1)
        );
    }

    const result = {};
    for (const [key, item] of Object.entries(value).slice(0, 60)) {
        if (SENSITIVE_KEY_PATTERN.test(key)) continue;
        result[key] = sanitizeWindowsColorDiagnosticValue(item, depth + 1);
    }
    return result;
}

function parseSavedState(raw) {
    if (!raw) return { enabled: false, events: [], nextId: 1 };
    try {
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)
            || parsed.version !== 1 || typeof parsed.enabled !== 'boolean'
            || !Array.isArray(parsed.events)) {
            return { enabled: false, events: [], nextId: 1 };
        }
        const events = parsed.events.slice(-MAX_EVENTS).map((event, index) => ({
            id: Number.isSafeInteger(event?.id) ? event.id : index + 1,
            timestamp: typeof event?.timestamp === 'string'
                ? event.timestamp : new Date(0).toISOString(),
            event: sanitizeText(event?.event || 'diagnostic-event'),
            details: sanitizeWindowsColorDiagnosticValue(event?.details || {})
        }));
        const largestId = events.reduce((largest, event) => Math.max(largest, event.id), 0);
        return {
            enabled: parsed.enabled,
            events,
            nextId: Math.max(largestId + 1, Number(parsed.nextId) || 1)
        };
    } catch {
        return { enabled: false, events: [], nextId: 1 };
    }
}

export function createWindowsColorAutoPresetDiagnostics({
    storage: storageOverride,
    now = () => new Date()
} = {}) {
    const storage = getStorage(storageOverride);
    let saved;
    try {
        saved = parseSavedState(storage?.getItem(STORAGE_KEY));
    } catch {
        saved = { enabled: false, events: [], nextId: 1 };
    }
    let enabled = saved.enabled;
    let events = saved.events;
    let nextId = saved.nextId;
    const listeners = new Set();

    function getTimestamp() {
        const value = now();
        const date = value instanceof Date ? value : new Date(value);
        return Number.isNaN(date.getTime()) ? new Date().toISOString() : date.toISOString();
    }

    function persist() {
        try {
            storage?.setItem?.(STORAGE_KEY, JSON.stringify({
                version: 1,
                enabled,
                nextId,
                events
            }));
            return true;
        } catch {
            return false;
        }
    }

    function getSnapshot() {
        return {
            enabled,
            events: events.map((event) => ({
                ...event,
                details: sanitizeWindowsColorDiagnosticValue(event.details)
            })),
            maxEvents: MAX_EVENTS,
            persisted: Boolean(storage && typeof storage.setItem === 'function')
        };
    }

    function notify() {
        const snapshot = getSnapshot();
        for (const listener of listeners) {
            try {
                listener(snapshot);
            } catch (error) {
                console.error('[Windows Color Auto Presets] Error notificando el registro diagnóstico.', error);
            }
        }
    }

    function subscribe(listener) {
        if (typeof listener !== 'function') {
            throw new TypeError('El suscriptor del registro diagnóstico debe ser una función.');
        }
        listeners.add(listener);
        return () => listeners.delete(listener);
    }

    function record(event, details = {}) {
        if (!enabled) return null;
        const entry = Object.freeze({
            id: nextId++,
            timestamp: getTimestamp(),
            event: sanitizeText(event || 'diagnostic-event'),
            details: sanitizeWindowsColorDiagnosticValue(details)
        });
        events = [...events, entry].slice(-MAX_EVENTS);
        persist();
        notify();
        return { ...entry };
    }

    function setEnabled(value) {
        const next = value === true;
        if (next === enabled) return getSnapshot();
        enabled = next;
        if (enabled) {
            record('diagnostics-enabled', {
                source: 'settings.windows-color-auto-presets',
                maxEvents: MAX_EVENTS
            });
        } else {
            const entry = Object.freeze({
                id: nextId++,
                timestamp: getTimestamp(),
                event: 'diagnostics-disabled',
                details: { source: 'settings.windows-color-auto-presets' }
            });
            events = [...events, entry].slice(-MAX_EVENTS);
            persist();
            notify();
        }
        return getSnapshot();
    }

    function clear() {
        events = [];
        persist();
        if (enabled) record('diagnostics-cleared', { source: 'settings.windows-color-auto-presets' });
        else notify();
        return getSnapshot();
    }

    return Object.freeze({
        getSnapshot,
        subscribe,
        record,
        setEnabled,
        clear,
        storageKey: STORAGE_KEY
    });
}

export const windowsColorAutoPresetDiagnostics =
    createWindowsColorAutoPresetDiagnostics();
