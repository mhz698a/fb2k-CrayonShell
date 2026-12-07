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

test('Windows Color Auto Presets se registra como provider independiente de respaldo global', () => {
    const storage = createStorage();
    const provider = createCoreSettingsProviders(storage).find(
        (entry) => entry.id === 'windows.color-auto-presets'
    );

    assert.ok(provider);
    assert.equal(provider.version, 1);
    assert.equal(provider.readSettings().enabled, false);

    const settings = {
        enabled: true,
        accentEnabled: true,
        taskbarEnabled: false,
        accentColorOverrides: { night: '#123456' },
        taskbarColorOverrides: {},
        taskbarAlpha: 128
    };
    provider.applySettings(provider.validateSettings(settings));
    assert.deepEqual(provider.readSettings(), settings);
});