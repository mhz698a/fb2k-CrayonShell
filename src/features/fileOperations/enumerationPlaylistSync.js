import { normalizeMediaPath } from './fileName.js';
import { yieldToUi } from '../../utils/backgroundTasks.js';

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

function getManifestTrackPath(track, normalizedSource, normalizedTarget) {
    const paths = [track?.absolutePath, track?.path]
        .map((value) => normalizeMediaPath(value || ''))
        .filter(Boolean);
    return paths.find((path) => path === normalizedSource || path === normalizedTarget)
        || paths[0]
        || '';
}

function isStalePlaylistTarget(error) {
    return String(error?.code || '').toUpperCase() === 'STALE_TARGET'
        || /content version changed/i.test(String(error?.message || ''));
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
export function resolveEnumerationPlaylistRows(manifestItems, playlistTracks, options = {}) {
    const tracks = Array.isArray(playlistTracks) ? playlistTracks : [];
    const resolvedItems = [];
    const alreadyUpdatedIndices = [];
    const missingRows = [];
    const claimedIndices = new Set();
    const originalPlaylistTrackCount = options.originalPlaylistTrackCount === null
        || options.originalPlaylistTrackCount === undefined
        || options.originalPlaylistTrackCount === ''
        ? Number.NaN
        : Number(options.originalPlaylistTrackCount);
    const hasOriginalPlaylistTrackCount = Number.isInteger(originalPlaylistTrackCount)
        && originalPlaylistTrackCount >= 0;
    const allowMissing = options.allowMissing === true;
    if (allowMissing && !hasOriginalPlaylistTrackCount
        && options.inferOriginalPlaylistTrackCount !== true) {
        throw new Error('No se pueden reconstruir filas ausentes sin conocer o inferir el tamaño original de la playlist.');
    }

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
            const group = expectedBySubsong.get(subsong) || [];
            group.push(row);
            expectedBySubsong.set(subsong, group);
        }

        const resolvedRows = [];
        for (const [subsong, expectedGroup] of expectedBySubsong) {
            const expected = expectedGroup.slice().sort((left, right) => Number(left.index) - Number(right.index));
            const useOriginalIndices = hasOriginalPlaylistTrackCount
                && tracks.length === originalPlaylistTrackCount;
            const candidates = tracks
                .map((track) => {
                    const index = Number(track?.index);
                    const currentPath = getManifestTrackPath(track, normalizedSource, normalizedTarget);
                    const currentSubsong = Number.isInteger(Number(track?.subsong)) ? Number(track.subsong) : 0;
                    return { track, index, currentPath, subsong: currentSubsong };
                })
                .filter((row) => Number.isInteger(row.index)
                    && row.index >= 0
                    && row.subsong === subsong
                    && (row.currentPath === normalizedSource || row.currentPath === normalizedTarget))
                .sort((left, right) => left.index - right.index);

            let matched;
            if (useOriginalIndices) {
                // Prefer original positions, then stable handles, and only then
                // path/order matching. This keeps swaps and foobar reindexing distinct.
                matched = [];
                const reservedIndices = new Set();
                for (const originalRow of expected) {
                    const originalIndex = Number(originalRow?.index);
                    let selected = null;

                    // A stable track handle is more reliable than an old numeric
                    // position when foobar2000 reorders rows during a rename.
                    if (originalRow?.handle) {
                        selected = candidates.find((candidate) => (
                            String(candidate.track?.handle || '') === String(originalRow.handle)
                            && candidate.subsong === subsong
                            && !claimedIndices.has(candidate.index)
                            && !reservedIndices.has(candidate.index)
                        )) || null;
                    }

                    if (!selected) {
                        const atOriginalIndex = tracks.find((candidate) => Number(candidate?.index) === originalIndex);
                        if (atOriginalIndex) {
                            const currentPath = getManifestTrackPath(atOriginalIndex, normalizedSource, normalizedTarget);
                            const currentSubsong = Number.isInteger(Number(atOriginalIndex?.subsong))
                                ? Number(atOriginalIndex.subsong)
                                : 0;
                            const index = Number(atOriginalIndex.index);
                            if (currentSubsong === subsong
                                && (currentPath === normalizedSource || currentPath === normalizedTarget)
                                && !claimedIndices.has(index)
                                && !reservedIndices.has(index)) {
                                selected = { track: atOriginalIndex, index, currentPath, subsong };
                            }
                        }
                    }

                    matched.push(selected);
                    if (selected) reservedIndices.add(selected.index);
                }
                for (let index = 0; index < matched.length; index += 1) {
                    if (matched[index]) continue;
                    const fallback = candidates.find((candidate) => (
                        !reservedIndices.has(candidate.index)
                        && !claimedIndices.has(candidate.index)
                    ));
                    if (!fallback) continue;
                    matched[index] = fallback;
                    reservedIndices.add(fallback.index);
                }
            } else {
                matched = candidates.filter((row) => !claimedIndices.has(row.index));
            }

            const matchedCount = matched.filter(Boolean).length;
            if (matchedCount > expected.length) {
                throw new Error(
                    'Se encontraron más referencias de playlist de las previstas para "' + String(file?.originalName || sourcePath)
                    + '". No se modificará ninguna fila ajena.'
                );
            }
            if (matchedCount !== expected.length && !allowMissing) {
                throw new Error(
                    'No se pudieron reconciliar las referencias de "' + String(file?.originalName || sourcePath) + '". '
                    + 'Se esperaban ' + expected.length + ' fila(s) con subsong ' + subsong
                    + ' y se encontraron ' + matchedCount + '. No se modificará ninguna fila ajena.'
                );
            }

            expected.forEach((originalRow, index) => {
                const actual = matched[index] || null;
                const originalIndex = Number(originalRow?.index);
                if (!Number.isInteger(originalIndex) || originalIndex < 0) {
                    throw new Error('El manifiesto contiene un índice original de playlist inválido.');
                }
                if (!actual) {
                    const missing = {
                        index: originalIndex,
                        subsong,
                        sourcePath,
                        targetPath,
                        originalName: String(file?.originalName || sourcePath)
                    };
                    missingRows.push(missing);
                    resolvedRows.push({
                        index: originalIndex,
                        currentIndex: null,
                        subsong,
                        handle: String(originalRow?.handle || ''),
                        currentHandle: '',
                        currentPath: '',
                        missing: true
                    });
                    return;
                }

                if (claimedIndices.has(actual.index)) {
                    throw new Error('La fila actual ' + (actual.index + 1) + ' coincide con más de un archivo de la transacción.');
                }
                claimedIndices.add(actual.index);
                const currentHandle = String(actual.track?.handle || '');
                const row = {
                    index: allowMissing ? originalIndex : actual.index,
                    originalIndex,
                    currentIndex: actual.index,
                    subsong,
                    handle: String(originalRow?.handle || ''),
                    currentHandle,
                    currentPath: actual.currentPath,
                    missing: false
                };
                if (actual.currentPath === normalizedTarget) alreadyUpdatedIndices.push(actual.index);
                resolvedRows.push(row);
            });
        }

        resolvedRows.sort((left, right) => left.index - right.index);
        resolvedItems.push({
            ...file,
            rows: resolvedRows
        });
    }

    const effectiveOriginalPlaylistTrackCount = hasOriginalPlaylistTrackCount
        ? originalPlaylistTrackCount
        : tracks.length + missingRows.length;

    if (allowMissing) {
        const expectedLiveCount = effectiveOriginalPlaylistTrackCount - missingRows.length;
        const externalTrackCountDelta = expectedLiveCount >= 0
            ? tracks.length - expectedLiveCount
            : tracks.length;

        // Solo bloquea si faltan pistas en vivo respecto a lo esperado o si
        // hay filas faltantes del manifiesto que no se pudieron ubicar.
        if (expectedLiveCount >= 0 && tracks.length < expectedLiveCount) {
            throw new Error(
                'La cantidad de filas de la playlist se redujo de forma no explicada por los archivos renombrados. '
                + 'Se esperaban al menos ' + expectedLiveCount + ' filas y se encontraron ' + tracks.length
                + '. No se modificarán filas ajenas.'
            );
        }

        const missingIndices = missingRows.map((row) => row.index);
        for (const file of resolvedItems) {
            for (const row of file.rows) {
                if (row.missing) continue;
                const removedBefore = missingIndices.filter((index) => index < row.index).length;
                const predictedIndex = row.index - removedBefore;

                // Cuando no hubo pistas añadidas/movidas externas, exigimos el índice exacto.
                // Si hubo pistas externas añadidas (delta > 0), usamos el índice real
                // encontrado (`row.currentIndex`) en lugar de abortar por el desplazamiento.
                if (externalTrackCountDelta === 0 && missingRows.length > 0 && row.currentIndex !== predictedIndex) {
                    throw new Error(
                        'La fila "' + String(file.originalName || file.sourcePath) + '" no coincide con el índice recalculado. '
                        + 'Se esperaba la posición ' + (predictedIndex + 1)
                        + ' y se encontró en ' + (row.currentIndex + 1)
                        + '. La playlist pudo cambiar fuera de la transacción; no se modificará ninguna fila ajena.'
                    );
                }

                if (externalTrackCountDelta > 0 && Number.isInteger(row.currentIndex) && row.currentIndex >= 0) {
                    row.index = row.currentIndex;
                }
            }
        }
    }

    return {
        manifestItems: resolvedItems,
        alreadyUpdatedIndices: alreadyUpdatedIndices.sort((left, right) => left - right),
        missingRows: missingRows.sort((left, right) => left.index - right.index),
        originalPlaylistTrackCount: effectiveOriginalPlaylistTrackCount,
        playlistTrackCountInferred: !hasOriginalPlaylistTrackCount
    };
}

function collectRowUpdates(manifestItems) {
    const byIndex = new Map();
    (Array.isArray(manifestItems) ? manifestItems : []).forEach((file) => {
        (Array.isArray(file.rows) ? file.rows : []).forEach((row) => {
            const originalIndex = Number(row.originalIndex ?? row.index);
            const missing = row.missing === true;
            const currentIndex = missing
                ? originalIndex
                : Number.isInteger(Number(row.currentIndex))
                    ? Number(row.currentIndex)
                    : originalIndex;
            if (!Number.isInteger(originalIndex) || originalIndex < 0
                || !Number.isInteger(currentIndex) || currentIndex < 0) {
                throw new Error('El manifiesto contiene una fila de playlist con un índice inválido.');
            }
            const update = {
                index: currentIndex,
                originalIndex,
                sourcePath: String(file.sourcePath || ''),
                targetPath: String(file.targetPath || ''),
                subsong: Number.isInteger(Number(row.subsong)) ? Number(row.subsong) : 0,
                handle: String(row.handle || ''),
                currentPath: normalizeMediaPath(row.currentPath || ''),
                missing,
                removed: false,
                inserted: false
            };
            if (!update.sourcePath || !update.targetPath) {
                throw new Error('El manifiesto no contiene las rutas necesarias para actualizar la playlist.');
            }
            const previous = byIndex.get(originalIndex);
            if (previous) {
                if (previous.sourcePath !== update.sourcePath
                    || previous.targetPath !== update.targetPath
                    || previous.subsong !== update.subsong) {
                    throw new Error('El índice ' + originalIndex + ' aparece asociado a varios archivos en la transacción.');
                }
                return;
            }
            byIndex.set(originalIndex, update);
        });
    });

    return Array.from(byIndex.values()).sort((left, right) => {
        if (left.missing !== right.missing) return left.missing ? 1 : -1;
        if (left.missing) return left.originalIndex - right.originalIndex;
        return right.index - left.index;
    });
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
    const readPlaylistSnapshot = options.readPlaylistSnapshot;
    const originalPlaylistTrackCount = Number(options.originalPlaylistTrackCount);
    let completed = updates.filter((candidate) => candidate.inserted).length;
    const completedIndices = new Set(
        updates.filter((candidate) => candidate.inserted).map((candidate) => candidate.originalIndex)
    );
    let nextUpdateIndex = 0;
    let pendingMissingOriginalIndices = [];

    const lowerBoundMissingIndex = (target) => {
        let low = 0;
        let high = pendingMissingOriginalIndices.length;
        while (low < high) {
            const middle = Math.floor((low + high) / 2);
            if (pendingMissingOriginalIndices[middle] < target) low = middle + 1;
            else high = middle;
        }
        return low;
    };

    const rebuildPendingMissingIndices = () => {
        pendingMissingOriginalIndices = updates
            .filter((candidate) => candidate.missing && candidate.inserted !== true)
            .map((candidate) => Number(candidate.originalIndex))
            .filter((index) => Number.isInteger(index) && index >= 0)
            .sort((left, right) => left - right);
    };

    const addPendingMissingIndex = (update) => {
        const target = Number(update.originalIndex);
        if (!Number.isInteger(target) || target < 0) return;
        const position = lowerBoundMissingIndex(target);
        if (pendingMissingOriginalIndices[position] !== target) {
            pendingMissingOriginalIndices.splice(position, 0, target);
        }
    };

    const removePendingMissingIndex = (update) => {
        const target = Number(update.originalIndex);
        const position = lowerBoundMissingIndex(target);
        if (pendingMissingOriginalIndices[position] === target) {
            pendingMissingOriginalIndices.splice(position, 1);
        }
    };

    rebuildPendingMissingIndices();

    const insertionIndexFor = (update) => {
        const pendingMissingBefore = lowerBoundMissingIndex(Number(update.originalIndex));
        return Math.max(0, Number(update.originalIndex) - pendingMissingBefore);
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

        rebuildPendingMissingIndices();
        for (const update of updates) {
            if (update.missing && !update.inserted) {
                update.index = insertionIndexFor(update);
            }
        }
        updates.sort((left, right) => {
            if (left.missing !== right.missing) return left.missing ? 1 : -1;
            if (left.missing) return left.originalIndex - right.originalIndex;
            return right.index - left.index;
        });
        contentVersion = String(snapshot.contentVersion);
        completedIndices.clear();
        updates.filter((candidate) => candidate.inserted).forEach((candidate) => {
            completedIndices.add(candidate.originalIndex);
        });
        completed = completedIndices.size;
        rebuildPendingMissingIndices();
        nextUpdateIndex = 0;
    };

    let reconciliationRounds = 0;
    while (true) {
        while (nextUpdateIndex < updates.length && updates[nextUpdateIndex].inserted) {
            nextUpdateIndex += 1;
        }
        if (nextUpdateIndex >= updates.length) break;
        reconciliationRounds += 1;
        if (reconciliationRounds > updates.length * 6) {
            const error = new Error(
                'La playlist siguió cambiando durante la sincronización; se detuvo el reintento para no modificar filas ajenas.'
            );
            error.code = 'ENUMERATION_PLAYLIST_STALE_RETRY_LIMIT';
            error.enumerationPlaylistUpdates = updates;
            error.enumerationPlaylistContentVersion = contentVersion;
            throw error;
        }

        const update = updates[nextUpdateIndex];
        const sourceKey = normalizeMediaPath(update.sourcePath);
        const targetKey = normalizeMediaPath(update.targetPath);

        let attempts = 0;
        while (!update.inserted && attempts < 4) {
            attempts += 1;

            if (!update.missing) {
                if (update.currentPath && update.currentPath !== sourceKey && update.currentPath !== targetKey) {
                    throw new Error('La fila ' + update.index + ' ya no apunta al origen ni al destino esperado.');
                }
                if (update.currentPath === targetKey) {
                    update.removed = true;
                    update.inserted = true;
                    update.missing = false;
                    removePendingMissingIndex(update);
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
                    addPendingMissingIndex(update);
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
                removePendingMissingIndex(update);
                update.contentVersion = contentVersion;
            } catch (error) {
                if (!isStalePlaylistTarget(error) || attempts >= 4) throw error;
                await reconcileAfterStaleTarget();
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

        if (!completedIndices.has(update.originalIndex)) {
            completedIndices.add(update.originalIndex);
            completed += 1;
        }
        notify(options.onProgress, {
            phase: 'updating-playlist',
            completed,
            total: updates.length,
            currentFile: update.targetPath,
            message: 'Fila actualizada'
        });
        if (completed % 4 === 0) await yieldToUi();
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

    if (typeof options.readPlaylistSnapshot === 'function'
        && Number.isInteger(Number(options.originalPlaylistTrackCount))) {
        const grouped = new Map();
        for (const entry of (Array.isArray(updates) ? updates : [])) {
            if (!entry) continue;
            const sourcePath = String(entry.sourcePath || '');
            const targetPath = String(entry.targetPath || '');
            const originalIndex = Number(entry.originalIndex ?? entry.index);
            if (!sourcePath || !targetPath || !Number.isInteger(originalIndex) || originalIndex < 0) continue;
            const key = normalizeMediaPath(sourcePath) + '|' + normalizeMediaPath(targetPath);
            const group = grouped.get(key) || {
                originalName: sourcePath,
                sourcePath: targetPath,
                targetPath: sourcePath,
                rows: []
            };
            group.rows.push({
                index: originalIndex,
                subsong: Number.isInteger(Number(entry.subsong)) ? Number(entry.subsong) : 0,
                handle: String(entry.handle || '')
            });
            grouped.set(key, group);
        }

        const inverseManifestItems = Array.from(grouped.values());
        if (inverseManifestItems.length === 0) return { restoredRows: 0 };
        const snapshot = await options.readPlaylistSnapshot();
        if (!snapshot || !Array.isArray(snapshot.tracks) || !snapshot.contentVersion) {
            throw new Error('No se pudo leer la playlist completa antes de restaurar las referencias.');
        }
        const resolved = resolveEnumerationPlaylistRows(
            inverseManifestItems,
            snapshot.tracks,
            {
                allowMissing: true,
                originalPlaylistTrackCount: Number(options.originalPlaylistTrackCount)
            }
        );
        const restored = await replaceEnumerationPlaylistRows(
            sdk,
            playlistRef,
            resolved.manifestItems,
            {
                contentVersion: snapshot.contentVersion,
                alreadyUpdatedIndices: resolved.alreadyUpdatedIndices,
                originalPlaylistTrackCount: Number(options.originalPlaylistTrackCount),
                readPlaylistSnapshot: options.readPlaylistSnapshot,
                onProgress: options.onProgress
            }
        );
        return { restoredRows: restored.length };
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
        if (completed % 4 === 0) await yieldToUi();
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
            if (completed % 4 === 0) await yieldToUi();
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
