import test from 'node:test';
import assert from 'node:assert/strict';
import {
    createFolderRenameRecoveryService,
    FOLDER_RENAME_RECOVERY_DIRECTORY,
    FOLDER_RENAME_RECOVERY_FORMAT,
    FOLDER_RENAME_RECOVERY_VERSION
} from './folderRenameRecovery.js';

function createSdk() {
    const calls = { mkdir: [], write: [], profile: 0 };
    return {
        calls,
        misc: {
            async getProfilePath() {
                calls.profile += 1;
                return { success: true, path: 'C:\\Users\\Test\\AppData\\Roaming\\foobar2000-v2\\profile' };
            }
        },
        file: {
            async mkdir(path) {
                calls.mkdir.push(path);
                return { success: true, created: true };
            },
            async getInfo() {
                return { success: true, exists: false };
            },
            async write(path, content, options) {
                calls.write.push({ path, manifest: JSON.parse(content), options });
                return { success: true, bytesWritten: content.length };
            }
        }
    };
}

test('creates an atomic recovery manifest inside the foobar2000 profile', async () => {
    const sdk = createSdk();
    const service = createFolderRenameRecoveryService({
        getSdk: () => sdk,
        now: () => 123456,
        random: () => 0.123456789
    });
    const result = await service.create({
        sourceDirectory: 'E:\\Music\\23. source',
        targetDirectory: 'E:\\Music\\23. target',
        playlistGuid: '{GUID}'
    });

    assert.equal(sdk.calls.profile, 1);
    assert.equal(sdk.calls.mkdir[0], 'C:\\Users\\Test\\AppData\\Roaming\\foobar2000-v2\\profile\\' + FOLDER_RENAME_RECOVERY_DIRECTORY);
    assert.equal(result.manifest.format, FOLDER_RENAME_RECOVERY_FORMAT);
    assert.equal(result.manifest.version, FOLDER_RENAME_RECOVERY_VERSION);
    assert.equal(result.manifest.state, 'prepared');
    assert.equal(result.manifest.sourceDirectory, 'E:\\Music\\23. source');
    assert.equal(sdk.calls.write.length, 1);
    assert.equal(sdk.calls.write[0].path, result.manifestPath);
    assert.deepEqual(sdk.calls.write[0].options, { atomic: true });
});

test('updates the same manifest with a durable recovery-required state', async () => {
    const sdk = createSdk();
    const service = createFolderRenameRecoveryService({
        getSdk: () => sdk,
        now: () => 200,
        random: () => 0.5
    });
    const created = await service.create({ sourceDirectory: 'E:\\Music\\old' });
    const updated = await service.update(created.manifestPath, created.manifest, {
        state: 'recovery-required',
        phase: 'rollback-failed',
        rollbackError: 'Destination still exists'
    });

    assert.equal(updated.state, 'recovery-required');
    assert.equal(updated.phase, 'rollback-failed');
    assert.equal(updated.rollbackError, 'Destination still exists');
    assert.equal(updated.updatedAt, 200);
    assert.equal(sdk.calls.write.length, 2);
    assert.equal(sdk.calls.write[1].path, created.manifestPath);
    assert.equal(sdk.calls.write[1].manifest.state, 'recovery-required');
});

test('fails before a filesystem transaction when profile storage is unavailable', async () => {
    const sdk = {
        misc: { async getProfilePath() { return { success: false, error: 'profile unavailable' }; } },
        file: {
            async mkdir() { throw new Error('must not run'); },
            async getInfo() { throw new Error('must not run'); },
            async write() {}
        }
    };
    const service = createFolderRenameRecoveryService({ getSdk: () => sdk });
    await assert.rejects(service.create({}), /profile unavailable/);
});

test('does not overwrite a pre-existing manifest when the transaction id collides', async () => {
    const sdk = createSdk();
    let checks = 0;
    sdk.file.getInfo = async (path) => {
        checks += 1;
        return { success: true, exists: checks === 1 };
    };
    const randomValues = [0.12345678, 0.87654321];
    const service = createFolderRenameRecoveryService({
        getSdk: () => sdk,
        now: () => 300,
        random: () => randomValues.shift() ?? 0.33333333
    });
    const result = await service.create({ state: 'completed', format: 'caller-value' });

    assert.equal(checks, 2);
    assert.equal(sdk.calls.write.length, 1);
    assert.equal(result.manifest.state, 'prepared');
    assert.equal(result.manifest.format, FOLDER_RENAME_RECOVERY_FORMAT);
    assert.equal(result.manifest.version, FOLDER_RENAME_RECOVERY_VERSION);
});
