import assert from 'node:assert/strict';
import test from 'node:test';
import { startAppearancePresetControllers } from './appearancePresetBootstrap.js';
import { createWindowsColorAutoPresetsController } from './windowsColorAutoPresetController.js';
import { normalizeWindowsColorAutoPresetSettings } from './windowsColorAutoPresetSettings.js';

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


function createThemeSnapshot(activeTheme) {
    const defaultTheme = { id: 'default', name: 'Default', tokens: { accent: '#007acc' } };
    const nightTheme = { id: 'night', name: 'Night', tokens: { accent: '#123456' } };
    const dayTheme = { id: 'day', name: 'Day', tokens: { accent: '#ffffff' } };
    return {
        initialized: true,
        activeThemeId: activeTheme.id,
        defaultThemeId: 'default',
        activeTheme,
        themes: [defaultTheme, nightTheme, dayTheme],
        previewTheme: null
    };
}

function createIntegrationThemeSource(initialSnapshot) {
    let snapshot = initialSnapshot;
    const listeners = new Set();
    return {
        getSnapshot: () => snapshot,
        subscribe(listener) {
            listeners.add(listener);
            return () => listeners.delete(listener);
        },
        update(nextSnapshot) {
            snapshot = nextSnapshot;
            listeners.forEach((listener) => listener(snapshot));
        }
    };
}

function createIntegrationStorage() {
    const values = new Map();
    return {
        getItem(key) { return values.get(key) ?? null; },
        setItem(key, value) { values.set(key, String(value)); },
        removeItem(key) { values.delete(key); }
    };
}

function createIntegrationBridge() {
    const calls = [];
    const listeners = new Set();
    const snapshot = {
        status: 'connected',
        connected: true,
        agentConnected: true,
        agentProcessId: 4321,
        error: null
    };
    return {
        calls,
        getSnapshot: () => ({ ...snapshot }),
        subscribe(listener) {
            listeners.add(listener);
            return () => listeners.delete(listener);
        },
        async connect() {
            calls.push(['connect']);
            return { ...snapshot };
        },
        async queryWindowsAppearanceCapabilities() {
            calls.push(['capabilities']);
            return { success: true, supported: true };
        },
        async applyWindowsAppearance(mode, color) {
            calls.push(['apply', mode, color]);
            return {
                success: true,
                status: 'applied',
                mode,
                accentColor: color,
                sessionActive: true,
                readbackVerified: true,
                notificationSent: true
            };
        },
        async restoreWindowsAppearance() {
            calls.push(['restore']);
            return {
                success: true,
                status: 'restored',
                externalChangesPreserved: false
            };
        }
    };
}

test('integra el tema inicial publicado antes de aplicar, alterna modos y restaura al entrar en Default', async () => {
    const defaultTheme = { id: 'default', name: 'Default', tokens: { accent: '#007acc' } };
    const nightTheme = { id: 'night', name: 'Night', tokens: { accent: '#123456' } };
    const dayTheme = { id: 'day', name: 'Day', tokens: { accent: '#ffffff' } };
    const startup = [];
    const themeSource = createIntegrationThemeSource(createThemeSnapshot(defaultTheme));
    const bridge = createIntegrationBridge();
    const settings = normalizeWindowsColorAutoPresetSettings({
        enabled: true,
        presets: {
            night: { mode: 'dark-accent', color: '#223344' },
            day: { mode: 'light-taskbar', color: '#aabbcc' }
        }
    });
    const controller = createWindowsColorAutoPresetsController({
        bridgeService: bridge,
        getThemeSnapshot: themeSource.getSnapshot,
        subscribeThemeUpdates: themeSource.subscribe,
        getSettings: () => settings,
        storage: createIntegrationStorage(),
        setIntervalFn: null,
        clearIntervalFn: null
    });

    const release = startAppearancePresetControllers({
        initializeTheme: async () => { startup.push('theme-initialized'); },
        startThemeAutoPresets: () => {
            startup.push('theme-auto-start');
            // Simulate Theme Auto-Presets resolving the active playback context
            // before Windows Color Auto Presets subscribes to ThemeService.
            themeSource.update(createThemeSnapshot(dayTheme));
            return () => startup.push('theme-auto-stop');
        },
        startWindowsColorAutoPresets: () => {
            startup.push('windows-color-start');
            const stop = controller.start();
            return () => {
                stop();
                startup.push('windows-color-stop');
            };
        }
    });

    await flushPromises();
    await controller.sync();

    assert.deepEqual(startup, [
        'theme-initialized',
        'theme-auto-start',
        'windows-color-start'
    ]);
    assert.deepEqual(
        bridge.calls.filter((call) => call[0] === 'apply'),
        [['apply', 'light-taskbar', '#aabbcc']]
    );

    themeSource.update(createThemeSnapshot(nightTheme));
    await controller.sync();
    assert.deepEqual(
        bridge.calls.filter((call) => call[0] === 'apply'),
        [
            ['apply', 'light-taskbar', '#aabbcc'],
            ['apply', 'dark-accent', '#223344']
        ]
    );
    assert.equal(bridge.calls.some((call) => call[0] === 'restore'), false);

    themeSource.update(createThemeSnapshot(defaultTheme));
    await controller.sync();
    assert.equal(bridge.calls.filter((call) => call[0] === 'restore').length, 1);
    assert.equal(controller.getState().status, 'default-theme');

    release();
    assert.deepEqual(startup.slice(3), [
        'windows-color-stop',
        'theme-auto-stop'
    ]);
});
