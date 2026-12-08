import assert from 'node:assert/strict';
import test from 'node:test';
import {
    DEFAULT_WINDOWS_COLOR_AUTO_PRESET_SETTINGS,
    WINDOWS_COLOR_AUTO_PRESET_SETTINGS_STORAGE_KEY,
    WINDOWS_COLOR_AUTO_PRESET_SETTINGS_VERSION,
    createWindowsColorAutoPresetSettingsProvider,
    migrateWindowsColorAutoPresetSettings,
    normalizeWindowsColorAutoPresetSettings,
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
    assert.equal(WINDOWS_COLOR_AUTO_PRESET_SETTINGS_VERSION, 3);
});

test('normaliza una regla explícita por tema con destino, color manual y alfa', () => {
    const settings = normalizeWindowsColorAutoPresetSettings({
        enabled: true,
        presets: {
            night: { target: 'taskbar', color: '#12AB34', alpha: 148 },
            white: { target: 'accent', color: '#9022ff' }
        }
    });
    assert.equal(settings.enabled, true);
    assert.deepEqual(settings.presets.night, { target: 'taskbar', color: '#12ab34', alpha: 148 });
    assert.deepEqual(settings.presets.white, { target: 'taskbar', color: '#9022ff', alpha: 255 });
});

test('guarda y reemplaza reglas sin acoplarlas a los tokens del tema', () => {
    const storage = createStorage();
    const first = writeWindowsColorAutoPresetSettings({
        enabled: true,
        presets: { night: { target: 'taskbar', color: '#123456', alpha: 96 } }
    }, storage);
    assert.deepEqual(readWindowsColorAutoPresetSettings(storage), first);

    const second = writeWindowsColorAutoPresetSettings({
        ...first,
        presets: { night: { target: 'accent', color: '#fedcba' } }
    }, storage);
    assert.equal(storage.values.has(WINDOWS_COLOR_AUTO_PRESET_SETTINGS_STORAGE_KEY), true);
    assert.deepEqual(readWindowsColorAutoPresetSettings(storage), second);
    assert.deepEqual(second.presets.night, { target: 'taskbar', color: '#fedcba', alpha: 255 });
    assert.deepEqual(normalizeWindowsColorAutoPresetSettings({
        enabled: true,
        presets: {}
    }).presets, {});
});

test('migra el esquema anterior conservando solo colores explícitos del método seleccionado', () => {
    const migratedTaskbar = migrateWindowsColorAutoPresetSettings({
        enabled: true,
        accentEnabled: false,
        taskbarEnabled: true,
        accentColorOverrides: { night: '#eeeeee' },
        taskbarColorOverrides: { night: '#234567', white: '#aabbcc' },
        taskbarAlpha: 112
    }, 1);
    assert.deepEqual(migratedTaskbar.presets, {
        night: { target: 'taskbar', color: '#234567', alpha: 112 },
        white: { target: 'taskbar', color: '#aabbcc', alpha: 112 }
    });

    const migratedAccent = migrateWindowsColorAutoPresetSettings({
        enabled: true,
        accentEnabled: true,
        taskbarEnabled: false,
        accentColorOverrides: { night: '#654321' },
        taskbarColorOverrides: { night: '#abcdef' },
        taskbarAlpha: 40
    }, 1);
    assert.deepEqual(migratedAccent.presets, {
        night: { target: 'taskbar', color: '#654321', alpha: 40 }
    });
    assert.deepEqual(migrateWindowsColorAutoPresetSettings({
        enabled: true, accentEnabled: false, taskbarEnabled: true
    }, 1).presets, {});
    assert.throws(() => migrateWindowsColorAutoPresetSettings({}, 3), /No existe una migración/);
});

test('settings provider publica versión 3 y migra respaldos versiones 1 y 2', () => {
    const storage = createStorage();
    const provider = createWindowsColorAutoPresetSettingsProvider(storage);
    assert.equal(provider.id, 'windows.color-auto-presets');
    assert.equal(provider.version, 3);
    assert.equal(provider.readSettings().enabled, false);

    const migrated = provider.migrateSettings({
        enabled: true,
        accentEnabled: true,
        taskbarEnabled: false,
        accentColorOverrides: { night: '#123456' },
        taskbarColorOverrides: {},
        taskbarAlpha: 80
    }, 1);
    assert.deepEqual(migrated.presets.night, {
        target: 'taskbar', color: '#123456', alpha: 80
    });

    const migratedVersion2 = provider.migrateSettings({
        enabled: true,
        presets: { night: { target: 'accent', color: '#654321', alpha: 132 } }
    }, 2);
    assert.deepEqual(migratedVersion2.presets.night, {
        target: 'taskbar', color: '#654321', alpha: 132
    });

    const applied = provider.applySettings({
        enabled: true,
        presets: { night: { target: 'taskbar', color: '#123456', alpha: 64 } }
    });
    assert.equal(applied.enabled, true);
    assert.equal(provider.readSettings().presets.night.alpha, 64);
});

test('rechaza reglas sin tema, destino, color sólido o alfa válido', () => {
    assert.throws(() => normalizeWindowsColorAutoPresetSettings({
        presets: { '../escape': { target: 'taskbar', color: '#ffffff' } }
    }), /ID de tema/);
    assert.throws(() => normalizeWindowsColorAutoPresetSettings({
        presets: { night: { target: 'window', color: '#ffffff' } }
    }), /destino de Windows no válido/);
    assert.throws(() => normalizeWindowsColorAutoPresetSettings({
        presets: { night: { target: 'taskbar', color: 'var(--accent)' } }
    }), /#RRGGBB/);
    assert.throws(() => normalizeWindowsColorAutoPresetSettings({
        presets: { night: { target: 'accent', color: '#ffffff', alpha: 256 } }
    }), /entre 0 y 255/);
    assert.throws(() => normalizeWindowsColorAutoPresetSettings({
        presets: Object.fromEntries(Array.from({ length: 101 }, (_, index) => [
            'theme-' + index, { target: 'taskbar', color: '#ffffff' }
        ]))
    }), /100 reglas/);
});
