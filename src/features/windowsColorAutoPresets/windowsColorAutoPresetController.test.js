import assert from 'node:assert/strict';
import test from 'node:test';
import {
    createWindowsColorAutoPresetsController,
    resolveWindowsColorAutoPresetTarget
} from './windowsColorAutoPresetController.js';
import { normalizeWindowsColorAutoPresetSettings } from './windowsColorAutoPresetSettings.js';

const defaultTheme = {
    id: 'default',
    name: 'Default',
    tokens: { accent: '#007acc' }
};
const darkTheme = {
    id: 'night',
    name: 'Night',
    tokens: { accent: '#123456' }
};

function makeThemeSnapshot(activeTheme = darkTheme, defaultThemeId = 'default', extra = {}) {
    return {
        initialized: true,
        activeThemeId: activeTheme.id,
        defaultThemeId,
        activeTheme,
        themes: [defaultTheme, darkTheme],
        previewTheme: null,
        ...extra
    };
}

function createBridgeStub(overrides = {}) {
    const calls = [];
    let connected = true;
    let listener = null;
    const service = {
        calls,
        getSnapshot: () => ({
            status: connected ? 'connected' : 'disconnected',
            connected,
            agentConnected: connected,
            error: null
        }),
        subscribe(handler) {
            listener = handler;
            return () => { listener = null; };
        },
        async connect() {
            return service.getSnapshot();
        },
        async queryAccentCapabilities() {
            calls.push(['accent-capabilities']);
            return { supported: true };
        },
        async queryTaskbarCapabilities() {
            calls.push(['taskbar-capabilities']);
            return { supported: true };
        },
        async applyAccent(color) {
            calls.push(['accent-apply', color]);
            return { success: true, status: 'applied' };
        },
        async restoreAccent() {
            calls.push(['accent-restore']);
            return { success: true, status: 'restored' };
        },
        async applyTaskbar(color, alpha) {
            calls.push(['taskbar-apply', color, alpha]);
            return { success: true, state: 'applied' };
        },
        async restoreTaskbar() {
            calls.push(['taskbar-restore']);
            return { success: true, state: 'disabled' };
        },
        setConnected(value) {
            connected = value;
            listener?.(service.getSnapshot());
        },
        ...overrides
    };
    return service;
}

function createThemeSource(initial) {
    let snapshot = initial;
    const listeners = new Set();
    return {
        getSnapshot: () => snapshot,
        subscribe(listener) {
            listeners.add(listener);
            return () => listeners.delete(listener);
        },
        update(next) {
            snapshot = next;
            listeners.forEach((listener) => listener(snapshot));
        }
    };
}

const enabledSettings = normalizeWindowsColorAutoPresetSettings({
    enabled: true,
    accentEnabled: true,
    taskbarEnabled: true,
    taskbarAlpha: 128
});

test('resuelve Accent y Taskbar Tint desde el tema efectivo sin duplicar el catálogo', () => {
    const target = resolveWindowsColorAutoPresetTarget(
        makeThemeSnapshot(darkTheme),
        enabledSettings
    );
    assert.equal(target.accentColor, '#123456');
    assert.equal(target.taskbarColor, '#123456');
    assert.equal(target.taskbarAlpha, 128);
    assert.equal(target.enabled, true);
});

test('Default libera ambos subsistemas y no confunde el tema predeterminado configurable', () => {
    const defaultTarget = resolveWindowsColorAutoPresetTarget(
        makeThemeSnapshot(defaultTheme, 'default'),
        enabledSettings
    );
    assert.equal(defaultTarget.enabled, false);
    assert.equal(defaultTarget.reason, 'default-theme');

    const customDefault = { ...darkTheme, id: 'night' };
    const configuredDefaultTarget = resolveWindowsColorAutoPresetTarget(
        makeThemeSnapshot(customDefault, 'night'),
        enabledSettings
    );
    assert.equal(configuredDefaultTarget.enabled, false);

    const builtInDefaultTarget = resolveWindowsColorAutoPresetTarget(
        makeThemeSnapshot(defaultTheme, 'night'),
        enabledSettings
    );
    assert.equal(builtInDefaultTarget.enabled, false);
});

test('las sobrescrituras por tema son independientes y la barra hereda Accent si no tiene override', () => {
    const settings = normalizeWindowsColorAutoPresetSettings({
        enabled: true,
        accentColorOverrides: { night: '#abcdef' },
        taskbarColorOverrides: { other: '#ffffff' },
        taskbarAlpha: 200
    });
    const target = resolveWindowsColorAutoPresetTarget(
        makeThemeSnapshot(darkTheme),
        settings
    );
    assert.equal(target.accentColor, '#abcdef');
    assert.equal(target.taskbarColor, '#abcdef');
    assert.equal(target.taskbarAlpha, 200);
});

test('ignora previewTheme y solo sincroniza el tema realmente activo', async () => {
    const source = createThemeSource(makeThemeSnapshot(darkTheme, 'default', {
        previewTheme: { id: 'preview-red', tokens: { accent: '#ff0000' } }
    }));
    const bridge = createBridgeStub();
    const controller = createWindowsColorAutoPresetsController({
        bridgeService: bridge,
        getThemeSnapshot: source.getSnapshot,
        subscribeThemeUpdates: source.subscribe,
        getSettings: () => enabledSettings,
        setIntervalFn: null
    });

    controller.start();
    await controller.sync();
    assert.ok(bridge.calls.some((call) => call[0] === 'accent-apply' && call[1] === '#123456'));
    assert.equal(bridge.calls.some((call) => call.includes('#ff0000')), false);
    controller.stop();
});

test('los cambios de Theme Engine incluyen selección manual y resolución de Theme Auto Presets', async () => {
    const source = createThemeSource(makeThemeSnapshot(darkTheme));
    const bridge = createBridgeStub();
    const controller = createWindowsColorAutoPresetsController({
        bridgeService: bridge,
        getThemeSnapshot: source.getSnapshot,
        subscribeThemeUpdates: source.subscribe,
        getSettings: () => enabledSettings,
        setIntervalFn: null
    });

    controller.start();
    await controller.sync();
    source.update(makeThemeSnapshot({
        ...darkTheme,
        id: 'night',
        tokens: { accent: '#654321' }
    }));
    await controller.sync();

    assert.ok(bridge.calls.some((call) => call[0] === 'accent-apply' && call[1] === '#654321'));
    controller.stop();
});

test('Default restaura Accent y Taskbar Tint por separado', async () => {
    const source = createThemeSource(makeThemeSnapshot(darkTheme));
    const bridge = createBridgeStub();
    const controller = createWindowsColorAutoPresetsController({
        bridgeService: bridge,
        getThemeSnapshot: source.getSnapshot,
        subscribeThemeUpdates: source.subscribe,
        getSettings: () => enabledSettings,
        setIntervalFn: null
    });

    controller.start();
    await controller.sync();
    bridge.calls.length = 0;
    source.update(makeThemeSnapshot(defaultTheme));
    await controller.sync();

    assert.ok(bridge.calls.some((call) => call[0] === 'accent-restore'));
    assert.ok(bridge.calls.some((call) => call[0] === 'taskbar-restore'));
    controller.stop();
});

test('un subsistema no compatible no bloquea el otro', async () => {
    const bridge = createBridgeStub({
        async queryAccentCapabilities() {
            return { supported: false };
        }
    });
    const controller = createWindowsColorAutoPresetsController({
        bridgeService: bridge,
        getThemeSnapshot: () => makeThemeSnapshot(darkTheme),
        getSettings: () => enabledSettings,
        setIntervalFn: null
    });

    controller.start();
    await controller.sync();

    assert.equal(controller.getState().accent.status, 'unsupported');
    assert.equal(controller.getState().taskbar.status, 'applied');
    controller.stop();
});

test('un bridge ausente no lanza errores ni altera el funcionamiento del reproductor', async () => {
    const bridge = createBridgeStub({
        async connect() {
            return { connected: false, status: 'unavailable', error: 'not installed' };
        }
    });
    const controller = createWindowsColorAutoPresetsController({
        bridgeService: bridge,
        getThemeSnapshot: () => makeThemeSnapshot(darkTheme),
        getSettings: () => enabledSettings,
        setIntervalFn: null
    });

    controller.start();
    const state = await controller.sync();
    assert.equal(state.status, 'unavailable');
    assert.equal(bridge.calls.length, 0);
    controller.stop();
});

test('el apagado global y los toggles individuales restauran solo lo que corresponda', async () => {
    const source = createThemeSource(makeThemeSnapshot(darkTheme));
    let settings = enabledSettings;
    const bridge = createBridgeStub();
    const controller = createWindowsColorAutoPresetsController({
        bridgeService: bridge,
        getThemeSnapshot: source.getSnapshot,
        subscribeThemeUpdates: source.subscribe,
        getSettings: () => settings,
        setIntervalFn: null
    });

    controller.start();
    await controller.sync();
    bridge.calls.length = 0;

    settings = normalizeWindowsColorAutoPresetSettings({
        enabled: true,
        accentEnabled: false,
        taskbarEnabled: true,
        taskbarAlpha: 80
    });
    await controller.sync();
    assert.ok(bridge.calls.some((call) => call[0] === 'accent-restore'));
    assert.ok(bridge.calls.some((call) => call[0] === 'taskbar-apply' && call[2] === 80));

    bridge.calls.length = 0;
    settings = normalizeWindowsColorAutoPresetSettings({ enabled: false });
    await controller.sync();
    assert.ok(bridge.calls.some((call) => call[0] === 'accent-restore'));
    assert.ok(bridge.calls.some((call) => call[0] === 'taskbar-restore'));
    controller.stop();
});
