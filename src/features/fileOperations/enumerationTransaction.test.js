import test from 'node:test';
import assert from 'node:assert/strict';
import { executeEnumerationTransaction } from './enumerationTransaction.js';

const PROFILE_PATH = 'C:\\Users\\Test\\foobar2000-v2';
const ORIGINAL_ONE = 'C:\\Music\\001. Album.mp3';
const ORIGINAL_TWO = 'C:\\Music\\002. Album.mp3';

function makeMemorySdk(initialFiles = {}, options = {}) {
    const files = new Map(Object.entries(initialFiles));
    const directories = new Set();
    const events = [];
    let renameCount = 0;
    const sdk = {
        misc: {
            async getProfilePath() {
                return { success: true, path: PROFILE_PATH };
            }
        },
        file: {
            async mkdir(path) {
                events.push({ type: 'mkdir', path });
                directories.add(path);
                return { success: true, created: true };
            },
            async list(path, listOptions = {}) {
                const prefix = String(path).replace(/[\\/]+$/, '') + '\\';
                const extension = String(listOptions.pattern || '*').startsWith('*.')
                    ? String(listOptions.pattern).slice(1).toLowerCase()
                    : '';
                const names = Array.from(files.keys())
                    .filter((filePath) => filePath.toLowerCase().startsWith(prefix.toLowerCase()))
                    .map((filePath) => filePath.slice(prefix.length))
                    .filter((name) => !name.includes('\\') && (!extension || name.toLowerCase().endsWith(extension)));
                return { success: true, files: names, directories: [] };
            },
            async getInfo(path) {
                const exists = files.has(path) || directories.has(path);
                return { success: true, exists, isFile: files.has(path) };
            },
            async write(path, value, writeOptions) {
                assert.equal(writeOptions?.atomic, true);
                events.push({ type: 'write', path });
                files.set(path, String(value));
                return { success: true };
            },
            async read(path) {
                if (!files.has(path)) return { success: false, error: 'NOT_FOUND' };
                return { success: true, content: String(files.get(path)) };
            },
            async delete(path, deleteOptions = {}) {
                events.push({ type: 'delete', path, moveToTrash: deleteOptions.moveToTrash === true });
                if (!files.has(path)) return { success: false, error: 'NOT_FOUND' };
                if (deleteOptions.moveToTrash !== true) return { success: false, error: 'TRASH_REQUIRED' };
                files.delete(path);
                return { success: true, movedToTrash: true };
            },
            async rename(sourcePath, newName) {
                renameCount += 1;
                const separator = Math.max(sourcePath.lastIndexOf('\\'), sourcePath.lastIndexOf('/'));
                const targetPath = sourcePath.slice(0, separator + 1) + newName;
                events.push({ type: 'rename', sourcePath, targetPath, renameCount });
                if (typeof options.failRename === 'function'
                    && options.failRename({ sourcePath, targetPath, newName, renameCount })) {
                    return { success: false, error: 'SIMULATED_RENAME_FAILURE' };
                }
                if (!files.has(sourcePath)) return { success: false, error: 'SOURCE_NOT_FOUND' };
                if (files.has(targetPath)) return { success: false, error: 'DESTINATION_EXISTS' };
                files.set(targetPath, files.get(sourcePath));
                files.delete(sourcePath);
                return { success: true, path: targetPath };
            }
        }
    };
    return { sdk, files, events };
}

function makePreview() {
    return {
        action: 'apply',
        actionLabel: 'Aplicar enumeración',
        folderPath: 'C:\\Music',
        errors: [],
        changes: [
            {
                path: ORIGINAL_TWO,
                oldName: '002. Album.mp3',
                newName: '001. Album.mp3',
                targetPath: ORIGINAL_ONE,
                changed: true,
                rows: [{ index: 4, subsong: 0, handle: 'handle-b' }]
            },
            {
                path: ORIGINAL_ONE,
                oldName: '001. Album.mp3',
                newName: '002. Album.mp3',
                targetPath: ORIGINAL_TWO,
                changed: true,
                rows: [{ index: 2, subsong: 0, handle: 'handle-a' }]
            }
        ]
    };
}

test('transaction writes its manifest before a two-phase rename and supports name cycles', async () => {
    const memory = makeMemorySdk({
        [ORIGINAL_ONE]: 'content-one',
        [ORIGINAL_TWO]: 'content-two'
    });
    const progress = [];
    const result = await executeEnumerationTransaction(memory.sdk, makePreview(), {
        transactionId: 'swap-test',
        onProgress: (value) => progress.push(value)
    });

    assert.equal(result.state, 'files-renamed');
    assert.equal(result.changedFiles, 2);
    assert.equal(memory.files.get(ORIGINAL_ONE), 'content-two');
    assert.equal(memory.files.get(ORIGINAL_TWO), 'content-one');
    assert.equal(memory.events[0].type, 'mkdir');
    assert.equal(memory.events[1].type, 'write');
    const renames = memory.events.filter((event) => event.type === 'rename');
    assert.equal(renames.length, 4);
    assert.ok(renames[0].targetPath.includes('_csswap-t0.mp3'));
    assert.ok(renames[1].targetPath.includes('_csswap-t1.mp3'));
    assert.equal(renames[2].targetPath, ORIGINAL_ONE);
    assert.equal(renames[3].targetPath, ORIGINAL_TWO);
    const manifestResponse = await memory.sdk.file.read(result.manifestPath);
    const manifest = JSON.parse(manifestResponse.content);
    assert.equal(manifest.state, 'files-renamed');
    assert.equal(manifest.items[0].originalName, '002. Album.mp3');
    assert.equal(manifest.items[0].rows[0].index, 4);
    assert.ok(progress.some((entry) => entry.phase === 'staging'));
    assert.ok(progress.some((entry) => entry.phase === 'finalizing'));
    assert.ok(progress.some((entry) => entry.phase === 'files-renamed'));
});


test('marks a file transaction completed only after the playlist sync has committed', async () => {
    const { markEnumerationTransactionCommitted } = await import('./enumerationTransaction.js');
    const memory = makeMemorySdk({
        [ORIGINAL_ONE]: 'content-one',
        [ORIGINAL_TWO]: 'content-two'
    });
    const result = await executeEnumerationTransaction(memory.sdk, makePreview(), {
        transactionId: 'commit-after-sync'
    });
    assert.equal(result.state, 'files-renamed');

    const committed = await markEnumerationTransactionCommitted(memory.sdk, result.manifestPath);
    assert.equal(committed.state, 'completed');
    const response = await memory.sdk.file.read(result.manifestPath);
    assert.equal(JSON.parse(response.content).state, 'completed');
});

test('transaction rejects a destination occupied by a file outside the rename set', async () => {
    const source = 'C:\\Music\\Alpha.mp3';
    const destination = 'C:\\Music\\1. Alpha.mp3';
    const memory = makeMemorySdk({
        [source]: 'audio',
        [destination]: 'other-file'
    });
    const preview = {
        action: 'create',
        actionLabel: 'Crear enumeración',
        folderPath: 'C:\\Music',
        errors: [],
        changes: [{
            path: source,
            oldName: 'Alpha.mp3',
            newName: '1. Alpha.mp3',
            targetPath: destination,
            changed: true
        }]
    };

    await assert.rejects(
        executeEnumerationTransaction(memory.sdk, preview, { transactionId: 'collision-test' }),
        /El destino ya existe/
    );
    assert.equal(memory.files.get(source), 'audio');
    assert.equal(memory.files.get(destination), 'other-file');
    assert.equal(memory.events.some((event) => event.type === 'rename'), false);
    assert.equal(memory.events.some((event) => event.type === 'write'), false);
});

test('transaction rolls every file back to its original name after a final rename fails', async () => {
    const memory = makeMemorySdk({
        [ORIGINAL_ONE]: 'content-one',
        [ORIGINAL_TWO]: 'content-two'
    }, {
        failRename: ({ targetPath, renameCount }) => renameCount === 4 && targetPath === ORIGINAL_TWO
    });

    await assert.rejects(
        executeEnumerationTransaction(memory.sdk, makePreview(), { transactionId: 'rollback-test' }),
        (error) => error.code === 'ENUMERATION_ROLLED_BACK'
            && /La enumeración fue revertida/.test(error.message)
    );

    assert.equal(memory.files.get(ORIGINAL_ONE), 'content-one');
    assert.equal(memory.files.get(ORIGINAL_TWO), 'content-two');
    const manifests = Array.from(memory.files.entries())
        .filter(([path]) => path.endsWith('.json'));
    assert.equal(manifests.length, 1);
    const manifest = JSON.parse(manifests[0][1]);
    assert.equal(manifest.state, 'rolled-back');
    assert.ok(memory.events.filter((event) => event.type === 'rename').length >= 7);
});

test('transaction blocks preview entries with validation errors before creating a manifest', async () => {
    const memory = makeMemorySdk({ [ORIGINAL_ONE]: 'content' });
    const preview = makePreview();
    preview.errors = [{ path: ORIGINAL_ONE, reason: 'invalid' }];

    await assert.rejects(
        executeEnumerationTransaction(memory.sdk, preview, { transactionId: 'invalid-preview' }),
        /contiene nombres inválidos/
    );
    assert.equal(memory.events.some((event) => event.type === 'write'), false);
    assert.equal(memory.events.some((event) => event.type === 'rename'), false);
});

test('recovery listing separates physical recovery, silent playlist reconciliation, and ignored manifests', async () => {
    const { listEnumerationRecoveryTransactions } = await import('./enumerationTransaction.js');
    const runningTemporary = 'C:\\Music\\_csrunning-partial0.mp3';
    const rollbackTemporary = 'C:\\Music\\_csrollback-partial0.mp3';
    const memory = makeMemorySdk({ [ORIGINAL_ONE]: 'audio', [runningTemporary]: 'running temp', [rollbackTemporary]: 'rollback temp' });
    const root = PROFILE_PATH + '\\CrayonShell\\EnumerationTransactions';
    await memory.sdk.file.mkdir(root);

    const pendingPath = root + '\\pending.json';
    const completedPath = root + '\\completed.json';
    const invalidPath = root + '\\invalid.json';
    const preparedPath = root + '\\prepared.json';
    const runningPath = root + '\\running-untouched.json';
    const runningPartialPath = root + '\\running-partial.json';
    const rolledBackPath = root + '\\files-rolled-back.json';
    const rollingBackPath = root + '\\rolling-back-complete.json';
    const rollbackPartialPath = root + '\\rolling-back-partial.json';
    await memory.sdk.file.write(pendingPath, JSON.stringify({
        format: 'CrayonShellEnumerationTransaction',
        version: 1,
        transactionId: 'pending',
        state: 'recovery-required',
        phase: 'finalizing',
        action: 'apply',
        items: [{ originalName: 'Alpha.mp3' }]
    }), { atomic: true });
    await memory.sdk.file.write(completedPath, JSON.stringify({
        format: 'CrayonShellEnumerationTransaction',
        version: 1,
        transactionId: 'completed',
        state: 'completed',
        action: 'create',
        items: []
    }), { atomic: true });
    await memory.sdk.file.write(invalidPath, '{invalid json', { atomic: true });
    await memory.sdk.file.write(preparedPath, JSON.stringify({
        format: 'CrayonShellEnumerationTransaction',
        version: 1,
        transactionId: 'prepared',
        state: 'prepared',
        action: 'create',
        items: [{ originalName: 'Alpha.mp3', status: 'pending', currentLocation: 'source' }]
    }), { atomic: true });
    await memory.sdk.file.write(runningPath, JSON.stringify({
        format: 'CrayonShellEnumerationTransaction',
        version: 1,
        transactionId: 'running-untouched',
        state: 'running',
        phase: 'staging',
        action: 'apply',
        items: [{
            sourcePath: ORIGINAL_ONE,
            originalName: '001. Album.mp3',
            targetPath: 'C:\\Music\\1. Album.mp3',
            temporaryPath: 'C:\\Music\\_csrunning0.mp3',
            status: 'staging',
            currentLocation: 'source'
        }]
    }), { atomic: true });
    await memory.sdk.file.write(runningPartialPath, JSON.stringify({
        format: 'CrayonShellEnumerationTransaction',
        version: 1,
        transactionId: 'running-partial',
        state: 'running',
        phase: 'staging',
        action: 'apply',
        items: [{
            sourcePath: ORIGINAL_ONE,
            originalName: '001. Album.mp3',
            targetPath: 'C:\\Music\\1. Album.mp3',
            temporaryPath: runningTemporary,
            status: 'staging',
            currentLocation: 'source'
        }]
    }), { atomic: true });
    await memory.sdk.file.write(rolledBackPath, JSON.stringify({
        format: 'CrayonShellEnumerationTransaction',
        version: 1,
        transactionId: 'files-rolled-back',
        state: 'files-rolled-back',
        action: 'apply',
        items: [{
            sourcePath: ORIGINAL_ONE,
            originalName: '001. Album.mp3',
            targetPath: 'C:\\Music\\1. Album.mp3',
            temporaryPath: 'C:\\Music\\_csrolledback0.mp3',
            status: 'rolled-back',
            currentLocation: 'source',
            rows: [{ index: 0, subsong: 0, handle: 'track-a' }]
        }]
    }), { atomic: true });
    await memory.sdk.file.write(rollingBackPath, JSON.stringify({
        format: 'CrayonShellEnumerationTransaction',
        version: 1,
        transactionId: 'rolling-back-complete',
        state: 'rolling-back',
        phase: 'rollback',
        action: 'apply',
        items: [{
            sourcePath: ORIGINAL_ONE,
            originalName: '001. Album.mp3',
            targetPath: 'C:\\Music\\1. Album.mp3',
            temporaryPath: 'C:\\Music\\_csrollingback0.mp3',
            status: 'rollback-finalizing',
            currentLocation: 'temporary',
            rows: [{ index: 0, subsong: 0, handle: 'track-a' }]
        }]
    }), { atomic: true });
    await memory.sdk.file.write(rollbackPartialPath, JSON.stringify({
        format: 'CrayonShellEnumerationTransaction',
        version: 1,
        transactionId: 'rolling-back-partial',
        state: 'rolling-back',
        phase: 'rollback',
        action: 'apply',
        items: [{
            sourcePath: ORIGINAL_TWO,
            originalName: '002. Album.mp3',
            targetPath: ORIGINAL_ONE,
            temporaryPath: rollbackTemporary,
            status: 'rollback-finalizing',
            currentLocation: 'source',
            rows: [{ index: 1, subsong: 0, handle: 'track-b' }]
        }]
    }), { atomic: true });

    const found = await listEnumerationRecoveryTransactions(memory.sdk);
    assert.equal(found.length, 6);
    assert.ok(found.some((entry) => entry.transactionId === 'pending'
        && entry.state === 'recovery-required'
        && entry.requiresPhysicalRecovery === true));
    assert.ok(found.some((entry) => entry.transactionId === 'invalid' && entry.state === 'invalid-manifest'));
    assert.ok(found.some((entry) => entry.transactionId === 'files-rolled-back'
        && entry.requiresPlaylistReconciliation === true
        && entry.requiresPhysicalRecovery === false));
    assert.ok(found.some((entry) => entry.transactionId === 'rolling-back-complete'
        && entry.requiresPlaylistReconciliation === true
        && entry.requiresPhysicalRecovery === false));
    assert.ok(found.some((entry) => entry.transactionId === 'running-partial'
        && entry.requiresPhysicalRecovery === true));
    assert.ok(found.some((entry) => entry.transactionId === 'rolling-back-partial'
        && entry.requiresPhysicalRecovery === true));
    assert.equal(found.some((entry) => entry.transactionId === 'prepared'), false);
    assert.equal(found.some((entry) => entry.transactionId === 'running-untouched'), false);
});

test('manifest deletion validates its location and always uses the Recycle Bin', async () => {
    const { deleteEnumerationRecoveryManifest } = await import('./enumerationTransaction.js');
    const memory = makeMemorySdk();
    const root = PROFILE_PATH + '\\CrayonShell\\EnumerationTransactions';
    const manifestPath = root + '\\invalid.json';
    const validPath = root + '\\valid-pending.json';
    const outsidePath = PROFILE_PATH + '\\outside.json';
    await memory.sdk.file.mkdir(root);
    await memory.sdk.file.write(manifestPath, '{invalid json', { atomic: true });
    await memory.sdk.file.write(validPath, JSON.stringify({
        format: 'CrayonShellEnumerationTransaction',
        version: 1,
        transactionId: 'valid-pending',
        state: 'files-renamed',
        action: 'apply',
        items: [{ originalName: 'Alpha.mp3' }]
    }), { atomic: true });
    await memory.sdk.file.write(outsidePath, 'keep me', { atomic: true });

    const result = await deleteEnumerationRecoveryManifest(memory.sdk, manifestPath);
    assert.equal(result.movedToTrash, true);
    assert.equal(memory.files.has(manifestPath), false);
    assert.ok(memory.events.some((event) =>
        event.type === 'delete' && event.path === manifestPath && event.moveToTrash === true
    ));

    // A readable, pending manifest can be removed without running its recovery.
    await deleteEnumerationRecoveryManifest(memory.sdk, validPath);
    assert.equal(memory.files.has(validPath), false);
    assert.ok(memory.events.some((event) =>
        event.type === 'delete' && event.path === validPath && event.moveToTrash === true
    ));

    await assert.rejects(
        deleteEnumerationRecoveryManifest(memory.sdk, outsidePath),
        /Solo se pueden eliminar manifiestos/
    );
    assert.equal(memory.files.has(outsidePath), true);
});

test('recovery restores a file left in a temporary name after a process interruption', async () => {
    const { recoverEnumerationTransaction } = await import('./enumerationTransaction.js');
    const source = 'C:\\Music\\Alpha.mp3';
    const temporary = 'C:\\Music\\_csrecover0.mp3';
    const manifestPath = PROFILE_PATH + '\\CrayonShell\\EnumerationTransactions\\recover-temp.json';
    const memory = makeMemorySdk({ [temporary]: 'audio' });
    await memory.sdk.file.mkdir(PROFILE_PATH + '\\CrayonShell\\EnumerationTransactions');
    const manifest = {
        format: 'CrayonShellEnumerationTransaction',
        version: 1,
        transactionId: 'recover-temp',
        action: 'create',
        state: 'running',
        phase: 'staging',
        manifestPath,
        items: [{
            sourcePath: source,
            originalName: 'Alpha.mp3',
            targetPath: 'C:\\Music\\1. Alpha.mp3',
            targetName: '1. Alpha.mp3',
            temporaryPath: temporary,
            temporaryName: '_csrecover0.mp3',
            status: 'temporary',
            currentLocation: 'temporary',
            rows: []
        }]
    };
    await memory.sdk.file.write(manifestPath, JSON.stringify(manifest), { atomic: true });

    const result = await recoverEnumerationTransaction(memory.sdk, manifestPath);
    assert.equal(result.state, 'files-rolled-back');
    assert.equal(memory.files.get(source), 'audio');
    assert.equal(memory.files.has(temporary), false);
    const { markEnumerationRecoveryCommitted } = await import('./enumerationTransaction.js');
    const committed = await markEnumerationRecoveryCommitted(memory.sdk, manifestPath);
    assert.equal(committed.state, 'rolled-back');
});

test('recovery detects a final rename completed before its manifest update', async () => {
    const { recoverEnumerationTransaction } = await import('./enumerationTransaction.js');
    const source = 'C:\\Music\\Alpha.mp3';
    const target = 'C:\\Music\\1. Alpha.mp3';
    const temporary = 'C:\\Music\\_csrecover0.mp3';
    const manifestPath = PROFILE_PATH + '\\CrayonShell\\EnumerationTransactions\\recover-final.json';
    const memory = makeMemorySdk({ [target]: 'audio' });
    await memory.sdk.file.mkdir(PROFILE_PATH + '\\CrayonShell\\EnumerationTransactions');
    const manifest = {
        format: 'CrayonShellEnumerationTransaction',
        version: 1,
        transactionId: 'recover-final',
        action: 'create',
        state: 'running',
        phase: 'finalizing',
        manifestPath,
        items: [{
            sourcePath: source,
            originalName: 'Alpha.mp3',
            targetPath: target,
            targetName: '1. Alpha.mp3',
            temporaryPath: temporary,
            temporaryName: '_csrecover0.mp3',
            status: 'finalizing',
            currentLocation: 'temporary',
            rows: []
        }]
    };
    await memory.sdk.file.write(manifestPath, JSON.stringify(manifest), { atomic: true });

    const result = await recoverEnumerationTransaction(memory.sdk, manifestPath);
    assert.equal(result.state, 'files-rolled-back');
    assert.equal(memory.files.get(source), 'audio');
    assert.equal(memory.files.has(target), false);
    assert.equal(memory.files.has(temporary), false);
    const { markEnumerationRecoveryCommitted } = await import('./enumerationTransaction.js');
    const committed = await markEnumerationRecoveryCommitted(memory.sdk, manifestPath);
    assert.equal(committed.state, 'rolled-back');
});


test('recovers an interruption after rollback target-to-temporary rename', async () => {
    const { recoverEnumerationTransaction, markEnumerationRecoveryCommitted } = await import('./enumerationTransaction.js');
    const source = 'C:\\Music\\Alpha.mp3';
    const target = 'C:\\Music\\1. Alpha.mp3';
    const temporary = 'C:\\Music\\_csrollback0.mp3';
    const manifestPath = PROFILE_PATH + '\\CrayonShell\\EnumerationTransactions\\rollback-staging.json';
    const memory = makeMemorySdk({ [temporary]: 'audio' });
    await memory.sdk.file.mkdir(PROFILE_PATH + '\\CrayonShell\\EnumerationTransactions');
    const manifest = {
        format: 'CrayonShellEnumerationTransaction',
        version: 1,
        transactionId: 'rollback-staging',
        action: 'create',
        state: 'rolling-back',
        phase: 'rollback',
        manifestPath,
        items: [{
            sourcePath: source,
            originalName: 'Alpha.mp3',
            targetPath: target,
            targetName: '1. Alpha.mp3',
            temporaryPath: temporary,
            temporaryName: '_csrollback0.mp3',
            status: 'rollback-staging',
            currentLocation: 'target',
            rows: []
        }]
    };
    await memory.sdk.file.write(manifestPath, JSON.stringify(manifest), { atomic: true });

    const recovered = await recoverEnumerationTransaction(memory.sdk, manifestPath);
    assert.equal(recovered.state, 'files-rolled-back');
    assert.equal(memory.files.get(source), 'audio');
    assert.equal(memory.files.has(temporary), false);
    const committed = await markEnumerationRecoveryCommitted(memory.sdk, manifestPath);
    assert.equal(committed.state, 'rolled-back');
});

test('recovers an interruption after rollback temporary-to-original rename', async () => {
    const { recoverEnumerationTransaction, markEnumerationRecoveryCommitted } = await import('./enumerationTransaction.js');
    const source = 'C:\\Music\\Alpha.mp3';
    const target = 'C:\\Music\\1. Alpha.mp3';
    const temporary = 'C:\\Music\\_csrollback0.mp3';
    const manifestPath = PROFILE_PATH + '\\CrayonShell\\EnumerationTransactions\\rollback-finalizing.json';
    const memory = makeMemorySdk({ [source]: 'audio' });
    await memory.sdk.file.mkdir(PROFILE_PATH + '\\CrayonShell\\EnumerationTransactions');
    const manifest = {
        format: 'CrayonShellEnumerationTransaction',
        version: 1,
        transactionId: 'rollback-finalizing',
        action: 'create',
        state: 'rolling-back',
        phase: 'rollback',
        manifestPath,
        items: [{
            sourcePath: source,
            originalName: 'Alpha.mp3',
            targetPath: target,
            targetName: '1. Alpha.mp3',
            temporaryPath: temporary,
            temporaryName: '_csrollback0.mp3',
            status: 'rollback-finalizing',
            currentLocation: 'temporary',
            rows: []
        }]
    };
    await memory.sdk.file.write(manifestPath, JSON.stringify(manifest), { atomic: true });

    const recovered = await recoverEnumerationTransaction(memory.sdk, manifestPath);
    assert.equal(recovered.state, 'files-rolled-back');
    assert.equal(memory.files.get(source), 'audio');
    assert.equal(memory.files.has(temporary), false);
    const committed = await markEnumerationRecoveryCommitted(memory.sdk, manifestPath);
    assert.equal(committed.state, 'rolled-back');
});

test('transaction rejects a source outside the selected folder before writing a manifest', async () => {
    const source = 'C:\\Other\\Alpha.mp3';
    const memory = makeMemorySdk({ [source]: 'audio' });
    const preview = {
        action: 'create',
        actionLabel: 'Crear enumeración',
        folderPath: 'C:\\Music',
        errors: [],
        changes: [{
            path: source,
            oldName: 'Alpha.mp3',
            newName: '1. Alpha.mp3',
            targetPath: 'C:\\Other\\1. Alpha.mp3',
            changed: true
        }]
    };
    await assert.rejects(
        executeEnumerationTransaction(memory.sdk, preview, { transactionId: 'wrong-folder' }),
        /fuera de la carpeta seleccionada/
    );
    assert.equal(memory.events.some((event) => event.type === 'rename'), false);
});

test('rolls back an already completed file transaction when playlist synchronization cannot commit', async () => {
    const { rollbackCompletedEnumerationTransaction } = await import('./enumerationTransaction.js');
    const source = 'C:\\Music\\Alpha.mp3';
    const target = 'C:\\Music\\1. Alpha.mp3';
    const temporary = 'C:\\Music\\_csrollback0.mp3';
    const manifestPath = PROFILE_PATH + '\\CrayonShell\\EnumerationTransactions\\completed-rollback.json';
    const memory = makeMemorySdk({ [target]: 'audio' });
    await memory.sdk.file.mkdir(PROFILE_PATH + '\\CrayonShell\\EnumerationTransactions');
    const manifest = {
        format: 'CrayonShellEnumerationTransaction',
        version: 1,
        transactionId: 'completed-rollback',
        action: 'create',
        state: 'completed',
        phase: 'complete',
        manifestPath,
        items: [{
            sourcePath: source,
            originalName: 'Alpha.mp3',
            targetPath: target,
            targetName: '1. Alpha.mp3',
            temporaryPath: temporary,
            temporaryName: '_csrollback0.mp3',
            status: 'renamed',
            currentLocation: 'target',
            rows: [{ index: 0, subsong: 0, handle: 'a' }]
        }]
    };
    await memory.sdk.file.write(manifestPath, JSON.stringify(manifest), { atomic: true });

    const result = await rollbackCompletedEnumerationTransaction(memory.sdk, manifestPath);
    assert.equal(result.state, 'files-rolled-back');
    assert.equal(memory.files.get(source), 'audio');
    assert.equal(memory.files.has(target), false);
});
