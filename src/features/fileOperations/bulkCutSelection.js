import { normalizeMediaPath, getNativeFileNameParts, stripSubsongSuffix } from './fileName.js';
import {
    collectPlaylistPhysicalFileRows,
    getPlaylistPhysicalPath,
    normalizePlaylistSubsong
} from '../playlist/playlistFileReferences.js';

function createSelectionError(message, code) {
    const error = new Error(message);
    error.name = 'BulkCutSelectionError';
    error.code = code;
    return error;
}

function snapshotRow(row) {
    return Object.freeze({
        index: Number(row.index),
        handle: String(row.handle || ''),
        path: String(row.path || ''),
        absolutePath: String(row.absolutePath || ''),
        subsong: normalizePlaylistSubsong(row.subsong)
    });
}

/**
 * Captures a stable Cut Selection snapshot and groups logical playlist rows by
 * physical Windows file. Each physical file is represented once, while all
 * playlist rows that reference it remain available for later reconciliation.
 *
 * This function performs no filesystem or playlist mutations.
 */
export function buildBulkCutSelectionSnapshot({
    selectedRows,
    playlistItems,
    playlistGuid,
    playlistIndex,
    playlistName = ''
} = {}) {
    if (!Array.isArray(selectedRows) || selectedRows.length < 2) {
        throw createSelectionError(
            'Cut Selection requiere al menos dos filas seleccionadas.',
            'BULK_CUT_SELECTION_TOO_SMALL'
        );
    }
    if (!Array.isArray(playlistItems)) {
        throw createSelectionError(
            'No se pudo obtener la instantánea actual de la playlist.',
            'BULK_CUT_PLAYLIST_SNAPSHOT_UNAVAILABLE'
        );
    }
    if (!String(playlistGuid || '').trim()
        || !Number.isInteger(Number(playlistIndex))
        || Number(playlistIndex) < 0) {
        throw createSelectionError(
            'No se pudo identificar la playlist de origen.',
            'BULK_CUT_PLAYLIST_IDENTITY_UNAVAILABLE'
        );
    }

    const groups = new Map();
    const selectedSnapshot = [];

    for (const row of selectedRows) {
        const index = Number(row?.index);
        const sourceValue = String(row?.absolutePath || row?.path || '').trim();
        const sourcePath = stripSubsongSuffix(sourceValue);
        const physicalPath = getPlaylistPhysicalPath(row) || sourcePath;
        const isLocalWindowsPath = /^[a-z]:[\\/]/i.test(sourcePath)
            || /^\\\\/.test(sourcePath);

        if (!Number.isSafeInteger(index) || index < 0) {
            throw createSelectionError(
                'Una fila seleccionada no tiene un índice válido de playlist.',
                'BULK_CUT_ROW_INDEX_UNAVAILABLE'
            );
        }
        if (!isLocalWindowsPath || !physicalPath) {
            throw createSelectionError(
                'La fila ' + index + ' no corresponde a un archivo local de Windows.',
                'BULK_CUT_NON_LOCAL_SOURCE'
            );
        }

        let parts;
        try {
            parts = getNativeFileNameParts(physicalPath);
        } catch (failure) {
            throw createSelectionError(
                'No se pudo identificar el archivo de la fila ' + index + ': '
                    + (failure?.message || String(failure)),
                'BULK_CUT_SOURCE_PATH_INVALID'
            );
        }

        const normalizedPath = normalizeMediaPath(parts.nativePath);
        if (!normalizedPath) {
            throw createSelectionError(
                'No se pudo normalizar la ruta física de la fila ' + index + '.',
                'BULK_CUT_SOURCE_PATH_INVALID'
            );
        }

        const rowSnapshot = snapshotRow({
            ...row,
            index,
            path: row?.path || sourcePath,
            absolutePath: row?.absolutePath || sourcePath
        });
        selectedSnapshot.push(rowSnapshot);

        const existing = groups.get(normalizedPath);
        if (existing) {
            existing.selectedRows.push(rowSnapshot);
        } else {
            groups.set(normalizedPath, {
                key: normalizedPath,
                path: parts.nativePath,
                normalizedPath,
                fileName: parts.fileName,
                extension: parts.extension,
                selectedRows: [rowSnapshot]
            });
        }
    }

    const files = Array.from(groups.values()).map((group) => {
        const playlistRows = collectPlaylistPhysicalFileRows(playlistItems, group.path);
        if (playlistRows.length === 0) {
            throw createSelectionError(
                'El archivo ' + group.fileName + ' ya no aparece en la instantánea de la playlist.',
                'BULK_CUT_SOURCE_ROW_MISSING'
            );
        }

        const playlistRowByIndex = new Map(playlistRows.map((row) => [row.index, row]));
        for (const selectedRow of group.selectedRows) {
            const currentRow = playlistRowByIndex.get(selectedRow.index);
            if (!currentRow
                || currentRow.subsong !== selectedRow.subsong
                || (selectedRow.handle && currentRow.handle
                    && selectedRow.handle !== currentRow.handle)) {
                throw createSelectionError(
                    'La fila ' + selectedRow.index + ' cambió desde que se obtuvo la selección.',
                    'BULK_CUT_SELECTION_STALE'
                );
            }
        }

        return Object.freeze({
            key: group.key,
            path: group.path,
            normalizedPath: group.normalizedPath,
            fileName: group.fileName,
            extension: group.extension,
            selectedRows: Object.freeze(group.selectedRows.slice()),
            playlistRows: Object.freeze(playlistRows.map((row) => Object.freeze({ ...row }))),
            representativeIndex: playlistRows[0].index,
            volumeIdentity: '',
            volumeError: ''
        });
    });

    return Object.freeze({
        version: 1,
        playlistGuid: String(playlistGuid),
        playlistIndex: Number(playlistIndex),
        playlistName: String(playlistName || ''),
        selectedRowCount: selectedSnapshot.length,
        fileCount: files.length,
        selectedRows: Object.freeze(selectedSnapshot),
        files: Object.freeze(files)
    });
}
