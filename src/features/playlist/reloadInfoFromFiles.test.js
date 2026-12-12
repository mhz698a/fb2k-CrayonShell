import test from 'node:test';
import assert from 'node:assert/strict';
import {
    findContextMenuCommandByGuid,
    reloadSelectedFileInfo,
    RELOAD_INFO_FROM_FILES_COMMAND_GUID
} from './reloadInfoFromFiles.js';

const reloadCommand = {
    type: 'command',
    guid: RELOAD_INFO_FROM_FILES_COMMAND_GUID,
    commandId: 73,
    path: 'Tagging/Reload info from files',
    enabled: true
};

test('finds Reload info from files inside the nested Tagging submenu', () => {
    const result = findContextMenuCommandByGuid([
        { type: 'submenu', label: 'Tagging', children: [reloadCommand] }
    ], RELOAD_INFO_FROM_FILES_COMMAND_GUID.toLowerCase());

    assert.equal(result, reloadCommand);
});

test('returns null when the standard command is not in the native menu', () => {
    assert.equal(findContextMenuCommandByGuid([
        { type: 'command', guid: '{00000000-0000-0000-0000-000000000000}' }
    ], RELOAD_INFO_FROM_FILES_COMMAND_GUID), null);
});

test('executes the command using the guarded selection target', async () => {
    const calls = [];
    const sdk = {
        menu: {
            getContextMenu: async (options) => {
                calls.push(['getContextMenu', options]);
                return {
                    success: true,
                    targetKey: 'selection-target-1',
                    items: [{ type: 'submenu', children: [reloadCommand] }]
                };
            },
            runContextCommandById: async (commandId, options) => {
                calls.push(['runContextCommandById', commandId, options]);
                return { success: true, executionConfirmed: true, itemCount: 2 };
            }
        }
    };

    const result = await reloadSelectedFileInfo(sdk);

    assert.equal(result.itemCount, 2);
    assert.deepEqual(calls, [
        ['getContextMenu', { mode: 'selection' }],
        ['runContextCommandById', 73, {
            mode: 'selection',
            expectPath: 'Tagging/Reload info from files',
            expectTarget: 'selection-target-1'
        }]
    ]);
});

test('does not execute if the host does not expose the standard command', async () => {
    let executed = false;
    const sdk = {
        menu: {
            getContextMenu: async () => ({ success: true, targetKey: 'target', items: [] }),
            runContextCommandById: async () => { executed = true; return { success: true }; }
        }
    };

    await assert.rejects(
        () => reloadSelectedFileInfo(sdk),
        /no expuso Tagging > Reload info from files/
    );
    assert.equal(executed, false);
});

test('does not execute a command without a verifiable target identity', async () => {
    let executed = false;
    const sdk = {
        menu: {
            getContextMenu: async () => ({
                success: true,
                targetKey: '',
                items: [reloadCommand]
            }),
            runContextCommandById: async () => { executed = true; return { success: true }; }
        }
    };

    await assert.rejects(
        () => reloadSelectedFileInfo(sdk),
        /no entregó la identidad necesaria/
    );
    assert.equal(executed, false);
});

test('propagates a native command failure', async () => {
    const sdk = {
        menu: {
            getContextMenu: async () => ({
                success: true,
                targetKey: 'selection-target-1',
                items: [reloadCommand]
            }),
            runContextCommandById: async () => ({
                success: false,
                error: 'The selected files could not be reloaded.'
            })
        }
    };

    await assert.rejects(
        () => reloadSelectedFileInfo(sdk),
        /selected files could not be reloaded/
    );
});
