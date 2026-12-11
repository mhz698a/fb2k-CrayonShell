import { normalizeMediaPath } from './fileName.js';
import {
    resolveEnumerationPlaylistRows,
    replaceEnumerationPlaylistRows
} from './enumerationPlaylistSync.js';

function getPlaylistItems(manifest) {
    return (Array.isArray(manifest?.items) ? manifest.items : []).map((item) => ({
        originalName: String(item.sourcePath || ''),
        sourcePath: String(item.sourcePath || ''),
        targetPath: String(item.destinationPath || ''),
        rows: (Array.isArray(item.playlistRows) ? item.playlistRows : []).map((row) => ({
            index: Number(row.index),
            handle: String(row.handle || ''),
            subsong: Number.isInteger(Number(row.subsong)) ? Number(row.subsong) : 0
        }))
    })).filter((item) => item.rows.length > 0);
}

function getOriginalPlaylistTrackCount(manifest) {
    const count = Number(manifest?.sourcePlaylistTrackCount);
    if (!Number.isInteger(count) || count < 0) {
        throw new Error('El manifiesto no conserva el número original de filas de la playlist; no se modificarán referencias.');
    }
    return count;
}

async function readSnapshot(options) {
    if (typeof options?.readPlaylistSnapshot !== 'function') {
        throw new Error('No se proporcionó una lectura completa y estable de la playlist.');
    }
    const snapshot = await options.readPlaylistSnapshot();
    if (!snapshot || !Array.isArray(snapshot.tracks) || !snapshot.contentVersion) {
        throw new Error('No se pudo obtener una instantánea completa de la playlist.');
    }
    return snapshot;
}

function assertPlaylist(manifest) {
    const guid = String(manifest?.sourcePlaylistGuid || '').trim();
    if (!guid) throw new Error('El manifiesto no conserva el GUID de la playlist original.');
    if (manifest.sourceIsLibraryViewer === true) {
        return { guid, skipped: true };
    }
    return { guid, skipped: false };
}

function verifyAllRows(items, pathField) {
    for (const item of items) {
        const expectedPath = normalizeMediaPath(item[pathField]);
        for (const row of item.rows) {
            if (row.missing || row.currentPath !== expectedPath) {
                throw new Error(
                    'La fila ' + row.index + ' no quedó sincronizada con '
                    + item[pathField] + '. La transacción requiere recuperación.'
                );
            }
        }
    }
}

/**
 * Updates every logical playlist row for each moved physical file. Each row is
 * reconciled by its old index, handle, path and subsong; stale indices are never
 * applied directly after filesystem changes.
 */
export async function synchronizeBulkCutPastePlaylist(sdk, manifest, options = {}) {
    const playlist = assertPlaylist(manifest);
    if (playlist.skipped) return { skipped: true, updates: [], manifestItems: [] };
    if (typeof sdk?.playlist?.removeTracks !== 'function'
        || typeof sdk?.playlist?.insertTracks !== 'function') {
        throw new Error('foo-webview-sdk no ofrece operaciones para sincronizar las filas de playlist.');
    }
    const expectedItems = getPlaylistItems(manifest);
    if (expectedItems.length === 0) {
        throw new Error('La transacción no conserva filas de playlist para sincronizar.');
    }
    const originalPlaylistTrackCount = getOriginalPlaylistTrackCount(manifest);
    const initial = await readSnapshot(options);
    const resolved = resolveEnumerationPlaylistRows(
        expectedItems,
        initial.tracks,
        { allowMissing: true, originalPlaylistTrackCount }
    );
    const updates = await replaceEnumerationPlaylistRows(
        sdk,
        playlist.guid,
        resolved.manifestItems,
        {
            contentVersion: initial.contentVersion,
            alreadyUpdatedIndices: resolved.alreadyUpdatedIndices,
            originalPlaylistTrackCount,
            readPlaylistSnapshot: options.readPlaylistSnapshot,
            onProgress: options.onProgress
        }
    );
    const verifiedSnapshot = await readSnapshot(options);
    const verified = resolveEnumerationPlaylistRows(
        expectedItems,
        verifiedSnapshot.tracks,
        { allowMissing: true, originalPlaylistTrackCount }
    );
    if (verified.missingRows.length > 0) {
        throw new Error('La playlist perdió una o más filas durante Cut/Paste masivo.');
    }
    verifyAllRows(verified.manifestItems, 'targetPath');
    return {
        skipped: false,
        playlistGuid: playlist.guid,
        updates,
        manifestItems: verified.manifestItems,
        snapshot: verifiedSnapshot,
        originalPlaylistTrackCount
    };
}

/**
 * Restores source playlist references after physical files have been returned
 * to their original paths. The operation is safe to retry after partial sync.
 */
export async function restoreBulkCutPastePlaylist(sdk, manifest, options = {}) {
    const playlist = assertPlaylist(manifest);
    if (playlist.skipped) return { skipped: true, updates: [], manifestItems: [] };
    const originalItems = getPlaylistItems(manifest);
    if (originalItems.length === 0) {
        throw new Error('La transacción no conserva filas de playlist para restaurar.');
    }
    const originalPlaylistTrackCount = getOriginalPlaylistTrackCount(manifest);
    const inverseItems = originalItems.map((item) => ({
        originalName: item.originalName,
        sourcePath: item.targetPath,
        targetPath: item.sourcePath,
        rows: item.rows
    }));
    const initial = await readSnapshot(options);
    const resolved = resolveEnumerationPlaylistRows(
        inverseItems,
        initial.tracks,
        { allowMissing: true, originalPlaylistTrackCount }
    );
    const updates = await replaceEnumerationPlaylistRows(
        sdk,
        playlist.guid,
        resolved.manifestItems,
        {
            contentVersion: initial.contentVersion,
            alreadyUpdatedIndices: resolved.alreadyUpdatedIndices,
            originalPlaylistTrackCount,
            readPlaylistSnapshot: options.readPlaylistSnapshot,
            onProgress: options.onProgress
        }
    );
    const verifiedSnapshot = await readSnapshot(options);
    const verified = resolveEnumerationPlaylistRows(
        originalItems,
        verifiedSnapshot.tracks,
        { allowMissing: true, originalPlaylistTrackCount }
    );
    if (verified.missingRows.length > 0) {
        throw new Error('La playlist perdió una o más filas al restaurar Cut/Paste masivo.');
    }
    verifyAllRows(verified.manifestItems, 'sourcePath');
    return {
        skipped: false,
        playlistGuid: playlist.guid,
        updates,
        manifestItems: verified.manifestItems,
        snapshot: verifiedSnapshot,
        originalPlaylistTrackCount
    };
}

export function getBulkCutPasteRestoredSelection(manifest, playlistUpdates = []) {
    const updatesByOriginalIndex = new Map(
        (Array.isArray(playlistUpdates) ? playlistUpdates : []).map((entry) => [
            Number(entry.originalIndex ?? entry.index),
            Number(entry.index)
        ])
    );
    const selected = new Set();
    const originalSelection = Array.isArray(manifest?.sourceSelectedIndices)
        ? manifest.sourceSelectedIndices
        : (Array.isArray(manifest?.items) ? manifest.items : []).flatMap((item) =>
            (Array.isArray(item.selectedRows) ? item.selectedRows : []).map((row) => row.index)
        );
    originalSelection.forEach((rawIndex) => {
        const originalIndex = Number(rawIndex);
        if (!Number.isInteger(originalIndex) || originalIndex < 0) return;
        const currentIndex = updatesByOriginalIndex.get(originalIndex);
        selected.add(Number.isInteger(currentIndex) && currentIndex >= 0 ? currentIndex : originalIndex);
    });
    const focusedOriginalIndex = Number(manifest?.sourceFocusedIndex);
    const focusedIndex = Number.isInteger(focusedOriginalIndex) && focusedOriginalIndex >= 0
        ? updatesByOriginalIndex.get(focusedOriginalIndex) ?? focusedOriginalIndex
        : -1;
    return Object.freeze({
        selectedIndices: Object.freeze(Array.from(selected).sort((left, right) => left - right)),
        focusedIndex
    });
}
