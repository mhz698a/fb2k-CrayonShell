import assert from 'node:assert/strict';
import test from 'node:test';
import { createCoreSettingsProviders } from './coreSettingsProviders.js';

function createStorage() {
    const values = new Map();
    return {
        values,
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
    assert.equal(provider.version, 5);
    assert.equal(provider.readSettings().enabled, false);

    const settings = {
        enabled: true,
        presets: {
            night: { mode: 'custom-color', color: '#123456' },
            white: { mode: 'windows-light' }
        }
    };
    provider.applySettings(provider.validateSettings(settings));
    assert.equal(JSON.parse(storage.values.get('crayonshell.windowsColorAutoPresets.v1')).version, 5);
    assert.deepEqual(provider.readSettings(), {
        enabled: true,
        presets: {
            night: { mode: 'custom-color', color: '#123456' },
            white: { mode: 'windows-light' }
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
        night: { mode: 'custom-color', color: '#abcdef' }
    });
});
