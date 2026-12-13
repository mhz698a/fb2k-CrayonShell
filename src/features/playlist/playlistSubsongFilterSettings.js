import {
    requireSettingsStorage,
    resolveSettingsStorage
} from '../settings/storageAccess.js';

export const PLAYLIST_SUBSONG_FILTER_STORAGE_KEY = 'crayonshell.playlist.subsong-filter.v1';

export const DEFAULT_PLAYLIST_SUBSONG_FILTER_SETTINGS = Object.freeze({
    version: 1,
    enabled: false
});

function getObject(value) {
    return value && typeof value === 'object' && !Array.isArray(value)
        ? value
        : {};
}

export function normalizePlaylistSubsongFilterSettings(value = {}) {
    const source = getObject(value);
    return {
        version: 1,
        enabled: source.enabled === true
    };
}

export function readPlaylistSubsongFilterSettings(storageOverride) {
    const storage = resolveSettingsStorage(storageOverride);
    if (!storage || typeof storage.getItem !== 'function') {
        return { ...DEFAULT_PLAYLIST_SUBSONG_FILTER_SETTINGS };
    }

    try {
        const raw = storage.getItem(PLAYLIST_SUBSONG_FILTER_STORAGE_KEY);
        return raw
            ? normalizePlaylistSubsongFilterSettings(JSON.parse(raw))
            : { ...DEFAULT_PLAYLIST_SUBSONG_FILTER_SETTINGS };
    } catch {
        return { ...DEFAULT_PLAYLIST_SUBSONG_FILTER_SETTINGS };
    }
}

export function writePlaylistSubsongFilterSettings(value, storageOverride) {
    const storage = requireSettingsStorage(storageOverride);
    const settings = normalizePlaylistSubsongFilterSettings(value);
    storage.setItem(PLAYLIST_SUBSONG_FILTER_STORAGE_KEY, JSON.stringify(settings));
    return settings;
}
