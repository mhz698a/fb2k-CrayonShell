export const BACKGROUND_SETTINGS_VERSION = 1;
export const DEFAULT_BACKGROUND_SETTINGS = Object.freeze({
    version: BACKGROUND_SETTINGS_VERSION,
    defaultImage: '',
    themeImages: Object.freeze({}),
    songRules: Object.freeze([]),
    subfolderRules: Object.freeze([])
});

const ASSET_REFERENCE_PATTERN = /^backgrounds\/bg_[a-f0-9]{32}\.(?:png|jpg|webp)$/i;
const THEME_ID_PATTERN = /^[a-z0-9](?:[a-z0-9_-]{0,38}[a-z0-9])?$/;

function isPlainObject(value) {
    return Boolean(value) && typeof value === 'object'
        && !Array.isArray(value);
}

export function normalizeBackgroundImageReference(value, options = {}) {
    if (value === null || value === undefined || value === '') return '';
    if (typeof value !== 'string') {
        throw new TypeError('La referencia de imagen debe ser una cadena.');
    }

    const reference = value.trim().replace(/\\/g, '/');
    if (!ASSET_REFERENCE_PATTERN.test(reference)) {
        if (options.allowEmpty === true && !reference) return '';
        throw new TypeError('La referencia de imagen no pertenece a la biblioteca compartida o no es válida.');
    }
    return reference;
}

function normalizeThemeImages(value) {
    if (!isPlainObject(value)) {
        throw new TypeError('Las asignaciones de imágenes por tema deben ser un objeto.');
    }

    const result = {};
    for (const [rawThemeId, rawReference] of Object.entries(value)) {
        const themeId = rawThemeId.trim().toLocaleLowerCase();
        if (!THEME_ID_PATTERN.test(themeId)) {
            throw new TypeError('Una asignación de fondo contiene un identificador de tema inválido.');
        }
        const reference = normalizeBackgroundImageReference(rawReference);
        if (reference) result[themeId] = reference;
    }
    return Object.freeze(result);
}

function normalizeFutureRules(value, fieldName) {
    if (value === undefined) return Object.freeze([]);
    if (!Array.isArray(value)) {
        throw new TypeError('La colección ' + fieldName + ' debe ser una lista.');
    }
    // B4 owns the rule schema. B3 preserves entries losslessly so updating an
    // image assignment cannot erase rules written by a later-compatible build.
    return Object.freeze(value.map((rule) => {
        if (!isPlainObject(rule)) {
            throw new TypeError('La colección ' + fieldName + ' contiene una regla inválida.');
        }
        return Object.freeze({ ...rule });
    }));
}

export function normalizeBackgroundImageSettings(value = {}) {
    if (!isPlainObject(value)) {
        throw new TypeError('La configuración de fondos debe ser un objeto.');
    }

    const version = Number(value.version ?? BACKGROUND_SETTINGS_VERSION);
    if (version !== BACKGROUND_SETTINGS_VERSION) {
        throw new TypeError('La versión de configuración de fondos no es compatible.');
    }

    return Object.freeze({
        version: BACKGROUND_SETTINGS_VERSION,
        defaultImage: normalizeBackgroundImageReference(value.defaultImage ?? ''),
        themeImages: normalizeThemeImages(value.themeImages ?? {}),
        songRules: normalizeFutureRules(value.songRules, 'songRules'),
        subfolderRules: normalizeFutureRules(value.subfolderRules, 'subfolderRules')
    });
}

export function serializeBackgroundImageSettings(value) {
    return JSON.stringify(normalizeBackgroundImageSettings(value), null, 2);
}

export function getBackgroundImageReferences(settingsValue) {
    const settings = normalizeBackgroundImageSettings(settingsValue);
    const references = [];

    if (settings.defaultImage) {
        references.push({ reference: settings.defaultImage, owner: 'default', label: 'Fondo predeterminado' });
    }

    for (const [themeId, reference] of Object.entries(settings.themeImages)) {
        references.push({ reference, owner: 'theme', ownerId: themeId, label: 'Tema ' + themeId });
    }

    for (const rule of settings.songRules) {
        const reference = rule.image || rule.imagePath || '';
        if (reference) references.push({
            reference: normalizeBackgroundImageReference(reference),
            owner: 'song',
            ownerId: rule.id || '',
            label: 'Regla de canción'
        });
    }

    for (const rule of settings.subfolderRules) {
        const reference = rule.image || rule.imagePath || '';
        if (reference) references.push({
            reference: normalizeBackgroundImageReference(reference),
            owner: 'subfolder',
            ownerId: rule.id || '',
            label: 'Regla de subcarpeta'
        });
    }

    return references;
}
