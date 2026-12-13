/**
 * Clamp a portaled StatusBar menu against the viewport using its measured size.
 * anchorX/anchorY stay tied to the original pointer location when the viewport resizes.
 */
export function clampStatusBarContextMenuPosition({
    anchorX,
    anchorY,
    menuWidth,
    menuHeight,
    viewportWidth,
    viewportHeight,
    margin = 8
} = {}) {
    const edge = Number.isFinite(margin) ? Math.max(0, margin) : 8;
    const x = Number.isFinite(anchorX) ? anchorX : edge;
    const y = Number.isFinite(anchorY) ? anchorY : edge;
    const width = Number.isFinite(menuWidth) ? Math.max(0, menuWidth) : 0;
    const height = Number.isFinite(menuHeight) ? Math.max(0, menuHeight) : 0;
    const viewportW = Number.isFinite(viewportWidth) ? Math.max(0, viewportWidth) : 0;
    const viewportH = Number.isFinite(viewportHeight) ? Math.max(0, viewportHeight) : 0;

    const maxLeft = Math.max(edge, viewportW - width - edge);
    const maxTop = Math.max(edge, viewportH - height - edge);

    return {
        left: Math.max(edge, Math.min(x, maxLeft)),
        top: Math.max(edge, Math.min(y, maxTop))
    };
}
