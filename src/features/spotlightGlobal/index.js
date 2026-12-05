export {
    GLOBAL_SPOTLIGHT_DEFAULT_PAGE_SIZE,
    GLOBAL_SPOTLIGHT_MAX_PAGE_SIZE,
    GLOBAL_SPOTLIGHT_DEBOUNCE_MS,
    GLOBAL_SPOTLIGHT_CACHE_QUERY_LIMIT,
    GLOBAL_SPOTLIGHT_CACHE_PAGES_PER_QUERY,
    GLOBAL_SPOTLIGHT_LIBRARY_FIELDS,
    buildFoobarLibrarySearchQuery,
    parseGlobalSpotlightQuery,
    normalizeGlobalLibraryTrack,
    classifyGlobalSpotlightLocation,
    createGlobalSpotlightSearchService
} from './globalSpotlightSearchService.js';

export {
    SPOTLIGHT_RESULT_WINDOW_SIZE,
    formatSpotlightDuration,
    formatGlobalSpotlightTitle,
    getGlobalSpotlightLocationLabel,
    formatGlobalSpotlightMetadata,
    getGlobalSpotlightResultKey
} from './spotlightPresentation.js';

export {
    LIBRARY_VIEWER_SELECTION_PLAYLIST_NAME,
    SPOTLIGHT_SEARCH_PLAYLIST_NAME,
    resolvePlaylistTrackIndex,
    createSpotlightNavigationService
} from './spotlightNavigationService.js';
