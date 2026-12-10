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
    const readPlaylistSnapshot = options.readPlaylistSnapshot;
    const originalPlaylistTrackCount = Number(options.originalPlaylistTrackCount);
    let completed = 0;

    const insertionIndexFor = (update) => {
        const pendingMissingBefore = updates.filter((candidate) => (
            candidate !== update
            && candidate.missing
            && candidate.inserted !== true
            && candidate.originalIndex < update.originalIndex
        )).length;
        return Math.max(0, update.originalIndex - pendingMissingBefore);
    };

    const reconcileAfterStaleTarget = async () => {
        if (typeof readPlaylistSnapshot !== 'function'
            || !Number.isInteger(originalPlaylistTrackCount)
            || originalPlaylistTrackCount < 0) {
            throw new Error(
                'foobar2000 notificó STALE_TARGET y no hay una lectura completa de la playlist para recalcular las filas con seguridad.'
            );
        }
        const snapshot = await readPlaylistSnapshot();
        if (!snapshot || !Array.isArray(snapshot.tracks)
            || !snapshot.contentVersion || snapshot.tracks.length > originalPlaylistTrackCount) {
            throw new Error('No se pudo obtener una instantánea coherente después de STALE_TARGET.');
        }
        const reconciled = resolveEnumerationPlaylistRows(
            manifestItems,
            snapshot.tracks,
            {
                allowMissing: true,
                originalPlaylistTrackCount
            }
        );
        const updatesByOriginalIndex = new Map(updates.map((update) => [update.originalIndex, update]));
        for (const file of reconciled.manifestItems) {
            for (const row of file.rows) {
                const update = updatesByOriginalIndex.get(Number(row.originalIndex ?? row.index));
                if (!update) continue;
                update.missing = row.missing === true;
                update.currentPath = row.missing ? '' : row.currentPath;
                update.currentIndex = row.missing ? null : row.currentIndex;
                update.removed = row.missing;
                update.inserted = !row.missing
                    && row.currentPath === normalizeMediaPath(update.targetPath);
                update.index = row.missing
                    ? Number(row.originalIndex ?? row.index)
                    : Number(row.currentIndex);
            }
        }
        for (const update of updates) {
            if (update.missing && !update.inserted) {
                update.index = insertionIndexFor(update);
            }
        }
        contentVersion = String(snapshot.contentVersion);
    };

    for (const update of updates) {
        if (update.inserted || alreadyUpdatedIndices.has(update.index)
            || update.currentPath === normalizeMediaPath(update.targetPath)) {
            update.removed = true;
            update.inserted = true;
            update.missing = false;
            update.contentVersion = contentVersion;
            notify(options.onProgress, {
                phase: 'updating-playlist',
                completed: ++completed,
                total: updates.length,
                currentFile: update.targetPath,
                message: 'foobar2000 ya actualizó esta referencia'
            });
            continue;
        }

        let attempts = 0;
        while (!update.inserted && attempts < 4) {
            attempts += 1;
            const sourceKey = normalizeMediaPath(update.sourcePath);
            const targetKey = normalizeMediaPath(update.targetPath);

            if (!update.missing) {
                if (update.currentPath && update.currentPath !== sourceKey && update.currentPath !== targetKey) {
                    throw new Error('La fila ' + update.index + ' ya no apunta al origen ni al destino esperado.');
                }
                if (update.currentPath === targetKey) {
                    update.removed = true;
                    update.inserted = true;
                    update.missing = false;
                    break;
                }

                notify(options.onProgress, {
                    phase: 'updating-playlist',
                    completed,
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
                    update.missing = true;
                    update.currentPath = '';
                    update.index = update.originalIndex;
                    update.contentVersion = contentVersion;
                } catch (error) {
                    if (!isStalePlaylistTarget(error) || attempts >= 4) throw error;
                    await reconcileAfterStaleTarget();
                    continue;
                }
            }

            const insertIndex = update.missing ? insertionIndexFor(update) : update.index;
            try {
                const insertResponse = assertResponse(
                    await sdk.playlist.insertTracks(
                        playlistRef,
                        insertIndex,
                        [{ path: update.targetPath, subsong: update.subsong }],
                        contentVersion
                    ),
                    'No se pudo insertar la nueva ruta en la fila ' + insertIndex + '.'
                );
                if (typeof insertResponse.contentVersion !== 'string' || !insertResponse.contentVersion) {
                    throw new Error('El SDK no devolvió contentVersion después de insertar la fila ' + insertIndex + '.');
                }
                contentVersion = insertResponse.contentVersion;
                update.index = insertIndex;
                update.currentIndex = insertIndex;
                update.currentPath = targetKey;
                update.missing = false;
                update.removed = true;
                update.inserted = true;
                update.contentVersion = contentVersion;
            } catch (error) {
                if (!isStalePlaylistTarget(error) || attempts >= 4) throw error;
                await reconcileAfterStaleTarget();
                // The host may have completed this file's path update while the
                // insertion request was rejected. The fresh snapshot decides.
                if (update.inserted) break;
            }
        }

        if (!update.inserted) {
            const error = new Error(
                'No se pudo sincronizar la fila ' + update.originalIndex
                + ' después de varios cambios simultáneos en la playlist.'
            );
            error.code = 'ENUMERATION_PLAYLIST_STALE_RETRY_LIMIT';
            error.enumerationPlaylistUpdates = updates;
            error.enumerationPlaylistContentVersion = contentVersion;
            throw error;
        }

        notify(options.onProgress, {
            phase: 'updating-playlist',
            completed: ++completed,
            total: updates.length,
            currentFile: update.targetPath,
            message: 'Fila actualizada'
        });
    }

    updates.sort((left, right) => right.index - left.index);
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
        .filter((entry) => entry && entry.removed === true);
    const missingRows = pending
        .filter((entry) => entry.inserted !== true)
        .slice()
        .sort((left, right) => Number(left.originalIndex ?? left.index) - Number(right.originalIndex ?? right.index));
    const presentRows = pending
        .filter((entry) => entry.inserted === true)
        .slice()
        .sort((left, right) => Number(right.originalIndex ?? right.index) - Number(left.originalIndex ?? left.index));
    const errors = [];
    let completed = 0;

    // Reinsert rows that are currently absent first. This restores the original
    // positions of all surviving rows before any of them are removed/replaced.
    for (const update of missingRows) {
        const originalIndex = Number(update.originalIndex ?? update.index);
        try {
            const insertResponse = assertResponse(
                await sdk.playlist.insertTracks(
                    playlistRef,
                    originalIndex,
                    [{ path: update.sourcePath, subsong: update.subsong }],
                    contentVersion
                ),
                'No se pudo restaurar la referencia ausente en la fila ' + originalIndex + '.'
            );
            if (typeof insertResponse.contentVersion !== 'string' || !insertResponse.contentVersion) {
                throw new Error('El SDK no devolvió contentVersion al restaurar la fila ' + originalIndex + '.');
            }
            contentVersion = insertResponse.contentVersion;
            update.index = originalIndex;
            update.contentVersion = contentVersion;
            update.removed = false;
            update.inserted = false;
        } catch (error) {
            errors.push({
                index: originalIndex,
                message: error?.message || String(error)
            });
            break;
        }
        notify(options.onProgress, {
            phase: 'rollback-playlist',
            completed: ++completed,
            total: pending.length,
            currentFile: update.sourcePath,
            message: 'Reinsertando la referencia ausente en su posición original'
        });
    }

    // Do not touch surviving rows if any missing row could not be restored:
    // their current indices would not yet match their original positions.
    if (errors.length === 0) {
        for (const update of presentRows) {
            const originalIndex = Number(update.originalIndex ?? update.index);
            try {
                const removeResponse = assertResponse(
                    await sdk.playlist.removeTracks(playlistRef, [originalIndex], contentVersion),
                    'No se pudo retirar la nueva referencia de la fila ' + originalIndex + '.'
                );
                if (typeof removeResponse.contentVersion !== 'string' || !removeResponse.contentVersion) {
                    throw new Error('El SDK no devolvió contentVersion durante la restauración de la fila ' + originalIndex + '.');
                }
                contentVersion = removeResponse.contentVersion;

                const insertResponse = assertResponse(
                    await sdk.playlist.insertTracks(
                        playlistRef,
                        originalIndex,
                        [{ path: update.sourcePath, subsong: update.subsong }],
                        contentVersion
                    ),
                    'No se pudo restaurar la ruta original de la fila ' + originalIndex + '.'
                );
                if (typeof insertResponse.contentVersion !== 'string' || !insertResponse.contentVersion) {
                    throw new Error('El SDK no devolvió contentVersion al restaurar la fila ' + originalIndex + '.');
                }
                contentVersion = insertResponse.contentVersion;
                update.index = originalIndex;
                update.contentVersion = contentVersion;
                update.removed = false;
                update.inserted = false;
            } catch (error) {
                errors.push({
                    index: originalIndex,
                    message: error?.message || String(error)
                });
                break;
            }
            notify(options.onProgress, {
                phase: 'rollback-playlist',
                completed: ++completed,
                total: pending.length,
                currentFile: update.sourcePath,
                message: 'Restaurando la referencia original'
            });
        }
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

    return { restoredRows: completed };
}
