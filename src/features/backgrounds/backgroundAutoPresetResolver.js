import { normalizeBackgroundImageReference, normalizeBackgroundImageSettings, normalizeBackgroundRulePath } from './backgroundImageSettings.js';
function getTrackIdentity(value) {
    const track = value?.track && typeof value.track === 'object' ? value.track
        : value?.currentTrack && typeof value.currentTrack === 'object' ? value.currentTrack : value;
    const rawPath = typeof value === 'string' ? value : String(track?.absolutePath || track?.path || value?.path || '');
    const suffix = rawPath.match(/\|subsong:(\d+)$/i);
    const path = normalizeBackgroundRulePath(rawPath);
    const rawSubsong = track && typeof track === 'object' ? track.subsong : undefined;
    const subsong = Number.isSafeInteger(Number(rawSubsong)) && rawSubsong !== undefined && rawSubsong !== null
        ? Number(rawSubsong) : suffix ? Number(suffix[1]) : 0;
    return { path, subsong };
}
function isInsideFolder(trackPath, folderPath) {
    return Boolean(trackPath && folderPath && trackPath.startsWith(folderPath + '\\'));
}
function toCandidate(rule, source) {
    return Object.freeze({ reference: rule.image, source, ruleId: rule.id, matchedPath: rule.path });
}
export function resolveBackgroundImageForTrack(settingsValue, trackValue, options = {}) {
    const settings = normalizeBackgroundImageSettings(settingsValue);
    const identity = getTrackIdentity(trackValue);
    const candidates = [];
    const seenReferences = new Set();
    const addCandidate = (candidate) => {
        if (!candidate?.reference || seenReferences.has(candidate.reference)) return;
        seenReferences.add(candidate.reference);
        candidates.push(candidate);
    };
    if (settings.autoPresetsEnabled && identity.path) {
        const songRule = settings.songRules.find((rule) => rule.enabled
            && normalizeBackgroundRulePath(rule.path) === identity.path && rule.subsong === identity.subsong);
        if (songRule) addCandidate(toCandidate(songRule, 'song'));
        const folderRules = settings.subfolderRules
            .filter((rule) => rule.enabled && isInsideFolder(identity.path, normalizeBackgroundRulePath(rule.path)))
            .sort((left, right) => normalizeBackgroundRulePath(right.path).length - normalizeBackgroundRulePath(left.path).length);
        for (const rule of folderRules) addCandidate(toCandidate(rule, 'subfolder'));
    }
    const activeThemeId = String(options.activeThemeId || '').trim().toLocaleLowerCase();
    let activeThemeReference = options.activeThemeImage || settings.themeImages[activeThemeId] || '';
    if (activeThemeReference) {
        try {
            activeThemeReference = normalizeBackgroundImageReference(activeThemeReference);
            addCandidate(Object.freeze({ reference: activeThemeReference, source: 'theme', ruleId: null, matchedPath: '' }));
        } catch { /* An invalid optional theme image falls through to the global default. */ }
    }
    if (settings.defaultImage) addCandidate(Object.freeze({
        reference: settings.defaultImage, source: 'default', ruleId: null, matchedPath: ''
    }));
    return Object.freeze({
        trackPath: identity.path, subsong: identity.subsong,
        candidates: Object.freeze(candidates), primary: candidates[0] || null,
        source: candidates[0]?.source || 'neutral',
        matchedPath: candidates[0]?.matchedPath || '',
        ruleId: candidates[0]?.ruleId || null
    });
}
