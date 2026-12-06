import test from 'node:test';
import assert from 'node:assert/strict';
import {
    BACKGROUND_PRESENTATION_STORAGE_KEY,
    createBackgroundPresentationSettingsProvider,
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
        blur: 0,
        overlayOpacity: 0
    });
    assert.deepEqual(normalizeBackgroundPresentationSettings({
        enabled: false,
        fit: 'contain',
        position: { x: 16, y: 84 },
        opacity: 0.72,
        blur: 7,
        overlayOpacity: 0.3
    }), {
        enabled: false,
        fit: 'contain',
        position: { x: 16, y: 84 },
        opacity: 0.72,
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
    assert.equal(JSON.parse(storage.getItem(BACKGROUND_PRESENTATION_STORAGE_KEY)).version, 1);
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
