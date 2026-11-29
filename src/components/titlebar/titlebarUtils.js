export const CUSTOM_TITLEBAR_HEIGHT_CSS = 34;
export const CUSTOM_TITLEBAR_MIN_HEIGHT_PHYSICAL = 24;
export const CUSTOM_TITLEBAR_MAX_HEIGHT_PHYSICAL = 100;

export function isStandaloneWindowMode(info) {
    return Boolean(info)
        && info.success !== false
        && info.panelMode === false
        && info.mode === 'standalone';
}

export function getPhysicalTitlebarHeight(devicePixelRatio = 1) {
    const ratio = Number(devicePixelRatio);
    const scale = Number.isFinite(ratio) && ratio > 0 ? ratio : 1;
    return Math.max(
        CUSTOM_TITLEBAR_MIN_HEIGHT_PHYSICAL,
        Math.min(
            CUSTOM_TITLEBAR_MAX_HEIGHT_PHYSICAL,
            Math.round(CUSTOM_TITLEBAR_HEIGHT_CSS * scale)
        )
    );
}

function cleanCaptionPart(value) {
    return typeof value === 'string' ? value.trim() : '';
}

function getTrackPath(track) {
    return cleanCaptionPart(track?.absolutePath) || cleanCaptionPart(track?.path);
}

function getFilenameWithoutExtension(path) {
    const normalizedPath = cleanCaptionPart(path)
        .replace(/\\/g, '/')
        .replace(/\\|subsong:\\d+$/i, '');
    const filename = normalizedPath.split('/').pop() || '';
    const extensionIndex = filename.lastIndexOf('.');
    return extensionIndex > 0 ? filename.slice(0, extensionIndex) : filename;
}

/**
 * Uses the canonical TITLE tag and falls back to the media filename when it
 * is untagged, matching the legacy titlebar's filename fallback.
 */
export function getTitlebarTrackTitle(track) {
    const title = cleanCaptionPart(track?.title);
    if (title) return title;
    return getFilenameWithoutExtension(getTrackPath(track));
}

export function isTitlebarVideoTrack(track) {
    const path = getTrackPath(track);
    return /\\.(?:mp4|mkv)(?:\\|subsong:\\d+)?(?:[?#].*)?$/i.test(path);
}

/**
 * Stopped always returns the product name. During Playing and Paused, the
 * caption follows the legacy order: year, song, optional video marker,
 * domain and superdomain.
 */
export function getTitlebarWindowCaption({
    playbackState = 'stopped',
    track = null,
    year = null,
    resolution = null
} = {}) {
    if (playbackState !== 'playing' && playbackState !== 'paused') {
        return 'CrayonShell';
    }

    const resolvedYear = Number.isInteger(year)
        ? year
        : Number.isInteger(resolution?.year)
            ? resolution.year
            : null;
    const title = getTitlebarTrackTitle(track);
    const domain = cleanCaptionPart(resolution?.domain);
    const superdomain = cleanCaptionPart(resolution?.superdomain);

    const parts = [
        resolvedYear === null ? '' : String(resolvedYear),
        title,
        isTitlebarVideoTrack(track) ? '[Video]' : '',
        domain,
        superdomain
    ].filter(Boolean);

    return parts.length ? parts.join(' · ') : 'CrayonShell';
}

export function readMaximizedState(payload) {
    if (!payload || typeof payload !== 'object') return null;
    if (typeof payload.maximized === 'boolean') return payload.maximized;
    if (typeof payload.isMaximized === 'boolean') return payload.isMaximized;
    return null;
}

export function readFullscreenState(payload) {
    if (!payload || typeof payload !== 'object') return null;
    if (typeof payload.fullscreen === 'boolean') return payload.fullscreen;
    if (typeof payload.isFullscreen === 'boolean') return payload.isFullscreen;
    return null;
}
