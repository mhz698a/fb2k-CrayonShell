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

test('Windows Color Auto Presets persiste modos y migra la versión anterior', () => {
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
            night: { mode: 'dark-accent', color: '#123456' },
            white: { mode: 'light-taskbar', color: '#654321' }
        }
    };
    provider.applySettings(provider.validateSettings(settings));
    assert.deepEqual(provider.readSettings(), settings);

    const migrated = provider.migrateSettings({
        enabled: true,
        accentEnabled: true,
        taskbarEnabled: false,
        accentColorOverrides: { night: '#abcdef' },
        taskbarColorOverrides: {},
        taskbarAlpha: 160
    }, 1);
    assert.deepEqual(migrated.presets, {
        night: { mode: 'dark-accent', color: '#abcdef' }
    });

    const migratedV4 = provider.migrateSettings({
        enabled: true,
        presets: { night: { target: 'taskbar', color: '#aabbcc' } }
    }, 4);
    assert.deepEqual(migratedV4.presets, {
        night: { mode: 'dark-accent', color: '#aabbcc' }
    });
});
