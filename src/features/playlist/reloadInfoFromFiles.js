export const RELOAD_INFO_FROM_FILES_COMMAND_GUID =
    '{8C3BA2CB-BC4D-4752-8282-C6F9AED75A78}';

function normalizeGuid(value) {
    return String(value || '').trim().replace(/[{}]/g, '').toUpperCase();
}

export function findContextMenuCommandByGuid(nodes, guid) {
    const expectedGuid = normalizeGuid(guid);
    if (!expectedGuid) return null;

    for (const node of Array.isArray(nodes) ? nodes : []) {
        if (!node || typeof node !== 'object') continue;

        if (
            node.type === 'command'
            && normalizeGuid(node.guid) === expectedGuid
        ) {
            return node;
        }

        const nested = findContextMenuCommandByGuid(node.children, expectedGuid);
        if (nested) return nested;
    }

    return null;
}

/**
 * Executes foobar2000's standard "Tagging > Reload info from files" command
 * against the current native selection. The host validates the menu target
 * before dispatching the command.
 */
export async function reloadSelectedFileInfo(sdk) {
    if (typeof sdk?.menu?.getContextMenu !== 'function'
        || typeof sdk?.menu?.runContextCommandById !== 'function') {
        throw new Error('El SDK no expone las funciones necesarias para ejecutar el menú contextual de foobar2000.');
    }

    const options = { mode: 'selection' };
    const menu = await sdk.menu.getContextMenu(options);

    if (!menu || menu.success === false) {
        throw new Error(menu?.error || 'No se pudo consultar el menú contextual nativo de foobar2000.');
    }

    const command = findContextMenuCommandByGuid(
        menu.items,
        RELOAD_INFO_FROM_FILES_COMMAND_GUID
    );

    if (!command) {
        throw new Error('foobar2000 no expuso Tagging > Reload info from files para la selección actual.');
    }
    if (command.enabled === false || command.available === false
        || command.executable === false || command.hidden === true) {
        throw new Error('Reload info from files no está disponible para la selección actual.');
    }
    if (!Number.isInteger(command.commandId) || !command.path || !menu.targetKey) {
        throw new Error('El menú nativo no entregó la identidad necesaria para ejecutar Reload info from files de forma segura.');
    }

    const result = await sdk.menu.runContextCommandById(command.commandId, {
        ...options,
        expectPath: command.path,
        expectTarget: menu.targetKey
    });

    if (!result || result.success === false) {
        throw new Error(result?.error || 'foobar2000 no pudo ejecutar Reload info from files.');
    }

    return result;
}
