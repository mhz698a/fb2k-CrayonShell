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
