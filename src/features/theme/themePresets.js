export const THEME_FILE_FORMAT = 'crayonshell-theme';
export const THEME_FILE_FORMAT_VERSION = 3;

const THEME_BACKGROUND_REFERENCE_PATTERN = /^\.\.\/backgrounds\/bg_[a-f0-9]{32}\.(?:png|jpg|webp)$/i;
const BACKGROUND_LIBRARY_REFERENCE_PATTERN = /^backgrounds\/bg_[a-f0-9]{32}\.(?:png|jpg|webp)$/i;

export function normalizeThemeBackgroundImageReference(value) {
    if (value === undefined || value === null || value === '') return '';
    if (typeof value !== 'string') {
        throw new TypeError('La referencia de fondo del tema debe ser una cadena relativa.');
    }
    const reference = value.trim().replace(/\\/g, '/');
    if (!THEME_BACKGROUND_REFERENCE_PATTERN.test(reference)) {
        throw new TypeError('La referencia de fondo debe apuntar a un recurso válido dentro de ../backgrounds/.');
    }
    return reference;
}

export function toThemeBackgroundImageReference(value) {
    if (value === undefined || value === null || value === '') return '';
    if (typeof value !== 'string') {
        throw new TypeError('La referencia de la biblioteca de fondos debe ser una cadena.');
    }
    const reference = value.trim().replace(/\\/g, '/');
    if (!BACKGROUND_LIBRARY_REFERENCE_PATTERN.test(reference)) {
        throw new TypeError('La imagen no pertenece a la biblioteca compartida de fondos.');
    }
    return '../' + reference;
}

export function toBackgroundLibraryImageReference(value) {
    const reference = normalizeThemeBackgroundImageReference(value);
    return reference ? reference.slice(3) : '';
}

export const THEME_ACTIVE_STORAGE_KEY = 'crayonshell.theme.active.v1';

export const LEGACY_THEME_COLOR_TOKEN_KEYS = Object.freeze([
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

const EXTENDED_COLOR_TOKEN_KEYS = Object.freeze([
    'borderSubtle',
    'separator',
    'textDisabled',
    'textLink',
    'iconPrimary',
    'iconMuted',
    'selectionBackground',
    'selectionForeground',
    'focusRing',
    'hoverOverlay',
    'activeBackground',
    'disabledBackground',
    'overlayScrim',
    'tooltipBackground',
    'tooltipText',
    'info',
    'infoBackground',
    'infoBorder',
    'successBackground',
    'successBorder',
    'successText',
    'warningBackground',
    'warningBorder',
    'warningText',
    'dangerBackground',
    'dangerBorder',
    'dangerText',
    'dangerSurface',
    'dangerHoverSurface',
    'dangerBorderStrong',
    'warningSurface',
    'warningHoverSurface',
    'warningBorderStrong',
    'successSurface',
    'successBorderStrong',
    'focusSurface',
    'waveformBackground',
    'waveformBaseline',
    'waveformColor',
    'waveformPlayed',
    'goldAccent',
    'accentSubtle',
    'facetsBackground',
    'titlebarBackground',
    'menubarBackground',
    'seekbarBackground',
    'playbackBarBackground',
    'statusBarBackground',
    'activitybarButtonBackground',
    'playbackButtonBackground',
    'volumeButtonBackground',
    'dialogButtonBackground',
    'activitybarBorder',
    'spectrumBackground',
    'spectrumBarColorStart',
    'spectrumBarColorMid',
    'spectrumBarColorEnd'
]);

const NON_COLOR_TOKEN_DEFINITIONS = Object.freeze([
    ['fontFamilyUi', 'font-family', 'Calibri, sans-serif', 'typography'],
    ['fontFamilyMono', 'font-family', 'Consolas, monospace', 'typography'],
    ['fontSizeXxs', 'length', '8px', 'typography'],
    ['fontSizeXs', 'length', '10px', 'typography'],
    ['fontSizeSm', 'length', '11px', 'typography'],
    ['fontSizeMd', 'length', '14px', 'typography'],
    ['fontSizeLg', 'length', '15px', 'typography'],
    ['fontSizeXl', 'length', '18px', 'typography'],
    ['fontSizeXxl', 'length', '22px', 'typography'],
    ['fontWeightNormal', 'font-weight', 400, 'typography'],
    ['fontWeightMedium', 'font-weight', 500, 'typography'],
    ['fontWeightSemibold', 'font-weight', 600, 'typography'],
    ['fontWeightBold', 'font-weight', 700, 'typography'],
    ['lineHeightTight', 'line-height', 1.2, 'typography'],
    ['lineHeightNormal', 'line-height', 1.45, 'typography'],
    ['lineHeightRelaxed', 'line-height', 1.65, 'typography'],
    ['spacingXs', 'length', '4px', 'spacing'],
    ['spacingSm', 'length', '6px', 'spacing'],
    ['spacingMd', 'length', '8px', 'spacing'],
    ['spacingLg', 'length', '12px', 'spacing'],
    ['spacingXl', 'length', '16px', 'spacing'],
    ['spacingXxl', 'length', '24px', 'spacing'],
    ['controlHeightSm', 'length', '24px', 'controls'],
    ['controlHeightMd', 'length', '30px', 'controls'],
    ['controlHeightLg', 'length', '36px', 'controls'],
    ['iconSizeSm', 'length', '12px', 'controls'],
    ['iconSizeMd', 'length', '14px', 'controls'],
    ['iconSizeLg', 'length', '16px', 'controls'],
    ['scrollbarSize', 'length', '10px', 'controls'],
    ['radiusSm', 'length', '3px', 'shape'],
    ['radiusMd', 'length', '5px', 'shape'],
    ['radiusLg', 'length', '8px', 'shape'],
    ['radiusPill', 'length', '999px', 'shape'],
    ['borderWidth', 'length', '1px', 'shape'],
    ['focusRingWidth', 'length', '2px', 'shape'],
    ['shadowSm', 'shadow', '0px 2px 8px rgba(0, 0, 0, .25)', 'effects'],
    ['shadowMd', 'shadow', '0px 8px 24px rgba(0, 0, 0, .38)', 'effects'],
    ['shadowLg', 'shadow', '0px 16px 48px rgba(0, 0, 0, .55)', 'effects'],
    ['transitionFast', 'duration', '100ms', 'motion'],
    ['transitionNormal', 'duration', '160ms', 'motion'],
    ['transitionSlow', 'duration', '240ms', 'motion']
]);

const DEFAULT_EXTENDED_COLORS = Object.freeze({
    borderSubtle: 'rgba(128, 128, 128, .22)',
    separator: 'rgba(255, 255, 255, .12)',
    textDisabled: '#777777',
    textLink: '#8ab4d8',
    iconPrimary: '#c5d0d9',
    iconMuted: '#8f9aa5',
    selectionBackground: 'rgba(0, 122, 204, .36)',
    selectionForeground: '#ffffff',
    focusRing: '#168de2',
    hoverOverlay: 'rgba(128, 128, 128, .16)',
    activeBackground: 'rgba(0, 122, 204, .28)',
    disabledBackground: 'rgba(128, 128, 128, .08)',
    overlayScrim: 'rgba(0, 0, 0, .62)',
    tooltipBackground: '#20252b',
    tooltipText: '#f0f4f8',
    info: '#8fc7e8',
    infoBackground: 'rgba(55, 148, 255, .13)',
    infoBorder: 'rgba(55, 148, 255, .25)',
    successBackground: 'rgba(78, 155, 92, .10)',
    successBorder: 'rgba(78, 155, 92, .25)',
    successText: '#a8d9b0',
    warningBackground: 'rgba(176, 139, 56, .09)',
    warningBorder: '#9c8244',
    warningText: '#e2c7a3',
    dangerBackground: 'rgba(170, 74, 58, .10)',
    dangerBorder: '#b75b50',
    dangerText: '#f5d7d7',
    dangerSurface: '#402626',
    dangerHoverSurface: '#7a3030',
    dangerBorderStrong: '#a04a4a',
    warningSurface: '#3d3527',
    warningHoverSurface: '#50442d',
    warningBorderStrong: '#80683a',
    successSurface: '#254d3a',
    successBorderStrong: '#3d805e',
    focusSurface: '#094771',
    waveformBackground: 'rgba(0, 0, 0, .12)',
    waveformBaseline: 'rgba(150, 160, 170, .18)',
    waveformColor: 'rgba(174, 187, 198, .88)',
    waveformPlayed: 'rgba(0, 122, 204, .14)',
    goldAccent: '#c6a86b',
    accentSubtle: 'rgba(0, 122, 204, .16)',
    facetsBackground: '#252526',
    titlebarBackground: '#252526',
    menubarBackground: '#2b2b2d',
    seekbarBackground: '#2b2b2d',
    playbackBarBackground: '#2b2b2d',
    statusBarBackground: '#2b2b2d',
    activitybarButtonBackground: '#353538',
    playbackButtonBackground: '#353538',
    volumeButtonBackground: '#353538',
    dialogButtonBackground: '#353538',
    activitybarBorder: 'rgba(128, 128, 128, .22)',
    spectrumBackground: '#101418',
    spectrumBarColorStart: '#1477b8',
    spectrumBarColorMid: '#29a9d8',
    spectrumBarColorEnd: '#79d7e8'
});

const EXTENDED_COLOR_OVERRIDES = Object.freeze({
    white: {
        borderSubtle: 'rgba(0, 0, 0, .16)',
        separator: 'rgba(0, 0, 0, .12)',
        textDisabled: '#888888',
        textLink: '#075f95',
        iconPrimary: '#444444',
        iconMuted: '#777777',
        selectionBackground: 'rgba(0, 103, 168, .16)',
        selectionForeground: '#202020',
        focusRing: '#0067a8',
        hoverOverlay: 'rgba(0, 0, 0, .06)',
        activeBackground: 'rgba(0, 103, 168, .14)',
        disabledBackground: 'rgba(0, 0, 0, .04)',
        overlayScrim: 'rgba(0, 0, 0, .42)',
        tooltipBackground: '#2d343b',
        tooltipText: '#ffffff',
        info: '#075f95',
        infoBackground: 'rgba(0, 103, 168, .08)',
        infoBorder: 'rgba(0, 103, 168, .24)',
        successBackground: 'rgba(36, 107, 50, .08)',
        successBorder: 'rgba(36, 107, 50, .28)',
        successText: '#246b32',
        warningBackground: 'rgba(138, 100, 20, .09)',
        warningBorder: '#9a7627',
        warningText: '#79560d',
        dangerBackground: 'rgba(165, 45, 45, .08)',
        dangerBorder: '#a52d2d',
        dangerText: '#8b2525',
        dangerSurface: '#faeaea',
        dangerHoverSurface: '#f2d7d7',
        dangerBorderStrong: '#d58c8c',
        warningSurface: '#f7f0df',
        warningHoverSurface: '#efe3c4',
        warningBorderStrong: '#9a7627',
        successSurface: '#e6f4e9',
        successBorderStrong: '#6b9e72',
        focusSurface: '#dcecf7',
        waveformBackground: 'rgba(0, 0, 0, .04)',
        waveformBaseline: 'rgba(90, 100, 110, .22)',
        waveformColor: 'rgba(70, 80, 90, .78)',
        waveformPlayed: 'rgba(0, 103, 168, .12)',
        goldAccent: '#8a6414',
        accentSubtle: 'rgba(0, 103, 168, .10)',
        spectrumBackground: '#ffffff',
        spectrumBarColorStart: '#075f95',
        spectrumBarColorMid: '#0067a8',
        spectrumBarColorEnd: '#55a7c9',
        facetsBackground: '#ffffff',
        titlebarBackground: '#ffffff',
        menubarBackground: '#f0f0f0',
        seekbarBackground: '#f0f0f0',
        playbackBarBackground: '#f0f0f0',
        statusBarBackground: '#f0f0f0',
        activitybarButtonBackground: '#e5e5e5',
        playbackButtonBackground: '#e5e5e5',
        volumeButtonBackground: '#e5e5e5',
        dialogButtonBackground: '#e5e5e5',
        activitybarBorder: 'rgba(0, 0, 0, .16)'
    },
    black: {
        borderSubtle: 'rgba(255, 255, 255, .16)',
        separator: 'rgba(255, 255, 255, .10)',
        textDisabled: '#777777',
        textLink: '#9ecbff',
        iconPrimary: '#d0d0d0',
        iconMuted: '#929292',
        selectionBackground: 'rgba(22, 141, 226, .34)',
        selectionForeground: '#ffffff',
        focusRing: '#239df2',
        hoverOverlay: 'rgba(255, 255, 255, .08)',
        activeBackground: 'rgba(22, 141, 226, .24)',
        disabledBackground: 'rgba(255, 255, 255, .04)',
        overlayScrim: 'rgba(0, 0, 0, .72)',
        tooltipBackground: '#242424',
        tooltipText: '#f5f5f5',
        info: '#9ecbff',
        infoBackground: 'rgba(22, 141, 226, .14)',
        infoBorder: 'rgba(22, 141, 226, .30)',
        successBackground: 'rgba(78, 155, 92, .13)',
        successBorder: 'rgba(78, 155, 92, .30)',
        successText: '#a8d9b0',
        warningBackground: 'rgba(176, 139, 56, .12)',
        warningBorder: '#9c8244',
        warningText: '#e2c7a3',
        dangerBackground: 'rgba(170, 74, 58, .14)',
        dangerBorder: '#b75b50',
        dangerText: '#f5d7d7',
        dangerSurface: '#321c1c',
        dangerHoverSurface: '#542525',
        dangerBorderStrong: '#91443e',
        warningSurface: '#302718',
        warningHoverSurface: '#40341f',
        warningBorderStrong: '#9c8244',
        successSurface: '#18331f',
        successBorderStrong: '#39754d',
        focusSurface: '#123c59',
        waveformBackground: 'rgba(0, 0, 0, .22)',
        waveformBaseline: 'rgba(180, 190, 200, .18)',
        waveformColor: 'rgba(190, 200, 210, .90)',
        waveformPlayed: 'rgba(22, 141, 226, .18)',
        goldAccent: '#c6a86b',
        accentSubtle: 'rgba(22, 141, 226, .18)',
        spectrumBackground: '#080808',
        spectrumBarColorStart: '#0969a8',
        spectrumBarColorMid: '#168de2',
        spectrumBarColorEnd: '#239df2',
        facetsBackground: '#141414',
        titlebarBackground: '#141414',
        menubarBackground: '#1c1c1c',
        seekbarBackground: '#1c1c1c',
        playbackBarBackground: '#1c1c1c',
        statusBarBackground: '#1c1c1c',
        activitybarButtonBackground: '#242424',
        playbackButtonBackground: '#242424',
        volumeButtonBackground: '#242424',
        dialogButtonBackground: '#242424',
        activitybarBorder: 'rgba(255, 255, 255, .16)'
    }
});

const THEME_DEFAULTS = Object.freeze({
    ...DEFAULT_EXTENDED_COLORS,
    fontFamilyUi: 'Calibri, sans-serif',
    fontFamilyMono: 'Consolas, monospace',
    fontSizeXxs: '8px',
    fontSizeXs: '10px',
    fontSizeSm: '11px',
    fontSizeMd: '14px',
    fontSizeLg: '15px',
    fontSizeXl: '18px',
    fontSizeXxl: '24px',
    fontWeightNormal: 400,
    fontWeightMedium: 500,
    fontWeightSemibold: 600,
    fontWeightBold: 700,
    lineHeightTight: 1.2,
    lineHeightNormal: 1.45,
    lineHeightRelaxed: 1.65,
    spacingXs: '4px',
    spacingSm: '6px',
    spacingMd: '8px',
    spacingLg: '12px',
    spacingXl: '16px',
    spacingXxl: '24px',
    controlHeightSm: '24px',
    controlHeightMd: '30px',
    controlHeightLg: '36px',
    iconSizeSm: '12px',
    iconSizeMd: '14px',
    iconSizeLg: '16px',
    scrollbarSize: '10px',
    radiusSm: '3px',
    radiusMd: '5px',
    radiusLg: '8px',
    radiusPill: '999px',
    borderWidth: '1px',
    focusRingWidth: '2px',
    shadowSm: '0px 2px 8px rgba(0, 0, 0, .25)',
    shadowMd: '0px 8px 24px rgba(0, 0, 0, .38)',
    shadowLg: '0px 16px 48px rgba(0, 0, 0, .55)',
    transitionFast: '100ms',
    transitionNormal: '160ms',
    transitionSlow: '240ms'
});

export const THEME_TOKEN_DEFINITIONS = Object.freeze([
    ...LEGACY_THEME_COLOR_TOKEN_KEYS.map((key) => Object.freeze({
        key, type: 'color', category: 'colors', defaultValue: null
    })),
    ...EXTENDED_COLOR_TOKEN_KEYS.map((key) => Object.freeze({
        key, type: 'color', category: 'colors', defaultValue: DEFAULT_EXTENDED_COLORS[key]
    })),
    ...NON_COLOR_TOKEN_DEFINITIONS.map(([key, type, defaultValue, category]) => Object.freeze({
        key, type, category, defaultValue
    }))
]);

export const THEME_COLOR_TOKEN_KEYS = Object.freeze(
    THEME_TOKEN_DEFINITIONS.filter((definition) => definition.type === 'color')
        .map((definition) => definition.key)
);
export const THEME_TOKEN_KEYS = Object.freeze(THEME_TOKEN_DEFINITIONS.map((definition) => definition.key));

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

export const BUILT_IN_THEMES = Object.freeze(PRESET_DATA.map((theme) => {
    const extendedColors = {
        ...DEFAULT_EXTENDED_COLORS,
        ...(EXTENDED_COLOR_OVERRIDES[theme.id] || {})
    };
    const tokens = {
        ...THEME_DEFAULTS,
        ...extendedColors,
        ...theme.tokens
    };
    return freezeTheme({ ...theme, tokens });
}));
export const BUILT_IN_THEME_IDS = Object.freeze(BUILT_IN_THEMES.map((theme) => theme.id));

const THEME_ID_PATTERN = /^[a-z0-9](?:[a-z0-9_-]{0,38}[a-z0-9])?$/;
const HEX_COLOR_PATTERN = /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const RGB_COLOR_PATTERN = /^rgba?\(\s*[\d.%+\-\s,]+\)$/i;
const HSL_COLOR_PATTERN = /^hsla?\(\s*[\d.%+\-\s,]+\)$/i;
const LENGTH_PATTERN = /^(?:0|(?:\d+(?:\.\d+)?)(?:px|rem|em|pt|vh|vw|%))$/i;
const FONT_FAMILY_PATTERN = /^[\w\s"',-]{1,120}$/;
const SHADOW_PATTERN = /^(?:none|(?:inset\s+)?-?\d+(?:\.\d+)?px\s+-?\d+(?:\.\d+)?px\s+\d+(?:\.\d+)?px(?:\s+-?\d+(?:\.\d+)?px)?\s+(?:#[0-9a-f]{3,8}|rgba?\(\s*[\d.,\s%]+\))(?:,\s*(?:inset\s+)?-?\d+(?:\.\d+)?px\s+-?\d+(?:\.\d+)?px\s+\d+(?:\.\d+)?px(?:\s+-?\d+(?:\.\d+)?px)?\s+(?:#[0-9a-f]{3,8}|rgba?\(\s*[\d.,\s%]+\)))*)$/i;
const DURATION_PATTERN = /^\d+(?:\.\d+)?(?:ms|s)$/i;

function getMigrationColorDefaults(tokens, id) {
    let palette = EXTENDED_COLOR_OVERRIDES[id] || DEFAULT_EXTENDED_COLORS;
    if (!EXTENDED_COLOR_OVERRIDES[id]) {
        const background = tokens?.appBackground;
        if (typeof background === 'string' && /^#[0-9a-f]{6}$/i.test(background)) {
            const red = Number.parseInt(background.slice(1, 3), 16) / 255;
            const green = Number.parseInt(background.slice(3, 5), 16) / 255;
            const blue = Number.parseInt(background.slice(5, 7), 16) / 255;
            const linearize = (channel) => channel <= 0.04045
                ? channel / 12.92
                : ((channel + 0.055) / 1.055) ** 2.4;
            const luminance = 0.2126 * linearize(red)
                + 0.7152 * linearize(green)
                + 0.0722 * linearize(blue);
            if (luminance >= 0.65) palette = EXTENDED_COLOR_OVERRIDES.white;
            else if (luminance <= 0.006) palette = EXTENDED_COLOR_OVERRIDES.black;
        }
    }

    const panel = tokens?.panelBackground || palette.facetsBackground || DEFAULT_EXTENDED_COLORS.facetsBackground;
    const raised = tokens?.panelRaised || palette.menubarBackground || DEFAULT_EXTENDED_COLORS.menubarBackground;
    const control = tokens?.controlBackground || palette.dialogButtonBackground || DEFAULT_EXTENDED_COLORS.dialogButtonBackground;
    return {
        ...palette,
        facetsBackground: panel,
        titlebarBackground: panel,
        menubarBackground: raised,
        seekbarBackground: raised,
        playbackBarBackground: raised,
        statusBarBackground: raised,
        activitybarButtonBackground: control,
        playbackButtonBackground: control,
        volumeButtonBackground: control,
        dialogButtonBackground: control,
        activitybarBorder: palette.activitybarBorder || palette.borderSubtle || DEFAULT_EXTENDED_COLORS.activitybarBorder,
        spectrumBackground: tokens?.surfaceBackground || palette.spectrumBackground || DEFAULT_EXTENDED_COLORS.spectrumBackground,
        spectrumBarColorStart: tokens?.accentStrong || palette.spectrumBarColorStart || DEFAULT_EXTENDED_COLORS.spectrumBarColorStart,
        spectrumBarColorMid: tokens?.accent || palette.spectrumBarColorMid || DEFAULT_EXTENDED_COLORS.spectrumBarColorMid,
        spectrumBarColorEnd: tokens?.accentHover || palette.spectrumBarColorEnd || DEFAULT_EXTENDED_COLORS.spectrumBarColorEnd
    };
}

function isValidTokenValue(definition, value) {
    switch (definition.type) {
        case 'color':
            return typeof value === 'string'
                && (HEX_COLOR_PATTERN.test(value)
                    || RGB_COLOR_PATTERN.test(value)
                    || HSL_COLOR_PATTERN.test(value)
                    || value === 'transparent');
        case 'length':
            return typeof value === 'string' && LENGTH_PATTERN.test(value);
        case 'font-family':
            return typeof value === 'string' && FONT_FAMILY_PATTERN.test(value);
        case 'font-weight':
            return Number.isInteger(value) && value >= 100 && value <= 900;
        case 'line-height':
            return typeof value === 'number' && Number.isFinite(value) && value >= 1 && value <= 2;
        case 'shadow':
            return typeof value === 'string' && SHADOW_PATTERN.test(value);
        case 'duration':
            return typeof value === 'string' && DURATION_PATTERN.test(value);
        default:
            return false;
    }
}

export function normalizeThemeDefinition(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
        throw new TypeError('La definición del tema debe ser un objeto JSON.');
    }

    if (value.format !== undefined && value.format !== THEME_FILE_FORMAT) {
        throw new TypeError('El archivo no es un tema de CrayonShell.');
    }
    if (value.formatVersion !== undefined
        && ![1, 2, THEME_FILE_FORMAT_VERSION].includes(value.formatVersion)) {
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

    const unknownKeys = Object.keys(value.tokens)
        .filter((key) => !THEME_TOKEN_KEYS.includes(key));
    if (unknownKeys.length) {
        throw new TypeError('El tema contiene tokens desconocidos: ' + unknownKeys.join(', ') + '.');
    }

    const tokens = {};
    const migrationColors = getMigrationColorDefaults(value.tokens, id);
    for (const definition of THEME_TOKEN_DEFINITIONS) {
        const supplied = Object.hasOwn(value.tokens, definition.key);
        const tokenValue = supplied
            ? value.tokens[definition.key]
            : definition.type === 'color'
                ? migrationColors[definition.key] ?? definition.defaultValue
                : definition.defaultValue ?? THEME_DEFAULTS[definition.key];

        if (tokenValue === null || tokenValue === undefined
            || !isValidTokenValue(definition, tokenValue)) {
            throw new TypeError(
                'El token "' + definition.key + '" no tiene un valor válido de tipo '
                + definition.type + '.'
            );
        }
        tokens[definition.key] = definition.type === 'color'
            ? String(tokenValue).toLowerCase()
            : tokenValue;
    }

    return freezeTheme({
        id,
        name,
        description: typeof value.description === 'string'
            ? value.description.trim().slice(0, 180)
            : '',
        backgroundImage: normalizeThemeBackgroundImageReference(value.backgroundImage),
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
