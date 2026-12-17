import assert from 'node:assert/strict';
import test from 'node:test';
import { startAppearancePresetControllers } from './appearancePresetBootstrap.js';

function flushPromises() {
    return new Promise((resolve) => setImmediate(resolve));
}

test('inicializa Theme Auto-Presets antes de Windows Color Auto Presets', async () => {
    const calls = [];
    const release = startAppearancePresetControllers({
        initializeTheme: async () => { calls.push('theme-initialized'); },
        startThemeAutoPresets: () => {
            calls.push('theme-auto-start');
            return () => calls.push('theme-auto-stop');
        },
        startWindowsColorAutoPresets: () => {
            calls.push('windows-color-start');
            return () => calls.push('windows-color-stop');
        }
    });

    await flushPromises();
    assert.deepEqual(calls, [
        'theme-initialized',
        'theme-auto-start',
        'windows-color-start'
    ]);

    release();
    assert.deepEqual(calls.slice(3), [
        'windows-color-stop',
        'theme-auto-stop'
    ]);
});

test('no inicia controladores si Theme Engine no termina de inicializar', async () => {
    const calls = [];
    const errors = [];
    const release = startAppearancePresetControllers({
        initializeTheme: async () => { throw new Error('theme unavailable'); },
        startThemeAutoPresets: () => calls.push('theme-auto-start'),
        startWindowsColorAutoPresets: () => calls.push('windows-color-start'),
        onError: (error) => errors.push(error.message)
    });

    await flushPromises();
    assert.deepEqual(calls, []);
    assert.deepEqual(errors, ['theme unavailable']);
    release();
});

test('cancelar antes de inicializar evita arrancar controladores', async () => {
    const calls = [];
    const release = startAppearancePresetControllers({
        initializeTheme: async () => { calls.push('initialized'); },
        startThemeAutoPresets: () => calls.push('theme-auto-start'),
        startWindowsColorAutoPresets: () => calls.push('windows-color-start')
    });

    release();
    await flushPromises();
    assert.deepEqual(calls, ['initialized']);
});
