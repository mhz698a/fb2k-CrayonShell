import assert from 'node:assert/strict';
import test from 'node:test';
import {
    createWindowsColorAutoPresetsController,
    readWindowsColorPendingRestoreState,
    WINDOWS_COLOR_AUTO_PRESET_DIAGNOSTICS_STORAGE_KEY,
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
        async queryWindowsAppearanceCapabilities() {
            calls.push(['appearance-capabilities']);
            return { success: true, supported: true };
        },
        async queryWindowsAppearanceStatus() {
            calls.push(['appearance-status']);
            return {
                success: true,
                appsUseLightTheme: 0,
                systemUsesLightTheme: 0,
                taskbarAccentVisible: true,
                accentColor: '#123456'
            };
        },
        async applyWindowsAppearance(mode, color) {
            calls.push(['appearance-apply', mode, color]);
            return {
                success: true, status: 'applied', sessionActive: true,
                mode, accentColor: color
            };
        },
        async restoreWindowsAppearance() {
            calls.push(['appearance-restore']);
            return { success: true, status: 'restored', externalChangesPreserved: false };
        },
        async queryTaskbarCapabilities() {
            calls.push(['taskbar-capabilities']);
            return { supported: true };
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
    assert.equal(target.method, 'appearance');
    assert.equal(target.mode, 'dark-accent');
    assert.equal(target.color, '#e0bd42');
    assert.equal(target.accentColor, '#e0bd42');
    assert.equal(target.taskbarColor, null);
    assert.notEqual(target.color, nightTheme.tokens.accent);
});

test('resuelve explícitamente el modo claro sin convertirlo en tinte de taskbar', () => {
    const target = resolveWindowsColorAutoPresetTarget(
        makeThemeSnapshot(dayTheme),
        enabledSettings({ day: { mode: 'light-taskbar', color: '#abcdef' } })
    );
    assert.equal(target.enabled, true);
    assert.equal(target.method, 'appearance');
    assert.equal(target.mode, 'light-taskbar');
    assert.equal(target.color, '#abcdef');
    assert.equal(target.taskbarColor, null);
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

test('aplica el modo de apariencia resuelto sin consultar ExplorerTAP', async () => {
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
        'connect', 'appearance-capabilities', 'appearance-apply'
    ]);
    assert.equal(bridge.calls.some((call) => call[0] === 'taskbar-capabilities'), false);
    assert.equal(bridge.calls.some((call) => call[0] === 'taskbar-apply'), false);
    controller.stop();
});

test('al cambiar de tema aplica el modo y color de la nueva regla', async () => {
    const sourceTheme = createThemeSource(makeThemeSnapshot(nightTheme));
    const settings = enabledSettings({
        night: { mode: 'dark-accent', color: '#223344' },
        day: { mode: 'light-taskbar', color: '#334455' }
    });
    const bridge = createBridgeStub();
    const controller = makeController({ bridge, themeSource: sourceTheme, getSettings: () => settings });
    controller.start();
    await controller.sync();
    bridge.calls.length = 0;

    sourceTheme.update(makeThemeSnapshot(dayTheme));
    const state = await controller.sync();

    assert.deepEqual(bridge.calls.map((call) => call[0]), [
        'connect', 'appearance-capabilities', 'appearance-apply'
    ]);
    assert.equal(state.accent.status, 'applied');
    assert.equal(state.accent.color, '#334455');
    assert.equal(state.accent.mode, 'light-taskbar');
    assert.deepEqual(bridge.calls.filter((call) => call[0] === 'appearance-apply').map(
        (call) => call.slice(1)
    ), [['light-taskbar', '#334455']]);
    assert.equal(bridge.calls.some((call) => call[0] === 'appearance-restore'), false);
    assert.equal(bridge.calls.some((call) => call[0].startsWith('taskbar-')), false);
    controller.stop();
});

test('una regla antigua de Taskbar se migra al modo oscuro personalizado', async () => {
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
    assert.equal(bridge.calls.some((call) => call[0] === 'appearance-apply'), true);
    assert.equal(bridge.calls.some((call) => call[0] === 'taskbar-apply'), false);
    controller.stop();
});

test('mantiene el color manual y el modo y no utiliza el token Accent implícito del tema', async () => {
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
    assert.equal(bridge.calls.some((call) => call[0] === 'appearance-capabilities'), true);
    assert.equal(bridge.calls.some((call) => call[0] === 'taskbar-capabilities'), false);
    controller.stop();
});

test('no repite automáticamente una aplicación fallida mientras el Bridge siga conectado', async () => {
    let intervalCallback = null;
    const bridge = createBridgeStub({
        async applyWindowsAppearance(mode, color) {
            this.calls.push(['appearance-apply', mode, color]);
            throw new Error('Windows no confirmó el cambio de apariencia.');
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
    assert.equal(bridge.calls.filter((call) => call[0] === 'appearance-apply').length, 1);
    await intervalCallback();
    assert.equal(bridge.calls.filter((call) => call[0] === 'appearance-apply').length, 1);
    controller.stop();
});

test('un tema sin regla restaura la sesión de apariencia administrada', async () => {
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
    assert.deepEqual(bridge.calls.map((call) => call[0]), ['connect', 'appearance-restore']);
    assert.equal(state.status, 'no-preset');
    controller.stop();
});

test('Default restaura la apariencia y no aplica la regla del tema predeterminado', async () => {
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
    assert.deepEqual(bridge.calls.map((call) => call[0]), ['connect', 'appearance-restore']);
    assert.equal(controller.getState().status, 'default-theme');
    assert.equal(bridge.calls.some((call) => call[0].endsWith('-apply')), false);
    controller.stop();
});

test('restaura una sesión Taskbar Tint antigua incluso cuando el tema no tiene regla', async () => {
    const storage = createStorage();
    writeWindowsColorPendingRestoreState({ appearance: false, taskbar: true }, storage);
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
        appearance: false, taskbar: false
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

test('desactivar la función restaura la sesión de apariencia sin volver a aplicar la regla', async () => {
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
    assert.deepEqual(bridge.calls.map((call) => call[0]), ['connect', 'appearance-restore']);
    assert.deepEqual(readWindowsColorPendingRestoreState(storage), {
        appearance: false, taskbar: false
    });
    assert.equal(state.status, 'disabled');
    controller.stop();
});

test('restaura una sesión Taskbar Tint anterior antes de aplicar la apariencia', async () => {
    const storage = createStorage();
    writeWindowsColorPendingRestoreState({ appearance: false, taskbar: true }, storage);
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
    assert.ok(calls.indexOf('appearance-apply') > calls.indexOf('taskbar-restore'));
    assert.equal(state.accent.status, 'applied');
    assert.deepEqual(readWindowsColorPendingRestoreState(storage), {
        appearance: true, taskbar: false
    });
    controller.stop();
});

test('guarda la marca de apariencia antes de solicitar el cambio nativo', async () => {
    const storage = createStorage();
    const bridge = createBridgeStub({
        async applyWindowsAppearance(mode, color) {
            assert.deepEqual(readWindowsColorPendingRestoreState(storage), {
                appearance: true, taskbar: false
            });
            this.calls.push(['appearance-apply', mode, color]);
            return { success: true, status: 'applied', sessionActive: true };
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
        appearance: true, taskbar: false
    });
    controller.stop();
});

test('Bridge ausente conserva las marcas pendientes para restaurar después', async () => {
    const storage = createStorage();
    writeWindowsColorPendingRestoreState({ appearance: false, taskbar: true }, storage);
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
        appearance: false, taskbar: true
    });
    controller.stop();
});

test('conserva y reintenta una restauración pendiente después de reconectar Windows Bridge', async () => {
    const storage = createStorage();
    writeWindowsColorPendingRestoreState({
        appearance: true,
        taskbar: false
    }, storage);

    let restoreFailures = 1;
    const bridge = createBridgeStub({
        async restoreWindowsAppearance() {
            this.calls.push(['appearance-restore']);
            if (restoreFailures > 0) {
                restoreFailures -= 1;
                return {
                    success: false,
                    status: 'restore-failed',
                    error: 'La restauración nativa todavía no pudo completarse.'
                };
            }
            return {
                success: true,
                status: 'restored',
                externalChangesPreserved: false
            };
        }
    });
    bridge.setConnected(false);

    const controller = makeController({
        bridge,
        getSettings: () => normalizeWindowsColorAutoPresetSettings({ enabled: false }),
        storage
    });
    controller.start();
    const disconnected = await controller.sync();
    assert.equal(disconnected.status, 'unavailable');
    assert.deepEqual(readWindowsColorPendingRestoreState(storage), {
        appearance: true,
        taskbar: false
    });

    bridge.setConnected(true);
    const failedRestore = await controller.sync();
    assert.equal(failedRestore.status, 'partial');
    assert.deepEqual(readWindowsColorPendingRestoreState(storage), {
        appearance: true,
        taskbar: false
    });

    const restored = await controller.sync();
    assert.equal(restored.status, 'disabled');
    assert.deepEqual(readWindowsColorPendingRestoreState(storage), {
        appearance: false,
        taskbar: false
    });
    assert.equal(
        bridge.calls.filter((call) => call[0] === 'appearance-restore').length,
        2
    );
    controller.stop();
});

test('el ciclo de conexión reintenta una restauración parcial sin desconectar Bridge', async () => {
    const storage = createStorage();
    writeWindowsColorPendingRestoreState({
        appearance: true,
        taskbar: false
    }, storage);

    let restoreFailures = 1;
    let pollConnection = null;
    const bridge = createBridgeStub({
        async restoreWindowsAppearance() {
            this.calls.push(['appearance-restore']);
            if (restoreFailures > 0) {
                restoreFailures -= 1;
                return {
                    success: false,
                    status: 'restore-failed',
                    error: 'Fallo transitorio de restauración.'
                };
            }
            return {
                success: true,
                status: 'restored',
                externalChangesPreserved: false
            };
        }
    });
    const controller = makeController({
        bridge,
        getSettings: () => normalizeWindowsColorAutoPresetSettings({ enabled: false }),
        storage,
        setIntervalFn(callback) {
            pollConnection = callback;
            return 1;
        }
    });

    controller.start();
    const failed = await controller.sync();
    assert.equal(failed.status, 'partial');
    assert.deepEqual(readWindowsColorPendingRestoreState(storage), {
        appearance: true,
        taskbar: false
    });
    assert.equal(bridge.getSnapshot().connected, true);
    assert.equal(typeof pollConnection, 'function');

    await pollConnection();
    assert.deepEqual(readWindowsColorPendingRestoreState(storage), {
        appearance: false,
        taskbar: false
    });
    assert.equal(
        bridge.calls.filter((call) => call[0] === 'appearance-restore').length,
        2
    );
    controller.stop();
});

test('diagnóstico manual consulta el proveedor unificado de apariencia', async () => {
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
    assert.ok(bridge.calls.some((call) => call[0] === 'appearance-capabilities'));
    assert.equal(bridge.calls.some((call) => call[0] === 'taskbar-capabilities'), false);
    assert.equal(bridge.calls.some((call) => call[0].endsWith('-apply')), false);
    controller.stop();
});

test('diagnóstico manual informa cuando los modos de apariencia no son compatibles', async () => {
    const bridge = createBridgeStub({
        async queryWindowsAppearanceCapabilities() {
            this.calls.push(['appearance-capabilities']);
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

test('migra el marcador v1 de Accent a la sesión unificada de apariencia', () => {
    const storage = createStorage();
    storage.setItem(
        'crayonshell.windowsColorAutoPresets.pendingRestore.v1',
        JSON.stringify({ version: 1, accent: true, taskbar: false })
    );

    assert.deepEqual(readWindowsColorPendingRestoreState(storage), {
        appearance: true,
        taskbar: false
    });

    writeWindowsColorPendingRestoreState({
        appearance: false,
        taskbar: false
    }, storage);
    assert.equal(storage.values.has('crayonshell.windowsColorAutoPresets.pendingRestore.v1'), false);
    assert.equal(storage.values.has('crayonshell.windowsColorAutoPresets.pendingRestore.v2'), false);
});

test('marca de restauración corrupta se interpreta de forma conservadora', () => {
    const storage = createStorage();
    storage.setItem(
        'crayonshell.windowsColorAutoPresets.pendingRestore.v1',
        JSON.stringify({ version: 1, accent: 'yes', taskbar: false })
    );
    assert.deepEqual(readWindowsColorPendingRestoreState(storage), {
        appearance: true, taskbar: true
    });
});

test('no vuelve a aplicar la misma intención de apariencia en actualizaciones del mismo tema', async () => {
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
    assert.equal(callsAfterApply.filter((call) => call[0] === 'appearance-apply').length, 1);
    sourceTheme.update(makeThemeSnapshot(nightTheme));
    await controller.sync();
    assert.deepEqual(bridge.calls, callsAfterApply);
    assert.equal(controller.getState().status, 'active');
    assert.equal(controller.getState().accent.color, '#4b6381');
    controller.stop();
});

test('registra y persiste la secuencia de aplicación de Windows Appearance', async () => {
    const storage = createStorage();
    const bridge = createBridgeStub({
        async applyWindowsAppearance(mode, color) {
            this.calls.push(['appearance-apply', mode, color]);
            return {
                success: true,
                status: 'applied',
                mode,
                accentColor: color,
                appsUseLightTheme: mode === 'light-taskbar' ? 1 : 0,
                systemUsesLightTheme: mode === 'light-taskbar' ? 1 : 0,
                taskbarAccentVisible: mode === 'dark-accent',
                readbackVerified: true,
                notificationSent: true,
                sessionActive: true,
                taskbarAccentSuppressed: mode === 'light-taskbar',
                externalChangesPreserved: false
            };
        }
    });
    const controller = makeController({
        bridge,
        getSettings: () => enabledSettings({
            night: { mode: 'dark-accent', color: '#315a84' }
        }),
        storage
    });

    controller.start();
    const result = await controller.sync();
    assert.equal(result.status, 'active');

    const diagnostics = controller.getDiagnostics();
    assert.equal(diagnostics.enabled, true);
    assert.ok(diagnostics.entries.some((entry) => entry.event === 'preset.target.resolved'));
    assert.ok(diagnostics.entries.some((entry) => entry.event === 'bridge.connect.confirmed'));
    assert.ok(diagnostics.entries.some((entry) => entry.event === 'restore.marker.persisted'));
    assert.ok(diagnostics.entries.some((entry) => entry.event === 'appearance.apply.requested'));
    const applyResult = diagnostics.entries.find((entry) =>
        entry.event === 'appearance.apply.result');
    assert.equal(applyResult.level, 'info');
    assert.equal(applyResult.details.response.readbackVerified, true);
    assert.equal(applyResult.details.response.notificationSent, true);
    assert.equal(applyResult.details.response.taskbarAccentVisible, true);

    const persisted = JSON.parse(storage.getItem(WINDOWS_COLOR_AUTO_PRESET_DIAGNOSTICS_STORAGE_KEY));
    assert.equal(persisted.version, 1);
    assert.equal(persisted.enabled, true);
    assert.ok(persisted.entries.length > 0);

    const report = JSON.parse(controller.createDiagnosticsReport());
    assert.equal(report.report, 'CrayonShell Windows Color Auto Presets');
    assert.ok(report.entries.some((entry) => entry.event === 'appearance.apply.result'));
    assert.equal(JSON.stringify(report).includes('Authorization'), false);
    controller.stop();
});

test('permite pausar, reanudar y limpiar la captura de diagnóstico', async () => {
    const storage = createStorage();
    const sourceTheme = createThemeSource(makeThemeSnapshot(nightTheme));
    const controller = makeController({
        bridge: createBridgeStub(),
        themeSource: sourceTheme,
        getSettings: () => enabledSettings({
            night: { mode: 'dark-accent', color: '#223344' },
            day: { mode: 'light-taskbar', color: '#445566' }
        }),
        storage
    });

    controller.start();
    await controller.sync();
    const beforePause = controller.getDiagnostics().entries.length;
    assert.ok(beforePause > 0);

    const paused = controller.setDiagnosticsEnabled(false);
    assert.equal(paused.diagnosticsEnabled, false);
    assert.equal(paused.diagnostics.at(-1).event, 'diagnostics.capture.disabled');
    const afterPause = paused.diagnostics.length;

    sourceTheme.update(makeThemeSnapshot(dayTheme));
    await controller.sync();
    assert.equal(controller.getDiagnostics().entries.length, afterPause);

    const resumed = controller.setDiagnosticsEnabled(true);
    assert.equal(resumed.diagnosticsEnabled, true);
    assert.equal(resumed.diagnostics.at(-1).event, 'diagnostics.capture.enabled');

    const cleared = controller.clearDiagnostics();
    assert.equal(cleared.diagnostics.length, 0);
    assert.deepEqual(controller.getDiagnostics().entries, []);
    const persisted = JSON.parse(storage.getItem(WINDOWS_COLOR_AUTO_PRESET_DIAGNOSTICS_STORAGE_KEY));
    assert.equal(persisted.enabled, true);
    assert.deepEqual(persisted.entries, []);
    controller.stop();
});
