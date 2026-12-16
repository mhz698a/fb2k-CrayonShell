import test from 'node:test';
import assert from 'node:assert/strict';
import { createWindowsWallpaperController } from './windowsWallpaperController.js';

function createHarness({
    enabled = true,
    fallbackMode = 'restore',
    fallbackColor = '#202020',
    background = {
        status: 'active',
        imageReference: 'backgrounds/bg_0123456789abcdef0123456789abcdef.png',
        source: 'song',
        matchedPath: 'C:\\Music\\Track.mp3'
    },
    connection = { connected: true },
    applyResponse = { success: true, state: 'image-applied' },
    accentColor = null
} = {}) {
    let backgroundState = { ...background };
    let currentAccentColor = accentColor;
    const backgroundListeners = new Set();
    const settingsListeners = new Set();
    const themeListeners = new Set();
    const calls = {
        connect: 0,
        applyImageReference: [],
        applySolidColor: [],
        restore: 0
    };
    let currentConnection = connection;
    let currentApplyResponse = applyResponse;

    const backgrounds = {
        getSnapshot: () => ({ ...backgroundState }),
        subscribe(listener) {
            backgroundListeners.add(listener);
            listener({ ...backgroundState });
            return () => backgroundListeners.delete(listener);
        },
        setSnapshot(value) {
            backgroundState = { ...value };
            backgroundListeners.forEach((listener) => listener({ ...backgroundState }));
        }
    };
    const settings = {
        getSettings(id) {
            assert.equal(id, 'windows.wallpaper');
            return { enabled, fallbackMode, fallbackColor };
        },
        subscribe(listener) {
            settingsListeners.add(listener);
            return () => settingsListeners.delete(listener);
        }
    };
    const bridge = {
        async connect() {
            calls.connect += 1;
            return { ...currentConnection };
        },
        async applyImageReference(reference) {
            calls.applyImageReference.push(reference);
            return { ...currentApplyResponse };
        },
        async applySolidColor(color) {
            calls.applySolidColor.push(color);
            return { success: true, state: 'solid-color-applied' };
        },
        async restore() {
            calls.restore += 1;
            return { success: true, state: 'restored' };
        }
    };
    const controller = createWindowsWallpaperController({
        bridge,
        backgrounds,
        settings,
        getAccentColor: () => currentAccentColor,
        subscribeThemeUpdates(listener) {
            themeListeners.add(listener);
            return () => themeListeners.delete(listener);
        }
    });

    return {
        controller,
        backgrounds,
        calls,
        setConnection(value) { currentConnection = value; },
        setApplyResponse(value) { currentApplyResponse = value; },
        setAccentColor(value) {
            currentAccentColor = value;
            settingsListeners.forEach((listener) => listener({
                type: 'settings-applied',
                providerIds: ['windows.color-auto-presets']
            }));
        },
        setThemeAccentColor(value) {
            currentAccentColor = value;
            themeListeners.forEach((listener) => listener());
        }
    };
}

test('applies the effective song preset when the background controller publishes it', async () => {
    const harness = createHarness();
    const release = harness.controller.start();
    await harness.controller.sync();

    assert.equal(harness.calls.applyImageReference.length, 1);
    assert.equal(
        harness.calls.applyImageReference[0],
        'backgrounds/bg_0123456789abcdef0123456789abcdef.png'
    );
    assert.equal(harness.controller.getSnapshot().status, 'applied');
    assert.equal(harness.controller.getSnapshot().source, 'song');
    release();
});

test('does not report an applied wallpaper when Windows Agent is disconnected', async () => {
    const harness = createHarness({
        connection: { connected: false, error: 'Windows Agent no respondió.' }
    });
    const release = harness.controller.start();
    await harness.controller.sync();

    const state = harness.controller.getSnapshot();
    assert.equal(harness.calls.applyImageReference.length, 0);
    assert.equal(state.status, 'error');
    assert.match(state.error, /Windows Agent no respondió/);
    release();
});

test('keeps a failed apply retryable and applies the same preset after Bridge recovers', async () => {
    const harness = createHarness({
        applyResponse: {
            success: false,
            error: { code: 'WALLPAPER_APPLY_FAILED', message: 'No se pudo aplicar la imagen.' }
        }
    });
    const release = harness.controller.start();
    await harness.controller.sync();

    assert.equal(harness.controller.getSnapshot().status, 'error');
    assert.equal(harness.calls.applyImageReference.length, 1);

    harness.setApplyResponse({ success: true, state: 'image-applied' });
    await harness.controller.sync();

    assert.equal(harness.controller.getSnapshot().status, 'applied');
    assert.equal(harness.calls.applyImageReference.length, 2);
    release();
});

test('uses the configured fallback when no background preset is active', async () => {
    const harness = createHarness({
        background: { status: 'neutral', imageReference: '', source: 'neutral' },
        fallbackMode: 'solid',
        fallbackColor: '#123456'
    });
    const release = harness.controller.start();
    await harness.controller.sync();

    assert.deepEqual(harness.calls.applySolidColor, ['#123456']);
    assert.equal(harness.controller.getSnapshot().status, 'fallback-color');
    release();
});

test('reacts to effective background changes without requiring a manual sync', async () => {
    const harness = createHarness({
        background: { status: 'neutral', imageReference: '', source: 'neutral' }
    });
    const release = harness.controller.start();
    await harness.controller.sync();

    harness.backgrounds.setSnapshot({
        status: 'active',
        imageReference: 'backgrounds/bg_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.png',
        source: 'subfolder'
    });
    await harness.controller.sync();

    assert.equal(harness.calls.applyImageReference.length, 1);
    assert.equal(
        harness.calls.applyImageReference[0],
        'backgrounds/bg_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.png'
    );
    assert.equal(harness.controller.getSnapshot().source, 'subfolder');
    release();
});

test('retains HTTP 503, Win32, and agent startup details from the Bridge connection probe', async () => {
    const harness = createHarness({
        connection: {
            connected: false,
            status: 'unavailable',
            error: 'The Windows helper did not start.',
            lastError: {
                code: 'WINDOWS_AGENT_UNAVAILABLE',
                phase: 'agent-health',
                method: 'GET',
                endpoint: '/api/v1/agent/health',
                httpStatus: 503,
                win32Error: 2,
                agentStartError: 2,
                agentProcessId: 0,
                responseBody: '{"success":false,"error":{"code":"WINDOWS_AGENT_UNAVAILABLE","win32Error":2},"agentStartError":2}'
            }
        }
    });
    const release = harness.controller.start();
    await harness.controller.sync();

    const state = harness.controller.getSnapshot();
    assert.equal(state.status, 'error');
    assert.equal(state.errorCode, 'WINDOWS_AGENT_UNAVAILABLE');
    assert.equal(state.errorDetails.phase, 'agent-health');
    assert.equal(state.errorDetails.method, 'GET');
    assert.equal(state.errorDetails.endpoint, '/api/v1/agent/health');
    assert.equal(state.errorDetails.httpStatus, 503);
    assert.equal(state.errorDetails.win32Error, 2);
    assert.equal(state.errorDetails.agentStartError, 2);
    assert.equal(state.errorDetails.agentProcessId, 0);
    assert.match(state.errorDetails.responseBody, /agentStartError/);
    assert.equal(harness.calls.applyImageReference.length, 0);
    release();
});


test('uses the active CrayonShell Windows Accent rule as the wallpaper fallback', async () => {
    const harness = createHarness({
        background: { status: 'neutral', imageReference: '', source: 'neutral' },
        fallbackMode: 'accent',
        accentColor: '#345678'
    });
    const release = harness.controller.start();
    await harness.controller.sync();

    assert.deepEqual(harness.calls.applySolidColor, ['#345678']);
    assert.equal(harness.controller.getSnapshot().status, 'fallback-accent');
    assert.equal(harness.controller.getSnapshot().accentColor, '#345678');
    release();
});

test('re-applies the wallpaper when Accent rules or the active theme change', async () => {
    const harness = createHarness({
        background: { status: 'neutral', imageReference: '', source: 'neutral' },
        fallbackMode: 'accent',
        accentColor: '#123456'
    });
    const release = harness.controller.start();
    await harness.controller.sync();

    harness.setAccentColor('#abcdef');
    await harness.controller.sync();

    harness.setThemeAccentColor('#fedcba');
    await harness.controller.sync();

    assert.deepEqual(harness.calls.applySolidColor, ['#123456', '#abcdef', '#fedcba']);
    assert.equal(harness.controller.getSnapshot().accentColor, '#fedcba');

    harness.setAccentColor(null);
    await harness.controller.sync();

    assert.equal(harness.calls.restore, 1);
    assert.equal(harness.controller.getSnapshot().status, 'fallback-accent-unavailable');
    release();
});

test('restores the original wallpaper when the active theme has no enabled Accent rule', async () => {
    const harness = createHarness({
        background: { status: 'neutral', imageReference: '', source: 'neutral' },
        fallbackMode: 'accent',
        accentColor: null
    });
    const release = harness.controller.start();
    await harness.controller.sync();

    assert.equal(harness.calls.restore, 1);
    assert.equal(harness.controller.getSnapshot().status, 'fallback-accent-unavailable');
    assert.match(harness.controller.getSnapshot().notice, /no tiene una regla de Color Accent/);
    release();
});
