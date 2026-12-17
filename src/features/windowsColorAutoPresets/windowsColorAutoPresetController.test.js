import assert from 'node:assert/strict';
import test from 'node:test';
import {
    createWindowsColorAutoPresetsController,
    readWindowsColorPendingRestoreState,
    resolveWindowsColorAutoPresetTarget,
    writeWindowsColorPendingRestoreState
} from './windowsColorAutoPresetController.js';
import { normalizeWindowsColorAutoPresetSettings } from './windowsColorAutoPresetSettings.js';
import { createThemeAutoPresetController } from '../themeAutoPreset/themeAutoPresetController.js';
import { createWindowsColorAutoPresetDiagnostics } from './windowsColorAutoPresetDiagnostics.js';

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

function createTrackContextSource(initial = { path: '' }) {
    let snapshot = initial;
    const listeners = new Set();
    return {
        getSnapshot: () => snapshot,
        subscribe(listener) {
            listeners.add(listener);
            return () => listeners.delete(listener);
        },
        async publish(event) {
            snapshot = event?.context || snapshot;
            await Promise.all([...listeners].map((listener) => listener(event)));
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
        async queryAppearanceCapabilities() {
            calls.push(['appearance-capabilities']);
            return { supported: true, provider: 'windows-registry-v1' };
        },
        async queryAppearanceStatus() {
            calls.push(['appearance-status']);
            return { success: true, state: 'dark-applied', mode: 'dark' };
        },
        async applyAppearance(mode) {
            calls.push(['appearance-apply', mode]);
            return {
                success: true, status: 'success', mode,
                readbackVerified: true, notificationSent: true
            };
        },
        async restoreAppearance() {
            calls.push(['appearance-restore']);
            return { success: true, status: 'success' };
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
            return {
                success: true, status: 'applied', applied: true,
                appliedRgb: Number.parseInt(String(color).slice(1), 16),
                readbackVerified: true, notificationSent: true
            };
        },
        async restoreAccent() {
            calls.push(['accent-restore']);
            return { success: true, status: 'restored' };
        },
        async disableAccentForLight(color) {
            calls.push(['accent-disable', color]);
            return {
                success: true, status: 'disabled-for-light',
                readbackVerified: true, notificationSent: true, snapshotActive: true,
                appliedRgb: Number.parseInt(String(color || '#007acc').slice(1), 16)
            };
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

function makeController({ bridge, themeSource, getSettings, storage = createStorage(), setIntervalFn = null, delayFn, diagnostics }) {
    return createWindowsColorAutoPresetsController({
        bridgeService: bridge,
        getThemeSnapshot: themeSource?.getSnapshot || (() => makeThemeSnapshot(nightTheme)),
        subscribeThemeUpdates: themeSource?.subscribe || (() => () => {}),
        getSettings,
        storage,
        setIntervalFn,
        delayFn,
        diagnostics
    });
}

test('registra el preset, la respuesta de Bridge y el despacho nativo de Accent', async () => {
    const diagnostics = createWindowsColorAutoPresetDiagnostics({ storage: createStorage() });
    diagnostics.setEnabled(true);
    const bridge = createBridgeStub();
    bridge.applyAccent = async function (color) {
        this.calls.push(['accent-apply', color]);
        return {
            success: true,
            status: 'applied',
            applied: true,
            appliedRgb: Number.parseInt(String(color).slice(1), 16),
            readbackVerified: true,
            notificationQueued: true,
            notificationGeneration: 7,
            bridgeTrace: {
                operationId: 44,
                operation: 'accent.apply',
                agentProcessId: 812,
                agentIpcDurationMs: 3
            }
        };
    };
    bridge.queryAccentDiagnostics = async function () {
        this.calls.push(['accent-diagnostics']);
        return {
            success: true,
            workerRunning: true,
            notificationPending: false,
            latestGeneration: 7,
            completedGeneration: 7,
            requestedRgb: 0x334455,
            completedRgb: 0x334455,
            settingsNotification: 'dispatched',
            themeNotification: 'dispatched',
            startMenuHostRefreshAttempted: true,
            startMenuHostRefreshFound: true,
            win32Error: 0,
            bridgeTrace: {
                operationId: 45,
                operation: 'accent.diagnostics',
                agentProcessId: 812,
                agentIpcDurationMs: 1
            }
        };
    };

    const controller = makeController({
        bridge,
        diagnostics,
        themeSource: createThemeSource(makeThemeSnapshot(nightTheme)),
        getSettings: () => enabledSettings({ night: { mode: 'custom-color', color: '#334455' } }),
        delayFn: async () => {}
    });
    controller.start();
    await controller.sync();
    for (let attempt = 0; attempt < 12; attempt += 1) {
        await new Promise((resolve) => setImmediate(resolve));
    }

    const events = diagnostics.getSnapshot().events;
    assert.equal(events.some((entry) => entry.event === 'preset-target-resolved'), true);
    assert.equal(events.some((entry) => entry.event === 'bridge-request'
        && entry.details.operation === 'accent.apply'), true);
    assert.equal(events.some((entry) => entry.event === 'bridge-trace'
        && entry.details.trace.operationId === 44), true);
    const completed = events.find((entry) => entry.event === 'accent-notification-completed');
    assert.equal(completed?.details.requestedGeneration, 7);
    assert.equal(completed?.details.worker.settingsNotification, 'dispatched');
    assert.equal(completed?.details.worker.themeNotification, 'dispatched');
    assert.equal(completed?.details.worker.startMenuHostRefreshFound, true);
    controller.stop();
});

test('mantiene el diagnóstico Accent activo hasta 15 segundos para broadcasts del shell', async () => {
    const diagnostics = createWindowsColorAutoPresetDiagnostics({ storage: createStorage() });
    diagnostics.setEnabled(true);
    const bridge = createBridgeStub();
    let pollCount = 0;
    bridge.applyAccent = async function (color) {
        this.calls.push(['accent-apply', color]);
        return {
            success: true,
            status: 'applied',
            applied: true,
            appliedRgb: Number.parseInt(String(color).slice(1), 16),
            readbackVerified: true,
            notificationQueued: true,
            notificationGeneration: 8,
            bridgeTrace: {
                operationId: 54,
                operation: 'accent.apply',
                agentProcessId: 812,
                agentIpcDurationMs: 3
            }
        };
    };
    bridge.queryAccentDiagnostics = async function () {
        this.calls.push(['accent-diagnostics']);
        pollCount += 1;
        const completed = pollCount >= 35;
        return {
            success: true,
            workerRunning: true,
            notificationPending: !completed,
            latestGeneration: 8,
            completedGeneration: completed ? 8 : 0,
            requestedRgb: 0x334455,
            completedRgb: completed ? 0x334455 : 0,
            settingsNotification: completed ? 'dispatched' : 'pending',
            themeNotification: completed ? 'dispatched' : 'pending',
            startMenuHostRefreshAttempted: completed,
            startMenuHostRefreshFound: completed,
            win32Error: 0,
            bridgeTrace: {
                operationId: 55,
                operation: 'accent.diagnostics',
                agentProcessId: 812,
                agentIpcDurationMs: 1
            }
        };
    };

    const controller = makeController({
        bridge,
        diagnostics,
        themeSource: createThemeSource(makeThemeSnapshot(nightTheme)),
        getSettings: () => enabledSettings({ night: { mode: 'custom-color', color: '#334455' } }),
        delayFn: async () => {}
    });
    controller.start();
    await controller.sync();
    for (let attempt = 0; attempt < 80; attempt += 1) {
        await new Promise((resolve) => setImmediate(resolve));
    }

    const events = diagnostics.getSnapshot().events;
    const completed = events.find((entry) => entry.event === 'accent-notification-completed');
    assert.equal(pollCount, 35);
    assert.equal(completed?.details.attempt, 35);
    assert.equal(completed?.details.worker.completedGeneration, 8);
    assert.equal(events.some((entry) => entry.event === 'accent-notification-timeout'), false);
    controller.stop();
});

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

test('resuelve windows-light con Accent configurable oculto en Inicio/barra', () => {
    const target = resolveWindowsColorAutoPresetTarget(
        makeThemeSnapshot(dayTheme),
        enabledSettings({ day: { mode: 'windows-light', color: '#123456' } })
    );
    assert.equal(target.mode, 'windows-light');
    assert.equal(target.enabled, true);
    assert.equal(target.method, 'accent');
    assert.equal(target.appearanceMode, 'light');
    assert.equal(target.reason, null);
    assert.equal(target.accentColor, '#123456');
    assert.equal(target.color, '#123456');
    assert.equal(target.taskbarColor, null);
});

test('windows-light desactiva el Accent de Inicio/barra antes de aplicar apariencia clara', async () => {
    const bridge = createBridgeStub();
    const controller = makeController({
        bridge,
        themeSource: createThemeSource(makeThemeSnapshot(dayTheme)),
        getSettings: () => enabledSettings({ day: { mode: 'windows-light' } })
    });
    controller.start();
    const state = await controller.sync();

    assert.equal(state.status, 'active');
    assert.deepEqual(state.appearance, {
        status: 'applied',
        mode: 'light',
        response: {
            success: true, status: 'success', mode: 'light',
            readbackVerified: true, notificationSent: true
        },
        error: null
    });
    assert.deepEqual(bridge.calls.map((call) => call[0]), [
        'connect', 'accent-disable', 'appearance-capabilities', 'appearance-apply'
    ]);
    assert.equal(state.accent.status, 'disabled-for-light');
    assert.equal(state.accent.color, '#007acc');
    assert.equal(state.accent.response.appliedRgb, 0x007acc);
    assert.deepEqual(bridge.calls.find((call) => call[0] === 'accent-disable'), ['accent-disable', '#007acc']);
    assert.equal(bridge.calls.some((call) => call[0] === 'accent-apply'), false);
    assert.deepEqual(state.pendingRestore, {
        accent: true, taskbar: false, appearance: true
    });
    const callsAfterApply = bridge.calls.length;
    await controller.sync();
    assert.equal(bridge.calls.length, callsAfterApply,
        'an active Light + Accent-suspension session must not be applied repeatedly');
    controller.stop();
});

test('aplica la regla del tema resuelto por Theme Auto-Presets cuando playback se detiene', async () => {
    const themeSource = createThemeSource(makeThemeSnapshot(nightTheme));
    const trackContextSource = createTrackContextSource({ path: 'C:\\Music\\night.mp3' });
    const bridge = createBridgeStub();

    // Mirror Theme Auto-Presets: on stop it resolves the no-track rule and
    // publishes the resulting effective theme through ThemeService.
    trackContextSource.subscribe((event) => {
        if (event?.type === 'stopped') themeSource.update(makeThemeSnapshot(dayTheme));
    });

    const controller = makeController({
        bridge,
        themeSource,
        getSettings: () => enabledSettings({
            night: { mode: 'custom-color', color: '#334455' },
            day: { mode: 'custom-color', color: '#a1b2c3' }
        })
    });

    controller.start();
    await controller.sync();
    assert.equal(controller.getState().themeId, 'night');
    assert.equal(controller.getState().accent.color, '#334455');

    bridge.calls.length = 0;
    await trackContextSource.publish({
        type: 'stopped',
        context: { path: '', reason: 'user_stop' }
    });
    const state = await controller.sync();

    assert.equal(state.status, 'active');
    assert.equal(state.themeId, 'day');
    assert.equal(state.accent.status, 'applied');
    assert.equal(state.accent.color, '#a1b2c3');
    assert.deepEqual(
        bridge.calls.filter((call) => call[0] === 'accent-apply'),
        [['accent-apply', '#a1b2c3']]
    );
    controller.stop();
});

test('reconcilia Light → Dark en el mismo evento de cambio de pista y aplica Accent después de Appearance', async () => {
    const themeSource = createThemeSource(makeThemeSnapshot(dayTheme));
    const trackContextSource = createTrackContextSource({ path: 'C:\\Music\\day.mp3' });
    const bridge = createBridgeStub();
    // Mirror Theme Auto-Presets: its track listener is registered before
    // Windows Color Auto Presets and applies the resolved theme synchronously.
    trackContextSource.subscribe((event) => {
        if (event?.type === 'trackChanged') themeSource.update(makeThemeSnapshot(nightTheme));
    });
    const controller = makeController({
        bridge,
        themeSource,
        getSettings: () => enabledSettings({
            day: { mode: 'windows-light', color: '#123456' },
            night: { mode: 'custom-color', color: '#334455' }
        })
    });

    controller.start();
    await controller.sync();
    assert.equal(controller.getState().appearance.mode, 'light');

    bridge.calls.length = 0;
    await trackContextSource.publish({
        type: 'trackChanged',
        context: { path: 'C:\\Music\\night.mp3', reason: 'track-changed' }
    });
    await controller.sync();

    const darkAppearanceIndex = bridge.calls.findIndex((call) => (
        call[0] === 'appearance-apply' && call[1] === 'dark'
    ));
    const customAccentIndex = bridge.calls.findIndex((call) => (
        call[0] === 'accent-apply' && call[1] === '#334455'
    ));
    assert.ok(darkAppearanceIndex >= 0, 'the track change should apply Windows Dark immediately');
    assert.ok(customAccentIndex > darkAppearanceIndex,
        'the selected Accent must be applied only after Dark has been confirmed');
    assert.equal(controller.getState().themeId, 'night');
    assert.equal(controller.getState().accent.color, '#334455');
    assert.equal(controller.getState().accent.status, 'applied');
    controller.stop();
});

test('reintenta Accent diferido al cambiar de Windows Light a Dark sin repetir Appearance', async () => {
    const sourceTheme = createThemeSource(makeThemeSnapshot(dayTheme));
    const trackContextSource = createTrackContextSource({ path: 'C:\\Music\\day.mp3' });
    const bridge = createBridgeStub();
    let accentAttempts = 0;
    bridge.applyAccent = async function (color) {
        this.calls.push(['accent-apply', color]);
        accentAttempts += 1;
        const appliedRgb = Number.parseInt(color.slice(1), 16);
        return accentAttempts === 1
            ? {
                success: true, status: 'deferred-by-focus', applied: false,
                appliedRgb, readbackVerified: true, notificationSent: true
            }
            : {
                success: true, status: 'applied', applied: true,
                appliedRgb, readbackVerified: true, notificationSent: true
            };
    };

    trackContextSource.subscribe((event) => {
        if (event?.type === 'trackChanged') {
            sourceTheme.update(makeThemeSnapshot(nightTheme));
        }
    });
    const controller = makeController({
        bridge,
        themeSource: sourceTheme,
        getSettings: () => enabledSettings({
            day: { mode: 'windows-light', color: '#123456' },
            night: { mode: 'custom-color', color: '#334455' }
        }),
        delayFn: async () => {}
    });

    controller.start();
    await controller.sync();
    assert.equal(controller.getState().appearance.mode, 'light');

    bridge.calls.length = 0;
    await trackContextSource.publish({
        type: 'trackChanged',
        context: { path: 'C:\\Music\\night.mp3', reason: 'track-changed' }
    });
    await controller.sync();
    for (let attempt = 0; attempt < 6; attempt += 1) {
        await new Promise((resolve) => setImmediate(resolve));
    }

    const state = controller.getState();
    assert.equal(state.status, 'active');
    assert.equal(state.appearance.mode, 'dark');
    assert.equal(state.accent.status, 'applied');
    assert.equal(state.accent.color, '#334455');
    assert.equal(bridge.calls.filter((call) => call[0] === 'appearance-apply' && call[1] === 'dark').length, 1,
        'a retry must not re-apply the already confirmed Dark appearance');
    assert.equal(bridge.calls.filter((call) => call[0] === 'accent-apply').length, 2,
        'the controller must retry a deferred Accent request');
    controller.stop();
});

test('inicia con el tema ya resuelto por la pista activa antes de aplicar Accent', async () => {
    const sourceTheme = createThemeSource(makeThemeSnapshot(dayTheme));
    const bridge = createBridgeStub();

    // App waits for Playback Controller and publishes the already-playing
    // track before starting Windows Color Auto Presets. Theme Auto-Presets
    // applies the resolved theme through ThemeService.
    sourceTheme.update(makeThemeSnapshot(nightTheme));

    const controller = makeController({
        bridge,
        themeSource: sourceTheme,
        getSettings: () => enabledSettings({
            day: { mode: 'windows-light', color: '#123456' },
            night: { mode: 'custom-color', color: '#456789' }
        })
    });

    controller.start();
    const state = await controller.sync();

    assert.equal(state.status, 'active');
    assert.equal(state.themeId, 'night');
    assert.equal(state.accent.status, 'applied');
    assert.equal(state.accent.color, '#456789');
    assert.equal(bridge.calls.some((call) => call[0] === 'accent-apply' && call[1] === '#456789'), true);
    assert.equal(bridge.calls.some((call) => call[0] === 'accent-apply' && call[1] === '#123456'), false);
    assert.equal(bridge.calls.filter((call) => call[0] === 'appearance-apply' && call[1] === 'dark').length, 1);
    controller.stop();
});

test('Accent consume el tema comprometido por Theme Auto-Presets al iniciar y al detener playback', async () => {
    let activeThemeId = 'day';
    const themeAutoPreset = createThemeAutoPresetController({
        getSettings: () => ({
            enabled: true,
            folderRules: [{
                id: 'night-folder',
                path: 'C:\\Music',
                themeId: 'night',
                priority: 0,
                enabled: true
            }],
            trackRules: []
        }),
        getThemeSnapshot: () => ({
            ...makeThemeSnapshot(activeThemeId === 'night' ? nightTheme : dayTheme),
            preferredThemeId: 'day'
        }),
        applyTheme: (themeId) => {
            activeThemeId = themeId;
        },
        getCurrentTrackPath: () => 'C:\\Music\\night.mp3',
        isAvailable: () => true,
        subscribeEvents: () => () => {},
        subscribeThemeUpdates: () => () => {}
    });

    // Startup resolves the playing track before Windows Color subscribes.
    themeAutoPreset.start();
    assert.equal(themeAutoPreset.getState().activeThemeId, 'night');

    const effectiveThemeSource = {
        getSnapshot() {
            const themeId = themeAutoPreset.getState().activeThemeId || activeThemeId;
            return makeThemeSnapshot(themeId === 'night' ? nightTheme : dayTheme);
        },
        subscribe(listener) {
            return themeAutoPreset.subscribe(listener);
        }
    };
    const bridge = createBridgeStub();
    const controller = makeController({
        bridge,
        themeSource: effectiveThemeSource,
        getSettings: () => enabledSettings({
            day: { mode: 'custom-color', color: '#a1b2c3' },
            night: { mode: 'custom-color', color: '#334455' }
        })
    });

    controller.start();
    let state = await controller.sync();
    assert.equal(state.themeId, 'night');
    assert.equal(state.accent.color, '#334455');

    bridge.calls.length = 0;

    // A stop resolves the no-track fallback. Windows Color receives only the
    // Theme Auto-Presets state published after that resolution completes.
    themeAutoPreset.syncTrack('');
    state = await controller.sync();

    assert.equal(state.themeId, 'day');
    assert.equal(state.accent.status, 'applied');
    assert.equal(state.accent.color, '#a1b2c3');
    assert.deepEqual(
        bridge.calls.filter((call) => call[0] === 'accent-apply'),
        [['accent-apply', '#a1b2c3']]
    );

    controller.stop();
    themeAutoPreset.stop();
});

test('windows-light desactiva temporalmente Accent antes de aplicar la apariencia clara', async () => {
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
        'connect', 'accent-disable', 'appearance-capabilities', 'appearance-apply'
    ]);
    assert.equal(state.status, 'active');
    assert.equal(state.accent.status, 'disabled-for-light');
    assert.equal(state.appearance.status, 'applied');
    assert.deepEqual(readWindowsColorPendingRestoreState(storage), {
        accent: true, taskbar: false, appearance: true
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
        'connect', 'appearance-capabilities', 'appearance-apply',
        'accent-capabilities', 'accent-apply'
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
        'connect', 'appearance-capabilities', 'appearance-apply',
        'accent-capabilities', 'accent-apply'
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

test('reintenta una operación Accent fallida aunque el Bridge siga conectado', async () => {
    let intervalCallback = null;
    let attempts = 0;
    const bridge = createBridgeStub({
        async applyAccent(color) {
            this.calls.push(['accent-apply', color]);
            attempts += 1;
            if (attempts === 1) {
                throw new Error('Windows no confirmó el cambio del color de énfasis.');
            }
            return {
                success: true, status: 'applied', applied: true,
                appliedRgb: Number.parseInt(String(color).slice(1), 16),
                readbackVerified: true, notificationSent: true
            };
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
    assert.equal(bridge.calls.filter((call) => call[0] === 'accent-apply').length, 2);
    assert.equal(controller.getState().status, 'active');
    assert.equal(controller.getState().accent.status, 'applied');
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
    assert.deepEqual(bridge.calls.map((call) => call[0]), [
        'connect', 'accent-restore', 'appearance-restore'
    ]);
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
    assert.deepEqual(bridge.calls.map((call) => call[0]), [
        'connect', 'accent-restore', 'appearance-restore'
    ]);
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
        accent: false, taskbar: false, appearance: false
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
    assert.deepEqual(bridge.calls.map((call) => call[0]), [
        'connect', 'accent-restore', 'appearance-restore'
    ]);
    assert.deepEqual(readWindowsColorPendingRestoreState(storage), {
        accent: false, taskbar: false, appearance: false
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
        accent: true, taskbar: false, appearance: true
    });
    controller.stop();
});

test('guarda la marca Accent antes de solicitar el cambio nativo', async () => {
    const storage = createStorage();
    const bridge = createBridgeStub({
        async applyAccent(color) {
            assert.deepEqual(readWindowsColorPendingRestoreState(storage), {
                accent: true, taskbar: false, appearance: true
            });
            this.calls.push(['accent-apply', color]);
            return {
                success: true, status: 'applied', applied: true,
                appliedRgb: Number.parseInt(String(color).slice(1), 16),
                readbackVerified: true, notificationSent: true
            };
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
        accent: true, taskbar: false, appearance: true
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
        accent: false, taskbar: true, appearance: false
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
    assert.equal(state.capabilities.appearance.status, 'available');
    assert.equal(state.capabilities.taskbar.status, 'legacy-disabled');
    assert.ok(state.diagnosticsCheckedAt);
    assert.ok(bridge.calls.some((call) => call[0] === 'accent-capabilities'));
    assert.ok(bridge.calls.some((call) => call[0] === 'appearance-capabilities'));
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

test('migra una marca pendiente v1 sin descartar Accent o Taskbar', () => {
    const storage = createStorage();
    storage.setItem(
        'crayonshell.windowsColorAutoPresets.pendingRestore.v1',
        JSON.stringify({ version: 1, accent: true, taskbar: false })
    );
    assert.deepEqual(readWindowsColorPendingRestoreState(storage), {
        accent: true, taskbar: false, appearance: false
    });
    writeWindowsColorPendingRestoreState(
        readWindowsColorPendingRestoreState(storage), storage
    );
    const persisted = JSON.parse(storage.getItem(
        'crayonshell.windowsColorAutoPresets.pendingRestore.v1'
    ));
    assert.deepEqual(persisted, {
        version: 2, accent: true, taskbar: false, appearance: false
    });
});

test('marca de restauración corrupta se interpreta de forma conservadora', () => {
    const storage = createStorage();
    storage.setItem(
        'crayonshell.windowsColorAutoPresets.pendingRestore.v1',
        JSON.stringify({ version: 2, accent: 'yes', taskbar: false, appearance: false })
    );
    assert.deepEqual(readWindowsColorPendingRestoreState(storage), {
        accent: true, taskbar: true, appearance: true
    });
});

test('transiciona de Color personalizado a Windows Light y vuelve a Dark en orden', async () => {
    const sourceTheme = createThemeSource(makeThemeSnapshot(nightTheme));
    const storage = createStorage();
    const settings = enabledSettings({
        night: { mode: 'custom-color', color: '#123456' },
        day: { mode: 'windows-light' }
    });
    const bridge = createBridgeStub();
    const controller = makeController({
        bridge,
        themeSource: sourceTheme,
        getSettings: () => settings,
        storage
    });
    controller.start();
    const dark = await controller.sync();
    assert.equal(dark.status, 'active');
    assert.deepEqual(bridge.calls.map((call) => call[0]), [
        'connect', 'appearance-capabilities', 'appearance-apply',
        'accent-capabilities', 'accent-apply'
    ]);
    assert.deepEqual(readWindowsColorPendingRestoreState(storage), {
        accent: true, taskbar: false, appearance: true
    });

    bridge.calls.length = 0;
    sourceTheme.update(makeThemeSnapshot(dayTheme));
    const light = await controller.sync();
    assert.equal(light.status, 'active');
    assert.deepEqual(bridge.calls.map((call) => call[0]), [
        'connect', 'accent-disable', 'appearance-capabilities', 'appearance-apply'
    ]);
    assert.deepEqual(readWindowsColorPendingRestoreState(storage), {
        accent: true, taskbar: false, appearance: true
    });

    bridge.calls.length = 0;
    sourceTheme.update(makeThemeSnapshot(nightTheme));
    const darkAgain = await controller.sync();
    assert.equal(darkAgain.status, 'active');
    assert.deepEqual(bridge.calls.map((call) => call[0]), [
        'connect', 'appearance-capabilities', 'appearance-apply',
        'accent-capabilities', 'accent-apply'
    ]);
    assert.deepEqual(readWindowsColorPendingRestoreState(storage), {
        accent: true, taskbar: false, appearance: true
    });
    controller.stop();
});

test('bloquea Windows Light si el Bridge no confirma el Accent configurado', async () => {
    const bridge = createBridgeStub({
        async disableAccentForLight() {
            this.calls.push(['accent-disable']);
            return {
                success: true, status: 'disabled-for-light',
                readbackVerified: true, notificationSent: true, snapshotActive: true,
                appliedRgb: 0x123456
            };
        }
    });
    const controller = makeController({
        bridge,
        themeSource: createThemeSource(makeThemeSnapshot(dayTheme)),
        getSettings: () => enabledSettings({ day: { mode: 'windows-light', color: '#abcdef' } })
    });
    controller.start();
    const state = await controller.sync();
    assert.equal(state.status, 'partial');
    assert.equal(state.accent.status, 'error');
    assert.equal(state.appearance.status, 'blocked');
    assert.equal(bridge.calls.some((call) => call[0] === 'appearance-apply'), false);
    controller.stop();
});

test('no aplica Appearance Light si no puede desactivar el Accent de Inicio/barra', async () => {
    const storage = createStorage();
    writeWindowsColorPendingRestoreState({
        accent: true, taskbar: false, appearance: true
    }, storage);
    const bridge = createBridgeStub({
        async disableAccentForLight() {
            this.calls.push(['accent-disable']);
            throw new Error('Ownership conflict en Accent.');
        }
    });
    const controller = makeController({
        bridge,
        themeSource: createThemeSource(makeThemeSnapshot(dayTheme)),
        getSettings: () => enabledSettings({ day: { mode: 'windows-light' } }),
        storage
    });
    controller.start();
    const state = await controller.sync();
    assert.equal(state.status, 'partial');
    assert.equal(state.appearance.status, 'blocked');
    assert.equal(bridge.calls.some((call) => call[0] === 'appearance-apply'), false);
    assert.deepEqual(readWindowsColorPendingRestoreState(storage), {
        accent: true, taskbar: false, appearance: true
    });
    controller.stop();
});

test('no aplica Accent si Windows no confirma primero Appearance Dark', async () => {
    const storage = createStorage();
    const bridge = createBridgeStub({
        async applyAppearance(mode) {
            this.calls.push(['appearance-apply', mode]);
            throw new Error('Appearance no confirmó Dark.');
        }
    });
    const controller = makeController({
        bridge,
        getSettings: () => enabledSettings({
            night: { mode: 'custom-color', color: '#445566' }
        }),
        storage
    });
    controller.start();
    const state = await controller.sync();
    assert.equal(state.status, 'partial');
    assert.equal(state.appearance.status, 'error');
    assert.equal(bridge.calls.some((call) => call[0] === 'accent-capabilities'), false);
    assert.equal(bridge.calls.some((call) => call[0] === 'accent-apply'), false);
    assert.deepEqual(readWindowsColorPendingRestoreState(storage), {
        accent: false, taskbar: false, appearance: true
    });
    controller.stop();
});

test('persiste la marca Appearance antes de solicitar una modalidad nativa', async () => {
    const storage = createStorage();
    const bridge = createBridgeStub({
        async applyAppearance(mode) {
            assert.deepEqual(readWindowsColorPendingRestoreState(storage), {
                accent: true, taskbar: false, appearance: true
            });
            this.calls.push(['appearance-apply', mode]);
            return {
                success: true, status: 'success', mode,
                readbackVerified: true, notificationSent: true
            };
        }
    });
    const controller = makeController({
        bridge,
        themeSource: createThemeSource(makeThemeSnapshot(dayTheme)),
        getSettings: () => enabledSettings({ day: { mode: 'windows-light' } }),
        storage
    });
    controller.start();
    const state = await controller.sync();
    assert.equal(state.appearance.status, 'applied');
    controller.stop();
});

test('un conflicto externo al desactivar Accent bloquea Windows Light y conserva la marca', async () => {
    const storage = createStorage();
    writeWindowsColorPendingRestoreState({
        accent: true, taskbar: false, appearance: false
    }, storage);
    const bridge = createBridgeStub({
        async disableAccentForLight() {
            this.calls.push(['accent-disable']);
            return {
                success: false,
                status: 'ownership-conflict',
                externalChangesPreserved: true
            };
        }
    });
    const controller = makeController({
        bridge,
        themeSource: createThemeSource(makeThemeSnapshot(dayTheme)),
        getSettings: () => enabledSettings({ day: { mode: 'windows-light' } }),
        storage
    });
    controller.start();
    const state = await controller.sync();
    assert.equal(state.status, 'partial');
    assert.equal(state.appearance.status, 'blocked');
    assert.equal(bridge.calls.some((call) => call[0] === 'appearance-apply'), false);
    assert.deepEqual(readWindowsColorPendingRestoreState(storage), {
        accent: true, taskbar: false, appearance: false
    });
    controller.stop();
});

test('no solicita cambios cuando Appearance aún no ha recuperado su journal', async () => {
    const bridge = createBridgeStub({
        async queryAppearanceCapabilities() {
            this.calls.push(['appearance-capabilities']);
            return { supported: true, recoveryReady: false };
        }
    });
    const controller = makeController({
        bridge,
        getSettings: () => enabledSettings({
            night: { mode: 'custom-color', color: '#223344' }
        })
    });
    controller.start();
    const state = await controller.sync();
    assert.equal(state.status, 'partial');
    assert.equal(state.appearance.status, 'error');
    assert.match(state.appearance.error, /recuperación de su journal/);
    assert.equal(bridge.calls.some((call) => call[0] === 'appearance-apply'), false);
    assert.equal(bridge.calls.some((call) => call[0] === 'accent-apply'), false);
    controller.stop();
});

test('si Appearance detecta un conflicto externo al restaurar, mantiene la marca pendiente', async () => {
    const storage = createStorage();
    const sourceTheme = createThemeSource(makeThemeSnapshot(nightTheme));
    const bridge = createBridgeStub({
        async restoreAppearance() {
            this.calls.push(['appearance-restore']);
            throw new Error('Ownership conflict de Appearance.');
        }
    });
    const controller = makeController({
        bridge,
        themeSource: sourceTheme,
        getSettings: () => enabledSettings({
            night: { mode: 'custom-color', color: '#223344' }
        }),
        storage
    });
    controller.start();
    await controller.sync();
    bridge.calls.length = 0;
    sourceTheme.update(makeThemeSnapshot(defaultTheme));
    const state = await controller.sync();
    assert.equal(state.status, 'partial');
    assert.equal(state.appearance.status, 'error');
    assert.deepEqual(readWindowsColorPendingRestoreState(storage), {
        accent: false, taskbar: false, appearance: true
    });
    assert.deepEqual(bridge.calls.map((call) => call[0]), [
        'connect', 'accent-restore', 'appearance-restore'
    ]);
    controller.stop();
});

test('Default restaura Accent antes que Appearance y elimina ambas marcas', async () => {
    const storage = createStorage();
    const sourceTheme = createThemeSource(makeThemeSnapshot(nightTheme));
    const bridge = createBridgeStub();
    const controller = makeController({
        bridge,
        themeSource: sourceTheme,
        getSettings: () => enabledSettings({
            night: { mode: 'custom-color', color: '#223344' }
        }),
        storage
    });
    controller.start();
    await controller.sync();
    bridge.calls.length = 0;
    sourceTheme.update(makeThemeSnapshot(defaultTheme));
    const state = await controller.sync();
    assert.equal(state.status, 'default-theme');
    assert.deepEqual(bridge.calls.map((call) => call[0]), [
        'connect', 'accent-restore', 'appearance-restore'
    ]);
    assert.deepEqual(readWindowsColorPendingRestoreState(storage), {
        accent: false, taskbar: false, appearance: false
    });
    controller.stop();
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
