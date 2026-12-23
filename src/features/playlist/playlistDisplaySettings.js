import {
    requireSettingsStorage,
    resolveSettingsStorage
} from '../settings/storageAccess.js';

export const PLAYLIST_DISPLAY_SETTINGS_STORAGE_KEY = 'crayonshell.playlist.display.v1';

export const PLAYLIST_DISPLAY_TEMPLATE_FIELDS = Object.freeze([
    { token: '{index}', label: 'Número de fila' },
    { token: '{details}', label: 'Año y nombre del archivo sin extensión' },
    { token: '{year}', label: 'Año detectado en la ruta de Yearbook' },
    { token: '{filename}', label: 'Nombre del archivo con extensión' },
    { token: '{filenameWithoutExtension}', label: 'Nombre del archivo sin extensión' },
    { token: '{title}', label: 'Título de la pista según foobar2000' },
    { token: '{artist}', label: 'Artista según foobar2000 o el artista global del MP4' },
    { token: '{metadata}', label: 'Título y artista, con fallback al nombre del archivo' },
    { token: '{duration}', label: 'Duración de la pista' },
    { token: '{path}', label: 'Ruta física del archivo' },
    { token: '{subsong}', label: 'Índice de subsong o capítulo' }
]);

export const TITLEBAR_INFRASTRUCTURE_CLASSIFICATION_OPTIONS = Object.freeze([
    { value: 'subfolder', label: 'Subcarpeta (Architecture)' },
    { value: 'subfolder-business', label: 'Subcarpeta (Business)' },
    { value: 'domain', label: 'Dominio del año' },
    { value: 'superdomain', label: 'Superdominio del año' }
]);

export const DEFAULT_PLAYLIST_DISPLAY_SETTINGS = Object.freeze({
    firstLine: '{index} :: {details}',
    secondLine: '{duration} - {metadata}',
    titlebarInfrastructureClassification: 'subfolder'
});

const MAX_TEMPLATE_LENGTH = 1024;

export function normalizePlaylistDisplaySettings(value = {}) {
    const source = value && typeof value === 'object' && !Array.isArray(value)
        ? value
        : {};

    function normalizeTemplate(candidate, fallback) {
        const raw = typeof candidate === 'string' ? candidate : fallback;
        return raw
            .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
            .replace(/[\r\n]+/g, ' ')
            .slice(0, MAX_TEMPLATE_LENGTH);
    }

    return {
        firstLine: normalizeTemplate(source.firstLine, DEFAULT_PLAYLIST_DISPLAY_SETTINGS.firstLine),
        secondLine: normalizeTemplate(source.secondLine, DEFAULT_PLAYLIST_DISPLAY_SETTINGS.secondLine),
        titlebarInfrastructureClassification: (
            typeof source.titlebarInfrastructureClassification === 'string'
            && source.titlebarInfrastructureClassification.trim()
        )
            ? source.titlebarInfrastructureClassification.trim().slice(0, 128)
            : DEFAULT_PLAYLIST_DISPLAY_SETTINGS.titlebarInfrastructureClassification
    };
}

export function readPlaylistDisplaySettings(storageOverride) {
    const storage = resolveSettingsStorage(storageOverride);
    if (!storage || typeof storage.getItem !== 'function') {
        return { ...DEFAULT_PLAYLIST_DISPLAY_SETTINGS };
    }

    try {
        const raw = storage.getItem(PLAYLIST_DISPLAY_SETTINGS_STORAGE_KEY);
        return raw
            ? normalizePlaylistDisplaySettings(JSON.parse(raw))
            : { ...DEFAULT_PLAYLIST_DISPLAY_SETTINGS };
    } catch {
        return { ...DEFAULT_PLAYLIST_DISPLAY_SETTINGS };
    }
}

export function writePlaylistDisplaySettings(value, storageOverride) {
    const storage = requireSettingsStorage(storageOverride);
    const settings = normalizePlaylistDisplaySettings(value);
    storage.setItem(PLAYLIST_DISPLAY_SETTINGS_STORAGE_KEY, JSON.stringify(settings));
    return settings;
}
