import assert from 'node:assert/strict';
import test from 'node:test';
import {
    createWindowsColorAutoPresetsController,
    readWindowsColorPendingRestoreState,
    resolveWindowsColorAutoPresetTarget,
    writeWindowsColorPendingRestoreState
} from './windowsColorAutoPresetController.js';
import { normalizeWindowsColorAutoPresetSettings } from './windowsColorAutoPresetSettings.js';

const defaultTheme = { id: 'default', name: 'Default', tokens: { accent: '#007acc' } };
const nightTheme = { id: 'night', name: 'Night', tokens: { accent: '#123456' } };
const dayTheme = { id: 'day', name: 'Day', tokens: { accent: '#ffffff' } };

function makeThemeSnapshot(activeTheme = nightTheme) {
    return {
        initialized: true,
        activeThemeId: activeTheme.id,
        defaultThemeId: 'default',
        activeTheme,
        themes: [defaultTheme, nightTheme, dayTheme],
        previewTheme: null
    };
}

function createStorage() {
    const values = new Map();
    return {
        values,
        getItem(key) { return values.get(key) ?? null; },
        setItem(key, value) { values.set(key, String(value)); },
        removeItem(key) { values.delete(key); }
    };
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
            calls.push(['connect']);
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

function enabledSettings(presets) {
    return normalizeWindowsColorAutoPresetSettings({ enabled: true, presets });
}

function makeController({ bridge, themeSource, getSettings, storage = createStorage(), setIntervalFn = null }) {
    return createWindowsColorAutoPresetsController({
        bridgeService: bridge,
        getThemeSnapshot: themeSource?.getSnapshot || (() => makeThemeSnapshot(nightTheme)),
        subscribeThemeUpdates: themeSource?.subscribe || (() => () => {}),
        getSettings,
        storage,
        setIntervalFn
    });
}

test('resuelve reglas anteriores de Accent y Taskbar al color de énfasis nativo', () => {
    const target = resolveWindowsColorAutoPresetTarget(
        makeThemeSnapshot(nightTheme),
        enabledSettings({ night: { target: 'taskbar', color: '#e0bd42', alpha: 132 } })
    );
    assert.equal(target.enabled, true);
    assert.equal(target.method, 'accent');
    assert.equal(target.color, '#e0bd42');
    assert.equal(target.accentColor, '#e0bd42');
    assert.equal(target.taskbarColor, null);
    assert.notEqual(target.color, nightTheme.tokens.accent);
});

test('resuelve windows-light como modalidad guardada sin destino Accent', () => {
    const target = resolveWindowsColorAutoPresetTarget(
        makeThemeSnapshot(dayTheme),
        enabledSettings({ day: { mode: 'windows-light' } })
    );
    assert.equal(target.mode, 'windows-light');
    assert.equal(target.enabled, false);
    assert.equal(target.method, null);
    assert.equal(target.reason, 'appearance-pending');
    assert.equal(target.accentColor, null);
});

test('windows-light no contacta Bridge ni intenta aplicar un color vacío', async () => {
    const bridge = createBridgeStub();
    const controller = makeController({
        bridge,
        themeSource: createThemeSource(makeThemeSnapshot(dayTheme)),
        getSettings: () => enabledSettings({ day: { mode: 'windows-light' } })
    });
    controller.start();
    const state = await controller.sync();

    assert.equal(state.status, 'appearance-pending');
    assert.deepEqual(bridge.calls, []);
    controller.stop();
});

test('windows-light restaura una sesión Accent anterior antes de quedar pendiente', async () => {
    const storage = createStorage();
    writeWindowsColorPendingRestoreState({ accent: true, taskbar: false }, storage);
    const bridge = createBridgeStub();
    const controller = makeController({
        bridge,
        themeSource: createThemeSource(makeThemeSnapshot(dayTheme)),
        getSettings: () => enabledSettings({ day: { mode: 'windows-light' } }),
        storage
    });
    controller.start();
    const state = await controller.sync();

    assert.deepEqual(bridge.calls.map((call) => call[0]), [
        'connect', 'accent-restore'
    ]);
    assert.equal(state.status, 'appearance-pending');
    assert.deepEqual(readWindowsColorPendingRestoreState(storage), {
        accent: false, taskbar: false
    });
    controller.stop();
});

test('Default y un tema sin regla no aplican colores', () => {
    const settings = enabledSettings({ night: { target: 'taskbar', color: '#123456' } });
    const defaultTarget = resolveWindowsColorAutoPresetTarget(makeThemeSnapshot(defaultTheme), settings);
    const noRuleTarget = resolveWindowsColorAutoPresetTarget(makeThemeSnapshot(dayTheme), settings);
    assert.equal(defaultTarget.enabled, false);
    assert.equal(defaultTarget.reason, 'default-theme');
    assert.equal(noRuleTarget.enabled, false);
    assert.equal(noRuleTarget.reason, 'no-preset');
});

test('aplica Accent nativo inmediatamente sin consultar ExplorerTAP', async () => {
    const bridge = createBridgeStub();
    const controller = makeController({
        bridge,
        getSettings: () => enabledSettings({
            night: { target: 'taskbar', color: '#315a84', alpha: 64 }
        })
    });
    controller.start();
    const state = await controller.sync();

    assert.equal(state.status, 'active');
    assert.equal(state.accent.status, 'applied');
    assert.equal(state.accent.color, '#315a84');
    assert.deepEqual(bridge.calls.map((call) => call[0]), [
        'connect', 'accent-capabilities', 'accent-apply'
    ]);
    assert.equal(bridge.calls.some((call) => call[0] === 'taskbar-capabilities'), false);
    assert.equal(bridge.calls.some((call) => call[0] === 'taskbar-apply'), false);
    controller.stop();
});

test('al cambiar de tema aplica el color de énfasis de la nueva regla', async () => {
    const sourceTheme = createThemeSource(makeThemeSnapshot(nightTheme));
    const settings = enabledSettings({
        night: { target: 'taskbar', color: '#223344', alpha: 120 },
        day: { target: 'accent', color: '#334455' }
    });
    const bridge = createBridgeStub();
    const controller = makeController({ bridge, themeSource: sourceTheme, getSettings: () => settings });
    controller.start();
    await controller.sync();
    bridge.calls.length = 0;

    sourceTheme.update(makeThemeSnapshot(dayTheme));
    const state = await controller.sync();

    assert.deepEqual(bridge.calls.map((call) => call[0]), [
        'connect', 'accent-capabilities', 'accent-apply'
    ]);
    assert.equal(state.accent.status, 'applied');
    assert.equal(state.accent.color, '#334455');
    assert.equal(bridge.calls.some((call) => call[0].startsWith('taskbar-')), false);
    controller.stop();
});

test('una regla guardada como Taskbar también se aplica mediante Accent nativo', async () => {
    const bridge = createBridgeStub();
    const controller = makeController({
        bridge,
        getSettings: () => enabledSettings({
            night: { target: 'taskbar', color: '#e2c35a', alpha: 88 }
        })
    });
    controller.start();
    const state = await controller.sync();
    assert.equal(state.accent.status, 'applied');
    assert.equal(state.accent.color, '#e2c35a');
    assert.equal(bridge.calls.some((call) => call[0] === 'accent-apply'), true);
    assert.equal(bridge.calls.some((call) => call[0] === 'taskbar-apply'), false);
    controller.stop();
});

test('mantiene el color manual y no utiliza el token Accent implícito del tema', async () => {
    const bridge = createBridgeStub();
    const controller = makeController({
        bridge,
        getSettings: () => enabledSettings({
            night: { target: 'accent', color: '#405060' }
        })
    });
    controller.start();
    const state = await controller.sync();
    assert.equal(state.accent.color, '#405060');
    assert.notEqual(state.accent.color, nightTheme.tokens.accent);
    assert.equal(bridge.calls.some((call) => call[0] === 'accent-capabilities'), true);
    assert.equal(bridge.calls.some((call) => call[0] === 'taskbar-capabilities'), false);
    controller.stop();
});

test('no repite automáticamente una aplicación fallida mientras el Bridge siga conectado', async () => {
    let intervalCallback = null;
    const bridge = createBridgeStub({
        async applyAccent(color) {
            this.calls.push(['accent-apply', color]);
            throw new Error('Windows no confirmó el cambio del color de énfasis.');
        }
    });
    const controller = makeController({
        bridge,
        getSettings: () => enabledSettings({
            night: { target: 'accent', color: '#315a84' }
        }),
        setIntervalFn: (callback) => {
            intervalCallback = callback;
            return 1;
        }
    });
    controller.start();
    const result = await controller.sync();
    assert.equal(result.status, 'partial');
    assert.equal(result.accent.status, 'error');
    assert.match(result.accent.error, /no confirmó/);
    assert.equal(bridge.calls.filter((call) => call[0] === 'accent-apply').length, 1);
    await intervalCallback();
    assert.equal(bridge.calls.filter((call) => call[0] === 'accent-apply').length, 1);
    controller.stop();
});

test('un tema sin regla restaura el color de énfasis administrado', async () => {
    const sourceTheme = createThemeSource(makeThemeSnapshot(nightTheme));
    const bridge = createBridgeStub();
    const controller = makeController({
        bridge,
        themeSource: sourceTheme,
        getSettings: () => enabledSettings({
            night: { target: 'accent', color: '#ab9842' }
        })
    });
    controller.start();
    await controller.sync();
    bridge.calls.length = 0;
    sourceTheme.update(makeThemeSnapshot(dayTheme));
    const state = await controller.sync();
    assert.deepEqual(bridge.calls.map((call) => call[0]), ['connect', 'accent-restore']);
    assert.equal(state.status, 'no-preset');
    controller.stop();
});

test('Default restaura Accent y no aplica el color del tema predeterminado', async () => {
    const sourceTheme = createThemeSource(makeThemeSnapshot(nightTheme));
    const bridge = createBridgeStub();
    const controller = makeController({
        bridge,
        themeSource: sourceTheme,
        getSettings: () => enabledSettings({
            night: { target: 'accent', color: '#123456' }
        })
    });
    controller.start();
    await controller.sync();
    bridge.calls.length = 0;
    sourceTheme.update(makeThemeSnapshot(defaultTheme));
    await controller.sync();
    assert.deepEqual(bridge.calls.map((call) => call[0]), ['connect', 'accent-restore']);
    assert.equal(controller.getState().status, 'default-theme');
    assert.equal(bridge.calls.some((call) => call[0].endsWith('-apply')), false);
    controller.stop();
});

test('restaura una sesión Taskbar Tint antigua incluso cuando el tema no tiene regla', async () => {
    const storage = createStorage();
    writeWindowsColorPendingRestoreState({ accent: false, taskbar: true }, storage);
    const bridge = createBridgeStub();
    const controller = makeController({
        bridge,
        themeSource: createThemeSource(makeThemeSnapshot(dayTheme)),
        getSettings: () => enabledSettings({}),
        storage
    });
    controller.start();
    const state = await controller.sync();
    assert.equal(state.status, 'no-preset');
    assert.deepEqual(bridge.calls.map((call) => call[0]), ['connect', 'taskbar-restore']);
    assert.deepEqual(readWindowsColorPendingRestoreState(storage), {
        accent: false, taskbar: false
    });
    controller.stop();
});

test('no contacta loopback cuando la función está desactivada sin restauraciones pendientes', async () => {
    let connectCalls = 0;
    const bridge = createBridgeStub({
        async connect() {
            connectCalls += 1;
            return this.getSnapshot();
        }
    });
    const controller = makeController({
        bridge,
        getSettings: () => normalizeWindowsColorAutoPresetSettings({ enabled: false })
    });
    controller.start();
    const state = await controller.sync();
    assert.equal(connectCalls, 0);
    assert.equal(state.status, 'disabled');
    controller.stop();
});

test('no descubre Bridge cuando el tema no tiene regla ni recuperación pendiente', async () => {
    let connectCalls = 0;
    const bridge = createBridgeStub({
        async connect() {
            connectCalls += 1;
            return this.getSnapshot();
        }
    });
    const controller = makeController({ bridge, getSettings: () => enabledSettings({}) });
    controller.start();
    const state = await controller.sync();
    assert.equal(connectCalls, 0);
    assert.equal(state.status, 'no-preset');
    controller.stop();
});

test('desactivar la función restaura la sesión Accent sin volver a aplicar la regla', async () => {
    const storage = createStorage();
    let settings = enabledSettings({
        night: { target: 'taskbar', color: '#123456' }
    });
    const bridge = createBridgeStub();
    const controller = makeController({ bridge, getSettings: () => settings, storage });
    controller.start();
    await controller.sync();
    bridge.calls.length = 0;
    settings = normalizeWindowsColorAutoPresetSettings({
        enabled: false,
        presets: { night: { target: 'taskbar', color: '#123456' } }
    });
    const state = await controller.sync();
    assert.deepEqual(bridge.calls.map((call) => call[0]), ['connect', 'accent-restore']);
    assert.deepEqual(readWindowsColorPendingRestoreState(storage), {
        accent: false, taskbar: false
    });
    assert.equal(state.status, 'disabled');
    controller.stop();
});

test('restaura una sesión Taskbar Tint anterior antes de aplicar Accent', async () => {
    const storage = createStorage();
    writeWindowsColorPendingRestoreState({ accent: false, taskbar: true }, storage);
    const bridge = createBridgeStub();
    const controller = makeController({
        bridge,
        getSettings: () => enabledSettings({
            night: { target: 'taskbar', color: '#bbaacc', alpha: 120 }
        }),
        storage
    });
    controller.start();
    const state = await controller.sync();
    const calls = bridge.calls.map((call) => call[0]);
    assert.ok(calls.indexOf('taskbar-restore') >= 0);
    assert.ok(calls.indexOf('accent-apply') > calls.indexOf('taskbar-restore'));
    assert.equal(state.accent.status, 'applied');
    assert.deepEqual(readWindowsColorPendingRestoreState(storage), {
        accent: true, taskbar: false
    });
    controller.stop();
});

test('guarda la marca Accent antes de solicitar el cambio nativo', async () => {
    const storage = createStorage();
    const bridge = createBridgeStub({
        async applyAccent(color) {
            assert.deepEqual(readWindowsColorPendingRestoreState(storage), {
                accent: true, taskbar: false
            });
            this.calls.push(['accent-apply', color]);
            return { success: true, status: 'applied' };
        }
    });
    const controller = makeController({
        bridge,
        getSettings: () => enabledSettings({
            night: { target: 'accent', color: '#abbdce' }
        }),
        storage
    });
    controller.start();
    const state = await controller.sync();
    assert.equal(state.accent.status, 'applied');
    assert.deepEqual(readWindowsColorPendingRestoreState(storage), {
        accent: true, taskbar: false
    });
    controller.stop();
});

test('Bridge ausente conserva las marcas pendientes para restaurar después', async () => {
    const storage = createStorage();
    writeWindowsColorPendingRestoreState({ accent: false, taskbar: true }, storage);
    const bridge = createBridgeStub({
        async connect() {
            return { connected: false, status: 'unavailable', error: 'Servicio no instalado' };
        }
    });
    const controller = makeController({
        bridge,
        getSettings: () => enabledSettings({
            night: { target: 'taskbar', color: '#123456' }
        }),
        storage
    });
    controller.start();
    const state = await controller.sync();
    assert.equal(state.status, 'unavailable');
    assert.deepEqual(readWindowsColorPendingRestoreState(storage), {
        accent: false, taskbar: true
    });
    controller.stop();
});

test('diagnóstico manual comprueba solo el proveedor nativo de Windows Accent', async () => {
    const bridge = createBridgeStub();
    const controller = makeController({
        bridge,
        getSettings: () => normalizeWindowsColorAutoPresetSettings({ enabled: false })
    });
    const state = await controller.refreshDiagnostics();
    assert.equal(state.bridge.connected, true);
    assert.equal(state.capabilities.accent.status, 'available');
    assert.equal(state.capabilities.taskbar.status, 'legacy-disabled');
    assert.ok(state.diagnosticsCheckedAt);
    assert.ok(bridge.calls.some((call) => call[0] === 'accent-capabilities'));
    assert.equal(bridge.calls.some((call) => call[0] === 'taskbar-capabilities'), false);
    assert.equal(bridge.calls.some((call) => call[0].endsWith('-apply')), false);
    controller.stop();
});

test('diagnóstico manual informa cuando Windows Accent no es compatible', async () => {
    const bridge = createBridgeStub({
        async queryAccentCapabilities() {
            this.calls.push(['accent-capabilities']);
            return { supported: false, reason: 'Proveedor no compatible' };
        },
        async queryTaskbarCapabilities() {
            this.calls.push(['taskbar-capabilities']);
            throw new Error('Explorer no está disponible');
        }
    });
    const controller = makeController({
        bridge,
        getSettings: () => normalizeWindowsColorAutoPresetSettings({ enabled: false })
    });
    const state = await controller.refreshDiagnostics();
    assert.equal(state.capabilities.accent.status, 'unsupported');
    assert.equal(state.capabilities.accent.error, 'Proveedor no compatible');
    assert.equal(state.capabilities.taskbar.status, 'legacy-disabled');
    assert.equal(bridge.calls.some((call) => call[0] === 'taskbar-capabilities'), false);
    controller.stop();
});

test('marca de restauración corrupta se interpreta de forma conservadora', () => {
    const storage = createStorage();
    storage.setItem(
        'crayonshell.windowsColorAutoPresets.pendingRestore.v1',
        JSON.stringify({ version: 1, accent: 'yes', taskbar: false })
    );
    assert.deepEqual(readWindowsColorPendingRestoreState(storage), {
        accent: true, taskbar: true
    });
});

test('no vuelve a aplicar la misma regla Accent en actualizaciones del mismo tema', async () => {
    const sourceTheme = createThemeSource(makeThemeSnapshot(nightTheme));
    const bridge = createBridgeStub();
    const controller = makeController({
        bridge,
        themeSource: sourceTheme,
        getSettings: () => enabledSettings({
            night: { target: 'taskbar', color: '#4b6381', alpha: 172 }
        })
    });
    controller.start();
    await controller.sync();
    const callsAfterApply = bridge.calls.map((call) => [...call]);
    assert.equal(callsAfterApply.filter((call) => call[0] === 'accent-apply').length, 1);
    sourceTheme.update(makeThemeSnapshot(nightTheme));
    await controller.sync();
    assert.deepEqual(bridge.calls, callsAfterApply);
    assert.equal(controller.getState().status, 'active');
    assert.equal(controller.getState().accent.color, '#4b6381');
    controller.stop();
});
