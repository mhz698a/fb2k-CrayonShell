import assert from 'node:assert/strict';
import test from 'node:test';
import { createWindowsAppearanceSessionCoordinator } from './windowsAppearanceSessionCoordinator.js';

function createBridge(overrides = {}) {
    const calls = [];
    let connected = true;
    const service = {
        calls,
        getSnapshot: () => ({ connected, status: connected ? 'connected' : 'disconnected' }),
        async connect() {
            calls.push(['connect']);
            return { connected };
        },
        async queryWindowsAppearanceCapabilities() {
            calls.push(['capabilities']);
            return { success: true, supported: true };
        },
        async applyWindowsAppearance(mode, color) {
            calls.push(['apply', mode, color]);
            return {
                success: true, status: 'applied', sessionActive: true,
                mode, accentColor: color
            };
        },
        async restoreWindowsAppearance() {
            calls.push(['restore']);
            return { success: true, status: 'restored', externalChangesPreserved: false };
        },
        setConnected(value) { connected = value; },
        ...overrides
    };
    return service;
}

function createCoordinator(bridge) {
    let clock = 0;
    return createWindowsAppearanceSessionCoordinator({
        bridgeService: bridge,
        now: () => 'time-' + (++clock)
    });
}

test('mantiene una sesión y una línea base al cambiar entre modos y colores', async () => {
    const bridge = createBridge();
    const coordinator = createCoordinator(bridge);

    const dark = await coordinator.apply({ mode: 'dark-accent', color: '#123456' });
    assert.equal(dark.status, 'applied');
    assert.equal(dark.sessionActive, true);
    assert.equal(dark.baselineCaptured, true);

    const light = await coordinator.apply({ mode: 'light-taskbar', color: '#abcdef' });
    assert.equal(light.status, 'applied');
    assert.equal(light.mode, 'light-taskbar');
    assert.equal(light.sessionActive, true);

    assert.deepEqual(bridge.calls.filter((call) => call[0]), [
        ['capabilities'], ['apply', 'dark-accent', '#123456'],
        ['capabilities'], ['apply', 'light-taskbar', '#abcdef']
    ]);
    assert.equal(bridge.calls.some((call) => call[0] === 'restore'), false);
});

test('deduplica la misma intención ya confirmada', async () => {
    const bridge = createBridge();
    const coordinator = createCoordinator(bridge);
    await coordinator.apply({ mode: 'dark-accent', color: '#123456' });
    const count = bridge.calls.length;

    const repeated = await coordinator.apply({ mode: 'dark-accent', color: '#123456' });
    assert.equal(repeated.status, 'applied');
    assert.equal(bridge.calls.length, count);
});

test('restaura la sesión completa y reporta cambios externos preservados', async () => {
    const bridge = createBridge({
        async restoreWindowsAppearance() {
            this.calls.push(['restore']);
            return {
                success: true,
                status: 'restored-with-external-changes',
                externalChangesPreserved: true
            };
        }
    });
    const coordinator = createCoordinator(bridge);
    await coordinator.apply({ mode: 'light-taskbar', color: '#334455' });

    const restored = await coordinator.restore();
    assert.equal(restored.status, 'restored-with-external-changes');
    assert.equal(restored.sessionActive, false);
    assert.equal(restored.baselineCaptured, false);
    assert.deepEqual(bridge.calls.filter((call) => call[0] === 'restore'), [['restore']]);
});

test('un error al aplicar conserva la sesión nativa anterior', async () => {
    let fail = false;
    const bridge = createBridge({
        async applyWindowsAppearance(mode, color) {
            this.calls.push(['apply', mode, color]);
            if (fail) throw new Error('native apply failed');
            return { success: true, status: 'applied', sessionActive: true };
        }
    });
    const coordinator = createCoordinator(bridge);
    await coordinator.apply({ mode: 'dark-accent', color: '#111111' });
    fail = true;

    const failed = await coordinator.apply({ mode: 'light-taskbar', color: '#222222' });
    assert.equal(failed.status, 'error');
    assert.equal(failed.sessionActive, true);
    assert.equal(failed.baselineCaptured, true);
});

test('conserva el payload nativo estructurado cuando falla apply o restore', async () => {
    const nativeFailure = Object.assign(
        new Error('Windows Bridge no pudo verificar la escritura.'),
        {
            code: 'READBACK_MISMATCH',
            status: 503,
            win32Error: 13,
            responsePayload: {
                success: false,
                status: 'readback-mismatch',
                mode: 'light-taskbar',
                accentColor: '#778899',
                win32Error: 13,
                readbackVerified: false,
                notificationSent: false,
                sessionActive: true
            }
        }
    );
    let failApply = false;
    let failRestore = false;
    const bridge = createBridge({
        async applyWindowsAppearance(mode, color) {
            this.calls.push(['apply', mode, color]);
            if (failApply) throw nativeFailure;
            return { success: true, status: 'applied', sessionActive: true };
        },
        async restoreWindowsAppearance() {
            this.calls.push(['restore']);
            if (failRestore) throw nativeFailure;
            return { success: true, status: 'restored' };
        }
    });
    const coordinator = createCoordinator(bridge);
    await coordinator.apply({ mode: 'dark-accent', color: '#123456' });

    failApply = true;
    const applyFailure = await coordinator.apply({
        mode: 'light-taskbar',
        color: '#778899'
    });
    assert.equal(applyFailure.status, 'error');
    assert.equal(applyFailure.errorDetails.code, 'READBACK_MISMATCH');
    assert.equal(applyFailure.errorDetails.httpStatus, 503);
    assert.equal(applyFailure.errorDetails.win32Error, 13);
    assert.equal(applyFailure.errorDetails.response.readbackVerified, false);
    assert.equal(applyFailure.errorDetails.response.notificationSent, false);
    assert.equal(applyFailure.sessionActive, true);

    failApply = false;
    await coordinator.apply({ mode: 'light-taskbar', color: '#778899' });
    failRestore = true;
    const restoreFailure = await coordinator.restore();
    assert.equal(restoreFailure.status, 'error');
    assert.equal(restoreFailure.errorDetails.code, 'READBACK_MISMATCH');
    assert.equal(restoreFailure.errorDetails.response.status, 'readback-mismatch');
    assert.equal(restoreFailure.baselineCaptured, true);
});

test('conserva el payload nativo estructurado cuando falla apply o restore', async () => {
    const nativeFailure = Object.assign(
        new Error('Windows Bridge no pudo verificar la escritura.'),
        {
            code: 'READBACK_MISMATCH',
            status: 503,
            win32Error: 13,
            responsePayload: {
                success: false,
                status: 'readback-mismatch',
                mode: 'light-taskbar',
                accentColor: '#778899',
                win32Error: 13,
                readbackVerified: false,
                notificationSent: false,
                sessionActive: true
            }
        }
    );
    let failApply = false;
    let failRestore = false;
    const bridge = createBridge({
        async applyWindowsAppearance(mode, color) {
            this.calls.push(['apply', mode, color]);
            if (failApply) throw nativeFailure;
            return { success: true, status: 'applied', sessionActive: true };
        },
        async restoreWindowsAppearance() {
            this.calls.push(['restore']);
            if (failRestore) throw nativeFailure;
            return { success: true, status: 'restored' };
        }
    });
    const coordinator = createCoordinator(bridge);
    await coordinator.apply({ mode: 'dark-accent', color: '#123456' });

    failApply = true;
    const applyFailure = await coordinator.apply({
        mode: 'light-taskbar',
        color: '#778899'
    });
    assert.equal(applyFailure.status, 'error');
    assert.equal(applyFailure.errorDetails.code, 'READBACK_MISMATCH');
    assert.equal(applyFailure.errorDetails.httpStatus, 503);
    assert.equal(applyFailure.errorDetails.win32Error, 13);
    assert.equal(applyFailure.errorDetails.response.readbackVerified, false);
    assert.equal(applyFailure.errorDetails.response.notificationSent, false);
    assert.equal(applyFailure.sessionActive, true);

    failApply = false;
    await coordinator.apply({ mode: 'light-taskbar', color: '#778899' });
    failRestore = true;
    const restoreFailure = await coordinator.restore();
    assert.equal(restoreFailure.status, 'error');
    assert.equal(restoreFailure.errorDetails.code, 'READBACK_MISMATCH');
    assert.equal(restoreFailure.errorDetails.response.status, 'readback-mismatch');
    assert.equal(restoreFailure.baselineCaptured, true);
});

test('una intención inválida no llega al Bridge', async () => {
    const bridge = createBridge();
    const coordinator = createCoordinator(bridge);
    const result = await coordinator.apply({ mode: 'taskbar-tint', color: '#ffffff' });
    assert.equal(result.status, 'error');
    assert.equal(bridge.calls.length, 0);
});

test('detener el coordinador conserva la sesión nativa para restaurarla después', async () => {
    const bridge = createBridge();
    const coordinator = createCoordinator(bridge);
    const applied = await coordinator.apply({
        mode: 'light-taskbar',
        color: '#445566'
    });
    assert.equal(applied.status, 'applied');

    coordinator.stop();
    const stopped = coordinator.getState();
    assert.equal(stopped.sessionActive, true);
    assert.equal(stopped.baselineCaptured, true);

    const restored = await coordinator.restore();
    assert.equal(restored.status, 'restored');
    assert.equal(restored.sessionActive, false);
    assert.equal(restored.baselineCaptured, false);
    assert.deepEqual(bridge.calls.filter((call) => call[0] === 'restore'), [['restore']]);
});
