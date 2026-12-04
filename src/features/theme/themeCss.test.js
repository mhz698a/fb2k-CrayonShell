import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { THEME_TOKEN_KEYS } from './themePresets.js';

function toCssProperty(key) {
    return '--cs-' + key.replace(/[A-Z]/g, (letter) => '-' + letter.toLowerCase());
}

test('la hoja principal declara exactamente todos los tokens del Theme Engine', async () => {
    const css = await readFile(new URL('../../styles/main.css', import.meta.url), 'utf8');
    const declared = new Set(
        [...css.matchAll(/^\s*(--cs-[a-z0-9-]+)\s*:/gm)].map((match) => match[1])
    );
    const expected = new Set(THEME_TOKEN_KEYS.map(toCssProperty));

    assert.deepEqual(
        [...declared].sort(),
        [...expected].sort(),
        'Las variables CSS de :root deben coincidir con el esquema tipado de temas.'
    );
    assert.doesNotMatch(css, /solid\s+--cs-[a-z-]+;/);
});

test('los estilos globales ya no dependen de los alias de color heredados', async () => {
    const css = await readFile(new URL('../../styles/main.css', import.meta.url), 'utf8');
    const legacyAliases = [
        'bg-principal',
        'bg-sidebar',
        'texto-color',
        'accent-color',
        'text-primary',
        'primary-text',
        'panel-background',
        'background',
        'border-color',
        'text-secondary',
        'hover-background',
        'input-background'
    ];

    for (const alias of legacyAliases) {
        assert.equal(css.includes('var(--' + alias), false, 'Alias CSS todavía usado: ' + alias);
        assert.equal(css.includes('--' + alias + ':'), false, 'Alias CSS todavía declarado: ' + alias);
    }
});
