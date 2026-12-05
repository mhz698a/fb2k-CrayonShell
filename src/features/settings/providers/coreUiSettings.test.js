import assert from 'node:assert/strict';
import test from 'node:test';
import {
    MENU_PRESENTATION_STORAGE_KEY,
    normalizeCoreUiSettings,
    readCoreUiSettings,
    writeCoreUiSettings
} from './coreUiSettings.js';

function createStorage(initial = {}) {
    const values = new Map(Object.entries(initial));
    return {
        getItem(key) { return values.get(key) ?? null; },
        setItem(key, value) { values.set(key, String(value)); },
        values
    };
}

test('el menú contextual es una preferencia independiente y persistente de la interfaz', () => {
    const storage = createStorage();
    assert.equal(normalizeCoreUiSettings().menuPresentation, 'traditional');
    assert.equal(readCoreUiSettings(storage).menuPresentation, 'traditional');

    const saved = writeCoreUiSettings({
        ...readCoreUiSettings(storage),
        menuPresentation: 'contextual'
    }, storage);

    assert.equal(saved.menuPresentation, 'contextual');
    assert.equal(storage.getItem(MENU_PRESENTATION_STORAGE_KEY), 'contextual');
    assert.equal(readCoreUiSettings(storage).menuPresentation, 'contextual');
    assert.equal(normalizeCoreUiSettings({ menuPresentation: 'invalid' }).menuPresentation, 'traditional');
});
