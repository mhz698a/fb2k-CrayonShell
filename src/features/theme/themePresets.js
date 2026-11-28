export const THEME_FILE_FORMAT = 'crayonshell-theme';
export const THEME_FILE_FORMAT_VERSION = 1;

export const THEME_ACTIVE_STORAGE_KEY = 'crayonshell.theme.active.v1';

export const THEME_TOKEN_KEYS = Object.freeze([
    'appBackground',
    'sidebarBackground',
    'panelBackground',
    'panelRaised',
    'surfaceBackground',
    'surfaceRaised',
    'inputBackground',
    'controlBackground',
    'hoverBackground',
    'border',
    'borderStrong',
    'textPrimary',
    'textSecondary',
    'textMuted',
    'textSubtle',
    'accent',
    'accentStrong',
    'accentHover',
    'textOnAccent',
    'success',
    'warning',
    'danger',
    'scrollTrack',
    'scrollThumb'
]);

const PRESET_DATA = [
    {
        id: 'default',
        name: 'Default',
        description: 'Paleta oscura original de CrayonShell.',
        tokens: {
            appBackground: '#1e1e1e',
            sidebarBackground: '#252526',
            panelBackground: '#252526',
            panelRaised: '#2b2b2d',
            surfaceBackground: '#1e1e1e',
            surfaceRaised: '#303033',
            inputBackground: '#29292b',
            controlBackground: '#353538',
            hoverBackground: '#37373d',
            border: '#414145',
            borderStrong: '#505054',
            textPrimary: '#ffffff',
            textSecondary: '#dddddd',
            textMuted: '#999999',
            textSubtle: '#858585',
            accent: '#007acc',
            accentStrong: '#075f95',
            accentHover: '#0877b5',
            textOnAccent: '#ffffff',
            success: '#a9d9ae',
            warning: '#d0bd8b',
            danger: '#e6a09a',
            scrollTrack: '#1b1b1b',
            scrollThumb: '#505050'
        }
    },
    {
        id: 'white',
        name: 'White',
        description: 'Tema claro con superficies blancas y contraste neutro.',
        tokens: {
            appBackground: '#f4f4f4',
            sidebarBackground: '#e9e9e9',
            panelBackground: '#ffffff',
            panelRaised: '#f0f0f0',
            surfaceBackground: '#ffffff',
            surfaceRaised: '#eeeeee',
            inputBackground: '#ffffff',
            controlBackground: '#e5e5e5',
            hoverBackground: '#e4edf5',
            border: '#d0d0d0',
            borderStrong: '#b7b7b7',
            textPrimary: '#202020',
            textSecondary: '#444444',
            textMuted: '#666666',
            textSubtle: '#777777',
            accent: '#0067a8',
            accentStrong: '#075f95',
            accentHover: '#0877b5',
            textOnAccent: '#ffffff',
            success: '#246b32',
            warning: '#8a6414',
            danger: '#a52d2d',
            scrollTrack: '#e2e2e2',
            scrollThumb: '#a7a7a7'
        }
    },
    {
        id: 'black',
        name: 'Black',
        description: 'Tema negro de alto contraste con superficies profundas.',
        tokens: {
            appBackground: '#080808',
            sidebarBackground: '#101010',
            panelBackground: '#141414',
            panelRaised: '#1c1c1c',
            surfaceBackground: '#080808',
            surfaceRaised: '#191919',
            inputBackground: '#101010',
            controlBackground: '#242424',
            hoverBackground: '#2b2b2b',
            border: '#333333',
            borderStrong: '#4a4a4a',
            textPrimary: '#f5f5f5',
            textSecondary: '#d0d0d0',
            textMuted: '#a0a0a0',
            textSubtle: '#858585',
            accent: '#168de2',
            accentStrong: '#0969a8',
            accentHover: '#239df2',
            textOnAccent: '#ffffff',
            success: '#83d58d',
            warning: '#e0bf72',
            danger: '#ee8c83',
            scrollTrack: '#101010',
            scrollThumb: '#494949'
        }
    }
];

function freezeTheme(theme) {
    return Object.freeze({
        ...theme,
        tokens: Object.freeze({ ...theme.tokens })
    });
}

export const BUILT_IN_THEMES = Object.freeze(PRESET_DATA.map(freezeTheme));
export const BUILT_IN_THEME_IDS = Object.freeze(BUILT_IN_THEMES.map((theme) => theme.id));

const THEME_ID_PATTERN = /^[a-z0-9](?:[a-z0-9_-]{0,38}[a-z0-9])?$/;
const HEX_COLOR_PATTERN = /^#[0-9a-f]{6}$/i;

export function normalizeThemeDefinition(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
        throw new TypeError('La definición del tema debe ser un objeto JSON.');
    }

    if (value.format !== undefined && value.format !== THEME_FILE_FORMAT) {
        throw new TypeError('El archivo no es un tema de CrayonShell.');
    }
    if (value.formatVersion !== undefined
        && value.formatVersion !== THEME_FILE_FORMAT_VERSION) {
        throw new TypeError('La versión del archivo de tema no es compatible.');
    }

    const id = typeof value.id === 'string' ? value.id.trim().toLocaleLowerCase() : '';
    if (!THEME_ID_PATTERN.test(id)) {
        throw new TypeError('El tema debe tener un ID corto compuesto por letras, números y guiones.');
    }

    const name = typeof value.name === 'string' ? value.name.trim() : '';
    if (!name || name.length > 64) {
        throw new TypeError('El tema debe tener un nombre de entre 1 y 64 caracteres.');
    }

    if (!value.tokens || typeof value.tokens !== 'object' || Array.isArray(value.tokens)) {
        throw new TypeError('El tema debe contener un objeto "tokens".');
    }

    const tokens = {};
    for (const key of THEME_TOKEN_KEYS) {
        const color = value.tokens[key];
        if (typeof color !== 'string' || !HEX_COLOR_PATTERN.test(color)) {
            throw new TypeError('El color "' + key + '" debe ser un hexadecimal #RRGGBB.');
        }
        tokens[key] = color.toLowerCase();
    }

    const unknownKeys = Object.keys(value.tokens).filter((key) => !THEME_TOKEN_KEYS.includes(key));
    if (unknownKeys.length) {
        throw new TypeError('El tema contiene tokens desconocidos: ' + unknownKeys.join(', ') + '.');
    }

    return freezeTheme({
        id,
        name,
        description: typeof value.description === 'string'
            ? value.description.trim().slice(0, 180)
            : '',
        tokens
    });
}

export function serializeThemeDefinition(theme) {
    const normalized = normalizeThemeDefinition(theme);
    return JSON.stringify({
        format: THEME_FILE_FORMAT,
        formatVersion: THEME_FILE_FORMAT_VERSION,
        ...normalized
    }, null, 2);
}
