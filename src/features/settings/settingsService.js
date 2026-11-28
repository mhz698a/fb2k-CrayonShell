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
        return provider.applySettings(normalized, {
            ...context,
            source: context.source || 'settings-service'
        });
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
            revision: registry.getRevision(),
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

        const disposers = [registry.subscribe(() => listener())];
        if (diagnosticsRegistry?.subscribe) {
            disposers.push(diagnosticsRegistry.subscribe(() => listener()));
        }

        return () => disposers.forEach((dispose) => dispose());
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

    return Object.freeze({
        getSnapshot,
        getSettings,
        validateSettings,
        applySettings,
        subscribe,
        createBackup: (options) => createSettingsBackup(registry, options),
        serializeBackup: (options) => serializeSettingsBackup(registry, options),
        inspectBackup: (input) => inspectSettingsBackup(registry, input),
        applyBackup: (input, options) => applySettingsBackup(registry, input, options),
        getDiagnosticsProviders,
        collectDiagnostics,
        registerDiagnosticProvider,
        registerDiagnosticProviders
    });
}
