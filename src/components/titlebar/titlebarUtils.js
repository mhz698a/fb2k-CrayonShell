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
    return typeof value === 'string'
        ? value.replace(/[\r\n\t]+/g, ' ').trim()
        : '';
}

function getTrackPath(track) {
    return cleanCaptionPart(track?.absolutePath) || cleanCaptionPart(track?.path);
}

export function getTitlebarTrackFolderName(track, fallbackPath = '') {
    const path = (getTrackPath(track) || cleanCaptionPart(fallbackPath))
        .replace(/\\/g, '/')
        .replace(/\|subsong:\d+$/i, '');
    const segments = path.split('/').filter(Boolean);
    return segments.length > 1 ? segments[segments.length - 2] : '';
}

function getFilenameWithoutExtension(path) {
    const normalizedPath = cleanCaptionPart(path)
        .replace(/\\/g, '/')
        .replace(/\|subsong:\d+$/i, '');
    const filename = normalizedPath.split('/').pop() || '';
    const extensionIndex = filename.lastIndexOf('.');
    return extensionIndex > 0 ? filename.slice(0, extensionIndex) : filename;
}

/**
 * Returns the media filename without its extension, matching foobar2000's
 * legacy %filename% field. The TITLE metadata tag is intentionally ignored.
 */
export function getTitlebarTrackFilename(track) {
    return getFilenameWithoutExtension(getTrackPath(track));
}

export function isTitlebarVideoTrack(track) {
    const path = getTrackPath(track);
    return /\.(?:mp4|mkv)(?:\|subsong:\d+)?(?:[?#].*)?$/i.test(path);
}

/**
 * Returns independent caption segments so the custom titlebar can keep the
 * classification visible while truncating the filename when horizontal space
 * is limited.
 */
export function getTitlebarWindowCaptionParts({
    playbackState = 'stopped',
    track = null,
    year = null,
    resolution = null,
    folderClassification = ''
} = {}) {
    if (playbackState !== 'playing' && playbackState !== 'paused') {
        return {
            year: '',
            filename: 'CrayonShell',
            classification: '',
            video: ''
        };
    }

    const resolvedYear = Number.isInteger(year)
        ? year
        : Number.isInteger(resolution?.year)
            ? resolution.year
            : null;

    return {
        year: resolvedYear === null ? '' : String(resolvedYear) + '.',
        filename: getTitlebarTrackFilename(track),
        classification: cleanCaptionPart(folderClassification),
        video: isTitlebarVideoTrack(track) ? '[Video]' : ''
    };
}

export function formatTitlebarWindowCaptionParts(parts = {}) {
    const caption = [
        parts.year,
        parts.filename,
        parts.classification,
        parts.video
    ].map(cleanCaptionPart).filter(Boolean).join(' ');

    return caption || 'CrayonShell';
}

export function getTitlebarWindowCaption(options = {}) {
    return formatTitlebarWindowCaptionParts(
        getTitlebarWindowCaptionParts(options)
    );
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
