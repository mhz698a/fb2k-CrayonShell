import test from 'node:test';
import assert from 'node:assert/strict';
import { createWindowsWallpaperBridgeService } from './windowsWallpaperBridgeService.js';

function makeDescriptor(port, token, now) {
    return {
        success: true,
        service: 'crayonshell-windows',
        protocolVersion: 1,
        pid: 1000 + port,
        baseUrl: 'http://127.0.0.1:' + port,
        token,
        instanceId: token,
        expiresAt: now + 60 * 60 * 1000
    };
}

function makeJsonResponse(payload) {
    return {
        ok: true,
        status: 200,
        async json() { return payload; }
    };
}

test('refreshes a stale loopback descriptor after the native service restarts', async () => {
    const now = 1_000_000;
    const oldToken = 'A'.repeat(43);
    const newToken = 'B'.repeat(43);
    const descriptors = [
        makeDescriptor(41001, oldToken, now),
        makeDescriptor(41002, newToken, now)
    ];
    let descriptorReads = 0;
    const urls = [];
    const bridge = createWindowsWallpaperBridgeService({
        now: () => now,
        getSdk: () => ({
            file: {
                async read() {
                    const descriptor = descriptors[Math.min(descriptorReads, descriptors.length - 1)];
                    descriptorReads += 1;
                    return { success: true, content: JSON.stringify(descriptor) };
                }
            }
        }),
        async fetchImpl(url, options) {
            urls.push({ url, token: options.headers.Authorization });
            if (url.includes(':41001/')) {
                throw new TypeError('Failed to fetch');
            }
            if (url.endsWith('/api/v1/system/health')) {
                return makeJsonResponse({
                    success: true,
                    service: 'crayonshell-windows',
                    agentConnected: true
                });
            }
            if (url.endsWith('/api/v1/agent/health')) {
                return makeJsonResponse({ success: true, agent: 'connected' });
            }
            throw new Error('Unexpected endpoint: ' + url);
        }
    });

    const result = await bridge.connect();

    assert.equal(result.connected, true);
    assert.equal(result.status, 'connected');
    assert.equal(descriptorReads, 2);
    assert.equal(urls.length, 3);
    assert.equal(urls[0].token, 'Bearer ' + oldToken);
    assert.ok(urls.slice(1).every((entry) => entry.token === 'Bearer ' + newToken));
    assert.ok(urls.slice(1).every((entry) => entry.url.includes(':41002/')));
});

test('preserves HTTP 503 agent startup and IPC diagnostics without hiding the response', async () => {
    const now = 2_000_000;
    const token = 'C'.repeat(43);
    let descriptorReads = 0;
    const raw503 = JSON.stringify({
        success: false,
        error: {
            code: 'WINDOWS_AGENT_UNAVAILABLE',
            message: 'The Windows helper is not connected or did not answer the IPC request.',
            win32Error: 2
        },
        agentStartError: 2,
        agentProcessId: 0
    });
    const bridge = createWindowsWallpaperBridgeService({
        now: () => now,
        getSdk: () => ({
            file: {
                async read() {
                    descriptorReads += 1;
                    return {
                        success: true,
                        content: JSON.stringify(makeDescriptor(41003, token, now))
                    };
                }
            }
        }),
        async fetchImpl(url) {
            if (url.endsWith('/api/v1/system/health')) {
                return {
                    ok: true,
                    status: 200,
                    async text() {
                        return JSON.stringify({
                            success: true,
                            service: 'crayonshell-windows',
                            agentConnected: false,
                            agentStartError: 2,
                            agentProcessId: 0
                        });
                    }
                };
            }
            if (url.endsWith('/api/v1/agent/health')) {
                return {
                    ok: false,
                    status: 503,
                    async text() { return raw503; }
                };
            }
            throw new Error('Unexpected endpoint: ' + url);
        }
    });

    const result = await bridge.diagnose();
    const snapshot = bridge.getSnapshot();

    assert.equal(result.status, 'unavailable');
    assert.equal(result.connected, false);
    assert.equal(snapshot.phase, 'diagnostic-complete');
    assert.equal(snapshot.lastError.httpStatus, 503);
    assert.equal(snapshot.lastError.phase, 'agent-health');
    assert.equal(snapshot.lastError.code, 'WINDOWS_AGENT_UNAVAILABLE');
    assert.equal(snapshot.lastError.win32Error, 2);
    assert.equal(snapshot.lastError.agentStartError, 2);
    assert.equal(snapshot.lastError.agentProcessId, 0);
    assert.equal(snapshot.lastError.responseBody, raw503);
    assert.equal(snapshot.lastRequest.httpStatus, 503);
    assert.equal(snapshot.requests.length, 2);
    assert.equal(descriptorReads, 1);
});

test('keeps Bridge and agent online when the Wallpaper engine itself returns HTTP 503', async () => {
    const now = 3_000_000;
    const token = 'D'.repeat(43);
    const raw503 = JSON.stringify({
        success: false,
        state: 'error',
        hresult: -2147024891,
        win32Error: 5,
        monitorCount: 1
    });
    const bridge = createWindowsWallpaperBridgeService({
        now: () => now,
        getSdk: () => ({
            file: {
                async read() {
                    return {
                        success: true,
                        content: JSON.stringify(makeDescriptor(41004, token, now))
                    };
                }
            }
        }),
        async fetchImpl(url, options) {
            if (url.endsWith('/api/v1/system/health')) {
                return makeJsonResponse({
                    success: true,
                    service: 'crayonshell-windows',
                    agentConnected: true,
                    agentProcessId: 4321,
                    agentStartError: 0
                });
            }
            if (url.endsWith('/api/v1/agent/health')) {
                return makeJsonResponse({
                    success: true,
                    agent: 'connected',
                    agentProcessId: 4321
                });
            }
            if (url.endsWith('/api/v1/wallpaper/apply')) {
                assert.equal(options.method, 'POST');
                return {
                    ok: false,
                    status: 503,
                    async text() { return raw503; }
                };
            }
            throw new Error('Unexpected endpoint: ' + url);
        }
    });

    const connection = await bridge.connect();
    assert.equal(connection.connected, true);

    await assert.rejects(
        () => bridge.applyImage('C:\\Wallpapers\\test.jpg'),
        (error) => {
            assert.equal(error.httpStatus, 503);
            assert.equal(error.phase, 'wallpaper-apply-image');
            assert.equal(error.win32Error, 5);
            assert.equal(error.hresult, -2147024891);
            assert.equal(error.responseState, 'error');
            return true;
        }
    );

    const snapshot = bridge.getSnapshot();
    assert.equal(snapshot.status, 'connected');
    assert.equal(snapshot.connected, true);
    assert.equal(snapshot.agentConnected, true);
    assert.equal(snapshot.lastError.httpStatus, 503);
    assert.equal(snapshot.lastError.win32Error, 5);
    assert.equal(snapshot.lastError.hresult, -2147024891);
    assert.equal(snapshot.lastError.responseBody, raw503);
});
