import assert from 'node:assert/strict';
import test from 'node:test';
import { createSettingsRegistry } from './settingsRegistry.js';
import {
    applySettingsBackup,
    inspectSettingsBackup,
    SettingsImportRollbackError
} from './settingsImportService.js';
import { createSettingsBackup } from './settingsBackupService.js';
import { registerCoreSettingsProviders } from './providers/coreSettingsProviders.js';

function createMemoryStorage(initial = {}) {
    const values = new Map(Object.entries(initial));
    return {
        getItem(key) {
            return values.has(key) ? values.get(key) : null;
        },
        setItem(key, value) {
            values.set(key, String(value));
        },
        removeItem(key) {
            values.delete(key);
        },
        values
    };
}

function createContainer(providers, overrides = {}) {
    return {
        format: 'crayonshell-settings',
        formatVersion: 1,
        exportedAt: '2026-11-24T12:00:00.000Z',
        application: {
            name: 'CrayonShell',
            version: '0.2.0',
            runtime: 'browser'
        },
        providers,
        ...overrides
    };
}

function createSimpleProvider(id, version = 1, initialValue = 'local', overrides = {}) {
    let value = initialValue;
    const provider = {
        id,
        label: id,
        version,
        readSettings: () => ({ value }),
        validateSettings: (settings) => {
            if (!settings || typeof settings.value !== 'string') {
                throw new TypeError('El campo value debe ser texto.');
            }
            return { value: settings.value };
        },
        applySettings: (settings) => {
            value = settings.value;
        },
        getValue: () => value,
        ...overrides
    };
    return provider;
}

test('exports and restores Windows Color Auto Presets rules and activation state', async () => {
    const windowsColorSettings = {
        enabled: true,
        presets: {
            night: { target: 'accent', color: '#123456' },
            white: { target: 'accent', color: '#abcdef' }
        }
    };
    const sourceStorage = createMemoryStorage({
        'crayonshell.windowsColorAutoPresets.v1': JSON.stringify({
            version: 4,
            settings: windowsColorSettings
        })
    });
    const sourceRegistry = createSettingsRegistry();
    registerCoreSettingsProviders(sourceRegistry, sourceStorage);

    const backup = createSettingsBackup(sourceRegistry);
    assert.deepEqual(
        backup.providers['windows.color-auto-presets'],
        { version: 4, settings: windowsColorSettings }
    );

    const destinationStorage = createMemoryStorage({
        'crayonshell.windowsColorAutoPresets.v1': JSON.stringify({
            version: 4,
            settings: {
                enabled: false,
                presets: {
                    old: { target: 'accent', color: '#ff0000' }
                }
            }
        })
    });
    const destinationRegistry = createSettingsRegistry();
    registerCoreSettingsProviders(destinationRegistry, destinationStorage);

    const plan = inspectSettingsBackup(destinationRegistry, backup);
    const preview = plan.providers.find((row) => row.id === 'windows.color-auto-presets');
    assert.equal(preview.status, 'ready');
    assert.deepEqual(preview.settings, windowsColorSettings);

    const result = await applySettingsBackup(destinationRegistry, backup, {
        providerIds: ['windows.color-auto-presets']
    });
    assert.equal(result.success, true);
    assert.ok(result.importedProviderIds.includes('windows.color-auto-presets'));

    const restored = JSON.parse(
        destinationStorage.getItem('crayonshell.windowsColorAutoPresets.v1')
    );
    assert.equal(restored.version, 4);
    assert.deepEqual(restored.settings, windowsColorSettings);
});

test('exports and restores the playlist subsong filter preference', async () => {
    const sourceStorage = createMemoryStorage({
        'crayonshell.playlist.subsong-filter.v1': JSON.stringify({
            version: 1,
            enabled: true
        })
    });
    const sourceRegistry = createSettingsRegistry();
    registerCoreSettingsProviders(sourceRegistry, sourceStorage);
    const backup = createSettingsBackup(sourceRegistry);

    assert.deepEqual(backup.providers['playlist.subsong-filter'], {
        version: 1,
        settings: {
            version: 1,
            enabled: true
        }
    });

    const destinationStorage = createMemoryStorage();
    const destinationRegistry = createSettingsRegistry();
    registerCoreSettingsProviders(destinationRegistry, destinationStorage);

    const plan = inspectSettingsBackup(destinationRegistry, backup);
    const row = plan.providers.find((entry) => entry.id === 'playlist.subsong-filter');
    assert.equal(row.status, 'ready');
    assert.deepEqual(row.settings, { version: 1, enabled: true });

    const result = await applySettingsBackup(destinationRegistry, backup, {
        providerIds: ['playlist.subsong-filter']
    });

    assert.equal(result.success, true);
    assert.ok(result.importedProviderIds.includes('playlist.subsong-filter'));
    assert.deepEqual(
        JSON.parse(destinationStorage.getItem('crayonshell.playlist.subsong-filter.v1')),
        { version: 1, enabled: true }
    );
});

test('inspects a backup without writing and exposes provider versions and machine-specific warnings', () => {
    const storage = createMemoryStorage({
        'crayonshell.externalTools.v1': JSON.stringify({
            internalBasePath: 'E:\\SourceInternal',
            recycleBinPath: 'E:\\SourceRecycle',
        }),
        'crayonshell.yearbookExplorer.expanded.v1': JSON.stringify({
            rootPath: 'E:\\SourceInternal',
            paths: ['E:\\SourceInternal\\2024']
        })
    });
    const registry = createSettingsRegistry();
    registerCoreSettingsProviders(registry, storage);

    const backup = createSettingsBackup(registry);
    const plan = inspectSettingsBackup(registry, JSON.stringify(backup));

    assert.equal(plan.canApply, true);
    assert.equal(plan.providers.find((row) => row.id === 'external-tools').status, 'ready');
    assert.equal(plan.providers.find((row) => row.id === 'external-tools').machineDependent, true);
    assert.ok(plan.providers.find((row) => row.id === 'external-tools')
        .machineDependentFields.includes('internalBasePath'));
    assert.ok(plan.providers.find((row) => row.id === 'external-tools').warnings.length > 0);
    assert.equal(
        plan.providers.find((row) => row.id === 'yearbook.explorer').destinationRoot,
        'E:\\SourceInternal'
    );
    assert.equal(storage.getItem('crayonshell.externalTools.v1'), JSON.stringify({
        internalBasePath: 'E:\\SourceInternal',
        recycleBinPath: 'E:\\SourceRecycle',
    }));
});

test('restores portable providers and rebuilds Yearbook paths under the local root by default', async () => {
    const sourceStorage = createMemoryStorage({
        'crayonshell.externalTools.v1': JSON.stringify({
            internalBasePath: 'E:\\SourceInternal',
            recycleBinPath: 'E:\\SourceRecycle',
            pythonExecutable: 'pythonw.exe'
        }),
        'crayonshell.yearbookExplorer.expanded.v1': JSON.stringify({
            rootPath: 'E:\\SourceInternal',
            paths: ['E:\\SourceInternal\\2024', 'E:\\SourceInternal\\2024\\Graduación']
        }),
        'crayonshell.sidebar.width.v1': '440'
    });
    const sourceRegistry = createSettingsRegistry();
    registerCoreSettingsProviders(sourceRegistry, sourceStorage);
    const backup = createSettingsBackup(sourceRegistry);

    const destinationStorage = createMemoryStorage({
        'crayonshell.externalTools.v1': JSON.stringify({
            internalBasePath: 'F:\\LocalInternal',
            recycleBinPath: 'F:\\LocalRecycle',
        })
    });
    const destinationRegistry = createSettingsRegistry();
    registerCoreSettingsProviders(destinationRegistry, destinationStorage);

    const result = await applySettingsBackup(destinationRegistry, backup);
    assert.equal(result.success, true);
    assert.equal(result.requiresReload, true);
    assert.equal(result.importedProviderIds.includes('external-tools'), false);
    assert.equal(result.importedProviderIds.includes('yearbook.explorer'), true);
    const localExternalTools = JSON.parse(destinationStorage.getItem('crayonshell.externalTools.v1'));
    assert.equal(localExternalTools.internalBasePath, 'F:\\LocalInternal');
    assert.equal(Object.hasOwn(localExternalTools, 'structureRepositoryPath'), false);

    const yearbook = JSON.parse(
        destinationStorage.getItem('crayonshell.yearbookExplorer.expanded.v1')
    );
    assert.equal(yearbook.rootPath, 'F:\\LocalInternal');
    assert.deepEqual(yearbook.paths, [
        'F:\\LocalInternal\\2024',
        'F:\\LocalInternal\\2024\\Graduación'
    ]);
    assert.equal(destinationStorage.getItem('crayonshell.sidebar.width.v1'), '440');
});

test('requires explicit confirmation before importing machine-dependent External Tools values', async () => {
    const sourceStorage = createMemoryStorage({
        'crayonshell.externalTools.v1': JSON.stringify({
            internalBasePath: 'E:\\SourceInternal',
            recycleBinPath: 'E:\\SourceRecycle',
            structureRepositoryPath: 'E:\\SourceStructure'
        })
    });
    const sourceRegistry = createSettingsRegistry();
    registerCoreSettingsProviders(sourceRegistry, sourceStorage);
    const backup = createSettingsBackup(sourceRegistry);

    const destinationStorage = createMemoryStorage({
        'crayonshell.externalTools.v1': JSON.stringify({
            internalBasePath: 'F:\\LocalInternal',
            recycleBinPath: 'F:\\LocalRecycle',
            structureRepositoryPath: 'F:\\LocalStructure'
        })
    });
    const destinationRegistry = createSettingsRegistry();
    registerCoreSettingsProviders(destinationRegistry, destinationStorage);

    await assert.rejects(
        applySettingsBackup(destinationRegistry, backup, {
            providerIds: ['external-tools']
        }),
        /requiere confirmación explícita/
    );

    await applySettingsBackup(destinationRegistry, backup, {
        providerIds: ['external-tools'],
        confirmMachineDependent: true
    });
    const imported = JSON.parse(destinationStorage.getItem('crayonshell.externalTools.v1'));
    assert.equal(imported.internalBasePath, 'E:\\SourceInternal');
    assert.equal(imported.recycleBinPath, 'E:\\SourceRecycle');
});


test('exports and restores compact contextual menu and global Spectrum theme synchronization preferences', async () => {
    const sourceStorage = createMemoryStorage({
        'crayonshell.menu.presentation.v1': 'contextual',
        'crayonshell.spectrum.settings.v1': JSON.stringify({
            syncThemeColors: false,
            backgroundColor: '#112233',
            barColorStart: '#223344',
            barColorMid: '#334455',
            barColorEnd: '#445566'
        })
    });
    const sourceRegistry = createSettingsRegistry();
    registerCoreSettingsProviders(sourceRegistry, sourceStorage);
    const backup = createSettingsBackup(sourceRegistry);

    assert.equal(backup.providers['core.ui'].settings.menuPresentation, 'contextual');
    assert.equal(backup.providers.spectrum.settings.syncThemeColors, false);

    const destinationStorage = createMemoryStorage({
        'crayonshell.menu.presentation.v1': 'traditional',
        'crayonshell.spectrum.settings.v1': JSON.stringify({ syncThemeColors: true })
    });
    const destinationRegistry = createSettingsRegistry();
    registerCoreSettingsProviders(destinationRegistry, destinationStorage);

    const result = await applySettingsBackup(destinationRegistry, backup);

    assert.equal(result.success, true);
    assert.ok(result.importedProviderIds.includes('core.ui'));
    assert.ok(result.importedProviderIds.includes('spectrum'));
    assert.equal(destinationStorage.getItem('crayonshell.menu.presentation.v1'), 'contextual');
    assert.equal(
        JSON.parse(destinationStorage.getItem('crayonshell.spectrum.settings.v1')).syncThemeColors,
        false
    );
});

test('migrates older provider data through its registered migration function', () => {
    const registry = createSettingsRegistry();
    registry.register({
        id: 'example',
        label: 'Ejemplo',
        version: 2,
        readSettings: () => ({ count: 0 }),
        validateSettings: (value) => ({ count: Number(value.count) }),
        migrateSettings: (value, fromVersion) => ({
            count: Number(value.oldCount) + fromVersion
        }),
        applySettings: () => {}
    });

    const plan = inspectSettingsBackup(registry, createContainer({
        example: { version: 1, settings: { oldCount: 4 } }
    }));
    const row = plan.providers.find((entry) => entry.id === 'example');

    assert.equal(row.status, 'migrated');
    assert.equal(row.sourceVersion, 1);
    assert.equal(row.targetVersion, 2);
    assert.deepEqual(row.settings, { count: 5 });
    assert.equal(plan.summary.migrations, 1);
});

test('reports newer, missing and unknown provider versions without applying them', () => {
    const registry = createSettingsRegistry();
    registry.register(createSimpleProvider('known', 1));

    const plan = inspectSettingsBackup(registry, createContainer({
        known: { version: 2, settings: { value: 'newer' } },
        removed: { version: 1, settings: { value: 'unknown' } }
    }));

    assert.equal(plan.providers.find((row) => row.id === 'known').status, 'newer-version');
    assert.equal(plan.providers.find((row) => row.id === 'removed').status, 'unknown');
    assert.equal(plan.summary.newerVersions, 1);
    assert.equal(plan.summary.unknown, 1);
    assert.equal(plan.providers.find((row) => row.id === 'known').settings, null);
});

test('marks invalid provider data in the preview and refuses to apply it', async () => {
    const provider = createSimpleProvider('broken', 1, 'local', {
        validateSettings: () => {
            throw new Error('Contenido inválido');
        }
    });
    const registry = createSettingsRegistry();
    registry.register(provider);
    const backup = createContainer({
        broken: { version: 1, settings: { value: 'incoming' } }
    });

    const plan = inspectSettingsBackup(registry, backup);
    assert.equal(plan.providers[0].status, 'invalid');
    assert.match(plan.providers[0].error, /Contenido inválido/);
    await assert.rejects(
        applySettingsBackup(registry, backup),
        /No hay proveedores compatibles seleccionados/
    );
    assert.equal(provider.getValue(), 'local');
});

test('rejects invalid JSON, unsupported container versions and unsafe object keys', () => {
    const registry = createSettingsRegistry();
    registry.register(createSimpleProvider('example'));

    assert.throws(
        () => inspectSettingsBackup(registry, '{invalid'),
        /JSON válido/
    );
    assert.throws(
        () => inspectSettingsBackup(registry, createContainer({}, { formatVersion: 99 })),
        /versión de formato más reciente/
    );
    assert.throws(
        () => inspectSettingsBackup(
            registry,
            '{"format":"crayonshell-settings","formatVersion":1,"providers":{"__proto__":{"version":1,"settings":{}}}}'
        ),
        /propiedad no permitida/
    );
});

test('rolls back every attempted provider when one provider fails during application', async () => {
    const registry = createSettingsRegistry();
    const first = createSimpleProvider('first', 1, 'old-first');
    let failIncomingValue = true;
    let secondValue = 'old-second';
    const second = createSimpleProvider('second', 1, 'old-second', {
        applySettings(settings) {
            secondValue = settings.value;
            if (settings.value === 'new-second' && failIncomingValue) {
                secondValue = 'partially-written';
                failIncomingValue = false;
                throw new Error('Fallo de escritura simulado');
            }
        },
        readSettings() {
            return { value: secondValue };
        },
        getValue() {
            return secondValue;
        }
    });
    registry.registerMany([first, second]);

    const backup = createContainer({
        first: { version: 1, settings: { value: 'new-first' } },
        second: { version: 1, settings: { value: 'new-second' } }
    });

    await assert.rejects(
        applySettingsBackup(registry, backup),
        /Fallo de escritura simulado/
    );
    assert.equal(first.getValue(), 'old-first');
    assert.equal(second.getValue(), 'old-second');
});

test('reports a rollback failure separately from the original apply failure', async () => {
    const registry = createSettingsRegistry();
    let value = 'local';
    const provider = {
        id: 'unstable',
        label: 'Inestable',
        version: 1,
        readSettings: () => ({ value }),
        validateSettings: (settings) => ({ value: settings.value }),
        applySettings: (settings) => {
            if (settings.value === 'incoming') {
                value = 'partially-written';
                throw new Error('Apply failed');
            }
            if (settings.value === 'local') {
                throw new Error('Rollback failed');
            }
            value = settings.value;
        }
    };
    registry.register(provider);
    const backup = createContainer({
        unstable: { version: 1, settings: { value: 'incoming' } }
    });

    await assert.rejects(
        applySettingsBackup(registry, backup),
        (error) => {
            assert.ok(error instanceof SettingsImportRollbackError);
            assert.match(error.cause.message, /Apply failed/);
            assert.equal(error.rollbackErrors.length, 1);
            return true;
        }
    );
});


test('reports ActivityBar action IDs that are unavailable in the current installation', () => {
    const storage = createMemoryStorage({
        'crayonshell.activitybar.config.v1': JSON.stringify({
            version: 1,
            buttons: [{
                id: 'plugin.futureAction',
                actionId: 'plugin.futureAction',
                label: 'Acción externa',
                icon: 'music'
            }]
        })
    });
    const registry = createSettingsRegistry();
    registerCoreSettingsProviders(registry, storage);

    const backup = createSettingsBackup(registry);
    const plan = inspectSettingsBackup(registry, backup);
    const row = plan.providers.find((entry) => entry.id === 'activitybar');

    assert.ok(row.warnings.some((warning) => warning.includes('plugin.futureAction')));
    assert.ok(row.warnings.some((warning) => warning.includes('no se ejecutará código desconocido')));
});
