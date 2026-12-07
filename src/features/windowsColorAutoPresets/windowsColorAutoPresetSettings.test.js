import assert from 'node:assert/strict';
import test from 'node:test';
import {
    DEFAULT_WINDOWS_COLOR_AUTO_PRESET_SETTINGS,
    WINDOWS_COLOR_AUTO_PRESET_SETTINGS_STORAGE_KEY,
    createWindowsColorAutoPresetSettingsProvider,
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

test('Windows Color Auto Presets permanece desactivado por defecto hasta el opt-in de ajustes', () => {
    const settings = normalizeWindowsColorAutoPresetSettings();
    assert.equal(settings.enabled, false);
    assert.equal(settings.accentEnabled, false);
    assert.equal(settings.taskbarEnabled, true);
    assert.equal(settings.taskbarAlpha, 255);
    assert.deepEqual(settings.accentColorOverrides, {});
    assert.deepEqual(settings.taskbarColorOverrides, {});
    assert.deepEqual(readWindowsColorAutoPresetSettings(createStorage()), settings);
    assert.equal(DEFAULT_WINDOWS_COLOR_AUTO_PRESET_SETTINGS.enabled, false);
});

test('Accent Color y Taskbar Tint son excluyentes y el formato legado prioriza Taskbar Tint', () => {
    const legacyBothEnabled = normalizeWindowsColorAutoPresetSettings({
        enabled: true,
        accentEnabled: true,
        taskbarEnabled: true
    });
    assert.equal(legacyBothEnabled.accentEnabled, false);
    assert.equal(legacyBothEnabled.taskbarEnabled, true);

    const accentMode = normalizeWindowsColorAutoPresetSettings({
        enabled: true,
        accentEnabled: true,
        taskbarEnabled: false
    });
    assert.equal(accentMode.accentEnabled, true);
    assert.equal(accentMode.taskbarEnabled, false);

    const taskbarMode = normalizeWindowsColorAutoPresetSettings({
        enabled: true,
        accentEnabled: false,
        taskbarEnabled: true
    });
    assert.equal(taskbarMode.accentEnabled, false);
    assert.equal(taskbarMode.taskbarEnabled, true);
});

test('persiste preferencias independientes y sobrescrituras acotadas por tema', () => {
    const storage = createStorage();
    const settings = writeWindowsColorAutoPresetSettings({
        enabled: true,
        accentEnabled: true,
        taskbarEnabled: false,
        accentColorOverrides: { 'midnight-blue': '#123ABC' },
        taskbarColorOverrides: { white: '#abcdef' },
        taskbarAlpha: 128
    }, storage);

    assert.equal(storage.values.has(WINDOWS_COLOR_AUTO_PRESET_SETTINGS_STORAGE_KEY), true);
    assert.deepEqual(readWindowsColorAutoPresetSettings(storage), settings);
    assert.equal(settings.accentColorOverrides['midnight-blue'], '#123abc');
    assert.equal(settings.taskbarColorOverrides.white, '#abcdef');
    assert.equal(settings.taskbarEnabled, false);
    assert.equal(settings.taskbarAlpha, 128);
});

test('settings provider se integra al respaldo global con un contrato versionado', () => {
    const storage = createStorage();
    const provider = createWindowsColorAutoPresetSettingsProvider(storage);
    assert.equal(provider.id, 'windows.color-auto-presets');
    assert.equal(provider.version, 1);
    assert.equal(provider.readSettings().enabled, false);

    const applied = provider.applySettings({
        enabled: true,
        taskbarAlpha: 64
    });
    assert.equal(applied.enabled, true);
    assert.equal(provider.readSettings().taskbarAlpha, 64);
    assert.equal(provider.validateSettings({ enabled: true }).enabled, true);
});

test('rechaza colores de sobrescritura, IDs y alfa inválidos sin persistir basura', () => {
    assert.throws(() => normalizeWindowsColorAutoPresetSettings({
        accentColorOverrides: { default: 'red' }
    }), /#RRGGBB/);
    assert.throws(() => normalizeWindowsColorAutoPresetSettings({
        taskbarColorOverrides: { '../escape': '#ffffff' }
    }), /ID de tema/);
    assert.throws(() => normalizeWindowsColorAutoPresetSettings({
        taskbarAlpha: 256
    }), /entre 0 y 255/);
    assert.throws(() => normalizeWindowsColorAutoPresetSettings({
        accentColorOverrides: Object.fromEntries(
            Array.from({ length: 101 }, (_, index) => ['theme-' + index, '#ffffff'])
        )
    }), /100 temas/);
});
