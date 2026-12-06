import test from 'node:test';
import assert from 'node:assert/strict';
import {
    BACKGROUND_PRESENTATION_STORAGE_KEY,
    createBackgroundPresentationSettingsProvider,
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
        blur: 7,
        overlayOpacity: 0.3
    }), {
        enabled: false,
        fit: 'contain',
        position: { x: 16, y: 84 },
        opacity: 0.72,
        zoom: 2.25,
        activityPanelOpacity: 0.4,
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
    assert.equal(JSON.parse(storage.getItem(BACKGROUND_PRESENTATION_STORAGE_KEY)).version, 2);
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
        blur: 3,
        overlayOpacity: 0.2
    });
});
