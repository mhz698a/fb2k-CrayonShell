import {
    createSettingsBackup,
    serializeSettingsBackup
} from './settingsBackupService.js';
import {
    applySettingsBackup,
    inspectSettingsBackup
} from './settingsImportService.js';

function assertSettingsRegistry(registry) {
    if (!registry
        || typeof registry.getProvider !== 'function'
        || typeof registry.getProviders !== 'function'
        || typeof registry.getRevision !== 'function'
        || typeof registry.subscribe !== 'function') {
        throw new TypeError('Se requiere un SettingsRegistry válido.');
    }
    return registry;
}

function requireProvider(registry, providerId) {
    const id = String(providerId || '').trim();
    if (!id) {
        throw new TypeError('Se requiere el ID del proveedor de ajustes.');
    }

    const provider = registry.getProvider(id);
    if (!provider) {
        throw new Error('No existe un proveedor de ajustes registrado con el ID "' + id + '".');
    }
    return provider;
}

function cloneSettings(value) {
    if (value === undefined) return null;
    return JSON.parse(JSON.stringify(value));
}

function freezeTree(value) {
    if (!value || typeof value !== 'object' || Object.isFrozen(value)) return value;
    Object.values(value).forEach(freezeTree);
    return Object.freeze(value);
}

/**
 * Creates the application-facing configuration facade.
 *
 * Feature modules continue to own their provider schemas and storage adapters.
 * This service coordinates read/validate/apply operations, backups and
 * diagnostics without moving feature-specific persistence into App.jsx.
 */
export function createSettingsService({
    registry,
    diagnosticsRegistry = null
} = {}) {
    assertSettingsRegistry(registry);

    const listeners = new Set();
    let settingsRevision = 0;

    function notifySettingsApplied(source, providerIds) {
        settingsRevision += 1;
        const event = Object.freeze({
            type: 'settings-applied',
            source,
            providerIds: Object.freeze([...providerIds]),
            revision: registry.getRevision() + settingsRevision
        });

        for (const listener of listeners) {
            try {
                listener(event);
            } catch (error) {
                console.error('[SettingsService] Error notificando un cambio.', error);
            }
        }
    }

    function getSettings(providerId) {
        const provider = requireProvider(registry, providerId);
        return provider.validateSettings(provider.readSettings());
    }

    function validateSettings(providerId, candidate) {
        const provider = requireProvider(registry, providerId);
        return provider.validateSettings(candidate);
    }

    function applySettings(providerId, candidate, context = {}) {
        const provider = requireProvider(registry, providerId);
        const normalized = provider.validateSettings(candidate);
        const result = provider.applySettings(normalized, {
            ...context,
            source: context.source || 'settings-service'
        });

        if (result && typeof result.then === 'function') {
            return result.then((value) => {
                notifySettingsApplied('settings-service', [providerId]);
                return value;
            });
        }

        notifySettingsApplied('settings-service', [providerId]);
        return result;
    }

    function getSnapshot() {
        const providers = registry.getProviders().map((metadata) => {
            try {
                const provider = requireProvider(registry, metadata.id);
                const settings = provider.validateSettings(provider.readSettings());
                return {
                    ...metadata,
                    status: 'ready',
                    settings: cloneSettings(settings),
                    error: null
                };
            } catch (error) {
                return {
                    ...metadata,
                    status: 'error',
                    settings: null,
                    error: error instanceof Error ? error.message : String(error)
                };
            }
        });

        return freezeTree({
            revision: registry.getRevision() + settingsRevision,
            providers
        });
    }

    function getDiagnosticsProviders() {
        return diagnosticsRegistry?.getProviders?.() || [];
    }

    async function collectDiagnostics(context = {}) {
        if (!diagnosticsRegistry || typeof diagnosticsRegistry.collect !== 'function') {
            return Object.freeze({
                revision: 0,
                checkedAt: new Date().toISOString(),
                providers: Object.freeze([])
            });
        }
        return diagnosticsRegistry.collect(context);
    }

    function subscribe(listener) {
        if (typeof listener !== 'function') {
            throw new TypeError('El suscriptor de SettingsService debe ser una función.');
        }

        listeners.add(listener);
        const unsubscribeRegistry = registry.subscribe(() => {
            listener({ type: 'settings-registry-changed' });
        });
        const unsubscribeDiagnostics = diagnosticsRegistry?.subscribe
            ? diagnosticsRegistry.subscribe(() => {
                listener({ type: 'diagnostics-registry-changed' });
            })
            : null;

        return () => {
            listeners.delete(listener);
            unsubscribeRegistry();
            unsubscribeDiagnostics?.();
        };
    }

    function registerDiagnosticProvider(definition) {
        if (!diagnosticsRegistry || typeof diagnosticsRegistry.register !== 'function') {
            throw new Error('No hay un registro de diagnósticos conectado a SettingsService.');
        }
        return diagnosticsRegistry.register(definition);
    }

    function registerDiagnosticProviders(definitions) {
        if (!diagnosticsRegistry || typeof diagnosticsRegistry.registerMany !== 'function') {
            throw new Error('No hay un registro de diagnósticos conectado a SettingsService.');
        }
        return diagnosticsRegistry.registerMany(definitions);
    }

    async function applyBackup(input, options) {
        const result = await applySettingsBackup(registry, input, options);
        notifySettingsApplied('settings-backup-import', result.importedProviderIds);
        return result;
    }

    return Object.freeze({
        getSnapshot,
        getSettings,
        validateSettings,
        applySettings,
        subscribe,
        createBackup: (options) => createSettingsBackup(registry, options),
        serializeBackup: (options) => serializeSettingsBackup(registry, options),
        inspectBackup: (input) => inspectSettingsBackup(registry, input),
        applyBackup,
        getDiagnosticsProviders,
        collectDiagnostics,
        registerDiagnosticProvider,
        registerDiagnosticProviders
    });
}
