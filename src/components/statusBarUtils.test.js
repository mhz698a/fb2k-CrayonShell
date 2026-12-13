import assert from 'node:assert/strict';
import test from 'node:test';
import { clampStatusBarContextMenuPosition } from './statusBarUtils.js';

test('conserva el punto del clic cuando el menú cabe en el viewport', () => {
    assert.deepEqual(clampStatusBarContextMenuPosition({
        anchorX: 120,
        anchorY: 180,
        menuWidth: 270,
        menuHeight: 320,
        viewportWidth: 1280,
        viewportHeight: 720
    }), { left: 120, top: 180 });
});

test('usa la altura medida del menú para evitar el desfase vertical al acercarse al borde inferior', () => {
    assert.deepEqual(clampStatusBarContextMenuPosition({
        anchorX: 1180,
        anchorY: 690,
        menuWidth: 270,
        menuHeight: 320,
        viewportWidth: 1280,
        viewportHeight: 720
    }), { left: 1002, top: 392 });
});

test('mantiene el menú dentro del margen cuando es mayor que el viewport', () => {
    assert.deepEqual(clampStatusBarContextMenuPosition({
        anchorX: 400,
        anchorY: 500,
        menuWidth: 600,
        menuHeight: 900,
        viewportWidth: 500,
        viewportHeight: 600
    }), { left: 8, top: 8 });
});
