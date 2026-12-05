import { getFooSdk } from '../../services/fooSdk.js';
import { normalizeDirectoryPath } from '../../services/libraryFacets.js';

export const LIBRARY_VIEWER_SELECTION_PLAYLIST_NAME = 'Library Viewer Selection';
export const SPOTLIGHT_SEARCH_PLAYLIST_NAME = 'Spotlight Search';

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

function normalizeSubsong(value) {
    const number = Number(value);
    return Number.isFinite(number) && number >= 0 ? Math.floor(number) : 0;
}

function normalizeTrackIdentityPath(value) {
    return normalizeDirectoryPath(value).replace(/\\\\+/g, '\\\\');
}

export function resolvePlaylistTrackIndex(items, identity) {
    const rows = Array.isArray(items) ? items : [];
    if (!identity || typeof identity !== 'object') return -1;

    const handle = String(identity.handle || '').trim();
    const targetPath = normalizeTrackIdentityPath(identity.absolutePath || identity.path);
    const targetSubsong = normalizeSubsong(identity.subsong);

    if (!handle && !targetPath) return -1;

    const handleMatch = handle
        ? rows.find((item) => (
            String(item?.handle || '').trim() === handle
            && normalizeSubsong(item?.subsong) === targetSubsong
        ))
        : null;
    if (handleMatch && Number.isInteger(Number(handleMatch.index))) {
        return Number(handleMatch.index);
    }

    if (!targetPath) return -1;

    const pathMatch = rows.find((item) => (
        normalizeTrackIdentityPath(item?.absolutePath || item?.path) === targetPath
        && normalizeSubsong(item?.subsong) === targetSubsong
    ));

    return pathMatch && Number.isInteger(Number(pathMatch.index))
        ? Number(pathMatch.index)
        : -1;
}

export function createSpotlightNavigationService({ getSdk = getFooSdk } = {}) {
    let requestGeneration = 0;
    let updateQueue = Promise.resolve();

    async function getPlaylists(sdk) {
        const response = assertSuccess(
            await sdk.playlist.getAll(),
            'playlist.getAll'
        );
        return Array.isArray(response.playlists) ? response.playlists : [];
    }

    async function findPlaylistByName(name) {
        const normalizedName = String(name || '').trim().toLocaleLowerCase('en-US');
        if (!normalizedName) throw new TypeError('El nombre de playlist es obligatorio.');

        const playlists = await getPlaylists(getSdk());
        return playlists.find((playlist) => (
            String(playlist.name || '').trim().toLocaleLowerCase('en-US') === normalizedName
        )) || null;
    }

    async function findPlaylistGuidByName(name) {
        const playlist = await findPlaylistByName(name);
        if (!playlist) return null;
        const guid = String(playlist.guid || '').trim();
        return guid || null;
    }

    function setSpotlightSearchTrack(track, options = {}) {
        const source = track && typeof track === 'object' ? track : {};
        const shouldApply = typeof options.shouldApply === 'function'
            ? options.shouldApply
            : () => true;
        const generation = ++requestGeneration;

        const operation = async () => {
            const isCurrent = () => generation === requestGeneration && shouldApply();
            if (!isCurrent()) return { stale: true };

            const path = String(source.absolutePath || source.path || '').trim();
            const handle = String(source.handle || '').trim();
            if (!path || !handle) {
                throw new Error('El resultado global no contiene una ruta y un handle válidos.');
            }

            const sdk = getSdk();
            if (typeof sdk?.playlist?.getAll !== 'function'
                || typeof sdk?.playlist?.create !== 'function'
                || typeof sdk?.playlist?.clear !== 'function'
                || typeof sdk?.playlist?.addHandles !== 'function') {
                throw new Error('El SDK no expone las operaciones necesarias para la playlist Spotlight Search.');
            }

            let playlists = await getPlaylists(sdk);
            let target = playlists.find((playlist) => (
                String(playlist.name || '').trim().toLocaleLowerCase('en-US')
                    === SPOTLIGHT_SEARCH_PLAYLIST_NAME.toLocaleLowerCase('en-US')
            ));

            if (!target) {
                assertSuccess(
                    await sdk.playlist.create(SPOTLIGHT_SEARCH_PLAYLIST_NAME),
                    'playlist.create'
                );
                if (!isCurrent()) return { stale: true };
                playlists = await getPlaylists(sdk);
                target = playlists.find((playlist) => (
                    String(playlist.name || '').trim().toLocaleLowerCase('en-US')
                        === SPOTLIGHT_SEARCH_PLAYLIST_NAME.toLocaleLowerCase('en-US')
                ));
            }

            if (!target) {
                throw new Error('No se pudo localizar la playlist auxiliar Spotlight Search después de crearla.');
            }
            if (target.isLocked) {
                throw new Error('La playlist Spotlight Search está bloqueada.');
            }
            if (target.isAutoplaylist) {
                throw new Error('La playlist Spotlight Search es una autoplaylist y no se puede rellenar manualmente.');
            }

            const playlistGuid = String(target.guid || '').trim();
            if (!playlistGuid) {
                throw new Error('La playlist Spotlight Search no expone un GUID válido.');
            }
            if (!isCurrent()) return { stale: true };

            assertSuccess(
                await sdk.playlist.clear(playlistGuid),
                'playlist.clear'
            );
            if (!isCurrent()) return { stale: true };

            const subsong = normalizeSubsong(source.subsong);
            const handleInput = subsong > 0 ? { path, subsong } : path;
            assertSuccess(
                await sdk.playlist.addHandles(playlistGuid, [handleInput]),
                'playlist.addHandles'
            );
            if (!isCurrent()) return { stale: true };

            return {
                stale: false,
                playlistGuid,
                playlistName: SPOTLIGHT_SEARCH_PLAYLIST_NAME,
                trackCount: 1
            };
        };

        const queued = updateQueue.then(operation, operation);
        updateQueue = queued.catch(() => {});
        return queued;
    }

    function dispose() {
        requestGeneration += 1;
    }

    return Object.freeze({
        findPlaylistGuidByName,
        setSpotlightSearchTrack,
        dispose
    });
}
