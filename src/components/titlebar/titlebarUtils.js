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

/**
 * Builds the visible caption from fields already evaluated by foobar2000
 * Title Formatting. No filesystem path parsing or Yearbook root is involved.
 */
export function getTitlebarWindowCaptionParts({
    playbackState = 'stopped',
    formattedTrack = null,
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

    const year = cleanCaptionPart(formattedTrack?.year);
    return {
        year: year ? year + '.' : '',
        filename: cleanCaptionPart(formattedTrack?.filename),
        classification: cleanCaptionPart(folderClassification),
        video: formattedTrack?.isVideo === true ? '[Video]' : ''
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
