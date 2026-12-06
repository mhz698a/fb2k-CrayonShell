import {
    normalizeBackgroundPresentation,
    DEFAULT_BACKGROUND_PRESENTATION
} from './backgroundPresentation.js';
import {
    requireSettingsStorage,
    resolveSettingsStorage
} from '../settings/storageAccess.js';

export const BACKGROUND_PRESENTATION_STORAGE_KEY = 'crayonshell.background.presentation.v1';
export const BACKGROUND_PRESENTATION_SETTINGS_VERSION = 3;

export function normalizeBackgroundPresentationSettings(value = {}) {
    return normalizeBackgroundPresentation(value);
}

export function migrateBackgroundPresentationSettings(value, fromVersion) {
    if (fromVersion !== 1 && fromVersion !== 2) {
        throw new Error('No existe una migración de ajustes de fondo desde la versión ' + fromVersion + '.');
    }
    return normalizeBackgroundPresentationSettings(value);
}

export function readBackgroundPresentationSettings(storageOverride) {
    const storage = resolveSettingsStorage(storageOverride);
    if (!storage || typeof storage.getItem !== 'function') {
        return normalizeBackgroundPresentationSettings(DEFAULT_BACKGROUND_PRESENTATION);
    }
    try {
        const raw = storage.getItem(BACKGROUND_PRESENTATION_STORAGE_KEY);
        return normalizeBackgroundPresentationSettings(raw ? JSON.parse(raw) : DEFAULT_BACKGROUND_PRESENTATION);
    } catch {
        return normalizeBackgroundPresentationSettings(DEFAULT_BACKGROUND_PRESENTATION);
    }
}

export function writeBackgroundPresentationSettings(value, storageOverride) {
    const storage = requireSettingsStorage(storageOverride);
    const normalized = normalizeBackgroundPresentationSettings(value);
    storage.setItem(BACKGROUND_PRESENTATION_STORAGE_KEY, JSON.stringify({
        version: BACKGROUND_PRESENTATION_SETTINGS_VERSION,
        ...normalized
    }));
    return normalized;
}

export function createBackgroundPresentationSettingsProvider(storageOverride) {
    return Object.freeze({
        id: 'background.presentation',
        label: 'Fondos visuales',
        description: 'Visibilidad, ajuste, zoom, opacidad de imagen, aplicación en paneles ActivityBar, posición, desenfoque y contraste.',
        version: BACKGROUND_PRESENTATION_SETTINGS_VERSION,
        order: 90,
        readSettings: () => readBackgroundPresentationSettings(storageOverride),
        validateSettings: normalizeBackgroundPresentationSettings,
        migrateSettings: migrateBackgroundPresentationSettings,
        applySettings: (value) => writeBackgroundPresentationSettings(value, storageOverride)
    });
}

export function registerBackgroundPresentationSettingsProvider(registry, storageOverride) {
    if (!registry || typeof registry.register !== 'function' || typeof registry.has !== 'function') {
        throw new TypeError('Se requiere un SettingsRegistry válido.');
    }
    if (registry.has('background.presentation')) return () => false;
    return registry.register(createBackgroundPresentationSettingsProvider(storageOverride));
}
