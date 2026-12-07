import assert from 'node:assert/strict';
import test from 'node:test';
import {
    createWindowsColorAutoPresetsController,
    readWindowsColorPendingRestoreState,
    resolveWindowsColorAutoPresetTarget,
    writeWindowsColorPendingRestoreState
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

const accentOnlySettings = normalizeWindowsColorAutoPresetSettings({
    enabled: true,
    accentEnabled: true,
    taskbarEnabled: false,
    taskbarAlpha: 128
});
const taskbarOnlySettings = normalizeWindowsColorAutoPresetSettings({
    enabled: true,
    accentEnabled: false,
    taskbarEnabled: true,
    taskbarAlpha: 128
});
const enabledSettings = taskbarOnlySettings;

test('resuelve Accent y Taskbar Tint desde el tema efectivo sin duplicar el catálogo', () => {
    const target = resolveWindowsColorAutoPresetTarget(
        makeThemeSnapshot(darkTheme),
        enabledSettings
    );
    assert.equal(target.accentColor, null);
    assert.equal(target.taskbarColor, '#123456');
    assert.equal(target.taskbarAlpha, 128);
    assert.equal(target.enabled, true);

    const accentTarget = resolveWindowsColorAutoPresetTarget(
        makeThemeSnapshot(darkTheme),
        accentOnlySettings
    );
    assert.equal(accentTarget.accentColor, '#123456');
    assert.equal(accentTarget.taskbarColor, null);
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
        accentEnabled: true,
        taskbarEnabled: false,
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
        getSettings: () => accentOnlySettings,
        storage: createStorage(),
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
        getSettings: () => accentOnlySettings,
        storage: createStorage(),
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

test('Default restaura únicamente el método Taskbar Tint seleccionado', async () => {
    const source = createThemeSource(makeThemeSnapshot(darkTheme));
    const bridge = createBridgeStub();
    const controller = createWindowsColorAutoPresetsController({
        bridgeService: bridge,
        getThemeSnapshot: source.getSnapshot,
        subscribeThemeUpdates: source.subscribe,
        getSettings: () => enabledSettings,
        storage: createStorage(),
        setIntervalFn: null
    });

    controller.start();
    await controller.sync();
    bridge.calls.length = 0;
    source.update(makeThemeSnapshot(defaultTheme));
    await controller.sync();

    assert.equal(bridge.calls.some((call) => call[0] === 'accent-restore'), false);
    assert.ok(bridge.calls.some((call) => call[0] === 'taskbar-restore'));
    controller.stop();
});

test('el método no seleccionado no consulta capacidades ni envía comandos', async () => {
    const bridge = createBridgeStub({
        async queryAccentCapabilities() {
            return { supported: false };
        }
    });
    const controller = createWindowsColorAutoPresetsController({
        bridgeService: bridge,
        getThemeSnapshot: () => makeThemeSnapshot(darkTheme),
        getSettings: () => enabledSettings,
        storage: createStorage(),
        setIntervalFn: null
    });

    controller.start();
    await controller.sync();

    assert.equal(controller.getState().accent.status, 'inactive');
    assert.equal(controller.getState().taskbar.status, 'applied');
    assert.equal(bridge.calls.some((call) => call[0] === 'accent-capabilities'), false);
    assert.equal(bridge.calls.some((call) => call[0] === 'accent-apply'), false);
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
    let settings = accentOnlySettings;
    const bridge = createBridgeStub();
    const controller = createWindowsColorAutoPresetsController({
        bridgeService: bridge,
        getThemeSnapshot: source.getSnapshot,
        subscribeThemeUpdates: source.subscribe,
        getSettings: () => settings,
        storage: createStorage(),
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
    // Accent was already restored when its individual toggle was disabled.
    // Turning off the master switch should restore only the still-managed taskbar.
    assert.equal(bridge.calls.some((call) => call[0] === 'accent-restore'), false);
    assert.ok(bridge.calls.some((call) => call[0] === 'taskbar-restore'));
    assert.deepEqual(controller.getState().pendingRestore, {
        accent: false,
        taskbar: false
    });
    controller.stop();
});


function createStorage() {
    const values = new Map();
    return {
        values,
        getItem(key) { return values.get(key) ?? null; },
        setItem(key, value) { values.set(key, String(value)); },
        removeItem(key) { values.delete(key); }
    };
}

test('no consulta loopback ni solicita permiso cuando la función está desactivada y no hay restauraciones pendientes', async () => {
    const storage = createStorage();
    let connectCalls = 0;
    const bridge = createBridgeStub({
        async connect() {
            connectCalls += 1;
            return { connected: true, status: 'connected' };
        }
    });
    const controller = createWindowsColorAutoPresetsController({
        bridgeService: bridge,
        getThemeSnapshot: () => makeThemeSnapshot(darkTheme),
        getSettings: () => normalizeWindowsColorAutoPresetSettings({ enabled: false }),
        storage,
        setIntervalFn: null
    });

    controller.start();
    const state = await controller.sync();

    assert.equal(connectCalls, 0);
    assert.equal(bridge.calls.length, 0);
    assert.equal(state.status, 'disabled');
    controller.stop();
});

test('un opt-in explícito permite descubrir el bridge con Default sin aplicar colores', async () => {
    const storage = createStorage();
    let connectCalls = 0;
    const bridge = createBridgeStub({
        async connect() {
            connectCalls += 1;
            return { connected: true, status: 'connected' };
        }
    });
    const controller = createWindowsColorAutoPresetsController({
        bridgeService: bridge,
        getThemeSnapshot: () => makeThemeSnapshot(defaultTheme),
        getSettings: () => enabledSettings,
        storage,
        setIntervalFn: null
    });

    controller.start();
    const state = await controller.sync();

    assert.equal(connectCalls, 1);
    assert.equal(bridge.calls.length, 0);
    assert.equal(state.status, 'default-theme');
    controller.stop();
});

test('persiste las marcas de restauración antes de enviar cada aplicación al sistema', async () => {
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
            assert.fail('Accent must not run while Taskbar Tint is the selected method.');
        }
    });
    const controller = createWindowsColorAutoPresetsController({
        bridgeService: bridge,
        getThemeSnapshot: () => makeThemeSnapshot(darkTheme),
        getSettings: () => enabledSettings,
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

test('si una sesión previa dejó Accent pendiente, restaura solo Accent y limpia su marca confirmada', async () => {
    const storage = createStorage();
    writeWindowsColorPendingRestoreState({
        accent: true,
        taskbar: false
    }, storage);
    const bridge = createBridgeStub();
    const controller = createWindowsColorAutoPresetsController({
        bridgeService: bridge,
        getThemeSnapshot: () => makeThemeSnapshot(defaultTheme),
        getSettings: () => normalizeWindowsColorAutoPresetSettings({ enabled: false }),
        storage,
        setIntervalFn: null
    });

    controller.start();
    const state = await controller.sync();

    assert.ok(bridge.calls.some((call) => call[0] === 'accent-restore'));
    assert.equal(bridge.calls.some((call) => call[0] === 'taskbar-restore'), false);
    assert.deepEqual(readWindowsColorPendingRestoreState(storage), {
        accent: false,
        taskbar: false
    });
    assert.equal(state.status, 'disabled');
    controller.stop();
});

test('un bridge ausente conserva la marca pendiente para recuperar la sesión en otro intento', async () => {
    const storage = createStorage();
    writeWindowsColorPendingRestoreState({
        accent: true,
        taskbar: false
    }, storage);
    const bridge = createBridgeStub({
        async connect() {
            return { connected: false, status: 'unavailable', error: 'not installed' };
        }
    });
    const controller = createWindowsColorAutoPresetsController({
        bridgeService: bridge,
        getThemeSnapshot: () => makeThemeSnapshot(defaultTheme),
        getSettings: () => normalizeWindowsColorAutoPresetSettings({ enabled: false }),
        storage,
        setIntervalFn: null
    });

    controller.start();
    const state = await controller.sync();

    assert.equal(state.status, 'unavailable');
    assert.deepEqual(readWindowsColorPendingRestoreState(storage), {
        accent: true,
        taskbar: false
    });
    controller.stop();
});

test('al desactivar la función restaura únicamente subsistemas cuya aplicación se había reservado', async () => {
    const storage = createStorage();
    let settings = enabledSettings;
    const bridge = createBridgeStub();
    const controller = createWindowsColorAutoPresetsController({
        bridgeService: bridge,
        getThemeSnapshot: () => makeThemeSnapshot(darkTheme),
        getSettings: () => settings,
        storage,
        setIntervalFn: null
    });

    controller.start();
    await controller.sync();
    bridge.calls.length = 0;
    settings = normalizeWindowsColorAutoPresetSettings({ enabled: false });
    await controller.sync();

    assert.deepEqual(bridge.calls.filter((call) => call[0].endsWith('-restore')), [
        ['taskbar-restore']
    ]);
    assert.deepEqual(readWindowsColorPendingRestoreState(storage), {
        accent: false,
        taskbar: false
    });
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


test('el diagnóstico manual consulta conexión y capacidades sin aplicar colores', async () => {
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

test('el diagnóstico manual informa por separado capacidades no compatibles y errores', async () => {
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

test('el diagnóstico manual conserva estados independientes cuando Windows Bridge no está disponible', async () => {
    const bridge = createBridgeStub({
        async connect() {
            return { connected: false, status: 'unavailable', error: 'Servicio no instalado' };
        }
    });
    const controller = createWindowsColorAutoPresetsController({
        bridgeService: bridge,
        getThemeSnapshot: () => makeThemeSnapshot(defaultTheme),
        getSettings: () => normalizeWindowsColorAutoPresetSettings({ enabled: false }),
        setIntervalFn: null
    });

    const state = await controller.refreshDiagnostics();

    assert.equal(state.capabilities.accent.status, 'unavailable');
    assert.equal(state.capabilities.taskbar.status, 'unavailable');
    assert.equal(state.capabilities.accent.error, 'Servicio no instalado');
    assert.equal(bridge.calls.length, 0);
    controller.stop();
});
