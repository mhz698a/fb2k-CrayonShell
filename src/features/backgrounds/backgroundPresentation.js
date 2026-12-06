export const DEFAULT_BACKGROUND_PRESENTATION = Object.freeze({
    enabled: true,
    fit: 'cover',
    position: Object.freeze({ x: 50, y: 50 }),
    opacity: 1,
    zoom: 1,
    activityPanelOpacity: 1,
    applyToActivityPanels: false,
    blur: 0,
    overlayOpacity: 0
});

function clampNumber(value, fallback, minimum, maximum) {
    if (value === null || value === undefined
        || (typeof value === 'string' && !value.trim())) {
        return fallback;
    }
    const numeric = Number(value);
    if (!Number.isFinite(numeric)) return fallback;
    return Math.min(maximum, Math.max(minimum, numeric));
}

export function normalizeBackgroundPresentation(value = {}) {
    const source = value && typeof value === 'object' && !Array.isArray(value)
        ? value
        : {};
    const sourcePosition = source.position && typeof source.position === 'object'
        && !Array.isArray(source.position)
        ? source.position
        : {};

    const fit = source.fit === 'contain' ? 'contain' : 'cover';

    return Object.freeze({
        enabled: source.enabled !== false,
        fit,
        position: Object.freeze({
            x: clampNumber(sourcePosition.x, 50, 0, 100),
            y: clampNumber(sourcePosition.y, 50, 0, 100)
        }),
        opacity: clampNumber(source.opacity, 1, 0, 1),
        zoom: clampNumber(source.zoom, 1, 1, 3),
        activityPanelOpacity: clampNumber(source.activityPanelOpacity, 1, 0, 1),
        applyToActivityPanels: source.applyToActivityPanels === true,
        blur: clampNumber(source.blur, 0, 0, 12),
        overlayOpacity: clampNumber(source.overlayOpacity, 0, 0, 0.65)
    });
}

export function normalizeBackgroundImageSource(value) {
    if (typeof value !== 'string') return '';
    const source = value.trim();
    if (!source) return '';

    // Only locally stored image data and owned object URLs are accepted.
    return /^(?:blob:|data:image\/(?:png|jpeg|webp);base64,)/i.test(source)
        ? source
        : '';
}
