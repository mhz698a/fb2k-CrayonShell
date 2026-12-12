import test from 'node:test';
import assert from 'node:assert/strict';
import {
    areCueByteArraysEqual,
    saveCueDocumentTransaction
} from './cuePersistence.js';

function createFileApi(initialFiles = {}) {
    const files = new Map(Object.entries(initialFiles).map(([path, bytes]) => [
        path,
        new Uint8Array(bytes)
    ]));
    const writes = [];
    const reads = [];

    return {
        files,
        writes,
        reads,
        api: {
            async exists(path) {
                return { success: true, exists: files.has(path) };
            },
            async readBinary(path) {
                reads.push(path);
                if (!files.has(path)) {
                    const error = new Error('NOT_FOUND: ' + path);
                    error.code = 'NOT_FOUND';
                    throw error;
                }
                return new Uint8Array(files.get(path));
            },
            async writeBinary(path, bytes, options) {
                writes.push({ path, bytes: new Uint8Array(bytes), options });
                if (options?.rejectWrite) {
                    const error = new Error('Write rejected');
                    error.code = 'WRITE_REJECTED';
                    throw error;
                }
                files.set(path, new Uint8Array(bytes));
                return { success: true };
            }
        }
    };
}

const fixedDate = () => new Date('2026-12-11T19:30:00.000Z');

test('saves CUE atomically after verifying the backup and original bytes', async () => {
    const cuePath = 'E:\\Music\\album.cue';
    const original = new Uint8Array([0xef, 0xbb, 0xbf, 0x41, 0x42]);
    const updated = new Uint8Array([0xef, 0xbb, 0xbf, 0x41, 0x43]);
    const file = createFileApi({ [cuePath]: original });

    const result = await saveCueDocumentTransaction({
        sdk: { file: file.api },
        cuePath,
        originalBytes: original,
        updatedBytes: updated,
        now: fixedDate
    });

    assert.equal(result.verified, true);
    assert.equal(result.atomic, true);
    assert.equal(file.files.has(result.backupPath), true);
    assert.equal(
        areCueByteArraysEqual(file.files.get(result.backupPath), original),
        true
    );
    assert.equal(
        areCueByteArraysEqual(file.files.get(cuePath), updated),
        true
    );
    assert.equal(file.writes.length, 2);
    assert.equal(file.writes.every((entry) => entry.options.atomic === true), true);
    assert.equal(file.writes[0].path, result.backupPath);
    assert.equal(file.writes[1].path, cuePath);
});

test('refuses to save when the CUE changed after inspection', async () => {
    const cuePath = 'E:\\Music\\album.cue';
    const original = new Uint8Array([1, 2, 3]);
    const external = new Uint8Array([1, 2, 9]);
    const file = createFileApi({ [cuePath]: external });

    await assert.rejects(
        saveCueDocumentTransaction({
            sdk: { file: file.api },
            cuePath,
            originalBytes: original,
            updatedBytes: new Uint8Array([1, 2, 4]),
            now: fixedDate
        }),
        { code: 'CUE_EXTERNAL_MODIFICATION' }
    );

    assert.equal(file.writes.length, 0);
    assert.equal(file.files.size, 1);
});

test('keeps the verified backup and the original when the atomic write fails', async () => {
    const cuePath = 'E:\\Music\\album.cue';
    const original = new Uint8Array([10, 20, 30]);
    const updated = new Uint8Array([10, 20, 31]);
    const file = createFileApi({ [cuePath]: original });
    const writeBinary = file.api.writeBinary.bind(file.api);
    file.api.writeBinary = async (path, bytes, options) => {
        if (path === cuePath) {
            const error = new Error('Host refused atomic replacement');
            error.code = 'HOST_WRITE_FAILED';
            throw error;
        }
        return writeBinary(path, bytes, options);
    };

    await assert.rejects(
        saveCueDocumentTransaction({
            sdk: { file: file.api },
            cuePath,
            originalBytes: original,
            updatedBytes: updated,
            now: fixedDate
        }),
        (error) => {
            assert.equal(error.code, 'HOST_WRITE_FAILED');
            assert.ok(error.backupPath);
            return true;
        }
    );

    assert.equal(areCueByteArraysEqual(file.files.get(cuePath), original), true);
    const backupPath = file.writes[0].path;
    assert.equal(areCueByteArraysEqual(file.files.get(backupPath), original), true);
});

test('detects a change made while the backup is being prepared', async () => {
    const cuePath = 'E:\\Music\\album.cue';
    const original = new Uint8Array([1, 1, 1]);
    const external = new Uint8Array([2, 2, 2]);
    const updated = new Uint8Array([3, 3, 3]);
    const file = createFileApi({ [cuePath]: original });
    const readBinary = file.api.readBinary.bind(file.api);
    let targetReads = 0;
    file.api.readBinary = async (path) => {
        if (path === cuePath) {
            targetReads += 1;
            if (targetReads === 2) file.files.set(cuePath, external);
        }
        return readBinary(path);
    };

    await assert.rejects(
        saveCueDocumentTransaction({
            sdk: { file: file.api },
            cuePath,
            originalBytes: original,
            updatedBytes: updated,
            now: fixedDate
        }),
        { code: 'CUE_EXTERNAL_MODIFICATION' }
    );

    assert.equal(file.writes.length, 1);
    assert.equal(areCueByteArraysEqual(file.files.get(cuePath), external), true);
});

test('does not treat identical proposed bytes as a save operation', async () => {
    const cuePath = 'E:\\Music\\album.cue';
    const original = new Uint8Array([7, 8, 9]);
    const file = createFileApi({ [cuePath]: original });

    await assert.rejects(
        saveCueDocumentTransaction({
            sdk: { file: file.api },
            cuePath,
            originalBytes: original,
            updatedBytes: original,
            now: fixedDate
        }),
        { code: 'CUE_NO_CHANGES' }
    );
    assert.equal(file.writes.length, 0);
});

test('requires recovery when the atomic write leaves an unexpected third state', async () => {
    const cuePath = 'E:\\Music\\album.cue';
    const original = new Uint8Array([1, 2, 3]);
    const updated = new Uint8Array([1, 2, 4]);
    const unexpected = new Uint8Array([9, 9, 9]);
    const file = createFileApi({ [cuePath]: original });
    const writeBinary = file.api.writeBinary.bind(file.api);
    file.api.writeBinary = async (path, bytes, options) => {
        if (path === cuePath) {
            file.files.set(path, new Uint8Array(unexpected));
            return { success: true, bytesWritten: unexpected.byteLength };
        }
        return writeBinary(path, bytes, options);
    };

    await assert.rejects(
        saveCueDocumentTransaction({
            sdk: { file: file.api },
            cuePath,
            originalBytes: original,
            updatedBytes: updated,
            now: fixedDate
        }),
        (error) => {
            assert.equal(error.code, 'CUE_RECOVERY_REQUIRED');
            assert.ok(error.backupPath);
            return true;
        }
    );

    assert.equal(areCueByteArraysEqual(file.files.get(cuePath), unexpected), true);
    const backupPath = file.writes[0].path;
    assert.equal(areCueByteArraysEqual(file.files.get(backupPath), original), true);
});
