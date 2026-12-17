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
            return jsonResponse({
                success: true, agent: 'connected', protocolVersion: 1, agentProcessId: 4321
            });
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
    assert.equal(service.getSnapshot().agentProcessId, 4321);
    assert.equal((await service.queryAccentCapabilities()).supported, true);
    assert.equal((await service.queryTaskbarCapabilities()).supported, true);
    assert.equal((await service.queryTaskbarStatus()).state, 'applied');
    assert.equal((await service.applyAccent('#123456')).status, 'applied');
    assert.equal((await service.applyTaskbar('#abcdef', 96)).state, 'applied');
    assert.equal((await service.restoreAccent()).status, 'restored');
    assert.equal((await service.restoreTaskbar()).state, 'disabled');

    assert.ok(requests.length >= 9);
    for (const request of requests) {
        assert.equal(request.options.headers.Authorization, 'Bearer ' + token);
        assert.equal(request.options.cache, 'no-store');
        assert.equal(request.options.credentials, 'omit');
    }
    const accentApply = requests.find((request) => request.url.endsWith('/api/v1/accent/apply'));
    assert.deepEqual(JSON.parse(accentApply.options.body), { color: '#123456' });
    const taskbarApply = requests.find((request) => request.url.endsWith('/api/v1/taskbar/apply'));
    assert.deepEqual(JSON.parse(taskbarApply.options.body), { color: '#abcdef', alpha: 96 });
    assert.ok(requests.some((request) => request.url.endsWith('/api/v1/taskbar/status')));
});

test('consulta y aplica modo oscuro con Accent visible mediante Windows Appearance', async () => {
    const requests = [];
    const sdk = {
        file: {
            async read() {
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
            return jsonResponse({ success: true, agent: 'connected' });
        }
        if (url.endsWith('/api/v1/windows-appearance/capabilities')) {
            return jsonResponse({ success: true, supported: true });
        }
        if (url.endsWith('/api/v1/windows-appearance/status')) {
            return jsonResponse({
                success: true,
                appsUseLightTheme: 0,
                systemUsesLightTheme: 0,
                taskbarAccentVisible: true,
                accentColor: '#123456'
            });
        }
        if (url.endsWith('/api/v1/windows-appearance/apply')) {
            return jsonResponse({
                success: true,
                status: 'applied',
                mode: 'dark-accent',
                accentColor: '#123456',
                readbackVerified: true,
                notificationSent: true,
                sessionActive: true,
                appsUseLightTheme: 0,
                systemUsesLightTheme: 0,
                taskbarAccentVisible: true
            });
        }
        if (url.endsWith('/api/v1/windows-appearance/restore')) {
            return jsonResponse({ success: true, status: 'restored' });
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
    assert.equal((await service.queryWindowsAppearanceCapabilities()).supported, true);
    const current = await service.queryWindowsAppearanceStatus();
    assert.equal(current.appsUseLightTheme, 0);
    assert.equal(current.systemUsesLightTheme, 0);
    assert.equal(current.taskbarAccentVisible, true);

    const applied = await service.applyWindowsAppearance('dark-accent', '#123456');
    assert.equal(applied.success, true);
    assert.equal(applied.status, 'applied');
    assert.equal(applied.readbackVerified, true);
    assert.equal(applied.taskbarAccentVisible, true);
    assert.equal((await service.restoreWindowsAppearance()).status, 'restored');

    const applyRequest = requests.find((request) => (
        request.url.endsWith('/api/v1/windows-appearance/apply')
    ));
    assert.equal(applyRequest.options.method, 'POST');
    assert.deepEqual(JSON.parse(applyRequest.options.body), {
        mode: 'dark-accent',
        color: '#123456'
    });
    assert.equal(
        applyRequest.options.headers.Authorization,
        'Bearer ' + token
    );
    assert.ok(requests.some((request) => (
        request.url.endsWith('/api/v1/windows-appearance/capabilities')
        && request.options.method === 'GET'
    )));
    assert.ok(requests.some((request) => (
        request.url.endsWith('/api/v1/windows-appearance/status')
        && request.options.method === 'GET'
    )));
    assert.ok(requests.some((request) => (
        request.url.endsWith('/api/v1/windows-appearance/restore')
        && request.options.method === 'POST'
    )));

    const requestCountBeforeInvalidCalls = requests.length;
    await assert.rejects(
        service.applyWindowsAppearance('taskbar-tint', '#123456'),
        /modo y un color/
    );
    await assert.rejects(
        service.applyWindowsAppearance('dark-accent', 'not-a-color'),
        /modo y un color/
    );
    assert.equal(requests.length, requestCountBeforeInvalidCalls);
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
    assert.equal(service.getSnapshot().status, 'degraded');
    assert.equal(service.getSnapshot().connected, true);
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


test('envía los dos modos de apariencia por el contrato nativo dedicado', async () => {
    const requests = [];
    const sdk = {
        file: {
            async read() {
                return { success: true, content: JSON.stringify(makeDescriptor()) };
            }
        }
    };
    const fetchImpl = async (url, options = {}) => {
        requests.push({ url, options });
        if (url.endsWith('/api/v1/system/health')) {
            return jsonResponse({
                success: true, service: 'crayonshell-windows', agentConnected: true
            });
        }
        if (url.endsWith('/api/v1/agent/health')) {
            return jsonResponse({ success: true, agent: 'connected' });
        }
        if (url.endsWith('/api/v1/windows-appearance/capabilities')) {
            return jsonResponse({ success: true, supported: true });
        }
        if (url.endsWith('/api/v1/windows-appearance/status')) {
            return jsonResponse({
                success: true, appsUseLightTheme: 1, systemUsesLightTheme: 1,
                taskbarAccentVisible: false, accentColor: '#123456'
            });
        }
        if (url.endsWith('/api/v1/windows-appearance/apply')) {
            return jsonResponse({
                success: true, status: 'applied', sessionActive: true,
                taskbarAccentSuppressed: true
            });
        }
        if (url.endsWith('/api/v1/windows-appearance/restore')) {
            return jsonResponse({ success: true, status: 'restored' });
        }
        return jsonResponse({ success: false }, 404);
    };
    const service = createWindowsColorBridgeService({
        getSdk: () => sdk,
        fetchImpl,
        now: () => NOW
    });

    await service.connect();
    assert.equal((await service.queryWindowsAppearanceCapabilities()).supported, true);
    const status = await service.queryWindowsAppearanceStatus();
    assert.equal(status.appsUseLightTheme, 1);
    assert.equal(status.taskbarAccentVisible, false);

    assert.equal((await service.applyWindowsAppearance(
        'dark-accent', '#aabbcc'
    )).status, 'applied');
    assert.equal((await service.applyWindowsAppearance(
        'light-taskbar', '#123456'
    )).taskbarAccentSuppressed, true);
    assert.equal((await service.restoreWindowsAppearance()).status, 'restored');

    const applications = requests.filter((request) =>
        request.url.endsWith('/api/v1/windows-appearance/apply'));
    assert.deepEqual(JSON.parse(applications[0].options.body), {
        mode: 'dark-accent', color: '#aabbcc'
    });
    assert.deepEqual(JSON.parse(applications[1].options.body), {
        mode: 'light-taskbar', color: '#123456'
    });
    const restore = requests.find((request) =>
        request.url.endsWith('/api/v1/windows-appearance/restore'));
    assert.deepEqual(JSON.parse(restore.options.body), {});
    assert.ok(requests.every((request) =>
        request.options.headers.Authorization === 'Bearer ' + token));
});

test('rechaza modos y colores de apariencia no admitidos antes de enviar solicitudes', async () => {
    let applyCalls = 0;
    const sdk = {
        file: {
            async read() {
                return { success: true, content: JSON.stringify(makeDescriptor()) };
            }
        }
    };
    const service = createWindowsColorBridgeService({
        getSdk: () => sdk,
        fetchImpl: async (url) => {
            if (url.endsWith('/api/v1/system/health')) {
                return jsonResponse({
                    success: true, service: 'crayonshell-windows', agentConnected: true
                });
            }
            if (url.endsWith('/api/v1/agent/health')) {
                return jsonResponse({ success: true, agent: 'connected' });
            }
            if (url.endsWith('/api/v1/windows-appearance/apply')) applyCalls += 1;
            return jsonResponse({ success: true });
        },
        now: () => NOW
    });
    await service.connect();
    await assert.rejects(service.applyWindowsAppearance('taskbar-tint', '#ffffff'), /modo/);
    await assert.rejects(service.applyWindowsAppearance('light-taskbar', 'white'), /#RRGGBB/);
    assert.equal(applyCalls, 0);
});
