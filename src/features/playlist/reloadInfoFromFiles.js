function normalizeMenuLabel(value) {
    return String(value || '')
        .replace(/&(?=.)/g, '')
        .replace(/\s+/g, ' ')
        .trim()
        .toLocaleLowerCase('en-US');
}

function isReloadInfoLabel(value) {
    return /^reload info from file(?:\(s\)|s)?$/.test(normalizeMenuLabel(value));
}

function getNodePathSegments(node, ancestors = []) {
    const explicitPath = String(node?.path || node?.displayPath || '').trim();
    if (explicitPath) {
        return explicitPath.split('/').map((part) => part.trim()).filter(Boolean);
    }

    const label = String(node?.displayLabel || node?.label || '').trim();
    return label ? [...ancestors, label] : ancestors;
}

/**
 * Finds the standard foobar2000 command by its Tagging path and visible label.
 * The context-menu API can return Win32 HMENU entries without a stable GUID;
 * those entries still expose a transient commandId for runContextCommandById.
 */
export function findReloadInfoFromFilesCommand(nodes) {
    const matches = [];

    function visit(entries, ancestors = []) {
        for (const node of Array.isArray(entries) ? entries : []) {
            if (!node || typeof node !== 'object' || node.hidden === true) continue;

            const pathSegments = getNodePathSegments(node, ancestors);
            if (node.type === 'command') {
                const parentSegments = pathSegments.slice(0, -1);
                const leafLabel = pathSegments.at(-1)
                    || node.displayLabel
                    || node.label
                    || '';

                if (
                    parentSegments.some((part) => normalizeMenuLabel(part) === 'tagging')
                    && isReloadInfoLabel(leafLabel)
                ) {
                    matches.push(node);
                }
                continue;
            }

            if (node.type === 'submenu') {
                const ownLabel = node.displayLabel || node.label || pathSegments.at(-1) || '';
                visit(node.children, pathSegments.length ? pathSegments : [...ancestors, ownLabel]);
            }
        }
    }

    visit(nodes);
    if (matches.length > 1) {
        throw new Error('El menú nativo contiene más de una entrada "Reload info from file(s)" dentro de Tagging; se cancela para evitar ejecutar el comando equivocado.');
    }
    return matches[0] || null;
}

/**
 * Executes foobar2000's standard "Tagging > Reload info from file(s)" command
 * against the current native selection. The host validates both the menu path
 * and the selected-track fingerprint before dispatching the transient id.
 */
export async function reloadSelectedFileInfo(sdk) {
    if (typeof sdk?.menu?.getContextMenu !== 'function'
        || typeof sdk?.menu?.runContextCommandById !== 'function') {
        throw new Error('El SDK no expone las funciones necesarias para ejecutar el menú contextual de foobar2000.');
    }

    const options = { mode: 'selection', locale: 'en' };
    const menu = await sdk.menu.getContextMenu(options);

    if (!menu || menu.success === false) {
        throw new Error(menu?.error || 'No se pudo consultar el menú contextual nativo de foobar2000.');
    }

    const command = findReloadInfoFromFilesCommand(menu.items);
    if (!command) {
        throw new Error('foobar2000 no expuso "Tagging > Reload info from file(s)" para la selección actual. Comprueba que los archivos estén seleccionados en la playlist y que el menú nativo incluya esa opción.');
    }
    if (command.enabled === false || command.available === false || command.hidden === true) {
        throw new Error('"Reload info from file(s)" no está disponible para la selección actual.');
    }
    if (!Number.isInteger(command.commandId) || !command.path || !menu.targetKey) {
        throw new Error('El menú nativo no entregó commandId, ruta o identidad de selección para ejecutar Reload info from file(s) de forma segura.');
    }

    const result = await sdk.menu.runContextCommandById(command.commandId, {
        mode: menu.mode || options.mode,
        expectPath: command.path,
        expectTarget: menu.targetKey
    });

    if (!result || result.success === false) {
        throw new Error(result?.error || 'foobar2000 no pudo ejecutar Reload info from file(s).');
    }

    return result;
}
