import { createThemeService } from './themeService.js';
import { backgroundImageService } from '../backgrounds/backgroundImageService.js';

export { createThemeService, THEME_DIRECTORY, THEME_DEFAULT_STORAGE_KEY } from './themeService.js';
export { createThemeArchive, readThemeArchive } from './themeArchive.js';
export {
    BUILT_IN_THEMES,
    BUILT_IN_THEME_IDS,
    THEME_ACTIVE_STORAGE_KEY,
    THEME_FILE_FORMAT,
    THEME_FILE_FORMAT_VERSION,
    THEME_TOKEN_KEYS,
    THEME_COLOR_TOKEN_KEYS,
    THEME_TOKEN_DEFINITIONS,
    LEGACY_THEME_COLOR_TOKEN_KEYS,
    normalizeThemeDefinition,
    normalizeThemeBackgroundImageReference,
    toBackgroundLibraryImageReference,
    toThemeBackgroundImageReference,
    serializeThemeDefinition
} from './themePresets.js';
export {
    createThemeSettingsProvider,
    normalizeThemeSettings,
    registerThemeSettingsProvider
} from './themeSettingsProvider.js';

export const themeService = createThemeService({ imageService: backgroundImageService });
