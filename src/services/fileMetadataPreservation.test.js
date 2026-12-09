import test from 'node:test';
import assert from 'node:assert/strict';
import { runWithPreservedWindowsTimestamps } from './fileMetadataPreservation.js';

const timestamps = {
    timestamps: {
        creationTime: { readable: true, unixMilliseconds: 1700000000000 },
        lastAccessTime: { readable: true, unixMilliseconds: 1700000001000 },
        lastWriteTime: { readable: true, unixMilliseconds: 1700000002000 },
        changeTime: { readable: true, unixMilliseconds: 1700000003000 }
    }
};

test('captures all three writable dates before an artwork operation and restores them after', async () => {
    const calls = [];
    const result = await runWithPreservedWindowsTimestamps({
        playlistIndex: 2,
        itemIndex: 4,
        readTimestamps: async (...args) => {
            calls.push(['read', ...args]);
            return timestamps;
        },
        operation: async () => {
            calls.push(['operation']);
            return { success: true, size: 123 };
        },
        restoreTimestamps: async (...args) => {
            calls.push(['restore', ...args]);
        }
    });

    assert.deepEqual(calls.map((item) => item[0]), ['read', 'operation', 'restore']);
    assert.equal(result.timestampsRestored, true);
    assert.deepEqual(result.timestamps, {
        creationTime: 1700000000000,
        lastAccessTime: 1700000001000,
        lastWriteTime: 1700000002000
    });
});

test('does not run an operation when one original timestamp cannot be read', async () => {
    let operationCalled = false;
    await assert.rejects(
        runWithPreservedWindowsTimestamps({
            playlistIndex: 0,
            itemIndex: 0,
            readTimestamps: async () => ({
                timestamps: {
                    ...timestamps.timestamps,
                    creationTime: { readable: false, unixMilliseconds: null }
                }
            }),
            operation: async () => { operationCalled = true; return { success: true }; },
            restoreTimestamps: async () => {}
        }),
        (error) => error.code === 'TIMESTAMP_SNAPSHOT_UNAVAILABLE'
    );
    assert.equal(operationCalled, false);
});

test('restores dates only when the caller reports an embedded-file change', async () => {
    let restoreCalled = false;
    const result = await runWithPreservedWindowsTimestamps({
        playlistIndex: 0,
        itemIndex: 1,
        readTimestamps: async () => timestamps,
        operation: async () => ({
            success: true,
            results: {
                embedded: { success: false, code: 'NOT_SUPPORTED' },
                file: { success: true, savedTo: 'E:\\\\Music\\\\cover.jpg' }
            }
        }),
        shouldRestore: (value) => value.results.embedded.success === true,
        restoreTimestamps: async () => { restoreCalled = true; }
    });
    assert.equal(result.timestampsUnchanged, true);
    assert.equal(restoreCalled, false);
});

test('marks an applied operation when timestamp restoration fails', async () => {
    await assert.rejects(
        runWithPreservedWindowsTimestamps({
            playlistIndex: 0,
            itemIndex: 0,
            readTimestamps: async () => timestamps,
            operation: async () => ({ success: true, removedTypes: ['front'] }),
            restoreTimestamps: async () => {
                const error = new Error('Bridge offline');
                error.code = 'LOCAL_HTTP_FETCH_FAILED';
                throw error;
            }
        }),
        (error) => error.operationApplied === true
            && error.code === 'LOCAL_HTTP_FETCH_FAILED'
            && /Bridge offline/.test(error.message)
    );
});

test('does not restore dates after a failed artwork operation', async () => {
    let restoreCalled = false;
    await assert.rejects(
        runWithPreservedWindowsTimestamps({
            playlistIndex: 0,
            itemIndex: 0,
            readTimestamps: async () => timestamps,
            operation: async () => ({ success: false, error: 'Unsupported format', code: 'NOT_SUPPORTED' }),
            restoreTimestamps: async () => { restoreCalled = true; }
        }),
        (error) => error.code === 'NOT_SUPPORTED'
    );
    assert.equal(restoreCalled, false);
});
