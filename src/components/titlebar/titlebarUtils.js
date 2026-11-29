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

const TITLEBAR_MARKER_SCOPE_LABELS = Object.freeze({
    base: 'Base',
    domainbase: 'Dominio',
    superdomainbase: 'Superdominio'
});

const TITLEBAR_MARKER_KIND_LABELS = Object.freeze({
    registrytheme: 'Registro + tema',
    registry: 'Registro',
    theme: 'Tema'
});

export function getTitlebarFolderMarkerLabel(marker) {
    const type = typeof marker?.type === 'string' ? marker.type : '';
    const [scope, kind] = type.split('.', 2);
    const scopeLabel = TITLEBAR_MARKER_SCOPE_LABELS[scope];
    const kindLabel = TITLEBAR_MARKER_KIND_LABELS[kind];

    if (scopeLabel && kindLabel) return scopeLabel + ': ' + kindLabel;
    return type;
}

export function getTitlebarStructureLabel(resolution, folderMarkers = []) {
    const domain = typeof resolution?.domain === 'string' ? resolution.domain.trim() : '';
    const superdomain = typeof resolution?.superdomain === 'string'
        ? resolution.superdomain.trim()
        : '';
    const year = Number.isInteger(resolution?.year) ? String(resolution.year) : '';
    const markerLabels = (Array.isArray(folderMarkers) ? folderMarkers : [])
        .map(getTitlebarFolderMarkerLabel)
        .filter(Boolean);

    return [domain, superdomain, year, ...markerLabels].filter(Boolean).join(' · ');
}

export function getTitlebarWindowCaption(resolution, folderMarkers = []) {
    const label = getTitlebarStructureLabel(resolution, folderMarkers);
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
