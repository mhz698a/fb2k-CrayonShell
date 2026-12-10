function assertResponse(response, fallback) {
    if (!response || response.success === false) {
        const detail = response?.error?.message || response?.error || response?.message || '';
        const error = new Error(detail && detail !== fallback ? fallback + ' ' + String(detail) : fallback);
        const code = response?.code || response?.error?.code;
        if (code) error.code = code;
        throw error;
    }
    return response;
}

function notify(onProgress, payload) {
    if (typeof onProgress !== 'function') return;
    try {
        onProgress(Object.freeze({ ...payload }));
    } catch {
        // Progress rendering must not interrupt playlist synchronization.
    }
}

function collectRowUpdates(manifestItems) {
    const byIndex = new Map();
    (Array.isArray(manifestItems) ? manifestItems : []).forEach((file) => {
        (Array.isArray(file.rows) ? file.rows : []).forEach((row) => {
            const index = Number(row.index);
            if (!Number.isInteger(index) || index < 0) {
                throw new Error('El manifiesto contiene una fila de playlist con un índice inválido.');
            }
            const update = {
                index,
                sourcePath: String(file.sourcePath || ''),
                targetPath: String(file.targetPath || ''),
                subsong: Number.isInteger(Number(row.subsong)) ? Number(row.subsong) : 0,
                handle: String(row.handle || ''),
                removed: false,
                inserted: false
            };
            if (!update.sourcePath || !update.targetPath) {
                throw new Error('El manifiesto no contiene las rutas necesarias para actualizar la playlist.');
            }
            const previous = byIndex.get(index);
            if (previous) {
                if (previous.sourcePath !== update.sourcePath
                    || previous.targetPath !== update.targetPath
                    || previous.subsong !== update.subsong) {
                    throw new Error('El índice ' + index + ' aparece asociado a varios archivos en la transacción.');
                }
                return;
            }
            byIndex.set(index, update);
        });
    });
    return Array.from(byIndex.values()).sort((left, right) => right.index - left.index);
}

export async function replaceEnumerationPlaylistRows(sdk, playlistIndex, manifestItems, options = {}) {
    if (!Number.isInteger(Number(playlistIndex)) || Number(playlistIndex) < 0) {
        throw new TypeError('No hay una playlist activa válida para actualizar las filas renombradas.');
    }
    if (typeof sdk?.playlist?.removeTracks !== 'function'
        || typeof sdk?.playlist?.insertTracks !== 'function') {
        throw new Error('foo-webview-sdk no ofrece removeTracks e insertTracks para actualizar la playlist.');
    }

    const updates = collectRowUpdates(manifestItems);
    if (updates.length === 0) {
        throw new Error('No se encontraron filas de playlist asociadas a los archivos que se renombraron.');
    }

    for (let index = 0; index < updates.length; index += 1) {
        const update = updates[index];
        notify(options.onProgress, {
            phase: 'updating-playlist',
            completed: index,
            total: updates.length,
            currentFile: update.targetPath,
            message: 'Sustituyendo la referencia de playlist'
        });

        try {
            const removeResponse = await sdk.playlist.removeTracks(Number(playlistIndex), [update.index]);
            assertResponse(removeResponse, 'No se pudo retirar la referencia anterior de la fila ' + update.index + '.');
            update.removed = true;

            const insertResponse = await sdk.playlist.insertTracks(
                Number(playlistIndex),
                update.index,
                [{ path: update.targetPath, subsong: update.subsong }]
            );
            assertResponse(insertResponse, 'No se pudo insertar la nueva ruta en la fila ' + update.index + '.');
            update.inserted = true;
        } catch (error) {
            error.enumerationPlaylistUpdates = updates;
            throw error;
        }

        notify(options.onProgress, {
            phase: 'updating-playlist',
            completed: index + 1,
            total: updates.length,
            currentFile: update.targetPath,
            message: 'Fila actualizada'
        });
    }

    return updates;
}

export async function restoreEnumerationPlaylistRows(sdk, playlistIndex, updates, options = {}) {
    if (!Number.isInteger(Number(playlistIndex)) || Number(playlistIndex) < 0) {
        throw new TypeError('No hay una playlist válida para restaurar las filas.');
    }
    if (typeof sdk?.playlist?.removeTracks !== 'function'
        || typeof sdk?.playlist?.insertTracks !== 'function') {
        throw new Error('foo-webview-sdk no ofrece removeTracks e insertTracks para restaurar la playlist.');
    }

    const pending = (Array.isArray(updates) ? updates : [])
        .filter((entry) => entry && entry.removed === true)
        .slice()
        .reverse();
    const errors = [];

    for (let index = 0; index < pending.length; index += 1) {
        const update = pending[index];
        try {
            if (update.inserted) {
                assertResponse(
                    await sdk.playlist.removeTracks(Number(playlistIndex), [update.index]),
                    'No se pudo retirar la nueva referencia de la fila ' + update.index + '.'
                );
                update.inserted = false;
            }
            assertResponse(
                await sdk.playlist.insertTracks(
                    Number(playlistIndex),
                    update.index,
                    [{ path: update.sourcePath, subsong: update.subsong }]
                ),
                'No se pudo restaurar la ruta original de la fila ' + update.index + '.'
            );
            update.removed = false;
        } catch (error) {
            errors.push({
                index: update.index,
                message: error?.message || String(error)
            });
        }
        notify(options.onProgress, {
            phase: 'rollback-playlist',
            completed: index + 1,
            total: pending.length,
            currentFile: update.sourcePath,
            message: 'Restaurando la referencia original'
        });
    }

    if (errors.length > 0) {
        const error = new Error(
            'No se pudieron restaurar todas las filas de la playlist: '
            + errors.map((entry) => entry.index + ' (' + entry.message + ')').join('; ')
        );
        error.code = 'ENUMERATION_PLAYLIST_ROLLBACK_FAILED';
        error.failures = errors;
        throw error;
    }

    return { restoredRows: pending.length };
}
