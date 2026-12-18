import assert from 'node:assert/strict';
import test from 'node:test';
import {
    DEFAULT_WINDOWS_COLOR_AUTO_PRESET_SETTINGS,
    WINDOWS_COLOR_AUTO_PRESET_SETTINGS_STORAGE_KEY,
    WINDOWS_COLOR_AUTO_PRESET_SETTINGS_VERSION,
    createWindowsColorAutoPresetSettingsProvider,
    migrateWindowsColorAutoPresetSettings,
    normalizeWindowsColorAutoPresetSettings,
    withWindowsColorAutoPresetRule,
    readWindowsColorAutoPresetSettings,
    writeWindowsColorAutoPresetSettings
} from './windowsColorAutoPresetSettings.js';

function createStorage() {
    const values = new Map();
    return {
        values,
        getItem(key) { return values.get(key) ?? null; },
        setItem(key, value) { values.set(key, String(value)); }
    };
}

test('Windows Color Auto Presets parte desactivado y sin reglas implícitas', () => {
    const settings = normalizeWindowsColorAutoPresetSettings();
    assert.equal(settings.enabled, false);
    assert.deepEqual(settings.presets, {});
    assert.deepEqual(readWindowsColorAutoPresetSettings(createStorage()), settings);
    assert.equal(DEFAULT_WINDOWS_COLOR_AUTO_PRESET_SETTINGS.enabled, false);
    assert.equal(WINDOWS_COLOR_AUTO_PRESET_SETTINGS_VERSION, 5);
});

test('normaliza los dos modos y conserva el color manual de cada regla', () => {
    const settings = normalizeWindowsColorAutoPresetSettings({
        enabled: true,
        presets: {
            night: { mode: 'dark-accent', color: '#12AB34' },
            white: { mode: 'light-taskbar', color: '#9022ff' }
        }
    });
    assert.equal(settings.enabled, true);
    assert.deepEqual(settings.presets.night, {
        mode: 'dark-accent', color: '#12ab34'
    });
    assert.deepEqual(settings.presets.white, {
        mode: 'light-taskbar', color: '#9022ff'
    });
});

test('la importación agrega un preset Windows conservando el modo y las reglas existentes', () => {
    const current = normalizeWindowsColorAutoPresetSettings({
        enabled: false,
        presets: {
            night: { mode: 'dark-accent', color: '#123456' }
        }
    });

    const light = withWindowsColorAutoPresetRule(current, 'imported-light', {
        mode: 'light-taskbar',
        color: '#fedcba'
    });
    assert.equal(light.enabled, true);
    assert.deepEqual(light.presets.night, {
        mode: 'dark-accent',
        color: '#123456'
    });
    assert.deepEqual(light.presets['imported-light'], {
        mode: 'light-taskbar',
        color: '#fedcba'
    });

    const dark = withWindowsColorAutoPresetRule(light, 'imported-dark', {
        mode: 'dark-accent',
        color: '#abcdef'
    });
    assert.deepEqual(dark.presets['imported-dark'], {
        mode: 'dark-accent',
        color: '#abcdef'
    });
    assert.deepEqual(dark.presets['imported-light'], {
        mode: 'light-taskbar',
        color: '#fedcba'
    });
});

test('guarda y recupera el modo claro sin convertirlo en tinte de taskbar', () => {
    const storage = createStorage();
    const saved = writeWindowsColorAutoPresetSettings({
        enabled: true,
        presets: { white: { mode: 'light-taskbar', color: '#fedcba' } }
    }, storage);
    assert.equal(storage.values.has(WINDOWS_COLOR_AUTO_PRESET_SETTINGS_STORAGE_KEY), true);
    assert.deepEqual(readWindowsColorAutoPresetSettings(storage), saved);
    assert.deepEqual(saved.presets.white, {
        mode: 'light-taskbar', color: '#fedcba'
    });
});

test('las reglas antiguas de Accent o Taskbar migran al modo oscuro personalizado', () => {
    const settings = normalizeWindowsColorAutoPresetSettings({
        enabled: true,
        presets: {
            night: { target: 'taskbar', color: '#12AB34', alpha: 148 },
            white: { target: 'accent', color: '#9022ff', alpha: 200 }
        }
    });
    assert.deepEqual(settings.presets.night, {
        mode: 'dark-accent', color: '#12ab34'
    });
    assert.deepEqual(settings.presets.white, {
        mode: 'dark-accent', color: '#9022ff'
    });
});

test('migra esquemas 1, 2, 3 y 4 a la versión 5', () => {
    const storage = createStorage();
    const provider = createWindowsColorAutoPresetSettingsProvider(storage);
    assert.equal(provider.id, 'windows.color-auto-presets');
    assert.equal(provider.version, 5);
    assert.equal(provider.readSettings().enabled, false);

    const migratedV1 = migrateWindowsColorAutoPresetSettings({
        enabled: true,
        accentEnabled: true,
        taskbarEnabled: false,
        accentColorOverrides: { night: '#123456' },
        taskbarColorOverrides: {}
    }, 1);
    assert.deepEqual(migratedV1.presets.night, {
        mode: 'dark-accent', color: '#123456'
    });

    const migratedV2 = provider.migrateSettings({
        enabled: true,
        presets: { night: { target: 'accent', color: '#654321', alpha: 132 } }
    }, 2);
    assert.deepEqual(migratedV2.presets.night, {
        mode: 'dark-accent', color: '#654321'
    });

    const migratedV3 = provider.migrateSettings({
        enabled: true,
        presets: { night: { target: 'taskbar', color: '#aabbcc', alpha: 42 } }
    }, 3);
    assert.deepEqual(migratedV3.presets.night, {
        mode: 'dark-accent', color: '#aabbcc'
    });

    const migratedV4 = provider.migrateSettings({
        enabled: true,
        presets: { night: { target: 'accent', color: '#a1b2c3' } }
    }, 4);
    assert.deepEqual(migratedV4.presets.night, {
        mode: 'dark-accent', color: '#a1b2c3'
    });

    provider.applySettings({
        enabled: true,
        presets: { white: { mode: 'light-taskbar', color: '#123456' } }
    });
    assert.deepEqual(provider.readSettings().presets.white, {
        mode: 'light-taskbar', color: '#123456'
    });
});

test('rechaza IDs, modos y colores inválidos y limita 100 temas', () => {
    assert.throws(() => normalizeWindowsColorAutoPresetSettings({
        presets: { '../escape': { mode: 'dark-accent', color: '#ffffff' } }
    }), /ID de tema/);
    assert.throws(() => normalizeWindowsColorAutoPresetSettings({
        presets: { night: { mode: 'taskbar-tint', color: '#ffffff' } }
    }), /modo de apariencia/);
    assert.throws(() => normalizeWindowsColorAutoPresetSettings({
        presets: { night: { mode: 'dark-accent', color: 'var(--accent)' } }
    }), /#RRGGBB/);
    assert.throws(() => normalizeWindowsColorAutoPresetSettings({
        presets: Object.fromEntries(Array.from({ length: 101 }, (_, index) => [
            'theme-' + index, { mode: 'dark-accent', color: '#ffffff' }
        ]))
    }), /100 reglas/);
});
