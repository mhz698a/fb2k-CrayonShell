import test from 'node:test';
import assert from 'node:assert/strict';
import {
    executeBulkCutPasteTransaction,
    listBulkCutPasteRecoveryTransactions,
    markBulkCutPasteTransactionCompleted,
    recoverBulkCutPasteTransaction
} from './bulkCutPasteTransaction.js';

function key(path) {
    return String(path).replace(/\//g, '\\').toLowerCase();
}

function createSdk({ files = {}, failMoveCall = -1, failRollbackMove = false, createDestinationBeforeRename = null } = {}) {
    const entries = new Map(Object.entries(files).map(([path, value]) => [key(path), { ...value }]));
    const manifests = new Map();
    const actions = [];
    let moveCount = 0;
    const sdk = {
        misc: { getProfilePath: async () => ({ success: true, path: 'C:\\Profile' }) },
        file: {
            mkdir: async path => {
                entries.set(key(path), { isDirectory: true });
                actions.push(['mkdir', path]);
                return { success: true };
            },
            getInfo: async path => {
                const entry = entries.get(key(path));
                return entry
                    ? { success: true, exists: true, ...entry }
                    : { success: true, exists: false, isFile: false, isDirectory: false };
            },
            write: async (path, text) => {
                manifests.set(key(path), text);
                entries.set(key(path), { isFile: true, size: text.length, modified: Date.now() });
                actions.push(['write', path]);
                return { success: true };
            },
            read: async path => ({ success: true, content: manifests.get(key(path)) || '' }),
            move: async (source, destination) => {
                moveCount += 1;
                actions.push(['move', source, destination]);
                if (moveCount === failMoveCall || (failRollbackMove && source.includes('.~csbulk-'))) {
                    return { success: false, error: 'simulated move failure' };
                }
                const sourceKey = key(source), destinationKey = key(destination);
                if (!entries.has(sourceKey) || entries.has(destinationKey)) {
                    return { success: false, error: 'missing source or existing destination' };
                }
                entries.set(destinationKey, entries.get(sourceKey));
                entries.delete(sourceKey);
                return { success: true };
            },
            rename: async (path, newName) => {
                const normalized = String(path).replace(/[\\/]+$/, '');
                const parent = normalized.slice(0, Math.max(normalized.lastIndexOf('\\'), normalized.lastIndexOf('/')) + 1);
                const destination = parent + newName;
                actions.push(['rename', path, destination]);
                if (createDestinationBeforeRename === destination && !entries.has(key(destination))) {
                    entries.set(key(destination), { isFile: true, size: 999, modified: 999 });
                }
                const sourceKey = key(path), destinationKey = key(destination);
                if (!entries.has(sourceKey) || entries.has(destinationKey)) {
                    return { success: false, error: 'destination exists' };
                }
                entries.set(destinationKey, entries.get(sourceKey));
                entries.delete(sourceKey);
                return { success: true };
            },
            list: async () => ({
                success: true,
                files: Array.from(manifests.keys()).map(path => path.split('\\').pop())
            })
        }
    };
    return { sdk, entries, manifests, actions };
}

function buildPreview({ count = 2, withBlocked = false } = {}) {
    const files = [];
    const sourceStates = {};
    const readyRows = [];
    const blockedRows = [];
    for (let index = 0; index < count; index += 1) {
        const sourcePath = 'C:\\Music\\' + String.fromCharCode(65 + index) + '.flac';
        const normalizedPath = key(sourcePath);
        const file = {
            path: sourcePath,
            normalizedPath,
            volumeIdentity: 'volume-a',
            sourceFingerprint: { size: 100 + index, modified: 200 + index },
            playlistRows: [{ index, path: sourcePath, absolutePath: sourcePath, subsong: 0 }],
            selectedRows: [{ index, path: sourcePath, absolutePath: sourcePath, subsong: 0 }]
        };
        files.push(file);
        sourceStates[normalizedPath] = { exists: true, isFile: true, volumeIdentity: 'volume-a' };
        readyRows.push({
            key: normalizedPath,
            sourcePath,
            destinationPath: 'C:\\Archive\\' + sourcePath.split('\\').pop(),
            status: 'ready'
        });
    }
    if (withBlocked) blockedRows.push({ key: 'blocked', status: 'blocked' });
    return {
        preview: {
            files, sourceStates, targetDirectory: 'C:\\Archive\\', targetPath: 'C:\\Archive\\folder.flac',
            targetPlaylistGuid: 'target-guid', targetVolumeIdentity: 'volume-a'
        },
        result: { readyRows, blockedRows, canProceed: readyRows.length > 0, numberingDecision: 'keep' }
    };
}

function seedFiles(count = 2) {
    const files = { 'C:\\Archive\\': { isDirectory: true } };
    for (let index = 0; index < count; index += 1) {
        files['C:\\Music\\' + String.fromCharCode(65 + index) + '.flac'] = {
            isFile: true, size: 100 + index, modified: 200 + index
        };
    }
    return files;
}

const sameVolume = {
    readSourceVolumeIdentity: async item => item.volumeIdentity,
    readTargetVolumeIdentity: async preview => preview.targetVolumeIdentity
};

test('persists the manifest before moving and stages/finalizes without overwriting', async () => {
    const { preview, result } = buildPreview();
    const { sdk, entries, actions } = createSdk({ files: seedFiles() });
    const executed = await executeBulkCutPasteTransaction(sdk, preview, result, sameVolume);

    assert.equal(executed.state, 'files-moved');
    assert.equal(executed.movedFiles, 2);
    assert.equal(entries.has(key('C:\\Music\\A.flac')), false);
    assert.equal(entries.has(key('C:\\Archive\\A.flac')), true);
    const firstMove = actions.findIndex(action => action[0] === 'move');
    const firstWrite = actions.findIndex(action => action[0] === 'write');
    assert.ok(firstWrite >= 0 && firstWrite < firstMove);
    assert.ok(actions.some(action => action[0] === 'rename' && action[2] === 'C:\\Archive\\A.flac'));

    const completed = await markBulkCutPasteTransactionCompleted(sdk, executed.manifestPath);
    assert.equal(completed.state, 'completed');
});

test('moves only ready rows and records blocked rows for the follow-up', async () => {
    const { preview, result } = buildPreview({ count: 1, withBlocked: true });
    const { sdk, entries } = createSdk({ files: seedFiles(1) });
    const executed = await executeBulkCutPasteTransaction(sdk, preview, result, sameVolume);
    assert.equal(executed.movedFiles, 1);
    assert.equal(executed.blockedFiles, 1);
    assert.equal(entries.has(key('C:\\Archive\\A.flac')), true);
});

test('rolls back earlier files when a later staging move fails', async () => {
    const { preview, result } = buildPreview();
    const { sdk, entries } = createSdk({ files: seedFiles(), failMoveCall: 2 });
    await assert.rejects(
        executeBulkCutPasteTransaction(sdk, preview, result, sameVolume),
        error => error.code === 'BULK_CUT_PASTE_ROLLED_BACK'
    );
    assert.equal(entries.has(key('C:\\Music\\A.flac')), true);
    assert.equal(entries.has(key('C:\\Music\\B.flac')), true);
    assert.equal(entries.has(key('C:\\Archive\\A.flac')), false);
});

test('does not overwrite a destination that appears before final rename', async () => {
    const { preview, result } = buildPreview({ count: 1 });
    const destinationPath = 'C:\\Archive\\A.flac';
    const { sdk, entries } = createSdk({ files: seedFiles(1), createDestinationBeforeRename: destinationPath });
    await assert.rejects(
        executeBulkCutPasteTransaction(sdk, preview, result, sameVolume),
        error => error.code === 'BULK_CUT_PASTE_ROLLED_BACK'
    );
    assert.deepEqual(entries.get(key(destinationPath)), { isFile: true, size: 999, modified: 999 });
    assert.equal(entries.has(key('C:\\Music\\A.flac')), true);
});

test('revalidates source fingerprint and volume before any physical move', async () => {
    const { preview, result } = buildPreview({ count: 1 });
    const files = seedFiles(1);
    files['C:\\Music\\A.flac'].size = 101;
    const { sdk, actions } = createSdk({ files });
    await assert.rejects(
        executeBulkCutPasteTransaction(sdk, preview, result, sameVolume),
        /cambió desde la prevalidación/
    );
    assert.equal(actions.some(action => action[0] === 'move'), false);
});

test('rejects cross-volume files before writing a transaction manifest', async () => {
    const { preview, result } = buildPreview({ count: 1 });
    const { sdk, actions } = createSdk({ files: seedFiles(1) });
    await assert.rejects(
        executeBulkCutPasteTransaction(sdk, preview, result, {
            readSourceVolumeIdentity: async () => 'volume-b',
            readTargetVolumeIdentity: async () => 'volume-a'
        }),
        /identidad de volumen cambió/
    );
    assert.equal(actions.some(action => action[0] === 'move'), false);
});

test('recovery discovers and rolls back a transaction interrupted after staging', async () => {
    const { preview, result } = buildPreview({ count: 1 });
    const { sdk, entries, manifests } = createSdk({ files: seedFiles(1), failMoveCall: 2 });
    await assert.rejects(executeBulkCutPasteTransaction(sdk, preview, result, sameVolume));
    const manifestEntry = Array.from(manifests.entries())[0];
    const manifest = JSON.parse(manifestEntry[1]);
    const item = manifest.items[0];
    entries.delete(key(item.sourcePath));
    entries.set(key(item.stagingPath), { isFile: true, size: item.sourceFingerprint.size, modified: item.sourceFingerprint.modified });
    item.currentLocation = 'staging';
    manifest.state = 'running';
    manifests.set(manifestEntry[0], JSON.stringify(manifest));

    const pending = await listBulkCutPasteRecoveryTransactions(sdk);
    assert.equal(pending.length, 1);
    const recovered = await recoverBulkCutPasteTransaction(sdk, pending[0].manifestPath);
    assert.equal(recovered.state, 'rolled-back');
    assert.equal(entries.has(key(item.sourcePath)), true);
    assert.equal(entries.has(key(item.stagingPath)), false);
});
