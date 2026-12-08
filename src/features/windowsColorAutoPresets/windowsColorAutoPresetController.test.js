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

function makeController({ bridge, themeSource, getSettings, storage = createStorage(), delayFn }) {
    return createWindowsColorAutoPresetsController({
        bridgeService: bridge,
        getThemeSnapshot: themeSource?.getSnapshot || (() => makeThemeSnapshot(nightTheme)),
        subscribeThemeUpdates: themeSource?.subscribe || (() => () => {}),
        getSettings,
        storage,
        setIntervalFn: null,
        ...(delayFn ? { delayFn } : {})
    });
}

test('resuelve el color manual y no reutiliza el token Accent del tema', () => {
    const target = resolveWindowsColorAutoPresetTarget(
        makeThemeSnapshot(nightTheme),
        enabledSettings({
            night: { target: 'taskbar', color: '#e0bd42', alpha: 132 }
        })
    );

    assert.equal(target.enabled, true);
    assert.equal(target.method, 'taskbar');
    assert.equal(target.color, '#e0bd42');
    assert.equal(target.taskbarColor, '#e0bd42');
    assert.equal(target.taskbarAlpha, 132);
    assert.equal(target.accentColor, null);
    assert.notEqual(target.color, nightTheme.tokens.accent);
});

test('las reglas Accent antiguas se normalizan al destino Taskbar', () => {
    const target = resolveWindowsColorAutoPresetTarget(
        makeThemeSnapshot(dayTheme),
        enabledSettings({ day: { target: 'accent', color: '#182b40' } })
    );
    assert.equal(target.method, 'taskbar');
    assert.equal(target.accentColor, null);
    assert.equal(target.taskbarColor, '#182b40');
    assert.equal(target.taskbarAlpha, 255);
});

test('Default y un tema sin regla no aplican colores', () => {
    const settings = enabledSettings({
        night: { target: 'taskbar', color: '#123456' }
    });
    const defaultTarget = resolveWindowsColorAutoPresetTarget(makeThemeSnapshot(defaultTheme), settings);
    const noRuleTarget = resolveWindowsColorAutoPresetTarget(makeThemeSnapshot(dayTheme), settings);
    assert.equal(defaultTarget.enabled, false);
    assert.equal(defaultTarget.reason, 'default-theme');
    assert.equal(noRuleTarget.enabled, false);
    assert.equal(noRuleTarget.reason, 'no-preset');
});

test('solo un preset explícito permite la sincronización', () => {
    const target = resolveWindowsColorAutoPresetTarget(
        makeThemeSnapshot(nightTheme),
        normalizeWindowsColorAutoPresetSettings({
            enabled: false,
            presets: { night: { target: 'taskbar', color: '#123456' } }
        })
    );
    assert.equal(target.enabled, false);
    assert.equal(target.reason, 'disabled');
});

test('al cambiar de tema, conserva Taskbar y aplica el color manual de la nueva regla', async () => {
    const sourceTheme = createThemeSource(makeThemeSnapshot(nightTheme));
    const settings = enabledSettings({
        night: { target: 'taskbar', color: '#223344', alpha: 120 },
        day: { target: 'accent', color: '#334455' }
    });
    const bridge = createBridgeStub();
    const controller = makeController({ bridge, themeSource: sourceTheme, getSettings: () => settings });

    controller.start();
    await controller.sync();
    assert.ok(bridge.calls.some((call) => call[0] === 'taskbar-apply'));
    bridge.calls.length = 0;

    sourceTheme.update(makeThemeSnapshot(dayTheme));
    await controller.sync();

    assert.deepEqual(bridge.calls.map((call) => call[0]), [
        'connect', 'taskbar-capabilities', 'taskbar-apply'
    ]);
    assert.equal(controller.getState().taskbar.status, 'applied');
    assert.equal(controller.getState().taskbar.color, '#334455');
    assert.equal(controller.getState().taskbar.alpha, 255);
    assert.equal(bridge.calls.some((call) => call[0] === 'accent-apply'), false);
    assert.deepEqual(readWindowsColorPendingRestoreState(
        { getItem: (key) => null }
    ), { accent: false, taskbar: false });
    controller.stop();
});

test('al cambiar entre temas Accent antiguos, las reglas siguen aplicándose a Taskbar', async () => {
    const sourceTheme = createThemeSource(makeThemeSnapshot(dayTheme));
    const settings = enabledSettings({
        day: { target: 'accent', color: '#223344' },
        night: { target: 'taskbar', color: '#e2c35a', alpha: 88 }
    });
    const bridge = createBridgeStub();
    const controller = makeController({ bridge, themeSource: sourceTheme, getSettings: () => settings });

    controller.start();
    await controller.sync();
    bridge.calls.length = 0;
    sourceTheme.update(makeThemeSnapshot(nightTheme));
    await controller.sync();

    assert.deepEqual(bridge.calls.map((call) => call[0]), [
        'connect', 'taskbar-capabilities', 'taskbar-apply'
    ]);
    assert.equal(controller.getState().taskbar.status, 'applied');
    assert.equal(controller.getState().taskbar.color, '#e2c35a');
    assert.equal(controller.getState().taskbar.alpha, 88);
    assert.equal(controller.getState().accent.status, 'inactive');
    controller.stop();
});

test('una regla antigua Accent no llama al endpoint Accent', async () => {
    const sourceTheme = createThemeSource(makeThemeSnapshot(nightTheme));
    const settings = enabledSettings({
        night: { target: 'taskbar', color: '#223344' },
        day: { target: 'accent', color: '#334455' }
    });
    const bridge = createBridgeStub();
    const controller = makeController({ bridge, themeSource: sourceTheme, getSettings: () => settings });

    controller.start();
    await controller.sync();
    bridge.calls.length = 0;
    sourceTheme.update(makeThemeSnapshot(dayTheme));
    await controller.sync();

    assert.deepEqual(bridge.calls.map((call) => call[0]), [
        'connect', 'taskbar-capabilities', 'taskbar-apply'
    ]);
    assert.equal(controller.getState().status, 'active');
    assert.equal(controller.getState().taskbar.status, 'applied');
    assert.equal(bridge.calls.some((call) => call[0].startsWith('accent-')), false);
    controller.stop();
});

test('solo consulta las capacidades del destino definido en la regla', async () => {
    const bridge = createBridgeStub();
    const controller = makeController({
        bridge,
        getSettings: () => enabledSettings({
            night: { target: 'accent', color: '#405060' }
        })
    });

    controller.start();
    await controller.sync();
    assert.equal(bridge.calls.some((call) => call[0] === 'accent-capabilities'), false);
    assert.equal(bridge.calls.some((call) => call[0] === 'accent-apply'), false);
    assert.ok(bridge.calls.some((call) => call[0] === 'taskbar-capabilities'));
    assert.ok(bridge.calls.some((call) => call[0] === 'taskbar-apply'));
    assert.equal(controller.getState().taskbar.status, 'applied');
    controller.stop();
});

test('espera el estado final de Explorer antes de marcar Taskbar como aplicado', async () => {
    const observed = [
        { success: true, state: 'injecting', jobId: 42 },
        { success: true, state: 'waiting-for-taskbar', jobId: 42 },
        { success: true, state: 'applied', jobId: 42, taskbarCount: 1 }
    ];
    const bridge = createBridgeStub({
        async applyTaskbar(color, alpha) {
            this.calls.push(['taskbar-apply', color, alpha]);
            return { success: true, state: 'injecting', jobId: 42 };
        },
        async queryTaskbarStatus() {
            this.calls.push(['taskbar-status']);
            return observed.shift();
        }
    });
    const controller = makeController({
        bridge,
        getSettings: () => enabledSettings({
            night: { target: 'taskbar', color: '#315a84', alpha: 220 }
        }),
        delayFn: async () => {}
    });

    controller.start();
    const state = await controller.sync();

    assert.equal(state.status, 'active');
    assert.equal(state.taskbar.status, 'applied');
    assert.equal(state.taskbar.response.taskbarCount, 1);
    assert.equal(bridge.calls.filter((call) => call[0] === 'taskbar-status').length, 3);
    controller.stop();
});

test('expone el diagnóstico cuando Explorer no entrega BackgroundFill', async () => {
    const bridge = createBridgeStub({
        async applyTaskbar(color, alpha) {
            this.calls.push(['taskbar-apply', color, alpha]);
            return { success: true, state: 'waiting-for-taskbar', jobId: 91 };
        },
        async queryTaskbarStatus() {
            this.calls.push(['taskbar-status']);
            return {
                success: false,
                state: 'unsupported',
                jobId: 91,
                explorerPid: 456,
                taskbarCount: 0,
                win32Error: 0
            };
        }
    });
    const controller = makeController({
        bridge,
        getSettings: () => enabledSettings({
            night: { target: 'taskbar', color: '#315a84', alpha: 240 }
        }),
        delayFn: async () => {}
    });

    controller.start();
    const state = await controller.sync();

    assert.equal(state.status, 'unsupported');
    assert.equal(state.taskbar.status, 'unsupported');
    assert.match(state.taskbar.error, /BackgroundFill/);
    assert.equal(state.taskbar.response.explorerPid, 456);
    assert.equal(state.taskbar.response.taskbarCount, 0);
    controller.stop();
});

test('publica el conflicto externo de TranslucentTB como estado no compatible', async () => {
    const bridge = createBridgeStub({
        async queryTaskbarCapabilities() {
            this.calls.push(['taskbar-capabilities']);
            return { supported: false, externalTranslucentTbConflict: true };
        }
    });
    const controller = makeController({
        bridge,
        getSettings: () => enabledSettings({
            night: { target: 'taskbar', color: '#315a84' }
        })
    });

    controller.start();
    const state = await controller.sync();

    assert.equal(state.status, 'unsupported');
    assert.equal(state.taskbar.status, 'external-conflict');
    assert.match(state.taskbar.error, /TranslucentTB/);
    assert.equal(bridge.calls.some((call) => call[0] === 'taskbar-apply'), false);
    controller.stop();
});

test('no repite automáticamente una regla fallida mientras Windows Bridge sigue conectado', async () => {
    let intervalCallback = null;
    const bridge = createBridgeStub({
        async applyTaskbar(color, alpha) {
            this.calls.push(['taskbar-apply', color, alpha]);
            return {
                success: true,
                state: 'error',
                win32Error: 1460,
                explorerPid: 456
            };
        }
    });
    const controller = createWindowsColorAutoPresetsController({
        bridgeService: bridge,
        getThemeSnapshot: () => makeThemeSnapshot(nightTheme),
        getSettings: () => enabledSettings({
            night: { target: 'taskbar', color: '#315a84', alpha: 220 }
        }),
        storage: createStorage(),
        setIntervalFn: (callback) => {
            intervalCallback = callback;
            return 1;
        },
        clearIntervalFn: () => {}
    });

    controller.start();
    const result = await controller.sync();
    assert.equal(result.status, 'partial');
    assert.equal(result.taskbar.status, 'error');
    assert.match(result.taskbar.error, /Win32 1460/);
    assert.equal(bridge.calls.filter((call) => call[0] === 'taskbar-apply').length, 1);

    await intervalCallback();

    assert.equal(bridge.calls.filter((call) => call[0] === 'taskbar-apply').length, 1);
    assert.equal(controller.getState().status, 'partial');
    controller.stop();
});

test('un tema sin regla restaura el destino administrado y no deriva un color de sus tokens', async () => {
    const sourceTheme = createThemeSource(makeThemeSnapshot(nightTheme));
    const bridge = createBridgeStub();
    const controller = makeController({
        bridge,
        themeSource: sourceTheme,
        getSettings: () => enabledSettings({
            night: { target: 'taskbar', color: '#ab9842' }
        })
    });

    controller.start();
    await controller.sync();
    bridge.calls.length = 0;
    sourceTheme.update(makeThemeSnapshot(dayTheme));
    await controller.sync();

    assert.deepEqual(bridge.calls.map((call) => call[0]), ['connect', 'taskbar-restore']);
    assert.equal(controller.getState().status, 'no-preset');
    controller.stop();
});

test('Default restaura el destino previo y no aplica el color del tema predeterminado', async () => {
    const sourceTheme = createThemeSource(makeThemeSnapshot(nightTheme));
    const bridge = createBridgeStub();
    const controller = makeController({
        bridge,
        themeSource: sourceTheme,
        getSettings: () => enabledSettings({
            night: { target: 'taskbar', color: '#123456' }
        })
    });

    controller.start();
    await controller.sync();
    bridge.calls.length = 0;
    sourceTheme.update(makeThemeSnapshot(defaultTheme));
    await controller.sync();

    assert.deepEqual(bridge.calls.map((call) => call[0]), ['connect', 'taskbar-restore']);
    assert.equal(controller.getState().status, 'default-theme');
    assert.equal(bridge.calls.some((call) => call[0].endsWith('-apply')), false);
    controller.stop();
});

test('no consulta el loopback cuando la función está desactivada y no hay restauraciones pendientes', async () => {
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

test('no descubre Windows Bridge cuando el tema no tiene regla y no hay recuperación pendiente', async () => {
    let connectCalls = 0;
    const bridge = createBridgeStub({
        async connect() {
            connectCalls += 1;
            return this.getSnapshot();
        }
    });
    const controller = makeController({
        bridge,
        getSettings: () => enabledSettings({})
    });

    controller.start();
    const state = await controller.sync();
    assert.equal(connectCalls, 0);
    assert.equal(state.status, 'no-preset');
    controller.stop();
});

test('el apagado global restaura la sesión activa sin volver a aplicar la regla', async () => {
    const storage = createStorage();
    let settings = enabledSettings({
        night: { target: 'taskbar', color: '#123456' }
    });
    const bridge = createBridgeStub();
    const controller = createWindowsColorAutoPresetsController({
        bridgeService: bridge,
        getThemeSnapshot: () => makeThemeSnapshot(nightTheme),
        getSettings: () => settings,
        storage,
        setIntervalFn: null
    });

    controller.start();
    await controller.sync();
    bridge.calls.length = 0;
    settings = normalizeWindowsColorAutoPresetSettings({
        enabled: false,
        presets: { night: { target: 'taskbar', color: '#123456' } }
    });
    await controller.sync();

    assert.deepEqual(bridge.calls.map((call) => call[0]), ['connect', 'taskbar-restore']);
    assert.deepEqual(readWindowsColorPendingRestoreState(storage), {
        accent: false,
        taskbar: false
    });
    assert.equal(controller.getState().status, 'disabled');
    controller.stop();
});

test('restaura la marca de otra sesión antes de volver a aplicar el destino elegido', async () => {
    const storage = createStorage();
    writeWindowsColorPendingRestoreState({ accent: true, taskbar: true }, storage);
    const bridge = createBridgeStub();
    const controller = createWindowsColorAutoPresetsController({
        bridgeService: bridge,
        getThemeSnapshot: () => makeThemeSnapshot(nightTheme),
        getSettings: () => enabledSettings({
            night: { target: 'taskbar', color: '#bbaacc', alpha: 120 }
        }),
        storage,
        setIntervalFn: null
    });

    controller.start();
    await controller.sync();

    const calls = bridge.calls.map((call) => call[0]);
    const accentRestore = calls.indexOf('accent-restore');
    const taskbarRestore = calls.indexOf('taskbar-restore');
    const taskbarApply = calls.indexOf('taskbar-apply');
    assert.ok(accentRestore >= 0);
    assert.ok(taskbarRestore > accentRestore);
    assert.ok(taskbarApply > taskbarRestore);
    assert.deepEqual(readWindowsColorPendingRestoreState(storage), {
        accent: false,
        taskbar: true
    });
    controller.stop();
});

test('guarda la marca de restauración antes de ejecutar el único destino seleccionado', async () => {
    const storage = createStorage();
    const bridge = createBridgeStub({
        async applyTaskbar(color, alpha) {
            assert.deepEqual(readWindowsColorPendingRestoreState(storage), {
                accent: false,
                taskbar: true
            });
            this.calls.push(['taskbar-apply', color, alpha]);
            return { success: true, state: 'applied' };
        },
        async applyAccent() {
            assert.fail('Una regla Taskbar no debe llamar al motor Accent.');
        }
    });
    const controller = createWindowsColorAutoPresetsController({
        bridgeService: bridge,
        getThemeSnapshot: () => makeThemeSnapshot(nightTheme),
        getSettings: () => enabledSettings({
            night: { target: 'taskbar', color: '#abbdce', alpha: 72 }
        }),
        storage,
        setIntervalFn: null
    });

    controller.start();
    await controller.sync();
    assert.deepEqual(readWindowsColorPendingRestoreState(storage), {
        accent: false,
        taskbar: true
    });
    controller.stop();
});

test('un Bridge ausente conserva la marca pendiente para intentar restaurar después', async () => {
    const storage = createStorage();
    writeWindowsColorPendingRestoreState({ accent: false, taskbar: true }, storage);
    const bridge = createBridgeStub({
        async connect() {
            return { connected: false, status: 'unavailable', error: 'Servicio no instalado' };
        }
    });
    const controller = createWindowsColorAutoPresetsController({
        bridgeService: bridge,
        getThemeSnapshot: () => makeThemeSnapshot(nightTheme),
        getSettings: () => enabledSettings({
            night: { target: 'taskbar', color: '#123456' }
        }),
        storage,
        setIntervalFn: null
    });

    controller.start();
    const state = await controller.sync();
    assert.equal(state.status, 'unavailable');
    assert.deepEqual(readWindowsColorPendingRestoreState(storage), {
        accent: false,
        taskbar: true
    });
    controller.stop();
});

test('diagnóstico manual consulta ambos destinos sin aplicar colores', async () => {
    const bridge = createBridgeStub();
    const controller = createWindowsColorAutoPresetsController({
        bridgeService: bridge,
        getThemeSnapshot: () => makeThemeSnapshot(defaultTheme),
        getSettings: () => normalizeWindowsColorAutoPresetSettings({ enabled: false }),
        setIntervalFn: null
    });

    const state = await controller.refreshDiagnostics();
    assert.equal(state.bridge.connected, true);
    assert.equal(state.capabilities.accent.status, 'available');
    assert.equal(state.capabilities.taskbar.status, 'available');
    assert.ok(state.diagnosticsCheckedAt);
    assert.ok(bridge.calls.some((call) => call[0] === 'accent-capabilities'));
    assert.ok(bridge.calls.some((call) => call[0] === 'taskbar-capabilities'));
    assert.equal(bridge.calls.some((call) => call[0].endsWith('-apply')), false);
    controller.stop();
});

test('diagnóstico manual distingue proveedores no compatibles y errores', async () => {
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
    const controller = createWindowsColorAutoPresetsController({
        bridgeService: bridge,
        getThemeSnapshot: () => makeThemeSnapshot(defaultTheme),
        getSettings: () => normalizeWindowsColorAutoPresetSettings({ enabled: false }),
        setIntervalFn: null
    });

    const state = await controller.refreshDiagnostics();
    assert.equal(state.capabilities.accent.status, 'unsupported');
    assert.equal(state.capabilities.accent.error, 'Proveedor no compatible');
    assert.equal(state.capabilities.taskbar.status, 'error');
    assert.equal(state.capabilities.taskbar.error, 'Explorer no está disponible');
    controller.stop();
});

test('una marca de restauración corrupta se interpreta de forma conservadora', () => {
    const storage = createStorage();
    storage.setItem(
        'crayonshell.windowsColorAutoPresets.pendingRestore.v1',
        JSON.stringify({ version: 1, accent: 'yes', taskbar: false })
    );
    assert.deepEqual(readWindowsColorPendingRestoreState(storage), {
        accent: true,
        taskbar: true
    });
});


test('no vuelve a enviar la misma regla de barra cuando el tema emite otra actualización sin cambiar', async () => {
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
    assert.equal(callsAfterApply.filter((call) => call[0] === 'taskbar-apply').length, 1);

    sourceTheme.update(makeThemeSnapshot(nightTheme));
    await controller.sync();

    assert.deepEqual(bridge.calls, callsAfterApply);
    assert.equal(controller.getState().status, 'active');
    assert.equal(controller.getState().taskbar.color, '#4b6381');
    assert.equal(controller.getState().taskbar.alpha, 172);
    controller.stop();
});
