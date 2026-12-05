export const BACKGROUND_SETTINGS_VERSION = 1;
export const DEFAULT_BACKGROUND_SETTINGS = Object.freeze({
    version: BACKGROUND_SETTINGS_VERSION,
    autoPresetsEnabled: true,
    defaultImage: '',
    themeImages: Object.freeze({}),
    songRules: Object.freeze([]),
    subfolderRules: Object.freeze([])
});
const ASSET_REFERENCE_PATTERN = /^backgrounds\/bg_[a-f0-9]{32}\.(?:png|jpg|webp)$/i;
const THEME_ID_PATTERN = /^[a-z0-9](?:[a-z0-9_-]{0,38}[a-z0-9])?$/;
function isPlainObject(value) {
    return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}
function toBackgroundFilesystemPath(value) {
    let normalized = String(value || '').trim().replace(/\|subsong:\d+$/i, '');
    if (/^file:\/\//i.test(normalized)) {
        normalized = normalized.replace(/^file:\/\//i, '');
        if (/^\/[a-z]:[\\/]/i.test(normalized)) normalized = normalized.slice(1);
        else if (!/^[a-z]:[\\/]/i.test(normalized) && !normalized.startsWith('/')) normalized = '\\\\' + normalized;
        try { normalized = decodeURIComponent(normalized); } catch { /* Preserve invalid URI escapes. */ }
    }
    return normalized.replace(/\//g, '\\');
}
export function normalizeBackgroundRulePath(value) {
    return toBackgroundFilesystemPath(value).replace(/\\+$/, '').toLocaleLowerCase('en-US');
}
function isLocalFilesystemPath(value) {
    return /^[a-z]:\\/i.test(value) || value.startsWith('\\\\');
}
function normalizeFilesystemRulePath(value, fieldName) {
    if (typeof value !== 'string' || !value.trim()) throw new TypeError(fieldName + ' debe contener una ruta absoluta local.');
    const path = toBackgroundFilesystemPath(value);
    if (!isLocalFilesystemPath(path)) throw new TypeError(fieldName + ' requiere una ruta absoluta de Windows o UNC.');
    return path;
}
function normalizeSubsong(rule) {
    const suffix = String(rule.path || '').match(/\|subsong:(\d+)$/i);
    const suffixValue = suffix ? Number(suffix[1]) : null;
    const hasExplicitValue = rule.subsong !== undefined && rule.subsong !== null;
    const explicitValue = hasExplicitValue ? Number(rule.subsong) : null;
    if (hasExplicitValue && (!Number.isSafeInteger(explicitValue) || explicitValue < 0)) throw new TypeError('El identificador subsong debe ser un entero igual o mayor que cero.');
    if (suffixValue !== null && explicitValue !== null && suffixValue !== explicitValue) throw new TypeError('La ruta y el campo subsong identifican pistas distintas.');
    return explicitValue ?? suffixValue ?? 0;
}
export function normalizeBackgroundImageReference(value, options = {}) {
    if (value === null || value === undefined || value === '') return '';
    if (typeof value !== 'string') throw new TypeError('La referencia de imagen debe ser una cadena.');
    const reference = value.trim().replace(/\\/g, '/');
    if (!ASSET_REFERENCE_PATTERN.test(reference)) {
        if (options.allowEmpty === true && !reference) return '';
        throw new TypeError('La referencia de imagen no pertenece a la biblioteca compartida o no es válida.');
    }
    return reference;
}
function normalizeThemeImages(value) {
    if (!isPlainObject(value)) throw new TypeError('Las asignaciones de imágenes por tema deben ser un objeto.');
    const result = {};
    for (const [rawThemeId, rawReference] of Object.entries(value)) {
        const themeId = rawThemeId.trim().toLocaleLowerCase();
        if (!THEME_ID_PATTERN.test(themeId)) throw new TypeError('Una asignación de fondo contiene un identificador de tema inválido.');
        const reference = normalizeBackgroundImageReference(rawReference);
        if (reference) result[themeId] = reference;
    }
    return Object.freeze(result);
}
function normalizeRuleIdentity(rule, fieldName) {
    if (!isPlainObject(rule)) throw new TypeError('La colección ' + fieldName + ' contiene una regla inválida.');
    const id = String(rule.id || '').trim();
    if (!id || id.length > 100) throw new TypeError('Cada regla de fondo debe tener un identificador estable de hasta 100 caracteres.');
    const path = normalizeFilesystemRulePath(rule.path, 'La ruta de la regla de fondo');
    const image = normalizeBackgroundImageReference(rule.image ?? rule.imagePath ?? '');
    if (!image) throw new TypeError('Cada regla de fondo debe referenciar una imagen de la biblioteca compartida.');
    return { id, path, image, enabled: rule.enabled !== false };
}
export function normalizeBackgroundSongRule(rule) {
    const normalized = normalizeRuleIdentity(rule, 'songRules');
    return Object.freeze({ ...normalized, subsong: normalizeSubsong(rule) });
}
export function normalizeBackgroundSubfolderRule(rule) {
    const normalized = normalizeRuleIdentity(rule, 'subfolderRules');
    if (/\|subsong:\d+$/i.test(String(rule.path || ''))) throw new TypeError('Una regla de subcarpeta no puede contener un identificador subsong.');
    return Object.freeze(normalized);
}
function normalizeRuleCollection(value, fieldName, normalizer, identityOf) {
    if (value === undefined) return Object.freeze([]);
    if (!Array.isArray(value)) throw new TypeError('La colección ' + fieldName + ' debe ser una lista.');
    if (value.length > 5000) throw new TypeError('La colección ' + fieldName + ' supera el límite de 5000 reglas.');
    const rules = value.map((rule) => normalizer(rule));
    const ids = new Set();
    const enabledIdentities = new Set();
    for (const rule of rules) {
        if (ids.has(rule.id)) throw new TypeError('Existe más de una regla de fondo con el identificador ' + rule.id + '.');
        ids.add(rule.id);
        if (!rule.enabled) continue;
        const identity = identityOf(rule);
        if (enabledIdentities.has(identity)) throw new TypeError('Existe más de una regla de fondo habilitada para la misma identidad: ' + rule.path);
        enabledIdentities.add(identity);
    }
    return Object.freeze(rules);
}
export function normalizeBackgroundImageSettings(value = {}) {
    if (!isPlainObject(value)) throw new TypeError('La configuración de fondos debe ser un objeto.');
    const version = Number(value.version ?? BACKGROUND_SETTINGS_VERSION);
    if (version !== BACKGROUND_SETTINGS_VERSION) throw new TypeError('La versión de configuración de fondos no es compatible.');
    const songRules = normalizeRuleCollection(value.songRules, 'songRules', normalizeBackgroundSongRule,
        (rule) => normalizeBackgroundRulePath(rule.path) + '|subsong:' + rule.subsong);
    const subfolderRules = normalizeRuleCollection(value.subfolderRules, 'subfolderRules', normalizeBackgroundSubfolderRule,
        (rule) => normalizeBackgroundRulePath(rule.path));
    const allIds = new Set(songRules.map((rule) => rule.id));
    for (const rule of subfolderRules) {
        if (allIds.has(rule.id)) throw new TypeError('Los identificadores de reglas de canción y subcarpeta deben ser únicos.');
        allIds.add(rule.id);
    }
    return Object.freeze({
        version: BACKGROUND_SETTINGS_VERSION,
        autoPresetsEnabled: value.autoPresetsEnabled !== false,
        defaultImage: normalizeBackgroundImageReference(value.defaultImage ?? ''),
        themeImages: normalizeThemeImages(value.themeImages ?? {}),
        songRules,
        subfolderRules
    });
}
function createRuleId(prefix) {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
    createRuleId.sequence = (createRuleId.sequence || 0) + 1;
    return prefix + '-' + Date.now().toString(36) + '-' + createRuleId.sequence.toString(36);
}
export function createBackgroundSongRule(path, image, options = {}) {
    return normalizeBackgroundSongRule({ id: String(options.id || createRuleId('background-song')), path, subsong: options.subsong, image, enabled: options.enabled });
}
export function createBackgroundSubfolderRule(path, image, options = {}) {
    return normalizeBackgroundSubfolderRule({ id: String(options.id || createRuleId('background-folder')), path, image, enabled: options.enabled });
}
export function serializeBackgroundImageSettings(value) {
    return JSON.stringify(normalizeBackgroundImageSettings(value), null, 2);
}
export function getBackgroundImageReferences(settingsValue) {
    const settings = normalizeBackgroundImageSettings(settingsValue);
    const references = [];
    if (settings.defaultImage) references.push({ reference: settings.defaultImage, owner: 'default', label: 'Fondo predeterminado' });
    for (const [themeId, reference] of Object.entries(settings.themeImages)) references.push({ reference, owner: 'theme', ownerId: themeId, label: 'Tema ' + themeId });
    for (const rule of settings.songRules) references.push({ reference: rule.image, owner: 'song', ownerId: rule.id, label: 'Regla de canción' });
    for (const rule of settings.subfolderRules) references.push({ reference: rule.image, owner: 'subfolder', ownerId: rule.id, label: 'Regla de subcarpeta' });
    return references;
}
