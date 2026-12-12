import {
    requireSettingsStorage,
    resolveSettingsStorage
} from '../settings/storageAccess.js';

export const PLAYLIST_DISPLAY_SETTINGS_STORAGE_KEY = 'crayonshell.playlist.display.v1';

export const DEFAULT_PLAYLIST_DISPLAY_SETTINGS = Object.freeze({
    firstLine: '{index} :: {details}',
    secondLine: '{duration} - {metadata}'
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
        secondLine: normalizeTemplate(source.secondLine, DEFAULT_PLAYLIST_DISPLAY_SETTINGS.secondLine)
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
