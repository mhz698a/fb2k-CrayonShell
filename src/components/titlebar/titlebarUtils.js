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

export function getTitlebarStructureLabel(resolution) {
    if (!resolution || typeof resolution !== 'object') return '';

    const domain = typeof resolution.domain === 'string' ? resolution.domain.trim() : '';
    const superdomain = typeof resolution.superdomain === 'string'
        ? resolution.superdomain.trim()
        : '';
    const year = Number.isInteger(resolution.year) ? String(resolution.year) : '';

    return [domain, superdomain, year].filter(Boolean).join(' · ');
}

export function getTitlebarWindowCaption(resolution) {
    const label = getTitlebarStructureLabel(resolution);
    return label ? 'CrayonShell — ' + label : 'CrayonShell';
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
