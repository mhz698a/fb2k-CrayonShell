import assert from 'node:assert/strict';
import test from 'node:test';
import {
    DEFAULT_PLAYLIST_SUBSONG_FILTER_SETTINGS,
    PLAYLIST_SUBSONG_FILTER_STORAGE_KEY,
    normalizePlaylistSubsongFilterSettings,
    readPlaylistSubsongFilterSettings,
    writePlaylistSubsongFilterSettings
} from './playlistSubsongFilterSettings.js';

function createStorage(initial = {}) {
    const values = new Map(Object.entries(initial));
    return {
        getItem(key) {
            return values.has(key) ? values.get(key) : null;
        },
        setItem(key, value) {
            values.set(key, String(value));
        },
        values
    };
}

test('uses a disabled v1 default when no saved settings exist', () => {
    assert.deepEqual(normalizePlaylistSubsongFilterSettings(), DEFAULT_PLAYLIST_SUBSONG_FILTER_SETTINGS);
    assert.deepEqual(readPlaylistSubsongFilterSettings(createStorage()), {
        version: 1,
        enabled: false
    });
});

test('normalizes malformed objects and only accepts an explicit boolean true', () => {
    assert.deepEqual(normalizePlaylistSubsongFilterSettings(null), {
        version: 1,
        enabled: false
    });
    assert.deepEqual(normalizePlaylistSubsongFilterSettings({
        version: 99,
        enabled: 1
    }), {
        version: 1,
        enabled: false
    });
    assert.deepEqual(normalizePlaylistSubsongFilterSettings({
        enabled: true,
        extra: 'ignored'
    }), {
        version: 1,
        enabled: true
    });
});

test('reads corrupt persisted JSON as the safe disabled default', () => {
    const storage = createStorage({
        [PLAYLIST_SUBSONG_FILTER_STORAGE_KEY]: '{invalid'
    });

    assert.deepEqual(readPlaylistSubsongFilterSettings(storage), {
        version: 1,
        enabled: false
    });
});

test('writes and reads the normalized persistent setting', () => {
    const storage = createStorage();
    const saved = writePlaylistSubsongFilterSettings({ enabled: true }, storage);

    assert.deepEqual(saved, {
        version: 1,
        enabled: true
    });
    assert.deepEqual(
        JSON.parse(storage.values.get(PLAYLIST_SUBSONG_FILTER_STORAGE_KEY)),
        saved
    );
    assert.deepEqual(readPlaylistSubsongFilterSettings(storage), saved);
});
