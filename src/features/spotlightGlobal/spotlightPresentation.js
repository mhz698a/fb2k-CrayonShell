export const SPOTLIGHT_RESULT_WINDOW_SIZE = 80;

/**
 * Maps horizontal arrows to Spotlight scopes. When the search input owns
 * focus, only its caret boundaries switch scopes; otherwise the arrows keep
 * their normal text-editing behavior.
 */
export function getSpotlightScopeFromHorizontalArrow(currentScope, key, {
    isSearchInput = false,
    selectionStart = 0,
    selectionEnd = 0,
    valueLength = 0
} = {}) {
    if (key !== 'ArrowLeft' && key !== 'ArrowRight') return null;

    if (isSearchInput) {
        const start = Number.isFinite(Number(selectionStart))
            ? Number(selectionStart)
            : 0;
        const end = Number.isFinite(Number(selectionEnd))
            ? Number(selectionEnd)
            : start;
        const length = Math.max(0, Number(valueLength) || 0);

        if (start !== end) return null;
        if (key === 'ArrowLeft' && start !== 0) return null;
        if (key === 'ArrowRight' && end !== length) return null;
    }

    const nextScope = key === 'ArrowLeft' ? 'library' : 'playlist';
    return currentScope === nextScope ? null : nextScope;
}

export function getNextSpotlightActiveIndex(activeIndex, direction, resultCount) {
    const count = Math.max(0, Math.floor(Number(resultCount) || 0));
    if (count === 0) return 0;

    const current = Number.isFinite(Number(activeIndex))
        ? Math.max(0, Math.min(count - 1, Math.floor(Number(activeIndex))))
        : 0;
    const step = Number(direction) < 0 ? -1 : 1;
    return Math.max(0, Math.min(count - 1, current + step));
}

export function formatSpotlightDuration(value) {
    const seconds = Number(value);
    if (!Number.isFinite(seconds) || seconds <= 0) return '—';

    const total = Math.floor(seconds);
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    const remainder = total % 60;

    if (hours > 0) {
        return String(hours) + ':' + String(minutes).padStart(2, '0')
            + ':' + String(remainder).padStart(2, '0');
    }
    return String(minutes) + ':' + String(remainder).padStart(2, '0');
}

export function formatGlobalSpotlightTitle(item) {
    const title = String(item?.title || '').trim();
    if (title) return title;

    const path = String(item?.absolutePath || item?.path || '').replace(/\\/g, '/');
    const filename = path.split('/').filter(Boolean).at(-1);
    return filename || 'Pista sin título';
}

export function getGlobalSpotlightLocationLabel(item) {
    const location = item?.location;
    if (location?.kind === 'yearbook') {
        const year = String(location.yearLabel || location.yearValue || '').trim();
        const subfolder = String(location.subfolderLabel || location.subfolderValue || '').trim();
        return ['Yearbook', year, subfolder].filter(Boolean).join(' · ');
    }

    const directory = String(location?.directoryPath || '').trim();
    if (directory) return directory;

    const path = String(item?.absolutePath || item?.path || '').replace(/[\\/]+/g, '\\');
    const separator = path.lastIndexOf('\\');
    return separator >= 0 ? path.slice(0, separator) : 'Fuera de Yearbook';
}

export function formatGlobalSpotlightMetadata(item) {
    const artist = String(item?.artist || '').trim() || 'Artista desconocido';
    const album = String(item?.album || '').trim() || 'Álbum desconocido';
    return [artist, album, formatSpotlightDuration(item?.duration)].join(' · ');
}

export function getGlobalSpotlightResultKey(item) {
    const identity = String(item?.handle || item?.absolutePath || item?.path || '').trim();
    const subsong = Math.max(0, Number(item?.subsong) || 0);
    return identity + '::' + String(subsong);
}
