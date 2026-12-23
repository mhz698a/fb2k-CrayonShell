export {
    normalizeStructureInfrastructure,
    resolveStructureYear,
    resolveStructureFolderCaptionFromPath,
    getStructureClassificationOptions,
    STRUCTURE_CLASSIFICATION_FORBIDDEN_VALUE,
    resolveStructureFolderMarker,
    STRUCTURE_FOLDER_MARKERS
} from './structureInfrastructure.js';

export {
    createStructureService,
    getStructureSourcePaths,
    CRAYONSHELL_DATA_DIRECTORY,
    CRAYONSHELL_INFRASTRUCTURE_PATH,
    STRUCTURE_INFRASTRUCTURE_FILE,
    VERBOSE_FOLDER_MAP_FILES,
    getVerboseFolderMapPaths,
    normalizeVerboseFolderMap,
    createVerboseFolderMapsService
} from './structureService.js';

export {
    createStructureDiagnosticsProvider,
    STRUCTURE_DIAGNOSTIC_ID
} from './structureDiagnostics.js';
