import assert from 'node:assert/strict';
import test from 'node:test';
import { filterThemeTokenDefinitions } from './themeTokenSearch.js';

const definitions = [
    { key: 'surfaceBackground', type: 'color', category: 'colors' },
    { key: 'titlebarBackground', type: 'color', category: 'colors' },
    { key: 'fontFamily', type: 'font-family', category: 'typography' },
    { key: 'spacingMd', type: 'spacing', category: 'spacing' }
];

const labels = {
    colors: 'Colores',
    typography: 'Tipografía',
    spacing: 'Espaciado'
};

test('search matches token keys across categories and ignores spaces', () => {
    assert.deepEqual(
        filterThemeTokenDefinitions(definitions, 'surface background', labels)
            .map((item) => item.key),
        ['surfaceBackground']
    );
});

test('search matches localized category names without requiring accents', () => {
    assert.deepEqual(
        filterThemeTokenDefinitions(definitions, 'tipografia', labels)
            .map((item) => item.key),
        ['fontFamily']
    );
});

test('search matches token value types across categories', () => {
    assert.deepEqual(
        filterThemeTokenDefinitions(definitions, 'color', labels)
            .map((item) => item.key),
        ['surfaceBackground', 'titlebarBackground']
    );
});

test('an empty search returns all token definitions', () => {
    assert.deepEqual(
        filterThemeTokenDefinitions(definitions, '   ', labels),
        definitions
    );
});

test('a search without matches returns an empty list', () => {
    assert.deepEqual(
        filterThemeTokenDefinitions(definitions, 'not-a-token', labels),
        []
    );
});
