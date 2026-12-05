import assert from 'node:assert/strict';
import test from 'node:test';
import { createCoreSettingsProviders } from './coreSettingsProviders.js';

function createStorage() {
    const values = new Map();
    return {
        getItem(key) { return values.get(key) ?? null; },
        setItem(key, value) { values.set(key, String(value)); }
    };
}

test('Theme Auto-Presets is registered as an independent global-backup provider', () => {
    const storage = createStorage();
    const provider = createCoreSettingsProviders(storage).find(
        (entry) => entry.id === 'theme.auto-preset'
    );

    assert.ok(provider);
    assert.equal(provider.version, 1);
    assert.deepEqual(provider.readSettings(), {
        enabled: true,
        folderRules: [],
        trackRules: []
    });

    const settings = {
        enabled: false,
        folderRules: [
            { id: 'folder', path: 'D:\\Music', themeId: 'white', priority: 3, enabled: false }
        ],
        trackRules: [
            { id: 'track', path: 'D:\\Music\\one.flac', themeId: 'black', priority: 10, enabled: true }
        ]
    };
    provider.applySettings(provider.validateSettings(settings));
    assert.deepEqual(provider.readSettings(), settings);
});
