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
    assert.equal(WINDOWS_COLOR_AUTO_PRESET_SETTINGS_VERSION, 6);
});

test('normaliza reglas Accent y Taskbar antiguas al color de énfasis nativo', () => {
    const settings = normalizeWindowsColorAutoPresetSettings({
        enabled: true,
        presets: {
            night: { target: 'taskbar', color: '#12AB34', alpha: 148 },
            white: { target: 'accent', color: '#9022ff', alpha: 200 }
        }
    });
    assert.equal(settings.enabled, true);
    assert.deepEqual(settings.presets.night, { mode: 'custom-color', color: '#12ab34' });
    assert.deepEqual(settings.presets.white, { mode: 'custom-color', color: '#9022ff' });
});

test('guarda reglas nuevas sin alfa ni acoplamiento a los tokens del tema', () => {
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
    assert.deepEqual(second.presets.night, { mode: 'custom-color', color: '#fedcba' });
    assert.deepEqual(normalizeWindowsColorAutoPresetSettings({
        enabled: true, presets: {}
    }).presets, {});
});

test('admite las dos modalidades y conserva el Accent configurado en modo claro', () => {
    const normalized = normalizeWindowsColorAutoPresetSettings({
        enabled: true,
        presets: {
            night: { mode: 'custom-color', color: '#123ABC' },
            day: { mode: 'windows-light', color: '#ffffff', target: 'accent' }
        }
    });

    assert.deepEqual(normalized.presets.night, {
        mode: 'custom-color', color: '#123abc'
    });
    assert.deepEqual(normalized.presets.day, { mode: 'windows-light', color: '#ffffff' });
    assert.throws(() => normalizeWindowsColorAutoPresetSettings({
        presets: { day: { mode: 'automatic' } }
    }), /modo de apariencia no válido/);
    assert.throws(() => normalizeWindowsColorAutoPresetSettings({
        presets: { night: { mode: 'custom-color', color: 'transparent' } }
    }), /#RRGGBB/);
});

test('migra overrides globales antiguos al Accent nativo con el método seleccionado', () => {
    const migratedTaskbar = migrateWindowsColorAutoPresetSettings({
        enabled: true,
        accentEnabled: false,
        taskbarEnabled: true,
        accentColorOverrides: { night: '#eeeeee' },
        taskbarColorOverrides: { night: '#234567', white: '#aabbcc' },
        taskbarAlpha: 112
    }, 1);
    assert.deepEqual(migratedTaskbar.presets, {
        night: { mode: 'custom-color', color: '#234567' },
        white: { mode: 'custom-color', color: '#aabbcc' }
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
        night: { mode: 'custom-color', color: '#654321' }
    });
});

test('migra respaldos de versiones 1 a 5 a la versión 6', () => {
    const storage = createStorage();
    const provider = createWindowsColorAutoPresetSettingsProvider(storage);
    assert.equal(provider.id, 'windows.color-auto-presets');
    assert.equal(provider.version, 6);
    assert.equal(provider.readSettings().enabled, false);

    const migratedV1 = provider.migrateSettings({
        enabled: true,
        accentEnabled: true,
        taskbarEnabled: false,
        accentColorOverrides: { night: '#123456' },
        taskbarColorOverrides: {},
        taskbarAlpha: 80
    }, 1);
    assert.deepEqual(migratedV1.presets.night, {
        mode: 'custom-color', color: '#123456'
    });

    const migratedV2 = provider.migrateSettings({
        enabled: true,
        presets: { night: { target: 'accent', color: '#654321', alpha: 132 } }
    }, 2);
    assert.deepEqual(migratedV2.presets.night, {
        mode: 'custom-color', color: '#654321'
    });

    const migratedV3 = provider.migrateSettings({
        enabled: true,
        presets: { night: { target: 'taskbar', color: '#aabbcc', alpha: 42 } }
    }, 3);
    assert.deepEqual(migratedV3.presets.night, {
        mode: 'custom-color', color: '#aabbcc'
    });

    const migratedV4 = provider.migrateSettings({
        enabled: true,
        presets: {
            night: { target: 'accent', color: '#123456' },
            day: { mode: 'windows-light' }
        }
    }, 4);
    assert.deepEqual(migratedV4, {
        enabled: true,
        presets: {
            night: { mode: 'custom-color', color: '#123456' },
            day: { mode: 'windows-light', color: '#007acc' }
        }
    });
    const migratedV5 = provider.migrateSettings({
        enabled: true,
        presets: { day: { mode: 'windows-light', color: '#ffffff' } }
    }, 5);
    assert.deepEqual(migratedV5.presets.day, { mode: 'windows-light', color: '#007acc' });
    assert.throws(() => provider.migrateSettings({}, 6), /No existe una migración/);

    provider.applySettings({
        enabled: true,
        presets: { night: { target: 'accent', color: '#123456' } }
    });
    assert.deepEqual(provider.readSettings().presets.night, {
        mode: 'custom-color', color: '#123456'
    });
});

test('migra automáticamente almacenamiento local v4 y persiste el esquema v6', () => {
    const storage = createStorage();
    const legacySettings = {
        enabled: true,
        presets: {
            night: { target: 'accent', color: '#123ABC' },
            day: { mode: 'windows-light', color: '#ffffff' }
        }
    };
    storage.setItem(WINDOWS_COLOR_AUTO_PRESET_SETTINGS_STORAGE_KEY, JSON.stringify({
        version: 4,
        settings: legacySettings
    }));

    const migrated = readWindowsColorAutoPresetSettings(storage);
    assert.deepEqual(migrated, {
        enabled: true,
        presets: {
            night: { mode: 'custom-color', color: '#123abc' },
            day: { mode: 'windows-light', color: '#007acc' }
        }
    });

    const persisted = JSON.parse(storage.getItem(WINDOWS_COLOR_AUTO_PRESET_SETTINGS_STORAGE_KEY));
    assert.equal(persisted.version, 6);
    assert.deepEqual(persisted.settings, migrated);
});

test('rechaza reglas sin tema, destino o color sólido y limita 100 temas', () => {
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
        presets: Object.fromEntries(Array.from({ length: 101 }, (_, index) => [
            'theme-' + index, { target: 'taskbar', color: '#ffffff' }
        ]))
    }), /100 reglas/);
});
