import { shouldExcludeTrackForSubsongFilter } from '../features/playlist/subsongFilter.js';

const PLAYLIST_NAME = 'Library Viewer Selection';
const DIRECTORY_TRACKS_CONCURRENCY = 5;
const LIBRARY_QUERY_FIELDS = Object.freeze(['handle', 'path', 'absolutePath', 'subsong']);
const EMPTY_YEAR = '__CRAYONSHELL_EMPTY_YEAR__';
const EMPTY_SUBFOLDER = '__CRAYONSHELL_EMPTY_SUBFOLDER__';

function assertSuccess(response, operation) {
    if (!response) {
        throw new Error(operation + ' no devolvió una respuesta.');
    }
    if (response.success === false) {
        const error = new Error(response.error || (operation + ' falló.'));
        error.code = response.code || 'UNKNOWN_ERROR';
        error.details = response.details;
        throw error;
    }
    return response;
}

function directoryKey(rootId, pathId) {
    return String(rootId) + '::' + String(pathId || '');
}

function splitNativePath(value) {
    return String(value || '')
        .replace(/^file:\/\//i, '')
        .replace(/\//g, '\\')
        .split(/\\+/)
        .filter(Boolean);
}

/**
 * The tree API gives us the directory containing the files, without a filename.
 * In a file path, $directory(path,1) returns that directory; when the filename
 * is already removed, the same directory is the final path segment. Therefore
 * n=1 maps to parts.length-1, n=3 to parts.length-3.
 */
function directoryComponent(absoluteDirectoryPath, levelsUp) {
    const parts = splitNativePath(absoluteDirectoryPath);
    const index = parts.length - levelsUp;
    return index >= 0 ? parts[index] : '';
}

function createFacetDirectory(node, directTrackCount) {
    const year = directoryComponent(node.absolutePath, 3);
    const subfolder = directoryComponent(node.absolutePath, 1);

    return {
        id: directoryKey(node.rootId, node.pathId),
        rootId: node.rootId,
        pathId: node.pathId || '',
        absolutePath: node.absolutePath,
        yearValue: year || EMPTY_YEAR,
        yearLabel: year || '(Sin año)',
        subfolderValue: subfolder || EMPTY_SUBFOLDER,
        subfolderLabel: subfolder || '(Sin subcarpeta)',
        trackCount: directTrackCount
    };
}

async function mapWithConcurrency(items, limit, mapper) {
    const source = Array.isArray(items) ? items : [];
    const results = new Array(source.length);
    let cursor = 0;

    const workerCount = Math.min(Math.max(1, limit), source.length);
    await Promise.all(Array.from({ length: workerCount }, async () => {
        while (cursor < source.length) {
            const index = cursor;
            cursor += 1;
            results[index] = await mapper(source[index], index);
        }
    }));

    return results;
}

export async function buildLibraryFacetTree(sdk, options = {}) {
    const { signal, onProgress } = options;

    if (typeof sdk.library?.getRoots !== 'function') {
        throw new Error('El SDK no expone fb.library.getRoots().');
    }
    if (typeof sdk.library?.enumerateTree !== 'function') {
        throw new Error('El SDK no expone fb.library.enumerateTree().');
    }

    const rootsResponse = assertSuccess(
        await sdk.library.getRoots(),
        'library.getRoots'
    );

    if (rootsResponse.enabled === false) {
        return {
            directories: [],
            totalTracks: 0,
            skippedTracks: 0,
            fromCache: false
        };
    }

    const nodes = new Map();
    let visited = 0;
    const roots = Array.isArray(rootsResponse.roots) ? rootsResponse.roots : [];

    for (const root of roots) {
        if (signal?.aborted) {
            throw new DOMException('La consulta del árbol fue cancelada.', 'AbortError');
        }

        const rootNode = {
            id: directoryKey(root.id, ''),
            rootId: root.id,
            pathId: '',
            parentPathId: null,
            absolutePath: root.absolutePath,
            trackCount: Math.max(0, Number(root.trackCount) || 0)
        };
        nodes.set(rootNode.id, rootNode);

        for await (const batch of sdk.library.enumerateTree({
            rootId: root.id,
            strategy: 'bfs',
            includeFiles: false,
            signal,
            onProgress(info) {
                if (signal?.aborted) return;
                onProgress?.({
                    visited: visited + (Number(info?.visited) || 0),
                    pending: Number(info?.pending) || 0
                });
            }
        })) {
            if (signal?.aborted) {
                throw new DOMException('La consulta del árbol fue cancelada.', 'AbortError');
            }
            if (batch?.success === false) {
                throw new Error(batch.error || 'No se pudo consultar una carpeta de la Media Library.');
            }

            const children = Array.isArray(batch?.directories) ? batch.directories : [];
            children.forEach((directory) => {
                const node = {
                    id: directoryKey(directory.rootId || root.id, directory.pathId),
                    rootId: directory.rootId || root.id,
                    pathId: directory.pathId || '',
                    parentPathId: directory.parentPathId || '',
                    absolutePath: directory.absolutePath,
                    trackCount: Math.max(0, Number(directory.trackCount) || 0)
                };
                nodes.set(node.id, node);
            });

            visited += 1;
            onProgress?.({ visited, pending: Number(batch?.pending) || 0 });
        }
    }

    // trackCount is cumulative for a folder and all descendants. Subtract the
    // immediate children's cumulative counts to get files directly in it.
    const childTrackCounts = new Map();
    nodes.forEach((node) => {
        if (node.parentPathId === null) return;
        const parentKey = directoryKey(node.rootId, node.parentPathId);
        childTrackCounts.set(
            parentKey,
            (childTrackCounts.get(parentKey) || 0) + node.trackCount
        );
    });

    const directories = [];
    let totalTracks = 0;

    nodes.forEach((node) => {
        const directTrackCount = Math.max(
            0,
            node.trackCount - (childTrackCounts.get(node.id) || 0)
        );
        if (directTrackCount === 0 || !node.absolutePath) return;

        directories.push(createFacetDirectory(node, directTrackCount));
        totalTracks += directTrackCount;
    });

    directories.sort((left, right) => left.absolutePath.localeCompare(
        right.absolutePath,
        'es',
        { sensitivity: 'base', numeric: true }
    ));

    return {
        directories,
        totalTracks,
        skippedTracks: Math.max(0, Number(rootsResponse.skippedTracks) || 0),
        fromCache: !!rootsResponse.fromCache
    };
}


export function normalizeDirectoryPath(value) {
    let path = String(value || '');
    if (/^file:\/\//i.test(path)) {
        path = path.replace(/^file:\/\//i, '');
        if (/^\/[a-z]:[\\/]/i.test(path)) path = path.slice(1);
    }
    return path.replace(/\//g, '\\').replace(/[\\]+$/, '').toLocaleLowerCase('en-US');
}

/** Returns true only for the root itself or a child path separated by a directory boundary. */
export function isPathWithinRoot(candidatePath, rootPath) {
    const candidate = normalizeDirectoryPath(candidatePath);
    const root = normalizeDirectoryPath(rootPath);
    if (!candidate || !root) return false;
    return candidate === root || candidate.startsWith(root + '\\');
}


export function getTrackDirectoryPath(track) {
    const path = String(track?.absolutePath || track?.path || '')
        .replace(/\//g, '\\');
    const separator = path.lastIndexOf('\\');
    return separator >= 0 ? path.slice(0, separator) : '';
}

function buildMediaLibraryPathQuery(directories) {
    const paths = Array.from(new Set(directories
        .map((directory) => String(directory.absolutePath || '').replace(/\//g, '\\').replace(/[\\]+$/, ''))
        .filter(Boolean)));

    if (paths.some((path) => path.includes('"'))) {
        throw new Error('Una ruta contiene comillas y no se puede expresar de forma segura en la consulta de Media Library.');
    }

    return paths.map((path) => '(%path% HAS "' + path + '")').join(' OR ');
}

async function readMediaLibraryTracks(sdk, directories) {
    if (typeof sdk.library?.query !== 'function') {
        throw new Error('El SDK no expone fb.library.query(); no se puede usar el modo de índice de Media Library.');
    }

    const selectedPaths = new Set(directories
        .map((directory) => normalizeDirectoryPath(directory.absolutePath))
        .filter(Boolean));
    if (selectedPaths.size === 0) return [];

    const query = buildMediaLibraryPathQuery(directories);
    if (!query) return [];

    const expectedTrackCount = directories.reduce(
        (total, directory) => total + Math.max(0, Number(directory.trackCount) || 0),
        0
    );
    let response = assertSuccess(
        await sdk.library.query(
            query,
            '%path_sort%',
            Math.max(1, expectedTrackCount),
            LIBRARY_QUERY_FIELDS
        ),
        'library.query'
    );
    let tracks = Array.isArray(response.tracks) ? response.tracks : [];
    const total = Math.max(0, Number(response.total) || tracks.length);

    // HAS can return paths containing the same words in another location.
    // Read the complete candidate set before filtering to exact parent folders.
    if (total > tracks.length) {
        response = assertSuccess(
            await sdk.library.query(query, '%path_sort%', total, LIBRARY_QUERY_FIELDS),
            'library.query'
        );
        tracks = Array.isArray(response.tracks) ? response.tracks : [];
    }

    return tracks.filter((track) => (
        selectedPaths.has(normalizeDirectoryPath(getTrackDirectoryPath(track)))
    ));
}

async function readDirectoryTracks(sdk, directory) {
    const response = assertSuccess(
        await sdk.library.browseTree({
            rootId: directory.rootId,
            pathId: directory.pathId,
            includeFiles: true,
            recursiveFiles: false
        }),
        'library.browseTree'
    );

    return Array.isArray(response.files) ? response.files : [];
}

async function findSelectionPlaylist(sdk) {
    const response = assertSuccess(
        await sdk.playlist.getAll(),
        'playlist.getAll'
    );
    const expectedName = PLAYLIST_NAME.toLocaleLowerCase('es-MX');

    return (Array.isArray(response.playlists) ? response.playlists : [])
        .find((playlist) => String(playlist.name || '').trim().toLocaleLowerCase('es-MX') === expectedName)
        || null;
}

async function getOrCreateSelectionPlaylist(sdk) {
    let target = await findSelectionPlaylist(sdk);
    if (!target) {
        assertSuccess(
            await sdk.playlist.create(PLAYLIST_NAME),
            'playlist.create'
        );
        target = await findSelectionPlaylist(sdk);
    }

    if (!target) {
        throw new Error('No se pudo crear la playlist "' + PLAYLIST_NAME + '".');
    }
    if (target.isLocked) {
        throw new Error('La playlist "' + PLAYLIST_NAME + '" está bloqueada.');
    }
    if (target.isAutoplaylist) {
        throw new Error('La playlist "' + PLAYLIST_NAME + '" es una autoplaylist y no se puede rellenar manualmente.');
    }

    const playlistRef = target.guid || target.index;
    if (playlistRef === undefined || playlistRef === null) {
        throw new Error('No se pudo identificar la playlist "' + PLAYLIST_NAME + '".');
    }
    return playlistRef;
}

export function getSelectionPlaylistPlaybackDecision({
    targetPlaylist,
    playingPlaylist,
    playbackState
} = {}) {
    const state = String(playbackState?.state || '').toLowerCase();
    if (state === 'stopped') {
        return { deferred: false, reason: '' };
    }
    if (state !== 'playing' && state !== 'paused') {
        return {
            deferred: true,
            reason: 'No se pudo confirmar que la reproducción esté detenida; se conserva la playlist sin modificar.'
        };
    }
    if (playingPlaylist?.found === false) {
        return { deferred: false, reason: '' };
    }
    if (playingPlaylist?.found !== true) {
        return {
            deferred: true,
            reason: 'No se pudo identificar la playlist de reproducción; se aplaza la reconstrucción por seguridad.'
        };
    }

    const targetGuid = String(targetPlaylist?.guid || '').trim().toLowerCase();
    const playingGuid = String(playingPlaylist?.playlistGuid || playingPlaylist?.guid || '')
        .trim()
        .toLowerCase();
    let samePlaylist = null;

    if (targetGuid && playingGuid) {
        samePlaylist = targetGuid === playingGuid;
    } else {
        const targetIndex = Number(targetPlaylist?.index);
        const playingIndexValue = playingPlaylist?.playlist ?? playingPlaylist?.index;
        const playingIndex = Number(playingIndexValue);
        if (Number.isInteger(targetIndex) && targetIndex >= 0
            && Number.isInteger(playingIndex) && playingIndex >= 0) {
            samePlaylist = targetIndex === playingIndex;
        }
    }

    if (samePlaylist === false) {
        return { deferred: false, reason: '' };
    }
    if (samePlaylist === true) {
        return {
            deferred: true,
            reason: 'Library Viewer Selection es la playlist de reproducción y se mantiene intacta hasta que foobar2000 detenga la reproducción.'
        };
    }

    return {
        deferred: true,
        reason: 'No se pudo comparar la identidad de la playlist en reproducción; se aplaza la reconstrucción para no perder la ubicación de la pista activa.'
    };
}

async function getSelectionPlaylistPlaybackDecisionFromSdk(sdk, targetPlaylist) {
    const player = sdk.player || {};
    if (typeof player.getPlayingPlaylist !== 'function'
        || typeof player.getState !== 'function') {
        return {
            deferred: true,
            reason: 'El SDK no expone getPlayingPlaylist/getState; no se modificará una playlist cuyo estado de reproducción no se pueda comprobar.'
        };
    }

    const [playingPlaylist, playbackState] = await Promise.all([
        player.getPlayingPlaylist(),
        player.getState()
    ]);
    assertSuccess(playingPlaylist, 'player.getPlayingPlaylist');
    assertSuccess(playbackState, 'player.getState');

    return getSelectionPlaylistPlaybackDecision({
        targetPlaylist,
        playingPlaylist,
        playbackState
    });
}

function getPlaylistTrackIdentity(track) {
    const path = String(track?.path || track?.absolutePath || '');
    if (!path) return '';
    if (track?.handle) return String(track.handle);

    const rawSubsong = Number(track?.subsong);
    const subsong = Number.isFinite(rawSubsong) && rawSubsong > 0
        ? rawSubsong
        : 0;
    return path + '|subsong:' + subsong;
}

async function readPlaylistViewState(sdk, playlistRef) {
    const playlist = sdk.playlist || {};
    if (typeof playlist.getSelection !== 'function'
        || typeof playlist.getSelectedTracks !== 'function'
        || typeof playlist.getFocused !== 'function') {
        return {
            available: false,
            reason: 'El SDK no expone todas las operaciones para leer selección y foco.'
        };
    }

    try {
        const [selection, selectedTracks, focus] = await Promise.all([
            playlist.getSelection(playlistRef),
            playlist.getSelectedTracks(playlistRef),
            playlist.getFocused(playlistRef)
        ]);
        [selection, selectedTracks, focus].forEach((response, index) => {
            if (!response || response.success === false) {
                const operation = ['playlist.getSelection', 'playlist.getSelectedTracks', 'playlist.getFocused'][index];
                throw new Error(response?.error || operation + ' falló.');
            }
        });

        const selectionVersion = String(selection.contentVersion || '');
        const tracksVersion = String(selectedTracks.contentVersion || '');
        if (selectionVersion && tracksVersion && selectionVersion !== tracksVersion) {
            return {
                available: false,
                reason: 'La selección cambió mientras se leían sus identidades; no se restaurarán índices potencialmente obsoletos.'
            };
        }

        const selectedIndexes = new Set(
            (Array.isArray(selection.items) ? selection.items : [])
                .map(Number)
                .filter((index) => Number.isInteger(index) && index >= 0)
        );
        const selectedRows = Array.isArray(selectedTracks.tracks)
            ? selectedTracks.tracks.filter((track) => selectedIndexes.has(Number(track?.index)))
            : [];
        const selectedKeys = selectedRows
            .map(getPlaylistTrackIdentity)
            .filter(Boolean);

        const focusIndex = Number.isInteger(Number(focus.index))
            ? Number(focus.index)
            : -1;
        let focusedTrack = selectedRows.find((track) => Number(track.index) === focusIndex) || null;
        if (focusIndex >= 0 && !focusedTrack) {
            if (typeof playlist.getTracks !== 'function') {
                return {
                    available: false,
                    reason: 'No se pudo leer la identidad de la fila enfocada.'
                };
            }
            const focusedPage = await playlist.getTracks(playlistRef, focusIndex, 1);
            if (!focusedPage || focusedPage.success === false) {
                return {
                    available: false,
                    reason: focusedPage?.error || 'No se pudo leer la fila enfocada.'
                };
            }
            focusedTrack = (Array.isArray(focusedPage.tracks) ? focusedPage.tracks : [])[0] || null;
        }

        const focusKey = focusIndex >= 0 ? getPlaylistTrackIdentity(focusedTrack) : '';
        if (focusIndex >= 0 && !focusKey) {
            return {
                available: false,
                reason: 'La fila enfocada no tiene una identidad estable; se omitirá la restauración de vista.'
            };
        }

        if (selectedKeys.length !== selectedIndexes.size) {
            return {
                available: false,
                reason: 'No fue posible resolver todas las identidades seleccionadas; se omitirá la restauración por índice.'
            };
        }

        return {
            available: true,
            selectedKeys,
            focusKey,
            selectedCount: selectedKeys.length,
            hadFocus: focusIndex >= 0
        };
    } catch (failure) {
        return {
            available: false,
            reason: failure?.message || String(failure)
        };
    }
}

async function restorePlaylistViewState(sdk, playlistRef, snapshot, indexByIdentity) {
    if (!snapshot?.available) {
        return {
            selectionSnapshotAvailable: false,
            selectionRestoredCount: 0,
            selectionDroppedCount: 0,
            focusRestored: false,
            focusDropped: false,
            selectionRestoreError: snapshot?.reason || 'No se obtuvo una instantánea de selección y foco.'
        };
    }

    const playlist = sdk.playlist || {};
    if (typeof playlist.setSelection !== 'function' || typeof playlist.setFocused !== 'function') {
        return {
            selectionSnapshotAvailable: true,
            selectionRestoredCount: 0,
            selectionDroppedCount: snapshot.selectedCount,
            focusRestored: false,
            focusDropped: snapshot.hadFocus,
            selectionRestoreError: 'El SDK no expone las operaciones para restaurar selección y foco.'
        };
    }

    const selectedIndices = snapshot.selectedKeys
        .map((key) => indexByIdentity.get(key))
        .filter((index) => Number.isInteger(index));
    const selectionDroppedCount = snapshot.selectedKeys.length - selectedIndices.length;
    const focusIndex = snapshot.focusKey
        ? (indexByIdentity.has(snapshot.focusKey) ? indexByIdentity.get(snapshot.focusKey) : -1)
        : -1;
    const focusDropped = snapshot.hadFocus && focusIndex < 0;

    try {
        const selectionResult = await playlist.setSelection(playlistRef, selectedIndices, true);
        if (!selectionResult || selectionResult.success === false) {
            throw new Error(selectionResult?.error || 'No se pudo restaurar la selección de ReFacets.');
        }

        if (snapshot.hadFocus) {
            const focusResult = await playlist.setFocused(playlistRef, focusIndex);
            if (!focusResult || focusResult.success === false) {
                throw new Error(focusResult?.error || 'No se pudo restaurar el foco de ReFacets.');
            }
        }

        return {
            selectionSnapshotAvailable: true,
            selectionRestoredCount: selectedIndices.length,
            selectionDroppedCount,
            focusRestored: snapshot.hadFocus && focusIndex >= 0,
            focusDropped,
            selectionRestoreError: ''
        };
    } catch (failure) {
        return {
            selectionSnapshotAvailable: true,
            selectionRestoredCount: 0,
            selectionDroppedCount: snapshot.selectedKeys.length,
            focusRestored: false,
            focusDropped: snapshot.hadFocus,
            selectionRestoreError: failure?.message || String(failure)
        };
    }
}

export async function syncLibraryViewerSelection(sdk, directories, options = {}) {
    const source = Array.isArray(directories) ? directories : [];
    const shouldApply = typeof options.shouldApply === 'function'
        ? options.shouldApply
        : () => true;
    const accessMode = options.accessMode === 'media-library' ? 'media-library' : 'immediate';
    const filterSubsongs = options.filterSubsongs === true;

    const directoryFiles = accessMode === 'media-library'
        ? [await readMediaLibraryTracks(sdk, source)]
        : await mapWithConcurrency(
            source,
            DIRECTORY_TRACKS_CONCURRENCY,
            (directory) => readDirectoryTracks(sdk, directory)
        );

    if (!shouldApply()) return { stale: true, trackCount: 0 };

    const uniqueTracks = new Map();
    const excludedTrackKeys = new Set();
    directoryFiles.flat().forEach((track) => {
        const path = String(track?.path || '');
        if (!path) return;

        const subsong = Math.max(0, Number(track.subsong) || 0);
        const key = String(track.handle || (path + '|subsong:' + subsong));
        if (shouldExcludeTrackForSubsongFilter(track, filterSubsongs)) {
            excludedTrackKeys.add(key);
            return;
        }

        if (!uniqueTracks.has(key)) {
            uniqueTracks.set(key, {
                identity: key,
                index: Number.isFinite(Number(track.index)) ? Number(track.index) : Number.MAX_SAFE_INTEGER,
                path: accessMode === 'media-library'
                    ? String(track?.absolutePath || path)
                    : path,
                sortPath: String(track?.absolutePath || track?.path || path),
                subsong
            });
        }
    });
    const excludedSubsongCount = excludedTrackKeys.size;

    const orderedTracks = Array.from(uniqueTracks.values());
    if (accessMode === 'immediate') {
        orderedTracks.sort((left, right) => (
            left.sortPath.localeCompare(right.sortPath, 'en', {
                sensitivity: 'base',
                numeric: true
            }) || left.subsong - right.subsong
        ));
    }
    const handles = orderedTracks.map((track) => (
        track.subsong > 0
            ? { path: track.path, subsong: track.subsong }
            : track.path
    ));

    if (!shouldApply()) return { stale: true, trackCount: handles.length, excludedSubsongCount };

    const existingPlaylist = await findSelectionPlaylist(sdk);
    if (!existingPlaylist && handles.length === 0) {
        return { stale: false, trackCount: 0, excludedSubsongCount, updated: false };
    }

    if (existingPlaylist) {
        const playbackDecision = await getSelectionPlaylistPlaybackDecisionFromSdk(sdk, existingPlaylist);
        if (!shouldApply()) {
            return { stale: true, trackCount: handles.length, excludedSubsongCount };
        }
        if (playbackDecision.deferred) {
            return {
                stale: false,
                updated: false,
                deferredPlayback: true,
                reason: playbackDecision.reason,
                pendingTrackCount: handles.length,
                excludedSubsongCount
            };
        }
    }

    const playlistRef = await getOrCreateSelectionPlaylist(sdk);
    const viewStateSnapshot = existingPlaylist
        ? await readPlaylistViewState(sdk, playlistRef)
        : { available: true, selectedKeys: [], focusKey: '', selectedCount: 0, hadFocus: false };
    if (!shouldApply()) return { stale: true, trackCount: handles.length, excludedSubsongCount };

    assertSuccess(
        await sdk.playlist.clear(playlistRef),
        'playlist.clear'
    );

    if (handles.length > 0) {
        assertSuccess(
            await sdk.playlist.addHandles(playlistRef, handles),
            'playlist.addHandles'
        );
    }

    const indexByIdentity = new Map(
        orderedTracks.map((track, index) => [track.identity, index])
    );
    const viewState = await restorePlaylistViewState(
        sdk,
        playlistRef,
        viewStateSnapshot,
        indexByIdentity
    );

    return {
        stale: false,
        updated: true,
        trackCount: handles.length,
        excludedSubsongCount,
        ...viewState
    };
}

export const EMPTY_FACET_VALUES = Object.freeze({
    year: EMPTY_YEAR,
    subfolder: EMPTY_SUBFOLDER
});
