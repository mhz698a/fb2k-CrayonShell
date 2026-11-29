import assert from 'node:assert/strict';
import test from 'node:test';
import {
    REFACETS_PRESENTATION_STORAGE_KEY,
    normalizeRefacetsPresentation,
    readRefacetsPresentation,
    writeRefacetsSettings
} from './refacetsSettings.js';

function createStorage() {
    const values = new Map();
    return {
        getItem(key) { return values.get(key) ?? null; },
        setItem(key, value) { values.set(key, String(value)); },
        values
    };
}

test('Years navigation defaults to buttons and accepts the scrollbar option', () => {
    assert.equal(normalizeRefacetsPresentation().yearsNavigationMode, 'buttons');
    assert.equal(
        normalizeRefacetsPresentation({ yearsNavigationMode: 'scrollbar' }).yearsNavigationMode,
        'scrollbar'
    );
    assert.equal(
        normalizeRefacetsPresentation({ yearsNavigationMode: 'invalid' }).yearsNavigationMode,
        'buttons'
    );
});

test('Years navigation preference is persisted with ReFacets presentation settings', () => {
    const storage = createStorage();
    writeRefacetsSettings({
        presentation: { yearsNavigationMode: 'scrollbar' }
    }, storage);

    assert.equal(readRefacetsPresentation(storage).yearsNavigationMode, 'scrollbar');
    assert.equal(
        JSON.parse(storage.getItem(REFACETS_PRESENTATION_STORAGE_KEY)).yearsNavigationMode,
        'scrollbar'
    );
});
