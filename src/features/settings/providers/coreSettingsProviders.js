import {
    loadActivityBarConfig,
    saveActivityBarConfig
} from '../../activitybar/config/storage.js';
import { activityBarActionRegistry } from '../../activitybar/actions/index.js';
import { normalizeActivityBarConfig } from '../../activitybar/config/schema.js';
import {
    loadExternalToolsConfig,
    normalizeExternalToolsConfig,
    saveExternalToolsConfig
} from '../../activitybar/config/externalTools.js';
import { resolveSettingsStorage } from '../storageAccess.js';
import {
    normalizeCoreUiSettings,
    readCoreUiSettings,
    writeCoreUiSettings
} from './coreUiSettings.js';
import {
    normalizeRefacetsColumnSplit,
    normalizeRefacetsPresentation,
    normalizeRefacetsSelection,
    readRefacetsColumnSplit,
    readRefacetsPresentation,
    readRefacetsSelection,
    writeRefacetsSettings
} from '../../refacets/refacetsSettings.js';
import {
    normalizeSpectrumSettings,
    readSpectrumSettings,
    writeSpectrumSettings
} from '../../spectrum/spectrumSettings.js';
import {
    normalizeYearbookExplorerSettings,
    readYearbookExplorerSettings,
    writeYearbookExplorerSettings
} from '../../yearbook/yearbookExplorerSettings.js';
import {
    normalizeWaveformCacheSettings,
    readWaveformCacheSettings,
    writeWaveformCacheSettings
} from '../../waveform/waveformCacheSettings.js';
import {
    normalizeDspAutoPresetSettings,
    readDspAutoPresetSettings,
    writeDspAutoPresetSettings
} from '../../dspAutoPreset/dspAutoPresetSettings.js';
import {
    normalizeThemeAutoPresetSettings,
    readThemeAutoPresetSettings,
    writeThemeAutoPresetSettings
} from '../../themeAutoPreset/themeAutoPresetSettings.js';
import {
    createWindowsColorAutoPresetSettingsProvider
} from '../../windowsColorAutoPresets/windowsColorAutoPresetSettings.js';
import {
    readPlaylistDisplaySettings,
    normalizePlaylistDisplaySettings,
    writePlaylistDisplaySettings
} from '../../playlist/playlistDisplaySettings.js';
import {
    readPlaylistSubsongFilterSettings,
    normalizePlaylistSubsongFilterSettings,
    writePlaylistSubsongFilterSettings
} from '../../playlist/playlistSubsongFilterSettings.js';

function getStorage(storage) {
    return resolveSettingsStorage(storage);
}

function getActivityBarImportWarnings(settings) {
    const availableActionIds = new Set(
        activityBarActionRegistry.getModules().flatMap((module) => module.actionIds)
    );
    const unavailableActionIds = settings.buttons
        .map((button) => button.actionId)
        .filter((actionId) => !availableActionIds.has(actionId));

    return unavailableActionIds.length
        ? [
            'La configuración contiene acciones que no están registradas en esta instalación: '
            + Array.from(new Set(unavailableActionIds)).join(', ')
            + '. Se conservarán como referencias declarativas y no se ejecutará código desconocido.'
        ]
        : [];
}

export function createCoreSettingsProviders(storageOverride) {
    const storage = getStorage(storageOverride);

    return [
        {
            id: 'core.ui',
            label: 'Interfaz general',
            description: 'Sidebar, panel de propiedades, ReFacets y preferencia de menú contextual compacto.',
            version: 1,
            order: 10,
            readSettings: () => readCoreUiSettings(storage),
            validateSettings: normalizeCoreUiSettings,
            applySettings: (value) => writeCoreUiSettings(value, storage)
        },
        {
            id: 'activitybar',
            label: 'ActivityBar',
            description: 'Accesos configurables, orden, etiquetas e iconos.',
            version: 1,
            order: 20,
            readSettings: () => loadActivityBarConfig(storage),
            validateSettings: normalizeActivityBarConfig,
            getImportWarnings: getActivityBarImportWarnings,
            applySettings: (value) => saveActivityBarConfig(value, storage)
        },
        {
            id: 'external-tools',
            label: 'Herramientas externas',
            description: 'Ejecutables, scripts y directorios configurados para herramientas externas.',
            version: 1,
            order: 30,
            readSettings: () => loadExternalToolsConfig(storage),
            validateSettings: normalizeExternalToolsConfig,
            applySettings: (value) => saveExternalToolsConfig(value, storage)
        },
        {
            id: 'playlist.display',
            label: 'Playlist',
            description: 'Plantillas de la primera y segunda línea de cada pista.',
            version: 1,
            order: 25,
            readSettings: () => readPlaylistDisplaySettings(storage),
            validateSettings: normalizePlaylistDisplaySettings,
            applySettings: (value) => writePlaylistDisplaySettings(value, storage)
        },
        {
            id: 'playlist.subsong-filter',
            label: 'Filtro de subsongs',
            description: 'Preferencia para excluir subsongs de las listas generadas por ReFacets.',
            version: 1,
            order: 26,
            readSettings: () => readPlaylistSubsongFilterSettings(storage),
            validateSettings: normalizePlaylistSubsongFilterSettings,
            applySettings: (value) => writePlaylistSubsongFilterSettings(value, storage)
        },
        {
            id: 'yearbook.explorer',
            label: 'Yearbook Explorer',
            description: 'Carpetas expandidas, expresadas como rutas relativas a la raíz.',
            version: 1,
            order: 40,
            readSettings: () => readYearbookExplorerSettings(
                loadExternalToolsConfig(storage).internalBasePath,
                storage
            ),
            validateSettings: normalizeYearbookExplorerSettings,
            applySettings: (value, context = {}) => {
                const externalTools = context.getSettings?.('external-tools')
                    || loadExternalToolsConfig(storage);
                return writeYearbookExplorerSettings(
                    value,
                    externalTools.internalBasePath,
                    storage
                );
            }
        },
        {
            id: 'refacets',
            label: 'ReFacets',
            description: 'Preferencias de presentación, divisor de columnas y selección de filtros.',
            version: 1,
            order: 50,
            readSettings: () => ({
                presentation: readRefacetsPresentation(storage),
                columnSplit: readRefacetsColumnSplit(storage),
                selection: readRefacetsSelection(storage)
            }),
            validateSettings: (value = {}) => {
                const source = value && typeof value === 'object' && !Array.isArray(value)
                    ? value
                    : {};
                return {
                    presentation: normalizeRefacetsPresentation(source.presentation),
                    columnSplit: normalizeRefacetsColumnSplit(source.columnSplit),
                    selection: normalizeRefacetsSelection(source.selection)
                };
            },
            applySettings: (value) => writeRefacetsSettings(value, storage)
        },
        {
            id: 'spectrum',
            label: 'Spectrum',
            description: 'Parámetros FFT, presentación, sensibilidad, paleta manual y sincronización de colores con el tema global.',
            version: 1,
            order: 60,
            readSettings: () => readSpectrumSettings(storage),
            validateSettings: normalizeSpectrumSettings,
            applySettings: (value) => writeSpectrumSettings(value, storage)
        },
        {
            id: 'waveform.cache',
            label: 'Caché de waveform',
            description: 'Presupuesto persistente de almacenamiento para segmentos y manifiestos de waveform.',
            version: 1,
            order: 70,
            readSettings: () => readWaveformCacheSettings(storage),
            validateSettings: normalizeWaveformCacheSettings,
            applySettings: (value) => writeWaveformCacheSettings(value, storage)
        },
        {
            id: 'dsp.auto-preset',
            label: 'DSP Auto Presets',
            description: 'Preset predeterminado y reglas automáticas por carpeta y canción.',
            version: 1,
            order: 80,
            readSettings: () => readDspAutoPresetSettings(storage),
            validateSettings: normalizeDspAutoPresetSettings,
            applySettings: (value) => writeDspAutoPresetSettings(value, storage)
        },
        {
            id: 'theme.auto-preset',
            label: 'Theme Auto-Presets',
            description: 'Tema predeterminado del Theme Engine y reglas automáticas por carpeta y canción.',
            version: 1,
            order: 85,
            readSettings: () => readThemeAutoPresetSettings(storage),
            validateSettings: normalizeThemeAutoPresetSettings,
            applySettings: (value) => writeThemeAutoPresetSettings(value, storage)
        },
        createWindowsColorAutoPresetSettingsProvider(storage)
    ];
}

export function registerCoreSettingsProviders(registry, storageOverride) {
    if (!registry || typeof registry.registerMany !== 'function'
        || typeof registry.has !== 'function') {
        throw new TypeError('Se requiere un SettingsRegistry válido.');
    }

    const providers = createCoreSettingsProviders(storageOverride);
    const existing = providers.filter((provider) => registry.has(provider.id));
    if (existing.length === providers.length) {
        return () => false;
    }
    if (existing.length > 0) {
        throw new Error(
            'El registro de ajustes contiene solo parte de los proveedores integrados: '
            + existing.map((provider) => provider.id).join(', ')
        );
    }

    return registry.registerMany(providers);
}
