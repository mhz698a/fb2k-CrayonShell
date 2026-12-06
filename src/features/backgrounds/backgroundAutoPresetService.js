import { backgroundImageService } from './backgroundImageService.js';
import { normalizeBackgroundSongRule, normalizeBackgroundSubfolderRule } from './backgroundImageSettings.js';
import { resolveBackgroundImageForTrack } from './backgroundAutoPresetResolver.js';

export function createBackgroundAutoPresetService({ imageService = backgroundImageService } = {}) {
    function getSnapshot() {
        return imageService.getSnapshot().settings;
    }

    async function initialize() {
        await imageService.initialize();
        return getSnapshot();
    }

    async function upsertRule(collectionName, rawRule, normalizeRule) {
        await initialize();
        const rule = normalizeRule(rawRule);
        await imageService.verifyImageReference(rule.image);

        const settings = getSnapshot();
        const rules = [...settings[collectionName]];
        const index = rules.findIndex((entry) => entry.id === rule.id);
        if (index >= 0) rules[index] = rule;
        else rules.push(rule);

        return imageService.updateSettings({
            ...settings,
            [collectionName]: rules
        });
    }

    async function removeRule(collectionName, ruleId) {
        await initialize();
        const id = String(ruleId || '').trim();
        if (!id) throw new TypeError('Se requiere el identificador de la regla de fondo.');
        const settings = getSnapshot();
        const rules = settings[collectionName].filter((rule) => rule.id !== id);
        if (rules.length === settings[collectionName].length) return false;
        await imageService.updateSettings({ ...settings, [collectionName]: rules });
        return true;
    }

    async function setSongRule(rule) {
        return upsertRule('songRules', rule, normalizeBackgroundSongRule);
    }
    async function removeSongRule(ruleId) {
        return removeRule('songRules', ruleId);
    }
    async function setSubfolderRule(rule) {
        return upsertRule('subfolderRules', rule, normalizeBackgroundSubfolderRule);
    }
    async function removeSubfolderRule(ruleId) {
        return removeRule('subfolderRules', ruleId);
    }
    async function setEnabled(enabled) {
        if (typeof enabled !== 'boolean') throw new TypeError('El estado de Background Auto-Presets debe ser booleano.');
        await initialize();
        return imageService.updateSettings({ ...getSnapshot(), autoPresetsEnabled: enabled });
    }
    function resolve(trackIdentity, options) {
        return resolveBackgroundImageForTrack(getSnapshot(), trackIdentity, options);
    }

    return Object.freeze({
        initialize,
        getSnapshot,
        subscribe: (listener) => imageService.subscribe((snapshot) => listener(snapshot.settings)),
        setSongRule,
        removeSongRule,
        setSubfolderRule,
        removeSubfolderRule,
        setEnabled,
        resolve
    });
}

export const backgroundAutoPresetService = createBackgroundAutoPresetService();
