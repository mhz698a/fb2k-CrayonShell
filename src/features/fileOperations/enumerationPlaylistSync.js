import { normalizeMediaPath } from './fileName.js';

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


/**
 * Reconciles the manifest's pre-rename playlist indices with the live playlist.
 * foobar2000 may update or reindex playlist handles while files are renamed, so
 * numeric indices from the preview must never be trusted after the filesystem
 * transaction. Only rows whose live path is the source or target are eligible.
 */
export function resolveEnumerationPlaylistRows(manifestItems, playlistTracks) {
    const tracks = Array.isArray(playlistTracks) ? playlistTracks : [];
    const resolvedItems = [];
    const alreadyUpdatedIndices = [];
    const claimedIndices = new Set();

    for (const file of (Array.isArray(manifestItems) ? manifestItems : [])) {
        const sourcePath = String(file?.sourcePath || '');
        const targetPath = String(file?.targetPath || '');
        const normalizedSource = normalizeMediaPath(sourcePath);
        const normalizedTarget = normalizeMediaPath(targetPath);
        const expectedRows = Array.isArray(file?.rows) ? file.rows : [];

        if (!normalizedSource || !normalizedTarget || expectedRows.length === 0) {
            throw new Error('El manifiesto no conserva una identidad de playlist válida para "' + String(file?.originalName || sourcePath) + '".');
        }

        const expectedBySubsong = new Map();
        for (const row of expectedRows) {
            const subsong = Number.isInteger(Number(row?.subsong)) ? Number(row.subsong) : 0;
            expectedBySubsong.set(subsong, (expectedBySubsong.get(subsong) || 0) + 1);
        }

        const matched = [];
        for (const track of tracks) {
            const index = Number(track?.index);
            const currentPath = normalizeMediaPath(track?.absolutePath || track?.path || '');
            const subsong = Number.isInteger(Number(track?.subsong)) ? Number(track.subsong) : 0;
            if (!Number.isInteger(index) || index < 0
                || !expectedBySubsong.has(subsong)
                || (currentPath !== normalizedSource && currentPath !== normalizedTarget)) {
                continue;
            }

            if (claimedIndices.has(index)) {
                throw new Error('La fila actual ' + (index + 1) + ' coincide con más de un archivo de la transacción.');
            }
            claimedIndices.add(index);
            matched.push({
                index,
                subsong,
                handle: String(track?.handle || ''),
                currentPath
            });
        }

        for (const [subsong, expectedCount] of expectedBySubsong) {
            const actualCount = matched.filter((row) => row.subsong === subsong).length;
            if (actualCount !== expectedCount) {
                throw new Error(
                    'No se pudieron reconciliar las referencias de "' + String(file?.originalName || sourcePath) + '". '
                    + 'Se esperaban ' + expectedCount + ' fila(s) con subsong ' + subsong
                    + ' y se encontraron ' + actualCount + '. No se modificará ninguna fila ajena.'
                );
            }
        }

        matched.sort((left, right) => left.index - right.index);
        matched.forEach((row) => {
            if (row.currentPath === normalizedTarget) alreadyUpdatedIndices.push(row.index);
        });

        resolvedItems.push({
            ...file,
            rows: matched.map(({ index, subsong, handle }) => ({ index, subsong, handle }))
        });
    }

    return {
        manifestItems: resolvedItems,
        alreadyUpdatedIndices: alreadyUpdatedIndices.sort((left, right) => left - right)
    };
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

export async function replaceEnumerationPlaylistRows(sdk, playlistRef, manifestItems, options = {}) {
    if (!(Number.isInteger(Number(playlistRef)) && Number(playlistRef) >= 0)
        && !(typeof playlistRef === 'string' && playlistRef.trim())) {
        throw new TypeError('No hay una playlist válida para actualizar las filas renombradas.');
    }
    let contentVersion = String(options.contentVersion || '');
    if (!contentVersion) {
        throw new Error('No se recibió contentVersion para proteger las filas de la playlist contra cambios simultáneos.');
    }
    if (typeof sdk?.playlist?.removeTracks !== 'function'
        || typeof sdk?.playlist?.insertTracks !== 'function') {
        throw new Error('foo-webview-sdk no ofrece removeTracks e insertTracks para actualizar la playlist.');
    }

    const updates = collectRowUpdates(manifestItems);
    if (updates.length === 0) {
        throw new Error('No se encontraron filas de playlist asociadas a los archivos que se renombraron.');
    }
    const alreadyUpdatedIndices = new Set(
        Array.isArray(options.alreadyUpdatedIndices)
            ? options.alreadyUpdatedIndices.map(Number)
            : []
    );

    for (let index = 0; index < updates.length; index += 1) {
        const update = updates[index];
        if (alreadyUpdatedIndices.has(update.index)) {
            update.removed = true;
            update.inserted = true;
            update.contentVersion = contentVersion;
            notify(options.onProgress, {
                phase: 'updating-playlist',
                completed: index + 1,
                total: updates.length,
                currentFile: update.targetPath,
                message: 'foobar2000 ya actualizó esta referencia'
            });
            continue;
        }
        notify(options.onProgress, {
            phase: 'updating-playlist',
            completed: index,
            total: updates.length,
            currentFile: update.targetPath,
            message: 'Sustituyendo la referencia de playlist'
        });

        try {
            const removeResponse = assertResponse(
                await sdk.playlist.removeTracks(playlistRef, [update.index], contentVersion),
                'No se pudo retirar la referencia anterior de la fila ' + update.index + '.'
            );
            if (typeof removeResponse.contentVersion !== 'string' || !removeResponse.contentVersion) {
                throw new Error('El SDK no devolvió contentVersion después de retirar la fila ' + update.index + '.');
            }
            contentVersion = removeResponse.contentVersion;
            update.removed = true;
            update.contentVersion = contentVersion;

            const insertResponse = assertResponse(
                await sdk.playlist.insertTracks(
                    playlistRef,
                    update.index,
                    [{ path: update.targetPath, subsong: update.subsong }],
                    contentVersion
                ),
                'No se pudo insertar la nueva ruta en la fila ' + update.index + '.'
            );
            if (typeof insertResponse.contentVersion !== 'string' || !insertResponse.contentVersion) {
                throw new Error('El SDK no devolvió contentVersion después de insertar la fila ' + update.index + '.');
            }
            contentVersion = insertResponse.contentVersion;
            update.inserted = true;
            update.contentVersion = contentVersion;
        } catch (error) {
            error.enumerationPlaylistUpdates = updates;
            error.enumerationPlaylistContentVersion = contentVersion;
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

    updates.contentVersion = contentVersion;
    return updates;
}

export async function restoreEnumerationPlaylistRows(sdk, playlistRef, updates, options = {}) {
    if (!(Number.isInteger(Number(playlistRef)) && Number(playlistRef) >= 0)
        && !(typeof playlistRef === 'string' && playlistRef.trim())) {
        throw new TypeError('No hay una playlist válida para restaurar las filas.');
    }
    let contentVersion = String(options.contentVersion || '');
    if (!contentVersion) {
        throw new Error('No se recibió contentVersion para proteger la restauración de playlist.');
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
                const removeResponse = assertResponse(
                    await sdk.playlist.removeTracks(playlistRef, [update.index], contentVersion),
                    'No se pudo retirar la nueva referencia de la fila ' + update.index + '.'
                );
                if (typeof removeResponse.contentVersion !== 'string' || !removeResponse.contentVersion) {
                    throw new Error('El SDK no devolvió contentVersion durante la restauración de la fila ' + update.index + '.');
                }
                contentVersion = removeResponse.contentVersion;
                update.contentVersion = contentVersion;
                update.inserted = false;
            }
            const insertResponse = assertResponse(
                await sdk.playlist.insertTracks(
                    playlistRef,
                    update.index,
                    [{ path: update.sourcePath, subsong: update.subsong }],
                    contentVersion
                ),
                'No se pudo restaurar la ruta original de la fila ' + update.index + '.'
            );
            if (typeof insertResponse.contentVersion !== 'string' || !insertResponse.contentVersion) {
                throw new Error('El SDK no devolvió contentVersion al restaurar la fila ' + update.index + '.');
            }
            contentVersion = insertResponse.contentVersion;
            update.contentVersion = contentVersion;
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
