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

test('Windows Color Auto Presets se registra como provider versionado y conserva reglas en el respaldo', () => {
    const storage = createStorage();
    const provider = createCoreSettingsProviders(storage).find(
        (entry) => entry.id === 'windows.color-auto-presets'
    );

    assert.ok(provider);
    assert.equal(provider.version, 4);
    assert.equal(provider.readSettings().enabled, false);

    const settings = {
        enabled: true,
        presets: {
            night: { target: 'accent', color: '#123456' },
            white: { target: 'accent', color: '#654321' }
        }
    };
    provider.applySettings(provider.validateSettings(settings));
    assert.deepEqual(provider.readSettings(), {
        enabled: true,
        presets: {
            night: { target: 'accent', color: '#123456' },
            white: { target: 'accent', color: '#654321' }
        }
    });

    const migrated = provider.migrateSettings({
        enabled: true,
        accentEnabled: true,
        taskbarEnabled: false,
        accentColorOverrides: { night: '#abcdef' },
        taskbarColorOverrides: {},
        taskbarAlpha: 160
    }, 1);
    assert.deepEqual(migrated.presets, {
        night: { target: 'accent', color: '#abcdef' }
    });
});
