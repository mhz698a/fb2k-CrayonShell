import test from 'node:test';
import assert from 'node:assert/strict';
import {
    buildServiceDescriptorPath,
    formatFileSize,
    formatWindowsFileMetadataError,
    formatWindowsTimestamp,
    parseServiceDescriptor,
    validateBridgeBootstrap
} from './windowsFileMetadataFormat.js';
import {
    cancelWindowsBridgeMediaToolJob,
    getWindowsBridgeMediaToolJob,
    listWindowsBridgeMediaTools,
    readWindowsBridgeFlacCuesheet,
    resetWindowsFileMetadataConnection,
    saveWindowsBridgeFlacCuesheet,
    verifyWindowsBridgeMediaTool
} from './windowsFileMetadata.js';

test('accepts only a local-loopback bootstrap with a versioned 256-bit bearer token', () => {
    const result = validateBridgeBootstrap({
        success: true,
        service: 'crayonshell',
        protocolVersion: 1,
        pid: 1234,
        baseUrl: 'http://127.0.0.1:43210',
        token: 'A'.repeat(43),
        instanceId: 'B'.repeat(43),
        expiresAt: Date.now() + 60_000
    });

    assert.equal(result.baseUrl, 'http://127.0.0.1:43210');
    assert.equal(result.token, 'A'.repeat(43));
    assert.equal(result.instanceId, 'B'.repeat(43));
    assert.equal(result.pid, 1234);
});

test('rejects malformed bootstrap values and arbitrary remote endpoints', () => {
    const valid = {
        success: true,
        service: 'crayonshell',
        protocolVersion: 1,
        pid: 1234,
        baseUrl: 'http://127.0.0.1:43210',
        token: 'A'.repeat(43),
        instanceId: 'B'.repeat(43),
        expiresAt: Date.now() + 60_000
    };
    assert.throws(() => validateBridgeBootstrap({ ...valid, token: 'short' }));
    assert.throws(() => validateBridgeBootstrap({ ...valid, protocolVersion: 2 }));
    assert.throws(() => validateBridgeBootstrap({ ...valid, baseUrl: 'https://example.com' }));
    assert.throws(() => validateBridgeBootstrap({ ...valid, baseUrl: 'http://127.0.0.1:70000' }));
    assert.throws(() => validateBridgeBootstrap({ ...valid, expiresAt: Date.now() - 1 }));
    assert.throws(() => validateBridgeBootstrap({ ...valid, pid: 0 }));
    assert.throws(() => validateBridgeBootstrap({ ...valid, instanceId: 'instance-1' }));
});

test('formats file size using the byte count returned by Windows', () => {
    assert.equal(formatFileSize(0), '0 bytes');
    assert.equal(formatFileSize(1024), '1 KB');
    assert.equal(formatFileSize(1048576), '1 MB');
    assert.equal(formatFileSize(null), 'No disponible');
});

test('explains media items that do not have a native Windows path', () => {
    assert.equal(
        formatWindowsFileMetadataError({
            error: {
                code: 'ITEM_HAS_NO_NATIVE_PATH',
                message: 'The selected playlist item has no native Windows file path.'
            }
        }, 422),
        'El elemento seleccionado no tiene una ruta de archivo nativa de Windows. '
            + 'El panel no puede leer atributos del sistema de archivos para streams '
            + 'o ubicaciones virtuales.'
    );
});

test('preserves the native Win32 error code in metadata failures', () => {
    assert.equal(
        formatWindowsFileMetadataError({
            error: {
                message: 'Windows could not read the media file attributes.',
                win32Error: 1920
            }
        }, 500),
        'Windows could not read the media file attributes. (Código Win32: 1920).'
    );
    assert.equal(
        formatWindowsFileMetadataError({
            error: { message: 'No autorizado.' }
        }, 403),
        'No autorizado.'
    );
});

test('formats mtime/ctime values only when Windows reports them readable', () => {
    assert.notEqual(formatWindowsTimestamp({
        readable: true,
        unixMilliseconds: 1700000000000
    }), 'No disponible');
    assert.equal(formatWindowsTimestamp({
        readable: false,
        unixMilliseconds: null
    }), 'No disponible');
});


test('builds the descriptor path from the host-reported native profile path', () => {
    assert.equal(
        buildServiceDescriptorPath('C:\\Users\\Mhz\\AppData\\Roaming\\foobar2000-v2\\'),
        'C:\\Users\\Mhz\\AppData\\Roaming\\foobar2000-v2\\foo_crayonshell_bridge\\service.json'
    );
    assert.throws(() => buildServiceDescriptorPath('virtual://C:/Users/Mhz/AppData/Roaming/foobar2000-v2'));
    assert.throws(() => buildServiceDescriptorPath(''));
    assert.throws(() => buildServiceDescriptorPath('C:\\Users\\..\\Windows'));
});

test('parses the JSON descriptor and validates its process identity', () => {
    const descriptor = parseServiceDescriptor(JSON.stringify({
        success: true,
        service: 'crayonshell',
        protocolVersion: 1,
        pid: 4321,
        baseUrl: 'http://127.0.0.1:43210',
        token: 'A'.repeat(43),
        instanceId: 'B'.repeat(43),
        expiresAt: Date.now() + 60_000
    }));

    assert.equal(descriptor.pid, 4321);
    assert.equal(descriptor.instanceId, 'B'.repeat(43));
    assert.throws(() => parseServiceDescriptor('{invalid'));
});


test('uses the authenticated loopback Bridge API to list and verify allowlisted tools', async () => {
    const previousWindow = globalThis.window;
    const previousFetch = globalThis.fetch;
    const calls = [];
    const descriptor = {
        success: true,
        service: 'crayonshell',
        protocolVersion: 1,
        pid: 4321,
        baseUrl: 'http://127.0.0.1:43210',
        token: 'A'.repeat(43),
        instanceId: 'B'.repeat(43),
        expiresAt: Date.now() + 60_000
    };
    const jobId = '0123456789abcdef0123456789abcdef';
    const editJobId = 'fedcba9876543210fedcba9876543210';

    globalThis.window = {
        location: { origin: 'http://localhost:5173' },
        fb2k: {
            invoke: async (method, params) => {
                if (method === 'misc.getProfilePath') {
                    return { path: 'C:/Users/Test/AppData/Roaming/foobar2000-v2' };
                }
                if (method === 'file.read') {
                    assert.ok(params.path.endsWith('service.json'));
                    return { content: JSON.stringify(descriptor) };
                }
                throw new Error('Unexpected host method: ' + method);
            }
        }
    };

    globalThis.fetch = async (url, init) => {
        calls.push({ url: String(url), init });

        if (String(url).endsWith('/api/v1/playlists/1/items/7/flac-cuesheet')
            && init.method === 'POST') {
            return {
                ok: true,
                status: 202,
                json: async () => ({
                    success: true,
                    data: {
                        jobId: editJobId,
                        toolId: 'metaflac',
                        operation: 'edit-flac-cuesheet',
                        status: 'queued',
                        phase: 'queued'
                    }
                })
            };
        }
        if (String(url).endsWith('/api/v1/process-jobs/' + editJobId)) {
            return {
                ok: true,
                status: 200,
                json: async () => ({
                    success: true,
                    data: {
                        jobId: editJobId,
                        toolId: 'metaflac',
                        operation: 'edit-flac-cuesheet',
                        status: 'succeeded',
                        phase: 'committed',
                        result: {
                            success: true,
                            errorCode: null,
                            diagnostic: 'Committed',
                            rollbackAttempted: false,
                            rollbackSucceeded: false,
                            recoveryFileRetained: false
                        }
                    }
                })
            };
        }
        if (String(url).endsWith('/api/v1/playlists/1/items/7/flac-cuesheet')) {
            return {
                ok: true,
                status: 200,
                json: async () => ({
                    success: true,
                    data: {
                        playlistIndex: 1,
                        itemIndex: 7,
                        format: 'flac',
                        status: 'cuesheet',
                        isCd: true,
                        isCdStream: true,
                        leadInSamples: '88200',
                        sampleRate: 44100,
                        channels: 2,
                        bitsPerSample: 16,
                        totalSamples: '8820000',
                        mediaCatalogNumber: '',
                        tracks: [
                            {
                                number: 1,
                                offsetSamples: '0',
                                isrc: '',
                                nonAudio: false,
                                preEmphasis: false,
                                indexes: [{ number: 1, offsetSamples: '0' }]
                            },
                            {
                                number: 170,
                                offsetSamples: '8820000',
                                isrc: '',
                                nonAudio: false,
                                preEmphasis: false,
                                indexes: []
                            }
                        ],
                        cuesheetText: 'FILE "album.flac" WAVE\\nTRACK 01 AUDIO\\nINDEX 01 00:00:00\\n'
                    }
                })
            };
        }

        if (String(url).endsWith('/api/v1/playlists/1/items/8/flac-cuesheet')) {
            return {
                ok: true,
                status: 200,
                json: async () => ({
                    success: true,
                    data: {
                        playlistIndex: 1,
                        itemIndex: 8,
                        format: 'flac',
                        status: 'cuesheet',
                        isCd: false,
                        isCdStream: false,
                        leadInSamples: '0',
                        sampleRate: 48000,
                        channels: 2,
                        bitsPerSample: 24,
                        totalSamples: '4800000',
                        mediaCatalogNumber: '',
                        tracks: [
                            {
                                number: 1,
                                offsetSamples: '12345',
                                isrc: '',
                                nonAudio: false,
                                preEmphasis: false,
                                indexes: [{ number: 1, offsetSamples: '123' }]
                            },
                            {
                                number: 255,
                                offsetSamples: '4800000',
                                isrc: '',
                                nonAudio: false,
                                preEmphasis: false,
                                indexes: []
                            }
                        ],
                        cuesheetText: null
                    }
                })
            };
        }
        if (String(url).endsWith('/api/v1/playlists/1/items/9/flac-cuesheet')) {
            return {
                ok: true,
                status: 200,
                json: async () => ({
                    success: true,
                    data: {
                        playlistIndex: 1,
                        itemIndex: 9,
                        format: 'flac',
                        status: 'no-cuesheet',
                        sampleRate: 44100,
                        channels: 2,
                        bitsPerSample: 16,
                        totalSamples: '8820000',
                        isCdStream: true
                    }
                })
            };
        }
        if (String(url).endsWith('/api/v1/tools')) {
            return {
                ok: true,
                status: 200,
                json: async () => ({
                    success: true,
                    data: {
                        tools: [
                            { id: 'metaflac', verified: false, version: null, architecture: null },
                            { id: 'mkvextract', verified: true, version: '89.0', architecture: 'x64' },
                            { id: 'mkvpropedit', verified: false, version: null, architecture: null },
                            { id: 'mp4box', verified: false, version: null, architecture: null }
                        ]
                    }
                })
            };
        }
        if (String(url).endsWith('/api/v1/tools/metaflac/verify')) {
            return {
                ok: true,
                status: 202,
                json: async () => ({
                    success: true,
                    data: {
                        jobId,
                        toolId: 'metaflac',
                        status: 'queued',
                        phase: 'queued'
                    }
                })
            };
        }
        if (String(url).endsWith('/api/v1/process-jobs/' + jobId)
            && init.method === 'DELETE') {
            return {
                ok: false,
                status: 409,
                json: async () => ({
                    success: false,
                    error: {
                        code: 'PROCESS_JOB_ALREADY_COMPLETED',
                        message: 'A completed or cancelled tool job cannot be cancelled.'
                    }
                })
            };
        }
        if (String(url).endsWith('/api/v1/process-jobs/' + jobId)) {
            return {
                ok: true,
                status: 200,
                json: async () => ({
                    success: true,
                    data: {
                        jobId,
                        toolId: 'metaflac',
                        status: 'succeeded',
                        phase: 'verified',
                        result: {
                            success: true,
                            version: '1.4.3',
                            architecture: 'x64'
                        }
                    }
                })
            };
        }
        throw new Error('Unexpected Bridge URL: ' + url);
    };

    resetWindowsFileMetadataConnection();
    try {

        const nonCdCuesheet = await readWindowsBridgeFlacCuesheet(1, 8);
        assert.equal(nonCdCuesheet.isCd, false);
        assert.equal(nonCdCuesheet.tracks[0].offsetSamples, '12345');
        assert.equal(nonCdCuesheet.tracks[0].indexes[0].offsetSamples, '123');
        assert.equal(nonCdCuesheet.cuesheetText, null);

        const noCuesheet = await readWindowsBridgeFlacCuesheet(1, 9);
        assert.equal(noCuesheet.status, 'no-cuesheet');
        assert.equal(noCuesheet.sampleRate, 44100);
        assert.equal(noCuesheet.channels, 2);
        assert.equal(noCuesheet.bitsPerSample, 16);
        assert.equal(noCuesheet.totalSamples, '8820000');
        assert.equal(noCuesheet.isCdStream, true);
        assert.deepEqual(noCuesheet.tracks, []);
        const flacCuesheet = await readWindowsBridgeFlacCuesheet(1, 7);
        assert.equal(flacCuesheet.format, 'flac');
        assert.match(flacCuesheet.cuesheetText, /TRACK 01 AUDIO/);
        await assert.rejects(
            readWindowsBridgeFlacCuesheet(-1, 7),
            /índices de playlist/
        );


        const proposedCuesheet = 'FILE "album.flac" WAVE\\nTRACK 01 AUDIO\\nINDEX 01 00:00:00\\n';
        const savedFlac = await saveWindowsBridgeFlacCuesheet(1, 7, proposedCuesheet);
        assert.equal(savedFlac.jobId, editJobId);
        assert.equal(savedFlac.result.success, true);
        const writeCall = calls.find((entry) => (
            entry.url.endsWith('/api/v1/playlists/1/items/7/flac-cuesheet')
            && entry.init.method === 'POST'
        ));
        assert.ok(writeCall);
        assert.equal(writeCall.init.headers.Authorization, 'Bearer ' + descriptor.token);
        assert.deepEqual(JSON.parse(writeCall.init.body), { cuesheetText: proposedCuesheet });
        const tools = await listWindowsBridgeMediaTools();
        assert.equal(tools.length, 4);
        assert.equal(tools[1].verified, true);
        assert.equal(tools[1].version, '89.0');

        const queued = await verifyWindowsBridgeMediaTool(
            'metaflac',
            'C:/Tools/FLAC/metaflac.exe'
        );
        assert.equal(queued.jobId, jobId);

        const snapshot = await getWindowsBridgeMediaToolJob(jobId);
        assert.equal(snapshot.status, 'succeeded');
        assert.equal(snapshot.result.version, '1.4.3');

        await assert.rejects(
            cancelWindowsBridgeMediaToolJob(jobId),
            (error) => error.code === 'PROCESS_JOB_ALREADY_COMPLETED'
        );

        const cancelCall = calls.find((entry) => (
            entry.url.endsWith('/api/v1/process-jobs/' + jobId)
            && entry.init.method === 'DELETE'
        ));
        assert.equal(cancelCall.init.headers.Authorization, 'Bearer ' + descriptor.token);

        const verifyCall = calls.find((entry) => entry.url.endsWith('/api/v1/tools/metaflac/verify'));
        assert.equal(verifyCall.init.method, 'POST');
        assert.equal(verifyCall.init.headers.Authorization, 'Bearer ' + descriptor.token);
        assert.deepEqual(JSON.parse(verifyCall.init.body), {
            executablePath: 'C:/Tools/FLAC/metaflac.exe'
        });
        assert.equal(verifyCall.init.credentials, 'omit');
        assert.equal(verifyCall.init.redirect, 'error');
    } finally {
        resetWindowsFileMetadataConnection();
        if (previousWindow === undefined) delete globalThis.window;
        else globalThis.window = previousWindow;
        globalThis.fetch = previousFetch;
    }
});

test('rejects non-allowlisted media tool IDs and relative executable paths', async () => {
    await assert.rejects(
        verifyWindowsBridgeMediaTool('powershell', 'C:/Windows/System32/powershell.exe'),
        /lista permitida/
    );
    await assert.rejects(
        verifyWindowsBridgeMediaTool('metaflac', 'metaflac.exe'),
        /ruta completa/
    );
    await assert.rejects(
        getWindowsBridgeMediaToolJob('not-a-job-id'),
        /identificador/
    );
});
