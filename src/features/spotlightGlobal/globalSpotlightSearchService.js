import { getFooSdk } from '../../services/fooSdk.js';
import {
    getTrackDirectoryPath,
    isPathWithinRoot,
    normalizeDirectoryPath
} from '../../services/libraryFacets.js';
import { rankGlobalSpotlightItems } from '../playlistManager/spotlightSearch.js';

export const GLOBAL_SPOTLIGHT_DEFAULT_PAGE_SIZE = 100;
export const GLOBAL_SPOTLIGHT_MAX_PAGE_SIZE = 100;
export const GLOBAL_SPOTLIGHT_DEBOUNCE_MS = 200;
export const GLOBAL_SPOTLIGHT_CACHE_QUERY_LIMIT = 12;
export const GLOBAL_SPOTLIGHT_CACHE_PAGES_PER_QUERY = 2;

export const GLOBAL_SPOTLIGHT_LIBRARY_FIELDS = Object.freeze([
    'handle',
    'path',
    'absolutePath',
    'subsong',
    'title',
    'artist',
    'artists',
    'album',
    'albumArtist',
    'albumArtists',
    'date',
    'duration'
]);

const LIBRARY_EVENTS = Object.freeze([
    'library:initialized',
    'library:itemsAdded',
    'library:itemsRemoved',
    'library:itemsModified'
]);

const MAX_QUERY_LENGTH = 200;
const MAX_QUERY_TERMS = 12;
const LIBRARY_STATUS_TTL_MS = 5000;

function normalizeCacheKey(value) {
    return String(value || '')
        .normalize('NFC')
        .toLocaleLowerCase()
        .replace(/\s+/g, ' ')
        .trim();
}

export function parseGlobalSpotlightQuery(value) {
    const source = String(value ?? '')
        .replace(/[\u0000-\u001f\u007f]/g, ' ')
        .replace(/"/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

    if (!source) {
        return { query: '', cacheKey: '', terms: [], expression: '' };
    }
    if (source.length > MAX_QUERY_LENGTH) {
        throw new RangeError('La búsqueda supera el límite de ' + MAX_QUERY_LENGTH + ' caracteres.');
    }

    const terms = source.split(' ').filter(Boolean);
    if (terms.length > MAX_QUERY_TERMS) {
        throw new RangeError('La búsqueda admite hasta ' + MAX_QUERY_TERMS + ' términos.');
    }

    return {
        query: source,
        cacheKey: normalizeCacheKey(source),
        terms,
        expression: terms.map((term) => '* HAS "' + term + '"').join(' AND ')
    };
}

export function buildFoobarLibrarySearchQuery(value) {
    return parseGlobalSpotlightQuery(value).expression;
}

function normalizeString(value) {
    return typeof value === 'string' ? value.trim() : '';
}

function normalizeNumber(value, fallback = 0) {
    const number = Number(value);
    return Number.isFinite(number) ? number : fallback;
}

export function normalizeGlobalLibraryTrack(track, fallbackIndex = 0) {
    if (!track || typeof track !== 'object') {
        throw new TypeError('La Media Library devolvió una pista inválida.');
    }

    const handle = normalizeString(track.handle);
    if (!handle) {
        throw new Error('La Media Library devolvió una pista sin handle; no es seguro identificarla.');
    }

    const artists = Array.isArray(track.artists)
        ? track.artists.filter((value) => typeof value === 'string' && value.trim())
        : [];
    const albumArtists = Array.isArray(track.albumArtists)
        ? track.albumArtists.filter((value) => typeof value === 'string' && value.trim())
        : [];
    const index = Number(track.index);

    return {
        handle,
        path: normalizeString(track.path),
        absolutePath: normalizeString(track.absolutePath),
        subsong: Math.max(0, normalizeNumber(track.subsong, 0)),
        title: normalizeString(track.title),
        artist: normalizeString(track.artist) || artists.join(', '),
        artists,
        album: normalizeString(track.album),
        albumArtist: normalizeString(track.albumArtist) || albumArtists.join(', '),
        albumArtists,
        date: normalizeString(track.date),
        year: normalizeString(track.date),
        duration: Math.max(0, normalizeNumber(track.duration, 0)),
        libraryIndex: Number.isInteger(index) && index >= 0 ? index : fallbackIndex
    };
}

function createOtherLocation() {
    return {
        kind: 'other',
        directoryId: null,
        rootId: null,
        pathId: null,
        directoryPath: null,
        yearValue: null,
        yearLabel: null,
        subfolderValue: null,
        subfolderLabel: null
    };
}

export function classifyGlobalSpotlightLocation(track, directories, internalBasePath) {
    const catalog = Array.isArray(directories) ? directories : [];
    const rootPath = normalizeDirectoryPath(internalBasePath);
    if (!rootPath) return createOtherLocation();

    const directoryPath = getTrackDirectoryPath(track);
    const normalizedDirectoryPath = normalizeDirectoryPath(directoryPath);
    if (!normalizedDirectoryPath || !isPathWithinRoot(normalizedDirectoryPath, rootPath)) {
        return createOtherLocation();
    }

    const directory = catalog.find((candidate) => (
        normalizeDirectoryPath(candidate?.absolutePath) === normalizedDirectoryPath
    ));
    if (!directory) return createOtherLocation();

    return {
        kind: 'yearbook',
        directoryId: directory.id ?? null,
        rootId: directory.rootId ?? null,
        pathId: directory.pathId ?? null,
        directoryPath: normalizeString(directory.absolutePath) || directoryPath,
        yearValue: directory.yearValue ?? null,
        yearLabel: directory.yearLabel ?? null,
        subfolderValue: directory.subfolderValue ?? null,
        subfolderLabel: directory.subfolderLabel ?? null
    };
}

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

function createStaleResult(query, offset, limit, revision) {
    return {
        status: 'stale',
        stale: true,
        query,
        items: [],
        total: 0,
        offset,
        limit,
        hasMore: false,
        fromCache: false,
        libraryRevision: revision
    };
}

function normalizePageSize(value) {
    const number = Number(value);
    if (!Number.isFinite(number) || number <= 0) {
        return GLOBAL_SPOTLIGHT_DEFAULT_PAGE_SIZE;
    }
    return Math.min(GLOBAL_SPOTLIGHT_MAX_PAGE_SIZE, Math.max(1, Math.floor(number)));
}

function normalizeOffset(value) {
    const number = Number(value);
    return Number.isFinite(number) ? Math.max(0, Math.floor(number)) : 0;
}

/**
 * Global Spotlight search service.
 *
 * The service never materializes the full Media Library. It requests one native
 * page at a time, ranks only the downloaded candidates, and returns hasMore so
 * the caller can request the next page.
 */
export function createGlobalSpotlightSearchService({
    getSdk = getFooSdk,
    getDirectories = () => [],
    getInternalBasePath = () => '',
    debounceMs = GLOBAL_SPOTLIGHT_DEBOUNCE_MS,
    pageSize = GLOBAL_SPOTLIGHT_DEFAULT_PAGE_SIZE,
    maxCachedQueries = GLOBAL_SPOTLIGHT_CACHE_QUERY_LIMIT,
    maxPagesPerQuery = GLOBAL_SPOTLIGHT_CACHE_PAGES_PER_QUERY,
    statusTtlMs = LIBRARY_STATUS_TTL_MS,
    now = () => Date.now()
} = {}) {
    const cache = new Map();
    let requestGeneration = 0;
    let libraryRevision = 0;
    let debounceTimer = null;
    let pendingDebounce = null;
    let attachedSdk = null;
    let unsubscribers = [];
    let libraryStatus = null;
    let libraryStatusAt = 0;

    const configuredPageSize = normalizePageSize(pageSize);
    const safeMaxCachedQueries = Math.max(1, Math.floor(Number(maxCachedQueries) || 1));
    const safeMaxPagesPerQuery = Math.max(1, Math.floor(Number(maxPagesPerQuery) || 1));
    const safeDebounceMs = Math.max(0, Number(debounceMs) || 0);

    function touchCacheEntry(key, entry) {
        cache.delete(key);
        cache.set(key, entry);
        while (cache.size > safeMaxCachedQueries) {
            const oldestKey = cache.keys().next().value;
            cache.delete(oldestKey);
        }
    }

    function resolveStaleDebounce() {
        if (debounceTimer !== null) {
            clearTimeout(debounceTimer);
            debounceTimer = null;
        }
        if (pendingDebounce) {
            pendingDebounce.resolve(createStaleResult(
                pendingDebounce.query,
                pendingDebounce.offset,
                pendingDebounce.limit,
                libraryRevision
            ));
            pendingDebounce = null;
        }
    }

    function invalidateCache() {
        libraryRevision += 1;
        requestGeneration += 1;
        cache.clear();
        libraryStatus = null;
        libraryStatusAt = 0;
        resolveStaleDebounce();
    }

    function attachLibraryEvents(sdk) {
        if (attachedSdk === sdk) return;

        unsubscribers.forEach((unsubscribe) => {
            try {
                unsubscribe();
            } catch {
                // A stale subscription must not prevent the new one from attaching.
            }
        });
        unsubscribers = [];
        attachedSdk = sdk;

        if (typeof sdk?.on !== 'function') return;

        LIBRARY_EVENTS.forEach((eventName) => {
            try {
                const unsubscribe = sdk.on(eventName, () => invalidateCache());
                if (typeof unsubscribe === 'function') unsubscribers.push(unsubscribe);
            } catch {
                // Search remains available on hosts that do not expose event subscriptions.
            }
        });
    }

    async function readLibraryStatus(sdk) {
        if (libraryStatus && now() - libraryStatusAt < statusTtlMs) {
            return libraryStatus;
        }
        if (typeof sdk?.library?.getStatus !== 'function') {
            throw new Error('El SDK no expone library.getStatus().');
        }

        const revisionBeforeRead = libraryRevision;
        const response = assertSuccess(
            await sdk.library.getStatus(),
            'library.getStatus'
        );
        const nextStatus = {
            enabled: response.enabled !== false,
            initialized: response.initialized !== false,
            itemCount: Math.max(0, normalizeNumber(response.itemCount ?? response.count, 0))
        };
        // Do not repopulate the status cache with a snapshot that raced a library event.
        if (revisionBeforeRead === libraryRevision) {
            libraryStatus = nextStatus;
            libraryStatusAt = now();
        }
        return nextStatus;
    }

    function getDirectoryContext(options) {
        const directories = Object.hasOwn(options, 'directories')
            ? options.directories
            : getDirectories();
        const internalBasePath = Object.hasOwn(options, 'internalBasePath')
            ? options.internalBasePath
            : getInternalBasePath();

        return {
            directories: Array.isArray(directories) ? directories : [],
            internalBasePath: normalizeString(internalBasePath)
        };
    }

    function createPageResult(page, parsed, options, offset, limit, fromCache) {
        const directoryContext = getDirectoryContext(options);
        const locatedItems = page.tracks.map((track) => ({
            ...track,
            location: classifyGlobalSpotlightLocation(
                track,
                directoryContext.directories,
                directoryContext.internalBasePath
            )
        }));
        const items = rankGlobalSpotlightItems(locatedItems, parsed.query);

        return {
            status: items.length > 0 ? 'ready' : 'empty',
            stale: false,
            query: parsed.query,
            items,
            total: page.total,
            offset,
            limit,
            hasMore: page.hasMore,
            fromCache,
            libraryRevision
        };
    }

    function readCachedPage(cacheKey, pageKey) {
        const entry = cache.get(cacheKey);
        if (!entry || !entry.pages.has(pageKey)) return null;
        touchCacheEntry(cacheKey, entry);
        return entry.pages.get(pageKey);
    }

    function writeCachedPage(cacheKey, pageKey, page) {
        const entry = cache.get(cacheKey) || { pages: new Map() };
        entry.pages.delete(pageKey);
        entry.pages.set(pageKey, page);
        while (entry.pages.size > safeMaxPagesPerQuery) {
            const oldestPageKey = entry.pages.keys().next().value;
            entry.pages.delete(oldestPageKey);
        }
        touchCacheEntry(cacheKey, entry);
    }

    async function executeSearch(parsed, searchOptions, offset, limit, generation) {
        const revisionAtStart = libraryRevision;
        const sdk = getSdk();
        attachLibraryEvents(sdk);

        const status = await readLibraryStatus(sdk);
        if (generation !== requestGeneration || revisionAtStart !== libraryRevision) {
            return createStaleResult(parsed.query, offset, limit, libraryRevision);
        }
        if (!status.enabled) {
            return {
                status: 'disabled',
                stale: false,
                query: parsed.query,
                items: [],
                total: 0,
                offset,
                limit,
                hasMore: false,
                fromCache: false,
                libraryRevision
            };
        }
        if (!status.initialized) {
            return {
                status: 'waiting',
                stale: false,
                query: parsed.query,
                items: [],
                total: 0,
                offset,
                limit,
                hasMore: false,
                fromCache: false,
                libraryRevision
            };
        }

        if (typeof sdk?.library?.search !== 'function') {
            throw new Error('El SDK no expone library.search().');
        }

        const response = assertSuccess(
            await sdk.library.search(parsed.expression, limit, {
                offset,
                fields: GLOBAL_SPOTLIGHT_LIBRARY_FIELDS.slice()
            }),
            'library.search'
        );

        if (generation !== requestGeneration || revisionAtStart !== libraryRevision) {
            return createStaleResult(parsed.query, offset, limit, libraryRevision);
        }

        const rawTracks = Array.isArray(response.tracks) ? response.tracks : [];
        const tracks = rawTracks.map((track, index) => (
            normalizeGlobalLibraryTrack(track, offset + index)
        ));
        const total = Math.max(0, normalizeNumber(response.total, offset + tracks.length));
        const hasMore = typeof response.hasMore === 'boolean'
            ? response.hasMore
            : offset + tracks.length < total;
        const page = { tracks, total, hasMore };

        writeCachedPage(parsed.cacheKey, String(offset) + ':' + String(limit), page);
        return createPageResult(page, parsed, searchOptions, offset, limit, false);
    }

    function search(query, options = {}) {
        const searchOptions = options && typeof options === 'object' && !Array.isArray(options)
            ? options
            : {};
        const parsed = parseGlobalSpotlightQuery(query);
        const offset = normalizeOffset(searchOptions.offset);
        const limit = normalizePageSize(searchOptions.limit ?? configuredPageSize);
        const generation = ++requestGeneration;

        resolveStaleDebounce();

        if (parsed.terms.length === 0) {
            return Promise.resolve({
                status: 'idle',
                stale: false,
                query: '',
                items: [],
                total: 0,
                offset,
                limit,
                hasMore: false,
                fromCache: false,
                libraryRevision
            });
        }

        const pageKey = String(offset) + ':' + String(limit);
        const cachedPage = readCachedPage(parsed.cacheKey, pageKey);
        if (cachedPage) {
            return Promise.resolve(createPageResult(
                cachedPage,
                parsed,
                searchOptions,
                offset,
                limit,
                true
            ));
        }

        return new Promise((resolve, reject) => {
            pendingDebounce = { resolve, reject, query: parsed.query, offset, limit, generation };
            debounceTimer = setTimeout(async () => {
                const pending = pendingDebounce;
                if (!pending || pending.generation !== generation) return;
                pendingDebounce = null;
                debounceTimer = null;

                try {
                    const result = await executeSearch(parsed, searchOptions, offset, limit, generation);
                    resolve(result);
                } catch (error) {
                    reject(error);
                }
            }, safeDebounceMs);
        });
    }

    function cancel() {
        requestGeneration += 1;
        resolveStaleDebounce();
    }

    function dispose() {
        cancel();
        unsubscribers.forEach((unsubscribe) => {
            try {
                unsubscribe();
            } catch {
                // Ignore subscription teardown failures.
            }
        });
        unsubscribers = [];
        attachedSdk = null;
        cache.clear();
        libraryStatus = null;
        libraryStatusAt = 0;
    }

    function getSnapshot() {
        let cachedPageCount = 0;
        cache.forEach((entry) => {
            cachedPageCount += entry.pages.size;
        });
        return Object.freeze({
            libraryRevision,
            cachedQueryCount: cache.size,
            cachedPageCount,
            debouncePending: debounceTimer !== null
        });
    }

    return Object.freeze({
        search,
        cancel,
        dispose,
        invalidateCache,
        getSnapshot
    });
}
