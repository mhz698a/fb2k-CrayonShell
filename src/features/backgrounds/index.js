export {
    resolveBackgroundImageForTrack
} from './backgroundAutoPresetResolver.js';

export {
    backgroundAutoPresetService,
    createBackgroundAutoPresetService
} from './backgroundAutoPresetService.js';

export {
    backgroundAutoPresetController,
    createBackgroundAutoPresetController,
    startBackgroundAutoPresetController
} from './backgroundAutoPresetController.js';

export {
    DEFAULT_BACKGROUND_PRESENTATION,
    normalizeBackgroundImageSource,
    normalizeBackgroundPresentation
} from './backgroundPresentation.js';

export {
    BACKGROUND_PRESENTATION_STORAGE_KEY,
    BACKGROUND_PRESENTATION_SETTINGS_VERSION,
    createBackgroundPresentationSettingsProvider,
    normalizeBackgroundPresentationSettings,
    readBackgroundPresentationSettings,
    writeBackgroundPresentationSettings,
    registerBackgroundPresentationSettingsProvider
} from './backgroundPresentationSettings.js';

export {
    BACKGROUND_IMAGE_CACHE_LIMIT_BYTES,
    BACKGROUND_IMAGE_DIRECTORY,
    BACKGROUND_SETTINGS_PATH,
    MAX_BACKGROUND_IMAGE_BYTES,
    MAX_BACKGROUND_IMAGE_EDGE,
    MAX_BACKGROUND_IMAGE_PIXELS,
    createBackgroundImageService,
    backgroundImageService
} from './backgroundImageService.js';

export {
    BACKGROUND_SETTINGS_VERSION,
    DEFAULT_BACKGROUND_SETTINGS,
    createBackgroundSongRule,
    createBackgroundSubfolderRule,
    getBackgroundImageReferences,
    normalizeBackgroundImageReference,
    normalizeBackgroundRulePath,
    normalizeBackgroundSongRule,
    normalizeBackgroundSubfolderRule,
    normalizeBackgroundImageSettings,
    serializeBackgroundImageSettings
} from './backgroundImageSettings.js';
