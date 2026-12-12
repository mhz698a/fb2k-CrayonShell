import test from 'node:test';
import assert from 'node:assert/strict';
import {
    buildBulkMetadataTargets,
    buildBulkMetadataWritePlans,
    deriveBulkTagFieldStates,
    readBulkTrackMetadata,
    writeBulkTrackMetadataPlans
} from './bulkTrackMetadataEditor.js';

const TIMESTAMPS = {
    timestamps: {
        creationTime: { readable: true, unixMilliseconds: 1700000000000 },
        lastAccessTime: { readable: true, unixMilliseconds: 1700000001000 },
        lastWriteTime: { readable: true, unixMilliseconds: 1700000002000 }
    }
};

function row(index, path, tags = {}, subsong = 0) {
    return {
        index,
        path,
        absolutePath: path,
        handle: path,
        subsong
    };
}

function makeSdk() {
    const handlers = new Map();
    const calls = [];
    const sdk = {
        on(name, callback) {
            if (!handlers.has(name)) handlers.set(name, new Set());
            handlers.get(name).add(callback);
            return () => handlers.get(name)?.delete(callback);
        },
        emit(name, value) {
            for (const callback of handlers.get(name) || []) callback(value);
        },
        metadata: {
            async readBatch(paths) {
                calls.push(['readBatch', paths]);
                return {
                    success: true,
                    results: paths.map((path) => ({
                        success: true,
                        path,
                        tags: { TITLE: path.split(/[\\\\/]/).pop(), GENRE: ['Ambient'] }
                    }))
                };
            },
            async probeBatchAsync(paths, options) {
                calls.push(['probeBatchAsync', paths, options]);
                const operationId = 'probe_123';
                queueMicrotask(() => {
                    sdk.emit('metadata:probeProgress', {
                        operationId,
                        done: paths.length,
                        total: paths.length,
                        results: paths.map((path) => ({
                            success: true,
                            path,
                            infoSource: 'direct',
                            tags: { TITLE: path, GENRE: ['Ambient'] }
                        }))
                    });
                    sdk.emit('metadata:probeComplete', {
                        operationId,
                        total: paths.length,
                        successCount: paths.length,
                        failureCount: 0,
                        cancelled: false
                    });
                });
                return { success: true, operationId, totalCount: paths.length };
            },
            async writeBatch(items) {
                calls.push(['writeBatch', items]);
                queueMicrotask(() => {
                    items.forEach((item) => sdk.emit('metadata:writeComplete', {
                        operation: 'write',
                        path: item.path,
                        subsong: Number(item.path.match(/\|subsong:(\d+)$/i)?.[1] || 0),
                        success: true,
                        status: 'success',
                        code: 0
                    }));
                });
                return { success: true, successCount: items.length, failCount: 0, errors: [] };
            },
            async write(path, tags) {
                calls.push(['write', path, tags]);
                queueMicrotask(() => sdk.emit('metadata:writeComplete', {
                    operation: 'write',
                    path,
                    subsong: Number(path.match(/\|subsong:(\d+)$/i)?.[1] || 0),
                    success: true,
                    status: 'success',
                    code: 0
                }));
                return { success: true, dispatched: true, path };
            }
        }
    };
    return { sdk, calls };
}

test('deduplicates repeated playlist references but keeps distinct subsongs separate', () => {
    const { targets, skipped } = buildBulkMetadataTargets([
        row(0, 'C:\\Music\\album.cue', {}, 1),
        row(4, 'C:\\Music\\album.cue', {}, 1),
        row(6, 'C:\\Music\\album.cue', {}, 2)
    ], 'playlist-guid', 3);

    assert.equal(skipped.length, 0);
    assert.equal(targets.length, 2);
    assert.equal(targets[0].path, 'C:\\Music\\album.cue|subsong:1');
    assert.deepEqual(targets[0].rows.map((entry) => entry.index), [0, 4]);
    assert.equal(targets[1].path, 'C:\\Music\\album.cue|subsong:2');
});

test('marks common, empty and mixed values without treating mixed values as empty', () => {
    const targets = buildBulkMetadataTargets([
        row(0, 'C:\\Music\\one.flac'),
        row(1, 'C:\\Music\\two.flac')
    ], 'guid', 0).targets;
    const states = deriveBulkTagFieldStates([
        { ...targets[0], readSuccess: true, tags: { TITLE: 'Same', ARTIST: ['A', 'B'], GENRE: [] } },
        { ...targets[1], readSuccess: true, tags: { TITLE: 'Same', ARTIST: ['C'], GENRE: [] } }
    ]);

    assert.deepEqual(states.TITLE, { state: 'common', values: ['Same'], text: 'Same' });
    assert.equal(states.ARTIST.state, 'mixed');
    assert.equal(states.ARTIST.text, '');
    assert.equal(states.GENRE.state, 'empty');
});

test('builds per-target replacement, clear and independent transform plans', () => {
    const targets = buildBulkMetadataTargets([
        row(0, 'C:\\Music\\one.flac'),
        row(1, 'C:\\Music\\two.flac')
    ], 'guid', 0).targets;
    const rows = [
        { ...targets[0], readSuccess: true, tags: { TITLE: 'Song_ONE', ARTIST: ['First', 'Second'], GENRE: 'Ambient' } },
        { ...targets[1], readSuccess: true, tags: { TITLE: 'Song_TWO', ARTIST: ['Other'], GENRE: 'Electronic' } }
    ];

    const plans = buildBulkMetadataWritePlans(rows, {
        ALBUM: 'Shared Album',
        GENRE: ''
    }, {
        TITLE: 'upperCase',
        ARTIST: 'titleCase'
    });

    assert.equal(plans.length, 2);
    assert.deepEqual(plans[0].tags, {
        ALBUM: ['Shared Album'],
        TITLE: ['SONG ONE'],
        ARTIST: ['First', 'Second'],
        GENRE: null
    });
    assert.deepEqual(plans[1].tags, {
        ALBUM: ['Shared Album'],
        TITLE: ['SONG TWO'],
        ARTIST: ['Other'],
        GENRE: null
    });
});

test('readBatch maps per-path results in requested order', async () => {
    const { sdk, calls } = makeSdk();
    const targets = buildBulkMetadataTargets([
        row(0, 'C:\\Music\\one.flac'),
        row(1, 'C:\\Music\\two.flac')
    ], 'guid', 0).targets;

    const result = await readBulkTrackMetadata(sdk, targets);
    assert.equal(calls[0][0], 'readBatch');
    assert.equal(result.length, 2);
    assert.equal(result[0].readSuccess, true);
    assert.deepEqual(result[1].tags.GENRE, ['Ambient']);
});

test('large reads use probeBatchAsync and collect progress batches', async () => {
    const { sdk, calls } = makeSdk();
    const targets = buildBulkMetadataTargets([
        row(0, 'C:\\Music\\one.flac'),
        row(1, 'C:\\Music\\two.flac')
    ], 'guid', 0).targets;
    const progress = [];

    const result = await readBulkTrackMetadata(sdk, targets, {
        probeThreshold: 1,
        onProgress: (value) => progress.push(value)
    });

    assert.equal(calls[0][0], 'probeBatchAsync');
    assert.deepEqual(progress[0], { phase: 'reading', completed: 2, total: 2 });
    assert.equal(result.every((entry) => entry.readSuccess), true);
    assert.equal(result[0].tags.TITLE, targets[0].path);
});

test('independent physical files use one writeBatch and preserve each file timestamp once', async () => {
    const { sdk, calls } = makeSdk();
    const targets = buildBulkMetadataTargets([
        row(0, 'C:\\Music\\one.flac'),
        row(1, 'C:\\Music\\two.flac')
    ], 'guid', 0).targets;
    const plans = targets.map((target) => ({
        ...target,
        tags: { TITLE: ['Updated'] }
    }));
    const reads = [];
    const restores = [];

    const result = await writeBulkTrackMetadataPlans({
        sdk,
        plans,
        readTimestamps: async (...args) => { reads.push(args); return TIMESTAMPS; },
        restoreTimestamps: async (...args) => { restores.push(args); }
    });

    assert.equal(calls.filter((entry) => entry[0] === 'writeBatch').length, 1);
    assert.equal(result.completed, 2);
    assert.equal(result.failed, 0);
    assert.equal(reads.length, 2);
    assert.equal(restores.length, 2);
});

test('subsongs of one physical container are written serially and dates restored once', async () => {
    const { sdk, calls } = makeSdk();
    const targets = buildBulkMetadataTargets([
        row(0, 'C:\\Music\\album.cue', {}, 1),
        row(1, 'C:\\Music\\album.cue', {}, 2)
    ], 'guid', 0).targets;
    const plans = targets.map((target) => ({
        ...target,
        tags: { TITLE: ['Updated'] }
    }));
    const callsAtRestore = [];
    const reads = [];
    const result = await writeBulkTrackMetadataPlans({
        sdk,
        plans,
        readTimestamps: async (...args) => { reads.push(args); return TIMESTAMPS; },
        restoreTimestamps: async (...args) => { callsAtRestore.push(calls.filter((entry) => entry[0] === 'write').length); }
    });

    assert.equal(calls.filter((entry) => entry[0] === 'write').length, 2);
    assert.equal(reads.length, 1);
    assert.deepEqual(callsAtRestore, [2]);
    assert.equal(result.completed, 2);
});

test('refuses to write if timestamp preflight fails for any file', async () => {
    const { sdk, calls } = makeSdk();
    const targets = buildBulkMetadataTargets([
        row(0, 'C:\\Music\\one.flac'),
        row(1, 'C:\\Music\\two.flac')
    ], 'guid', 0).targets;
    const plans = targets.map((target) => ({ ...target, tags: { TITLE: ['Updated'] } }));

    await assert.rejects(
        writeBulkTrackMetadataPlans({
            sdk,
            plans,
            readTimestamps: async (_, index) => index === 1
                ? { timestamps: { creationTime: { readable: false } } }
                : TIMESTAMPS,
            restoreTimestamps: async () => {}
        }),
        (error) => error.code === 'TIMESTAMP_SNAPSHOT_UNAVAILABLE'
    );
    assert.equal(calls.some((entry) => entry[0] === 'writeBatch' || entry[0] === 'write'), false);
});


test('skips remote playlist entries before batch probing', () => {
    const result = buildBulkMetadataTargets([
        row(0, 'https://example.test/stream.mp3'),
        row(1, 'C:\\Music\\local.flac')
    ], 'guid', 0);

    assert.equal(result.targets.length, 1);
    assert.equal(result.targets[0].path, 'C:\\Music\\local.flac');
    assert.equal(result.skipped.length, 1);
});


test('whole-batch permission rejection is reported without waiting for write events', async () => {
    const { sdk } = makeSdk();
    sdk.metadata.writeBatch = async () => ({
        success: false,
        code: 'PERMISSION_DENIED',
        error: 'Permission denied',
        successCount: 0,
        failCount: 2,
        errors: []
    });
    const targets = buildBulkMetadataTargets([
        row(0, 'C:\\Music\\one.flac'),
        row(1, 'C:\\Music\\two.flac')
    ], 'guid', 0).targets;
    const plans = targets.map((target) => ({ ...target, tags: { TITLE: ['Updated'] } }));
    const restores = [];

    const result = await writeBulkTrackMetadataPlans({
        sdk,
        plans,
        readTimestamps: async () => TIMESTAMPS,
        restoreTimestamps: async (...args) => restores.push(args),
        timeoutMs: 100
    });

    assert.equal(result.failed, 2);
    assert.equal(result.unknown, 0);
    assert.equal(restores.length, 0);
});


test('keeps individual readBatch failures isolated from successful rows', async () => {
    const { sdk } = makeSdk();
    sdk.metadata.readBatch = async (paths) => ({
        success: false,
        total: paths.length,
        successCount: 1,
        errorCount: 1,
        results: [
            { success: true, path: paths[0], tags: { TITLE: 'Available' } },
            { success: false, path: paths[1], error: 'Unsupported format' }
        ]
    });
    const targets = buildBulkMetadataTargets([
        row(0, 'C:\\Music\\one.flac'),
        row(1, 'C:\\Music\\two.flac')
    ], 'guid', 0).targets;

    const result = await readBulkTrackMetadata(sdk, targets);
    assert.equal(result[0].readSuccess, true);
    assert.equal(result[0].tags.TITLE[0], 'Available');
    assert.equal(result[1].readSuccess, false);
    assert.match(result[1].readError, /Unsupported format/);
});


test('rejects NUL-containing tag values before timestamp reads or writes', async () => {
    const { sdk, calls } = makeSdk();
    const target = buildBulkMetadataTargets([
        row(0, 'C:\\Music\\one.flac')
    ], 'guid', 0).targets[0];
    let timestampReads = 0;

    await assert.rejects(
        writeBulkTrackMetadataPlans({
            sdk,
            plans: [{ ...target, tags: { TITLE: ['Invalid' + String.fromCharCode(0) + 'Title'] } }],
            readTimestamps: async () => { timestampReads += 1; return TIMESTAMPS; },
            restoreTimestamps: async () => {}
        }),
        /carácter NUL/
    );

    assert.equal(timestampReads, 0);
    assert.equal(calls.some((entry) => entry[0] === 'writeBatch' || entry[0] === 'write'), false);
});


test('falls back to bounded readBatch chunks when probe paths are rejected', async () => {
    const { sdk, calls } = makeSdk();
    sdk.metadata.probeBatchAsync = async () => {
        const error = new Error('One path is outside the media read scope.');
        error.code = 'PERMISSION_DENIED';
        throw error;
    };
    sdk.metadata.readBatch = async (paths) => {
        calls.push(['fallback-readBatch', paths]);
        return {
            success: false,
            results: paths.map((path, index) => index === 0
                ? { success: true, path, tags: { TITLE: 'Readable' } }
                : { success: false, path, error: 'Permission denied' })
        };
    };
    const targets = buildBulkMetadataTargets([
        row(0, 'C:\\Music\\one.flac'),
        row(1, 'C:\\Music\\two.flac')
    ], 'guid', 0).targets;
    const progress = [];

    const result = await readBulkTrackMetadata(sdk, targets, {
        probeThreshold: 1,
        onProgress: (value) => progress.push(value)
    });

    assert.equal(result[0].readSuccess, true);
    assert.equal(result[0].tags.TITLE[0], 'Readable');
    assert.equal(result[1].readSuccess, false);
    assert.equal(calls.filter((entry) => entry[0] === 'fallback-readBatch').length, 1);
    assert.deepEqual(progress.at(-1), {
        phase: 'reading-fallback',
        completed: 2,
        total: 2
    });
});


test('finds a subsong suffix on the absolute path when the handle omits it', () => {
    const targetRows = buildBulkMetadataTargets([{
        index: 7,
        handle: 'C:\\Music\\album.cue',
        path: 'C:\\Music\\album.cue',
        absolutePath: 'C:\\Music\\album.cue|subsong:4'
    }], 'guid', 0);

    assert.equal(targetRows.targets.length, 1);
    assert.equal(targetRows.targets[0].subsong, 4);
    assert.equal(targetRows.targets[0].path, 'C:\\Music\\album.cue|subsong:4');
});

test('keeps later fallback read chunks available when an earlier chunk throws', async () => {
    const { sdk, calls } = makeSdk();
    sdk.metadata.probeBatchAsync = async () => {
        const error = new Error('The worker cannot access one path.');
        error.code = 'INVALID_PARAMS';
        throw error;
    };
    let batchNumber = 0;
    sdk.metadata.readBatch = async (paths) => {
        batchNumber += 1;
        calls.push(['fallback-readBatch', paths]);
        if (batchNumber === 1) throw new Error('First chunk is outside the media scope.');
        return {
            success: true,
            results: paths.map((path) => ({
                success: true,
                path,
                tags: { TITLE: 'Accessible' }
            }))
        };
    };
    const rows = Array.from({ length: 41 }, (_, index) => (
        row(index, 'C:\\Music\\Track ' + index + '.flac')
    ));
    const targets = buildBulkMetadataTargets(rows, 'guid', 0).targets;
    const result = await readBulkTrackMetadata(sdk, targets, { probeThreshold: 1 });

    assert.equal(result.length, 41);
    assert.equal(result.slice(0, 40).every((entry) => !entry.readSuccess), true);
    assert.equal(result[40].readSuccess, true);
    assert.equal(batchNumber, 2);
});
