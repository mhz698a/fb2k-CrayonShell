import assert from 'node:assert/strict';
import test from 'node:test';
import { createCoreSettingsProviders } from './coreSettingsProviders.js';
import {
    DEFAULT_PLAYLIST_SUBSONG_FILTER_SETTINGS,
    PLAYLIST_SUBSONG_FILTER_STORAGE_KEY
} from '../../playlist/playlistSubsongFilterSettings.js';

function createStorage() {
    const values = new Map();
    return {
        getItem(key) { return values.get(key) ?? null; },
        setItem(key, value) { values.set(key, String(value)); },
        values
    };
}

test('registers the subsong filter as an independent persistent playlist settings provider', () => {
    const storage = createStorage();
    const provider = createCoreSettingsProviders(storage).find(
        (entry) => entry.id === 'playlist.subsong-filter'
    );

    assert.ok(provider);
    assert.equal(provider.version, 1);
    assert.deepEqual(provider.readSettings(), DEFAULT_PLAYLIST_SUBSONG_FILTER_SETTINGS);

    const normalized = provider.validateSettings({ enabled: true, ignored: 'value' });
    assert.deepEqual(normalized, { version: 1, enabled: true });
    provider.applySettings(normalized);

    assert.deepEqual(provider.readSettings(), normalized);
    assert.deepEqual(
        JSON.parse(storage.values.get(PLAYLIST_SUBSONG_FILTER_STORAGE_KEY)),
        normalized
    );
});

test('provider preserves the disabled default when stored content is malformed', () => {
    const storage = createStorage();
    storage.setItem(PLAYLIST_SUBSONG_FILTER_STORAGE_KEY, '{invalid');
    const provider = createCoreSettingsProviders(storage).find(
        (entry) => entry.id === 'playlist.subsong-filter'
    );

    assert.deepEqual(provider.readSettings(), {
        version: 1,
        enabled: false
    });
});
