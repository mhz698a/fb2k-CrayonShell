import assert from 'node:assert/strict';
import test from 'node:test';
import {
    WINDOWS_COLOR_BRIDGE_DESCRIPTOR_PATH,
    createWindowsColorBridgeService,
    normalizeWindowsBridgeDescriptor
} from './windowsColorBridgeService.js';

const NOW = 1_800_000_000_000;
const token = 'A'.repeat(43);
const instanceId = 'B'.repeat(43);

function makeDescriptor(overrides = {}) {
    return {
        success: true,
        service: 'crayonshell-windows',
        protocolVersion: 1,
        pid: 1234,
        baseUrl: 'http://127.0.0.1:43210',
        token,
        instanceId,
        expiresAt: NOW + 60 * 60 * 1000,
        ...overrides
    };
}

function jsonResponse(payload, status = 200) {
    return {
        ok: status >= 200 && status < 300,
        status,
        async json() { return payload; }
    };
}

test('valida descriptor loopback, protocolo, token e expiración', () => {
    const descriptor = normalizeWindowsBridgeDescriptor(makeDescriptor(), NOW);
    assert.equal(descriptor.baseUrl, 'http://127.0.0.1:43210');
    assert.equal(descriptor.token, token);

    assert.throws(() => normalizeWindowsBridgeDescriptor(makeDescriptor({
        baseUrl: 'http://localhost:43210'
    }), NOW), /loopback/);
    assert.throws(() => normalizeWindowsBridgeDescriptor(makeDescriptor({
        baseUrl: 'http://127.0.0.1:99999'
    }), NOW), /loopback/);
    assert.throws(() => normalizeWindowsBridgeDescriptor(makeDescriptor({
        protocolVersion: 2
    }), NOW), /compatible/);
    assert.throws(() => normalizeWindowsBridgeDescriptor(makeDescriptor({
        token: 'short'
    }), NOW), /credenciales/);
    assert.throws(() => normalizeWindowsBridgeDescriptor(makeDescriptor({
        expiresAt: NOW - 1
    }), NOW), /expiración/);
});

test('descubre service.json del perfil y autentica todas las rutas con Bearer token', async () => {
    const requests = [];
    const sdk = {
        file: {
            async read(path) {
                assert.equal(path, WINDOWS_COLOR_BRIDGE_DESCRIPTOR_PATH);
                return { success: true, content: JSON.stringify(makeDescriptor()) };
            }
        }
    };
    const fetchImpl = async (url, options) => {
        requests.push({ url, options });
        if (url.endsWith('/api/v1/system/health')) {
            return jsonResponse({
                success: true, service: 'crayonshell-windows', agentConnected: true
            });
        }
        if (url.endsWith('/api/v1/agent/health')) {
            return jsonResponse({ success: true, agent: 'connected', protocolVersion: 1 });
        }
        if (url.endsWith('/api/v1/appearance/capabilities')) {
            return jsonResponse({ success: true, supported: true, provider: 'windows-registry-v1' });
        }
        if (url.endsWith('/api/v1/appearance/status')) {
            return jsonResponse({ success: true, state: 'dark-applied', mode: 'dark' });
        }
        if (url.endsWith('/api/v1/appearance/apply')) {
            return jsonResponse({ success: true, status: 'success', mode: 'dark' });
        }
        if (url.endsWith('/api/v1/appearance/restore')) {
            return jsonResponse({ success: true, status: 'success' });
        }
        if (url.endsWith('/api/v1/accent/capabilities')) {
            return jsonResponse({ success: true, supported: true, provider: 'windows11-registry-v1' });
        }
        if (url.endsWith('/api/v1/taskbar/capabilities')) {
            return jsonResponse({ success: true, supported: true, provider: 'translucenttb-xaml-tap-2026.4' });
        }
        if (url.endsWith('/api/v1/accent/apply')) {
            return jsonResponse({ success: true, status: 'applied' });
        }
        if (url.endsWith('/api/v1/taskbar/apply')) {
            return jsonResponse({ success: true, state: 'applied' });
        }
        if (url.endsWith('/api/v1/taskbar/status')) {
            return jsonResponse({ success: true, state: 'applied', jobId: 7 });
        }
        if (url.endsWith('/api/v1/accent/restore')) {
            return jsonResponse({ success: true, status: 'restored' });
        }
        if (url.endsWith('/api/v1/accent/disable-start-taskbar')) {
            return jsonResponse({
                success: true, status: 'disabled-for-light',
                readbackVerified: true, notificationSent: true, snapshotActive: true,
                appliedRgb: 0x0078D7
            });
        }
        if (url.endsWith('/api/v1/taskbar/restore')) {
            return jsonResponse({ success: true, state: 'disabled' });
        }
        return jsonResponse({ success: false }, 404);
    };
    const service = createWindowsColorBridgeService({
        getSdk: () => sdk,
        fetchImpl,
        now: () => NOW
    });

    const connected = await service.connect();
    assert.equal(connected.connected, true);
    assert.equal(service.getSnapshot().agentConnected, true);
    assert.equal((await service.queryAppearanceCapabilities()).supported, true);
    assert.equal((await service.queryAppearanceStatus()).mode, 'dark');
    assert.equal((await service.applyAppearance('dark')).status, 'success');
    assert.equal((await service.restoreAppearance()).success, true);
    await assert.rejects(service.applyAppearance('system'), (error) => {
        assert.equal(error.code, 'INVALID_APPEARANCE_MODE');
        return true;
    });
    assert.equal((await service.queryAccentCapabilities()).supported, true);
    assert.equal((await service.queryTaskbarCapabilities()).supported, true);
    assert.equal((await service.queryTaskbarStatus()).state, 'applied');
    assert.equal((await service.applyAccent('#123456')).status, 'applied');
    assert.equal((await service.applyTaskbar('#abcdef', 96)).state, 'applied');
    assert.equal((await service.restoreAccent()).status, 'restored');
    const lightAccent = await service.disableAccentForLight();
    assert.equal(lightAccent.status, 'disabled-for-light');
    assert.equal(lightAccent.appliedRgb, 0x0078D7);
    assert.equal((await service.restoreTaskbar()).state, 'disabled');

    assert.ok(requests.length >= 9);
    for (const request of requests) {
        assert.equal(request.options.headers.Authorization, 'Bearer ' + token);
        assert.equal(request.options.cache, 'no-store');
        assert.equal(request.options.credentials, 'omit');
    }
    const appearanceApply = requests.find((request) => request.url.endsWith('/api/v1/appearance/apply'));
    assert.deepEqual(JSON.parse(appearanceApply.options.body), { mode: 'dark' });
    const accentSuspend = requests.find((request) =>
        request.url.endsWith('/api/v1/accent/disable-start-taskbar'));
    assert.equal(accentSuspend.options.method, 'POST');
    assert.deepEqual(JSON.parse(accentSuspend.options.body), {});
    const accentApply = requests.find((request) => request.url.endsWith('/api/v1/accent/apply'));
    assert.deepEqual(JSON.parse(accentApply.options.body), { color: '#123456' });
    const taskbarApply = requests.find((request) => request.url.endsWith('/api/v1/taskbar/apply'));
    assert.deepEqual(JSON.parse(taskbarApply.options.body), { color: '#abcdef', alpha: 96 });
    assert.ok(requests.some((request) => request.url.endsWith('/api/v1/taskbar/status')));
});

test('refrescar el mismo descriptor no desconecta Windows Bridge ni reinicia el estado de Agent', async () => {
    let currentTime = NOW;
    let descriptorReads = 0;
    const states = [];
    const sdk = {
        file: {
            async read() {
                descriptorReads += 1;
                return { success: true, content: JSON.stringify(makeDescriptor()) };
            }
        }
    };
    const fetchImpl = async (url) => {
        if (url.endsWith('/api/v1/system/health')) {
            return jsonResponse({
                success: true,
                service: 'crayonshell-windows',
                agentConnected: true
            });
        }
        if (url.endsWith('/api/v1/agent/health')) {
            return jsonResponse({ success: true, agent: 'connected' });
        }
        if (url.endsWith('/api/v1/taskbar/status')) {
            return jsonResponse({ success: true, state: 'applied', jobId: 12 });
        }
        return jsonResponse({ success: true });
    };
    const service = createWindowsColorBridgeService({
        getSdk: () => sdk,
        fetchImpl,
        now: () => currentTime,
        descriptorRefreshMs: 1000
    });
    service.subscribe((snapshot) => states.push(snapshot));

    await service.connect();
    assert.equal(service.getSnapshot().connected, true);
    assert.equal(service.getSnapshot().agentConnected, true);
    const statesAfterInitialConnection = states.length;

    currentTime += 1500;
    const status = await service.queryTaskbarStatus();

    assert.equal(status.state, 'applied');
    assert.equal(descriptorReads, 2);
    assert.equal(service.getSnapshot().status, 'connected');
    assert.equal(service.getSnapshot().connected, true);
    assert.equal(service.getSnapshot().agentConnected, true);
    assert.equal(states.slice(statesAfterInitialConnection).some((snapshot) => (
        snapshot.status === 'discovered'
        && snapshot.connected === false
        && snapshot.agentConnected === false
    )), false);
});

test('expone el error anidado del Bridge y su código Win32 en el mensaje del diagnóstico', async () => {
    const sdk = {
        file: {
            async read() {
                return { success: true, content: JSON.stringify(makeDescriptor()) };
            }
        }
    };
    const fetchImpl = async (url) => {
        if (url.endsWith('/api/v1/system/health')) {
            return jsonResponse({
                success: true,
                service: 'crayonshell-windows',
                agentConnected: true
            });
        }
        if (url.endsWith('/api/v1/agent/health')) {
            return jsonResponse({ success: true, agent: 'connected' });
        }
        return jsonResponse({
            success: false,
            error: {
                code: 'WINDOWS_AGENT_UNAVAILABLE',
                message: 'The Windows helper could not return Accent Color capabilities.',
                win32Error: 109
            }
        }, 503);
    };
    const service = createWindowsColorBridgeService({
        getSdk: () => sdk,
        fetchImpl,
        now: () => NOW
    });

    await service.connect();
    await assert.rejects(
        service.queryAccentCapabilities(),
        (error) => {
            assert.equal(error.code, 'WINDOWS_AGENT_UNAVAILABLE');
            assert.equal(error.status, 503);
            assert.equal(error.win32Error, 109);
            assert.match(error.message, /Accent Color capabilities/);
            assert.match(error.message, /Win32 109/);
            return true;
        }
    );
    assert.match(service.getSnapshot().error, /WINDOWS_AGENT_UNAVAILABLE/);
});

test('la ausencia del descriptor deja el servicio no disponible y no intenta fetch', async () => {
    let fetchCalls = 0;
    const service = createWindowsColorBridgeService({
        getSdk: () => ({
            file: {
                async read() {
                    return { success: false, code: 'NOT_FOUND', error: 'missing' };
                }
            }
        }),
        fetchImpl: async () => {
            fetchCalls += 1;
            return jsonResponse({});
        },
        now: () => NOW
    });

    const result = await service.connect();
    assert.equal(result.connected, false);
    assert.equal(result.status, 'unavailable');
    assert.equal(fetchCalls, 0);
    assert.equal(result.error.includes('Windows Bridge'), true);
});

test('renueva el descriptor y reintenta una petición cuando el token anterior recibe 401', async () => {
    const descriptors = [makeDescriptor(), makeDescriptor({
        token: 'C'.repeat(43),
        instanceId: 'D'.repeat(43)
    })];
    let reads = 0;
    const authTokens = [];
    const sdk = {
        file: {
            async read() {
                const current = descriptors[Math.min(reads, descriptors.length - 1)];
                reads += 1;
                return { success: true, content: JSON.stringify(current) };
            }
        }
    };
    const fetchImpl = async (url, options) => {
        authTokens.push(options.headers.Authorization);
        if (options.headers.Authorization === 'Bearer ' + token) {
            return jsonResponse({ code: 'UNAUTHORIZED' }, 401);
        }
        if (url.endsWith('/api/v1/system/health')) {
            return jsonResponse({ success: true, service: 'crayonshell-windows', agentConnected: true });
        }
        if (url.endsWith('/api/v1/agent/health')) {
            return jsonResponse({ success: true, agent: 'connected' });
        }
        return jsonResponse({ success: true, state: 'disabled' });
    };
    const service = createWindowsColorBridgeService({
        getSdk: () => sdk,
        fetchImpl,
        now: () => NOW
    });

    const result = await service.connect();
    assert.equal(result.connected, true);
    assert.ok(reads >= 2);
    assert.ok(authTokens.includes('Bearer ' + token));
    assert.ok(authTokens.includes('Bearer ' + 'C'.repeat(43)));
});
