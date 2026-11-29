const DIAGNOSTIC_ID_PATTERN = /^[a-z0-9](?:[a-z0-9._-]*[a-z0-9])?$/;
const MAX_ID_LENGTH = 64;
const MAX_LABEL_LENGTH = 80;
const MAX_DESCRIPTION_LENGTH = 240;

function normalizeDiagnosticProvider(definition) {
    if (!definition || typeof definition !== 'object' || Array.isArray(definition)) {
        throw new TypeError('La definición de un diagnóstico debe ser un objeto.');
    }

    const id = String(definition.id || '').trim();
    if (!id || id.length > MAX_ID_LENGTH || !DIAGNOSTIC_ID_PATTERN.test(id)) {
        throw new TypeError('El diagnóstico debe tener un ID estable válido.');
    }

    const label = String(definition.label || '').trim();
    if (!label) {
        throw new TypeError('El diagnóstico "' + id + '" debe tener una etiqueta.');
    }

    if (typeof definition.readDiagnostics !== 'function') {
        throw new TypeError('El diagnóstico "' + id + '" debe implementar readDiagnostics().');
    }

    const order = Number(definition.order);
    return Object.freeze({
        id,
        label: label.slice(0, MAX_LABEL_LENGTH),
        description: String(definition.description || '').trim().slice(0, MAX_DESCRIPTION_LENGTH),
        category: String(definition.category || 'general').trim().slice(0, MAX_ID_LENGTH),
        order: Number.isFinite(order) ? order : 0,
        readDiagnostics: definition.readDiagnostics
    });
}

function toMetadata(provider) {
    return Object.freeze({
        id: provider.id,
        label: provider.label,
        description: provider.description,
        category: provider.category,
        order: provider.order
    });
}

/**
 * Runtime diagnostics registry.
 *
 * Diagnostic providers are read-only and intentionally separate from
 * SettingsRegistry: their snapshots must never enter configuration backups.
 */
export function createDiagnosticsRegistry({ now = () => new Date() } = {}) {
    const providers = new Map();
    const listeners = new Set();
    let revision = 0;

    function notify() {
        revision += 1;
        for (const listener of listeners) {
            try {
                listener({ revision });
            } catch (error) {
                console.error('[Diagnostics] Error notificando un cambio del registro.', error);
            }
        }
    }

    function subscribe(listener) {
        if (typeof listener !== 'function') {
            throw new TypeError('El suscriptor del registro de diagnósticos debe ser una función.');
        }
        listeners.add(listener);
        return () => listeners.delete(listener);
    }

    function registerMany(definitions) {
        if (!Array.isArray(definitions) || definitions.length === 0) {
            throw new TypeError('Debe registrarse una lista no vacía de diagnósticos.');
        }

        const staged = definitions.map(normalizeDiagnosticProvider);
        const stagedIds = new Set();

        for (const provider of staged) {
            if (stagedIds.has(provider.id) || providers.has(provider.id)) {
                throw new Error('Ya existe un diagnóstico con el identificador: ' + provider.id);
            }
            stagedIds.add(provider.id);
        }

        staged.forEach((provider) => providers.set(provider.id, provider));
        notify();

        let registered = true;
        return () => {
            if (!registered) return false;
            registered = false;
            let removed = false;
            for (const provider of staged) {
                if (providers.get(provider.id) !== provider) continue;
                providers.delete(provider.id);
                removed = true;
            }
            if (removed) notify();
            return removed;
        };
    }

    function getProvider(id) {
        return providers.get(String(id || '')) || null;
    }

    function getProviders() {
        return Array.from(providers.values())
            .sort((left, right) => left.order - right.order || left.id.localeCompare(right.id))
            .map(toMetadata);
    }

    async function collect(context = {}) {
        const entries = Array.from(providers.values())
            .sort((left, right) => left.order - right.order || left.id.localeCompare(right.id));
        const checkedAt = now();
        const timestamp = checkedAt instanceof Date
            ? checkedAt.toISOString()
            : new Date(checkedAt).toISOString();

        const results = await Promise.all(entries.map(async (provider) => {
            try {
                const data = await provider.readDiagnostics(context);
                return Object.freeze({
                    ...toMetadata(provider),
                    status: 'ready',
                    data,
                    error: null,
                    checkedAt: timestamp
                });
            } catch (error) {
                return Object.freeze({
                    ...toMetadata(provider),
                    status: 'error',
                    data: null,
                    error: error instanceof Error ? error.message : String(error),
                    checkedAt: timestamp
                });
            }
        }));

        return Object.freeze({
            revision,
            checkedAt: timestamp,
            providers: Object.freeze(results)
        });
    }

    return Object.freeze({
        register: (definition) => registerMany([definition]),
        registerMany,
        getProvider,
        getProviders,
        has: (id) => providers.has(String(id || '')),
        subscribe,
        getRevision: () => revision,
        collect
    });
}
