import assert from 'node:assert/strict';
import test from 'node:test';
import {
    buildFoobarLibrarySearchQuery,
    classifyGlobalSpotlightLocation,
    createGlobalSpotlightSearchService,
    normalizeGlobalLibraryTrack,
    parseGlobalSpotlightQuery
} from './globalSpotlightSearchService.js';

const YEARBOOK_ROOT = 'E:\\_Internal';
const YEARBOOK_DIRECTORY = {
    id: 'root::2026\\Person\\Album',
    rootId: YEARBOOK_ROOT,
    pathId: '2026\\Person\\Album',
    absolutePath: 'E:\\_Internal\\2026\\Person\\Album',
    yearValue: '2026',
    yearLabel: '2026',
    subfolderValue: 'Album',
    subfolderLabel: 'Album',
    trackCount: 3
};

function track(overrides = {}) {
    const path = 'E:\\_Internal\\2026\\Person\\Album\\Nemo.flac';
    return {
        handle: path,
        path,
        absolutePath: path,
        subsong: 0,
        index: 0,
        title: 'Nemo',
        artist: 'Nightwish',
        artists: ['Nightwish'],
        album: 'Once',
        albumArtist: 'Nightwish',
        albumArtists: ['Nightwish'],
        date: '2004',
        duration: 240,
        ...overrides
    };
}

function createSdk({ status, search } = {}) {
    const calls = [];
    const listeners = new Map();
    const sdk = {
        on(eventName, callback) {
            listeners.set(eventName, callback);
            return () => listeners.delete(eventName);
        },
        library: {
            async getStatus() {
                return status || {
                    success: true,
                    enabled: true,
                    initialized: true,
                    itemCount: 500
                };
            },
            async search(query, limit, options) {
                calls.push({ query, limit, options });
                if (search) return search(query, limit, options);
                return {
                    success: true,
                    tracks: [track()],
                    total: 1,
                    offset: options.offset,
                    limit,
                    hasMore: false
                };
            }
        }
    };
    return { sdk, calls, listeners };
}

test('global query builder creates quoted HAS clauses joined by AND', () => {
    assert.equal(
        buildFoobarLibrarySearchQuery('  Nightwish   Élan  '),
        '* HAS "Nightwish" AND * HAS "Élan"'
    );
});

test('global query builder neutralizes embedded quotes instead of allowing query syntax injection', () => {
    assert.equal(
        buildFoobarLibrarySearchQuery('Nemo " OR ALL'),
        '* HAS "Nemo" AND * HAS "OR" AND * HAS "ALL"'
    );
    assert.equal(buildFoobarLibrarySearchQuery('  '), '');
});

test('global query parser rejects excessive input instead of silently truncating it', () => {
    assert.throws(() => parseGlobalSpotlightQuery('x'.repeat(201)), /supera el límite/);
    assert.throws(() => parseGlobalSpotlightQuery('one two three four five six seven eight nine ten eleven twelve thirteen'), /hasta 12 términos/);
});

test('normalizes library metadata while preserving the stable handle and subsong', () => {
    const normalized = normalizeGlobalLibraryTrack(track({
        handle: 'E:\\Music\\album.cue|subsong:2',
        subsong: 2,
        artist: '',
        artists: ['Artist One', 'Artist Two'],
        albumArtist: '',
        albumArtists: ['Album Artist']
    }));

    assert.equal(normalized.handle, 'E:\\Music\\album.cue|subsong:2');
    assert.equal(normalized.subsong, 2);
    assert.equal(normalized.artist, 'Artist One, Artist Two');
    assert.equal(normalized.albumArtist, 'Album Artist');
    assert.equal(normalized.libraryIndex, 0);
});

test('requires a stable handle for every global search result', () => {
    assert.throws(
        () => normalizeGlobalLibraryTrack({ path: 'E:\\Music\\track.flac' }),
        /sin handle/
    );
});

test('classifies only exact directory matches within the configured Yearbook root', () => {
    const match = classifyGlobalSpotlightLocation(
        track(),
        [YEARBOOK_DIRECTORY],
        YEARBOOK_ROOT
    );
    assert.equal(match.kind, 'yearbook');
    assert.equal(match.yearValue, '2026');
    assert.equal(match.subfolderValue, 'Album');

    const sibling = classifyGlobalSpotlightLocation(
        track({ absolutePath: 'E:\\_InternalBackup\\2026\\Person\\Album\\Nemo.flac' }),
        [YEARBOOK_DIRECTORY],
        YEARBOOK_ROOT
    );
    assert.equal(sibling.kind, 'other');

    const unindexed = classifyGlobalSpotlightLocation(
        track({ absolutePath: 'E:\\_Internal\\2026\\Person\\Other Album\\Nemo.flac' }),
        [YEARBOOK_DIRECTORY],
        YEARBOOK_ROOT
    );
    assert.equal(unindexed.kind, 'other');
});

test('search uses library.search pagination, normalized fields and shared directory descriptors', async () => {
    const { sdk, calls } = createSdk();
    const service = createGlobalSpotlightSearchService({
        getSdk: () => sdk,
        getDirectories: () => [YEARBOOK_DIRECTORY],
        getInternalBasePath: () => YEARBOOK_ROOT,
        debounceMs: 0
    });

    const result = await service.search('Nightwish Nemo', { offset: 20, limit: 50 });

    assert.equal(calls.length, 1);
    assert.equal(calls[0].query, '* HAS "Nightwish" AND * HAS "Nemo"');
    assert.equal(calls[0].limit, 50);
    assert.equal(calls[0].options.offset, 20);
    assert.ok(calls[0].options.fields.includes('handle'));
    assert.ok(calls[0].options.fields.includes('absolutePath'));
    assert.equal(result.status, 'ready');
    assert.equal(result.offset, 20);
    assert.equal(result.total, 1);
    assert.equal(result.items[0].handle, YEARBOOK_DIRECTORY.absolutePath + '\\Nemo.flac');
    assert.equal(result.items[0].location.kind, 'yearbook');
    assert.equal(result.items[0].location.yearLabel, '2026');
    service.dispose();
});

test('limits native page size and reports hasMore for subsequent pages', async () => {
    const { sdk, calls } = createSdk({
        search: async (_query, limit, options) => ({
            success: true,
            tracks: [track()],
            total: 201,
            offset: options.offset,
            limit,
            hasMore: true
        })
    });
    const service = createGlobalSpotlightSearchService({
        getSdk: () => sdk,
        debounceMs: 0
    });

    const result = await service.search('Nemo', { limit: 500, offset: 100 });

    assert.equal(calls[0].limit, 100);
    assert.equal(calls[0].options.offset, 100);
    assert.equal(result.limit, 100);
    assert.equal(result.hasMore, true);
    assert.equal(result.total, 201);
    service.dispose();
});

test('caches recent query pages and invalidates them after a library event', async () => {
    const { sdk, calls, listeners } = createSdk();
    const service = createGlobalSpotlightSearchService({
        getSdk: () => sdk,
        debounceMs: 0
    });

    const first = await service.search('Nemo');
    const cached = await service.search('Nemo');
    assert.equal(first.fromCache, false);
    assert.equal(cached.fromCache, true);
    assert.equal(calls.length, 1);

    listeners.get('library:itemsModified')?.({ count: 1 });
    const refreshed = await service.search('Nemo');
    assert.equal(refreshed.fromCache, false);
    assert.equal(refreshed.libraryRevision, 1);
    assert.equal(calls.length, 2);
    service.dispose();
});

test('distinguishes a disabled library from an empty result set', async () => {
    const { sdk, calls } = createSdk({
        status: {
            success: true,
            enabled: false,
            initialized: false,
            itemCount: 0
        }
    });
    const service = createGlobalSpotlightSearchService({
        getSdk: () => sdk,
        debounceMs: 0
    });

    const result = await service.search('Nemo');
    assert.equal(result.status, 'disabled');
    assert.equal(result.items.length, 0);
    assert.equal(calls.length, 0);
    service.dispose();
});

test('discards an older native response after a newer query is submitted', async () => {
    const deferred = new Map();
    const started = new Map();
    const waiters = new Map();
    const { sdk } = createSdk({
        search: (query) => new Promise((resolve) => {
            deferred.set(query, resolve);
            started.get(query)?.();
            waiters.get(query)?.();
        })
    });
    const service = createGlobalSpotlightSearchService({
        getSdk: () => sdk,
        debounceMs: 0
    });

    function waitForCall(query) {
        if (deferred.has(query)) return Promise.resolve();
        return new Promise((resolve) => {
            started.set(query, resolve);
            waiters.set(query, resolve);
        });
    }

    const firstQuery = '* HAS "first"';
    const secondQuery = '* HAS "second"';
    const firstPromise = service.search('first');
    await waitForCall(firstQuery);

    const secondPromise = service.search('second');
    await waitForCall(secondQuery);

    deferred.get(firstQuery)({
        success: true,
        tracks: [track({ title: 'First result' })],
        total: 1,
        hasMore: false
    });
    const stale = await firstPromise;
    assert.equal(stale.status, 'stale');
    assert.equal(stale.items.length, 0);

    deferred.get(secondQuery)({
        success: true,
        tracks: [track({ title: 'Second' })],
        total: 1,
        hasMore: false
    });
    const current = await secondPromise;
    assert.equal(current.status, 'ready');
    assert.equal(current.items[0].title, 'Second result');
    service.dispose();
});

test('cancel resolves a pending debounce as stale and prevents a native call', async () => {
    const { sdk, calls } = createSdk();
    const service = createGlobalSpotlightSearchService({
        getSdk: () => sdk,
        debounceMs: 100
    });

    const pending = service.search('Nemo');
    service.cancel();
    const result = await pending;

    assert.equal(result.status, 'stale');
    assert.equal(calls.length, 0);
    service.dispose();
});


test('global fuzzy ranking keeps native matches that hit non-projected metadata fields', async () => {
    const { rankGlobalSpotlightItems } = await import('../playlistManager/spotlightSearch.js');
    const ranked = rankGlobalSpotlightItems([
        {
            handle: 'native-only',
            libraryIndex: 0,
            title: 'Different title',
            artist: 'Different artist',
            album: 'Different album'
        },
        {
            handle: 'title-hit',
            libraryIndex: 1,
            title: 'Ambient song',
            artist: 'Artist',
            album: 'Album'
        }
    ], 'Ambient');

    assert.deepEqual(ranked.map((item) => item.handle), ['title-hit', 'native-only']);
});
