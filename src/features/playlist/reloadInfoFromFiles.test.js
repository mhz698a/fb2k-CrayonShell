import test from 'node:test';
import assert from 'node:assert/strict';
import {
    findReloadInfoFromFilesCommand,
    reloadSelectedFileInfo
} from './reloadInfoFromFiles.js';

const reloadCommand = {
    type: 'command',
    source: 'hmenu_fallback',
    commandId: 73,
    path: 'Tagging/Reload Info from File(s)',
    displayPath: 'Tagging/Reload Info from File(s)',
    label: 'Reload Info from File(s)',
    displayLabel: 'Reload Info from File(s)',
    enabled: true,
    executable: false
};

test('finds Reload Info from File(s) under the Tagging submenu without requiring a GUID', () => {
    const result = findReloadInfoFromFilesCommand([
        { type: 'submenu', label: 'Tagging', children: [reloadCommand] }
    ]);

    assert.equal(result, reloadCommand);
});

test('also accepts the plural Reload Info from Files label', () => {
    const result = findReloadInfoFromFilesCommand([
        {
            type: 'command',
            commandId: 4,
            path: 'Tagging/Reload Info from Files',
            label: 'Reload Info from Files'
        }
    ]);

    assert.equal(result.commandId, 4);
});

test('does not confuse the conditional reload command with the regular command', () => {
    assert.equal(findReloadInfoFromFilesCommand([
        {
            type: 'command',
            commandId: 4,
            path: 'Tagging/Reload Info from File(s) if changed',
            label: 'Reload Info from File(s) if changed'
        }
    ]), null);
});

test('does not select a similarly named command outside Tagging', () => {
    assert.equal(findReloadInfoFromFilesCommand([
        {
            type: 'command',
            commandId: 4,
            path: 'Utilities/Reload Info from File(s)',
            label: 'Reload Info from File(s)'
        }
    ]), null);
});

test('refuses ambiguous matches rather than choosing an arbitrary command', () => {
    assert.throws(() => findReloadInfoFromFilesCommand([
        { type: 'command', commandId: 4, path: 'Tagging/Reload Info from File(s)' },
        { type: 'command', commandId: 5, path: 'Tagging/Reload Info from Files' }
    ]), /más de una entrada/);
});

test('executes the command with the transient commandId and guarded selection target', async () => {
    const calls = [];
    const sdk = {
        menu: {
            getContextMenu: async (options) => {
                calls.push(['getContextMenu', options]);
                return {
                    success: true,
                    mode: 'selection',
                    targetKey: 'selection-target-1',
                    items: [{ type: 'submenu', label: 'Tagging', children: [reloadCommand] }]
                };
            },
            runContextCommandById: async (commandId, options) => {
                calls.push(['runContextCommandById', commandId, options]);
                return { success: true, itemCount: 2 };
            }
        }
    };

    const result = await reloadSelectedFileInfo(sdk);

    assert.equal(result.itemCount, 2);
    assert.deepEqual(calls, [
        ['getContextMenu', { mode: 'selection', locale: 'en' }],
        ['runContextCommandById', 73, {
            mode: 'selection',
            expectPath: 'Tagging/Reload Info from File(s)',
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
        /no expuso "Tagging > Reload info from file\(s\)"/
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
        /no entregó commandId, ruta o identidad/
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
