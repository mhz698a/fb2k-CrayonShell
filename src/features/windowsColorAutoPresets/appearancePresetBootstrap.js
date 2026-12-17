/**
 * Starts appearance controllers in dependency order.
 *
 * Theme Auto-Presets must publish its initial effective theme before Windows
 * Color Auto Presets subscribes and resolves the first native appearance rule.
 */
export function startAppearancePresetControllers({
    initializeTheme,
    startThemeAutoPresets,
    startWindowsColorAutoPresets,
    onError = (error) => console.error('[Appearance Auto-Presets]', error)
} = {}) {
    let active = true;
    const releases = [];

    const releaseAll = () => {
        while (releases.length) {
            try {
                releases.pop()?.();
            } catch (error) {
                onError(error);
            }
        }
    };

    Promise.resolve()
        .then(() => initializeTheme?.())
        .then(() => {
            if (!active) return;

            const releaseTheme = startThemeAutoPresets?.();
            if (typeof releaseTheme === 'function') releases.push(releaseTheme);
            if (!active) {
                releaseAll();
                return;
            }

            const releaseWindows = startWindowsColorAutoPresets?.();
            if (typeof releaseWindows === 'function') releases.push(releaseWindows);
        })
        .catch((error) => {
            releaseAll();
            if (active) onError(error);
        });

    return () => {
        active = false;
        releaseAll();
    };
}
