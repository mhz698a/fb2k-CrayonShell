import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeWindowsColorHex } from './windowsColorValue.js';

test('convierte hexadecimal CSS a RGB de seis dígitos', () => {
    assert.equal(normalizeWindowsColorHex('#abc'), '#aabbcc');
    assert.equal(normalizeWindowsColorHex('#abcd'), '#aabbcc');
    assert.equal(normalizeWindowsColorHex('#123456'), '#123456');
    assert.equal(normalizeWindowsColorHex('#12345678'), '#123456');
});

test('convierte rgb, rgba, porcentajes y hsl sin usar el DOM', () => {
    assert.equal(normalizeWindowsColorHex('rgb(18, 52, 86)'), '#123456');
    assert.equal(normalizeWindowsColorHex('rgba(100%, 0%, 0%, .5)'), '#ff0000');
    assert.equal(normalizeWindowsColorHex('hsl(210, 65%, 40%)'), '#2466a8');
});

test('rechaza colores CSS que no pueden representarse como RGB sólido', () => {
    assert.equal(normalizeWindowsColorHex('transparent'), null);
    assert.equal(normalizeWindowsColorHex('currentColor'), null);
    assert.equal(normalizeWindowsColorHex('rgb(300, 0, 0)'), null);
    assert.equal(normalizeWindowsColorHex('#fff00'), null);
});
