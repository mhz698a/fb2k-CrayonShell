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
    assert.equal(provider.version, 3);
    assert.equal(provider.readSettings().enabled, false);

    const settings = {
        enabled: true,
        presets: {
            night: { target: 'taskbar', color: '#123456', alpha: 128 },
            white: { target: 'accent', color: '#654321', alpha: 255 }
        }
    };
    provider.applySettings(provider.validateSettings(settings));
    assert.deepEqual(provider.readSettings(), {
        enabled: true,
        presets: {
            night: { target: 'taskbar', color: '#123456', alpha: 128 },
            white: { target: 'taskbar', color: '#654321', alpha: 255 }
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
        night: { target: 'taskbar', color: '#abcdef', alpha: 160 }
    });
});
