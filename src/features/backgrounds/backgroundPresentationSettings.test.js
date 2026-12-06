import test from 'node:test';
import assert from 'node:assert/strict';
import { createSettingsRegistry } from '../settings/settingsRegistry.js';
import { createSettingsBackup } from '../settings/settingsBackupService.js';
import { applySettingsBackup } from '../settings/settingsImportService.js';
import {
    BACKGROUND_PRESENTATION_STORAGE_KEY,
    createBackgroundPresentationSettingsProvider,
    registerBackgroundPresentationSettingsProvider,
    migrateBackgroundPresentationSettings,
    normalizeBackgroundPresentationSettings,
    readBackgroundPresentationSettings,
    writeBackgroundPresentationSettings
} from './backgroundPresentationSettings.js';

function createStorage() {
    const values = new Map();
    return {
        getItem: (key) => values.has(key) ? values.get(key) : null,
        setItem: (key, value) => values.set(key, String(value))
    };
}

test('presentation settings keep stable defaults and normalize every control', () => {
    assert.deepEqual(normalizeBackgroundPresentationSettings(), {
        enabled: true,
        fit: 'cover',
        position: { x: 50, y: 50 },
        opacity: 1,
        zoom: 1,
        activityPanelOpacity: 1,
        applyToActivityPanels: false,
        blur: 0,
        overlayOpacity: 0
    });
    assert.deepEqual(normalizeBackgroundPresentationSettings({
        enabled: false,
        fit: 'contain',
        position: { x: 16, y: 84 },
        opacity: 0.72,
        zoom: 2.25,
        activityPanelOpacity: 0.4,
        applyToActivityPanels: true,
        blur: 7,
        overlayOpacity: 0.3
    }), {
        enabled: false,
        fit: 'contain',
        position: { x: 16, y: 84 },
        opacity: 0.72,
        zoom: 2.25,
        activityPanelOpacity: 0.4,
        applyToActivityPanels: true,
        blur: 7,
        overlayOpacity: 0.3
    });
});

test('settings are persisted and can be restored from local storage', () => {
    const storage = createStorage();
    const saved = writeBackgroundPresentationSettings({
        opacity: 0.42,
        position: { x: 10, y: 90 }
    }, storage);
    assert.equal(saved.opacity, 0.42);
    assert.deepEqual(readBackgroundPresentationSettings(storage), saved);
    assert.equal(JSON.parse(storage.getItem(BACKGROUND_PRESENTATION_STORAGE_KEY)).version, 3);
});

test('provider exposes the presentation schema through Settings Registry', () => {
    const storage = createStorage();
    const provider = createBackgroundPresentationSettingsProvider(storage);
    assert.equal(provider.id, 'background.presentation');
    assert.equal(provider.readSettings().enabled, true);
    provider.applySettings({ enabled: false, blur: 4 });
    assert.equal(provider.readSettings().enabled, false);
    assert.equal(provider.readSettings().blur, 4);
});


test('version 1 settings migrate without losing existing image presentation values', () => {
    assert.deepEqual(migrateBackgroundPresentationSettings({
        enabled: false,
        fit: 'contain',
        position: { x: 23, y: 77 },
        opacity: 0.62,
        blur: 3,
        overlayOpacity: 0.2
    }, 1), {
        enabled: false,
        fit: 'contain',
        position: { x: 23, y: 77 },
        opacity: 0.62,
        zoom: 1,
        activityPanelOpacity: 1,
        applyToActivityPanels: false,
        blur: 3,
        overlayOpacity: 0.2
    });
});


test('version 2 settings migrate without changing prior ActivityBar presentation values', () => {
    assert.deepEqual(migrateBackgroundPresentationSettings({
        enabled: true,
        fit: 'cover',
        position: { x: 45, y: 55 },
        opacity: 0.8,
        zoom: 1.5,
        activityPanelOpacity: 0.3,
        blur: 2,
        overlayOpacity: 0.1
    }, 2), {
        enabled: true,
        fit: 'cover',
        position: { x: 45, y: 55 },
        opacity: 0.8,
        zoom: 1.5,
        activityPanelOpacity: 0.3,
        applyToActivityPanels: false,
        blur: 2,
        overlayOpacity: 0.1
    });
});

test('global settings backup exports and restores zoom and ActivityBar panel opacity', async () => {
    const sourceStorage = createStorage();
    const sourceRegistry = createSettingsRegistry();
    registerBackgroundPresentationSettingsProvider(sourceRegistry, sourceStorage);

    const expected = {
        enabled: true,
        fit: 'contain',
        position: { x: 18, y: 72 },
        opacity: 0.68,
        zoom: 2.4,
        activityPanelOpacity: 0.36,
        applyToActivityPanels: true,
        blur: 5,
        overlayOpacity: 0.22
    };
    sourceRegistry.getProvider('background.presentation').applySettings(expected);

    const backup = createSettingsBackup(sourceRegistry, { runtime: 'test' });
    assert.deepEqual(
        backup.providers['background.presentation'].settings,
        expected
    );
    assert.equal(backup.providers['background.presentation'].version, 3);

    const targetStorage = createStorage();
    const targetRegistry = createSettingsRegistry();
    registerBackgroundPresentationSettingsProvider(targetRegistry, targetStorage);

    const result = await applySettingsBackup(targetRegistry, backup, {
        providerIds: ['background.presentation']
    });
    assert.equal(result.success, true);
    assert.deepEqual(
        targetRegistry.getProvider('background.presentation').readSettings(),
        expected
    );
});
