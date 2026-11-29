import { createSettingsRegistry } from './settingsRegistry.js';
import { createDiagnosticsRegistry } from './diagnosticsRegistry.js';
import { createSettingsService } from './settingsService.js';

export { createSettingsRegistry } from './settingsRegistry.js';
export { createDiagnosticsRegistry } from './diagnosticsRegistry.js';
export { createSettingsService } from './settingsService.js';

/**
 * Application-wide settings registry. Feature modules register their own
 * providers during application bootstrap.
 */
export const settingsRegistry = createSettingsRegistry();

/**
 * Runtime-only diagnostics registry. Its data is not persisted or exported.
 */
export const diagnosticsRegistry = createDiagnosticsRegistry();

/**
 * Shared application facade for settings, backups and read-only diagnostics.
 */
export const settingsService = createSettingsService({
    registry: settingsRegistry,
    diagnosticsRegistry
});

export function registerSettingsProvider(provider) {
    return settingsRegistry.register(provider);
}

export function registerSettingsProviders(providers) {
    return settingsRegistry.registerMany(providers);
}

export function registerDiagnosticProvider(provider) {
    return diagnosticsRegistry.register(provider);
}

export function registerDiagnosticProviders(providers) {
    return diagnosticsRegistry.registerMany(providers);
}

export {
    createSettingsBackup,
    serializeSettingsBackup,
    SETTINGS_BACKUP_FORMAT,
    SETTINGS_BACKUP_FORMAT_VERSION
} from './settingsBackupService.js';

export {
    inspectSettingsBackup,
    applySettingsBackup,
    SettingsImportRollbackError
} from './settingsImportService.js';

export {
    createCoreSettingsProviders,
    registerCoreSettingsProviders
} from './providers/coreSettingsProviders.js';
