import {
    normalizeThemeAutoPresetSettings,
    normalizeThemeAutoPresetPath
} from './themeAutoPresetSettings.js';

function isLocalPath(path) {
    return /^[a-z]:\\/i.test(path) || path.startsWith('\\\\');
}

function getThemeIds(themes) {
    if (!Array.isArray(themes)) return null;
    return new Set(themes.map((theme) => (
        typeof theme === 'string' ? theme : theme?.id
    )).filter(Boolean).map((id) => String(id).toLocaleLowerCase()));
}

function comparePriority(left, right) {
    return right.priority - left.priority;
}

/**
 * Resolves a theme using strict specificity:
 * exact track > deepest containing folder > manually preferred theme > Theme Engine default.
 * Priority breaks ties among rules with equal specificity.
 */
export function resolveThemeAutoPreset(settingsValue, trackPath, options = {}) {
    const settings = normalizeThemeAutoPresetSettings(settingsValue);
    const themeIds = getThemeIds(options.themes);
    const defaultThemeId = String(options.defaultThemeId || 'default').trim().toLocaleLowerCase();
    const preferredThemeId = String(options.preferredThemeId || defaultThemeId).trim().toLocaleLowerCase();
    const hasTheme = (themeId) => !themeIds || themeIds.has(themeId);
    const fallbackThemeId = hasTheme(preferredThemeId)
        ? preferredThemeId
        : hasTheme(defaultThemeId) ? defaultThemeId : 'default';

    const fallback = {
        themeId: fallbackThemeId,
        source: settings.enabled
            ? (fallbackThemeId === defaultThemeId ? 'default' : 'manual')
            : 'disabled',
        ruleId: null,
        matchedPath: ''
    };

    if (!settings.enabled) return fallback;

    const normalizedTrackPath = normalizeThemeAutoPresetPath(trackPath);
    if (!normalizedTrackPath || !isLocalPath(normalizedTrackPath)) return fallback;

    const trackRule = settings.trackRules
        .filter((rule) => (
            rule.enabled
            && hasTheme(rule.themeId)
            && normalizeThemeAutoPresetPath(rule.path) === normalizedTrackPath
        ))
        .sort(comparePriority)[0];

    if (trackRule) {
        return {
            themeId: trackRule.themeId,
            source: 'track',
            ruleId: trackRule.id,
            matchedPath: trackRule.path
        };
    }

    const folderRule = settings.folderRules
        .filter((rule) => {
            const folderPath = normalizeThemeAutoPresetPath(rule.path);
            return rule.enabled
                && hasTheme(rule.themeId)
                && folderPath
                && normalizedTrackPath.startsWith(folderPath + '\\');
        })
        .sort((left, right) => (
            normalizeThemeAutoPresetPath(right.path).length
                - normalizeThemeAutoPresetPath(left.path).length
            || comparePriority(left, right)
        ))[0];

    if (folderRule) {
        return {
            themeId: folderRule.themeId,
            source: 'folder',
            ruleId: folderRule.id,
            matchedPath: folderRule.path
        };
    }

    return fallback;
}
