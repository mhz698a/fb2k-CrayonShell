import assert from 'node:assert/strict';
import test from 'node:test';
import {
    BUILT_IN_THEMES,
    THEME_ACTIVE_STORAGE_KEY,
    THEME_FILE_FORMAT,
    THEME_COLOR_TOKEN_KEYS,
    LEGACY_THEME_COLOR_TOKEN_KEYS,
    THEME_TOKEN_DEFINITIONS,
    THEME_TOKEN_KEYS,
    normalizeThemeDefinition,
    normalizeThemeBackgroundImageReference,
    toBackgroundLibraryImageReference,
    toThemeBackgroundImageReference,
    serializeThemeDefinition
} from './themePresets.js';
import {
    createThemeService,
    THEME_DIRECTORY,
    THEME_DEFAULT_STORAGE_KEY
} from './themeService.js';
import {
    createThemeSettingsProvider,
    registerThemeSettingsProvider
} from './themeSettingsProvider.js';
import { createSettingsRegistry } from '../settings/settingsRegistry.js';

function createStorage(initial = {}) {
    const values = new Map(Object.entries(initial));
    return {
        getItem(key) {
            return values.get(key) ?? null;
        },
        setItem(key, value) {
            values.set(key, String(value));
        },
        values
    };
}

function createRoot() {
    const properties = new Map();
    const attributes = new Map();
    return {
        properties,
        attributes,
        style: {
            setProperty(key, value) {
                properties.set(key, value);
            }
        },
        setAttribute(key, value) {
            attributes.set(key, value);
        },
        removeAttribute(key) {
            attributes.delete(key);
        }
    };
}

function createSdk(files = {}) {
    const documents = new Map(Object.entries(files));
    const writes = [];
    return {
        writes,
        documents,
        file: {
            async list(path, options) {
                assert.equal(path, THEME_DIRECTORY);
                assert.deepEqual(options, { pattern: '*.json' });
                return {
                    success: true,
                    files: Array.from(documents.keys())
                        .filter((filePath) => filePath.toLowerCase().endsWith('.json'))
                        .map((filePath) => filePath.slice(filePath.lastIndexOf(String.fromCharCode(92)) + 1))
                };
            },
            async read(path) {
                if (!documents.has(path)) {
                    return { success: false, code: 'NOT_FOUND', error: 'Not found' };
                }
                return { success: true, content: documents.get(path) };
            },
            async write(path, content, options) {
                writes.push({ path, content, options });
                documents.set(path, content);
                return { success: true, bytesWritten: content.length };
            },
            async delete(path, options) {
                documents.delete(path);
                return { success: true, path, options };
            }
        }
    };
}

function makeCustomTheme(id = 'midnight-blue') {
    return {
        id,
        name: 'Midnight Blue',
        description: 'Tema personalizado de prueba.',
        tokens: { ...BUILT_IN_THEMES[2].tokens, accent: '#287bd1' }
    };
}

test('registra los tres temas integrados con el esquema visual tipado completo', () => {
    assert.deepEqual(BUILT_IN_THEMES.map((theme) => theme.id), ['default', 'white', 'black']);
    assert.equal(LEGACY_THEME_COLOR_TOKEN_KEYS.length, 24);
    assert.equal(THEME_COLOR_TOKEN_KEYS.length, 81);
    assert.equal(THEME_TOKEN_KEYS.length, 122);
    assert.equal(new Set(THEME_TOKEN_KEYS).size, THEME_TOKEN_KEYS.length);
    assert.ok(THEME_TOKEN_DEFINITIONS.some((definition) => definition.category === 'typography'));
    assert.ok(THEME_TOKEN_DEFINITIONS.some((definition) => definition.category === 'spacing'));
    assert.ok(THEME_TOKEN_DEFINITIONS.some((definition) => definition.category === 'effects'));
    for (const theme of BUILT_IN_THEMES) {
        assert.deepEqual(Object.keys(theme.tokens).sort(), [...THEME_TOKEN_KEYS].sort());
    }
});

test('valida las definiciones y serializa el formato de archivo de tema', () => {
    const theme = normalizeThemeDefinition(makeCustomTheme());
    const parsed = JSON.parse(serializeThemeDefinition(theme));

    assert.equal(parsed.format, THEME_FILE_FORMAT);
    assert.equal(parsed.formatVersion, 3);
    assert.equal(parsed.id, 'midnight-blue');
    assert.equal(parsed.tokens.accent, '#287bd1');
    assert.throws(() => normalizeThemeDefinition({
        ...makeCustomTheme(),
        id: '../escape'
    }), /ID corto/);
    assert.throws(() => normalizeThemeDefinition({
        ...makeCustomTheme(),
        tokens: { ...makeCustomTheme().tokens, accent: 'red' }
    }), /tipo color/);
    assert.throws(() => normalizeThemeDefinition({
        ...makeCustomTheme(),
        tokens: { ...makeCustomTheme().tokens, unexpected: '#ffffff' }
    }), /tokens desconocidos/);
});

test('v3 accepts only a relative shared-background reference and serializes it as JSON metadata', () => {
    const asset = 'backgrounds/bg_0123456789abcdef0123456789abcdef.webp';
    const theme = normalizeThemeDefinition({
        ...makeCustomTheme(),
        format: THEME_FILE_FORMAT,
        formatVersion: 3,
        backgroundImage: '../' + asset
    });
    const parsed = JSON.parse(serializeThemeDefinition(theme));

    assert.equal(theme.backgroundImage, '../' + asset);
    assert.equal(parsed.backgroundImage, '../' + asset);
    assert.equal(parsed.formatVersion, 3);
    assert.equal(toThemeBackgroundImageReference(asset), '../' + asset);
    assert.equal(toBackgroundLibraryImageReference('../' + asset), asset);
    assert.equal(normalizeThemeBackgroundImageReference(''), '');
    assert.throws(() => normalizeThemeBackgroundImageReference('C:\\Images\\cover.webp'));
    assert.throws(() => normalizeThemeBackgroundImageReference('../../outside.webp'));
    assert.throws(() => normalizeThemeBackgroundImageReference('../themes/other.json'));
});

test('imports v1 and v2 themes without background fields and upgrades them to v3', () => {
    for (const version of [1, 2]) {
        const theme = normalizeThemeDefinition({
            ...makeCustomTheme('legacy-' + version),
            format: THEME_FILE_FORMAT,
            formatVersion: version
        });
        const serialized = JSON.parse(serializeThemeDefinition(theme));
        assert.equal(theme.backgroundImage, '');
        assert.equal(serialized.formatVersion, 3);
        assert.equal(serialized.backgroundImage, '');
    }
});

test('keeps the legacy themeImages mapping when writing the v3 theme JSON fails', async () => {
    const asset = 'backgrounds/bg_0123456789abcdef0123456789abcdef.webp';
    const theme = makeCustomTheme('legacy-background-write-failure');
    const themePath = THEME_DIRECTORY + String.fromCharCode(92) + theme.id + '.json';
    const sdk = createSdk({
        [themePath]: JSON.stringify({
            format: THEME_FILE_FORMAT,
            formatVersion: 2,
            ...theme
        })
    });
    const originalWrite = sdk.file.write.bind(sdk.file);
    sdk.file.write = async (path, content, options) => {
        if (path === themePath) {
            return { success: false, code: 'ACCESS_DENIED', error: 'Write denied' };
        }
        return originalWrite(path, content, options);
    };
    const backgroundSettings = { themeImages: { [theme.id]: asset } };
    const imageService = {
        setThemeReferenceProvider() {},
        async initialize() { return { settings: backgroundSettings }; },
        async removeThemeImage(themeId) { delete backgroundSettings.themeImages[themeId]; },
        async loadImageDataUrl() { return 'data:image/webp;base64,IMAGE'; }
    };
    const service = createThemeService({
        getSdk: () => sdk,
        imageService,
        root: createRoot(),
        storage: createStorage()
    });

    const snapshot = await service.initialize();

    assert.equal(backgroundSettings.themeImages[theme.id], asset);
    assert.equal(service.getTheme(theme.id).backgroundImage, '');
    assert.equal(snapshot.backgroundMigrationWarnings.length, 1);
    assert.match(snapshot.backgroundMigrationWarnings[0], /No se pudo migrar/i);
});

test('migrates the temporary themeImages mapping into the v3 theme JSON before removing it', async () => {
    const asset = 'backgrounds/bg_0123456789abcdef0123456789abcdef.webp';
    const theme = makeCustomTheme('legacy-background');
    const sdk = createSdk({
        [THEME_DIRECTORY + String.fromCharCode(92) + theme.id + '.json']:
            JSON.stringify({ format: THEME_FILE_FORMAT, formatVersion: 2, ...theme })
    });
    const backgroundSettings = { themeImages: { [theme.id]: asset } };
    const imageService = {
        setThemeReferenceProvider(provider) { this.getThemeReferences = provider; },
        async initialize() { return { settings: backgroundSettings }; },
        async removeThemeImage(themeId) { delete backgroundSettings.themeImages[themeId]; },
        async loadImageDataUrl() {
            const error = new Error('La imagen no existe en la biblioteca.');
            error.code = 'BACKGROUND_IMAGE_NOT_FOUND';
            throw error;
        }
    };
    const service = createThemeService({
        getSdk: () => sdk,
        imageService,
        root: createRoot(),
        storage: createStorage()
    });

    const snapshot = await service.initialize();
    const saved = JSON.parse(sdk.documents.get(
        THEME_DIRECTORY + String.fromCharCode(92) + theme.id + '.json'
    ));

    assert.equal(saved.formatVersion, 3);
    assert.equal(saved.backgroundImage, '../' + asset);
    assert.equal(backgroundSettings.themeImages[theme.id], undefined);
    assert.equal(service.getTheme(theme.id).backgroundImage, '../' + asset);
    assert.equal(snapshot.backgroundMigrationWarnings.length, 1);
    assert.match(snapshot.backgroundMigrationWarnings[0], /no está disponible/i);
    assert.equal(imageService.getThemeReferences()[0].reference, asset);
});


test('migra definiciones JSON v1 y completa los tokens tipados con valores predeterminados', () => {
    const legacyTokens = Object.fromEntries(LEGACY_THEME_COLOR_TOKEN_KEYS.map((key) => [
        key,
        BUILT_IN_THEMES[0].tokens[key]
    ]));
    const migrated = normalizeThemeDefinition({
        format: THEME_FILE_FORMAT,
        formatVersion: 1,
        id: 'legacy-theme',
        name: 'Legacy Theme',
        tokens: legacyTokens
    });

    assert.equal(migrated.tokens.accent, BUILT_IN_THEMES[0].tokens.accent);
    assert.equal(migrated.tokens.fontFamilyUi, 'Calibri, sans-serif');
    assert.equal(migrated.tokens.waveformColor, BUILT_IN_THEMES[0].tokens.waveformColor);
    assert.equal(migrated.tokens.facetsBackground, legacyTokens.panelBackground);
    assert.equal(migrated.tokens.titlebarBackground, legacyTokens.panelBackground);
    assert.equal(migrated.tokens.menubarBackground, legacyTokens.panelRaised);
    assert.equal(migrated.tokens.activitybarButtonBackground, legacyTokens.controlBackground);
    assert.equal(migrated.tokens.spectrumBackground, legacyTokens.surfaceBackground);
    assert.equal(migrated.tokens.spectrumBarColorStart, legacyTokens.accentStrong);
    assert.equal(migrated.tokens.spectrumBarColorMid, legacyTokens.accent);
    assert.equal(migrated.tokens.spectrumBarColorEnd, legacyTokens.accentHover);
    const serialized = JSON.parse(serializeThemeDefinition(migrated));
    assert.equal(serialized.formatVersion, 3);
    assert.equal(Object.keys(serialized.tokens).length, THEME_TOKEN_KEYS.length);

    const legacyWhiteTokens = Object.fromEntries(LEGACY_THEME_COLOR_TOKEN_KEYS.map((key) => [
        key,
        BUILT_IN_THEMES[1].tokens[key]
    ]));
    const migratedWhite = normalizeThemeDefinition({
        format: THEME_FILE_FORMAT,
        formatVersion: 1,
        id: 'custom-light',
        name: 'Custom Light',
        tokens: legacyWhiteTokens
    });
    assert.equal(migratedWhite.tokens.borderSubtle, 'rgba(0, 0, 0, .16)');
    assert.equal(migratedWhite.tokens.waveformColor, 'rgba(70, 80, 90, .78)');

    const legacyBlackTokens = Object.fromEntries(LEGACY_THEME_COLOR_TOKEN_KEYS.map((key) => [
        key,
        BUILT_IN_THEMES[2].tokens[key]
    ]));
    const migratedBlack = normalizeThemeDefinition({
        format: THEME_FILE_FORMAT,
        formatVersion: 1,
        id: 'custom-black',
        name: 'Custom Black',
        tokens: legacyBlackTokens
    });
    assert.equal(migratedBlack.tokens.waveformColor, 'rgba(190, 200, 210, .90)');
});

test('valida los tipos de tokens tipográficos, métricos y de efectos', () => {
    const base = makeCustomTheme();
    assert.throws(() => normalizeThemeDefinition({
        ...base,
        tokens: { ...base.tokens, fontSizeMd: 'calc(100%);color:red' }
    }), /tipo length/);
    assert.throws(() => normalizeThemeDefinition({
        ...base,
        tokens: { ...base.tokens, fontWeightMedium: 950 }
    }), /tipo font-weight/);
    assert.throws(() => normalizeThemeDefinition({
        ...base,
        tokens: { ...base.tokens, shadowMd: 'url(javascript:alert(1))' }
    }), /tipo shadow/);
});


test('las aplicaciones temporales de Auto-Presets no reemplazan la preferencia manual persistida', async () => {
    const storage = createStorage({
        [THEME_ACTIVE_STORAGE_KEY]: JSON.stringify({ activeThemeId: 'white' })
    });
    const service = createThemeService({
        storage,
        root: createRoot(),
        getSdk: () => ({
            file: {
                async list() {
                    return { success: false, code: 'NOT_FOUND', error: 'Not found' };
                }
            }
        })
    });

    await service.initialize();
    service.applyTheme('black', { persist: false });

    assert.equal(service.getSnapshot().activeThemeId, 'black');
    assert.equal(service.getSnapshot().preferredThemeId, 'white');
    assert.deepEqual(JSON.parse(storage.getItem(THEME_ACTIVE_STORAGE_KEY)), {
        activeThemeId: 'white'
    });

    service.applyTheme('default');
    assert.equal(service.getSnapshot().activeThemeId, 'default');
    assert.equal(service.getSnapshot().preferredThemeId, 'default');
    assert.deepEqual(JSON.parse(storage.getItem(THEME_ACTIVE_STORAGE_KEY)), {
        activeThemeId: 'default'
    });
});

test('restaura el tema activo desde el respaldo local y aplica variables CSS', async () => {
    const storage = createStorage({
        [THEME_ACTIVE_STORAGE_KEY]: JSON.stringify({ activeThemeId: 'white' })
    });
    const root = createRoot();
    const service = createThemeService({
        storage,
        root,
        getSdk: () => ({
            file: {
                async list() {
                    return { success: false, code: 'NOT_FOUND', error: 'Not found' };
                }
            }
        })
    });

    const snapshot = await service.initialize();
    assert.equal(snapshot.activeThemeId, 'white');
    assert.equal(snapshot.preferredThemeId, 'white');
    assert.equal(root.attributes.get('data-crayonshell-theme'), 'white');
    assert.equal(root.properties.get('--cs-app-background'), '#f4f4f4');
    assert.equal(root.properties.get('--cs-accent'), '#0067a8');
    assert.equal(root.properties.get('--cs-font-family-ui'), 'Calibri, sans-serif');
    assert.equal(root.properties.get('--cs-border-subtle'), 'rgba(0, 0, 0, .16)');
    assert.equal(root.properties.get('--cs-waveform-color'), 'rgba(70, 80, 90, .78)');
    assert.equal(root.properties.get('--cs-facets-background'), '#ffffff');
    assert.equal(root.properties.get('--cs-titlebar-background'), '#ffffff');
    assert.equal(root.properties.get('--cs-spectrum-background'), '#ffffff');
    assert.equal(root.properties.get('--cs-spectrum-bar-color-start'), '#075f95');
    assert.equal(root.properties.get('--cs-spectrum-bar-color-mid'), '#0067a8');
    assert.equal(root.properties.get('--cs-spectrum-bar-color-end'), '#55a7c9');
    assert.equal(root.properties.get('--cs-shadow-lg'), '0px 16px 48px rgba(0, 0, 0, .55)');
    for (const key of THEME_TOKEN_KEYS) {
        const cssKey = '--cs-' + key.replace(/[A-Z]/g, (letter) => '-' + letter.toLowerCase());
        assert.ok(root.properties.has(cssKey), 'Falta aplicar el token CSS ' + cssKey);
    }
});

test('guarda los temas en la carpeta CrayonShell del perfil con escritura atómica', async () => {
    const sdk = createSdk();
    const service = createThemeService({
        getSdk: () => sdk,
        root: createRoot(),
        storage: createStorage()
    });

    await service.initialize();
    const result = await service.saveActiveTheme();

    assert.equal(result.path, THEME_DIRECTORY + String.fromCharCode(92) + 'default.json');
    assert.equal(sdk.writes.length, 1);
    assert.deepEqual(sdk.writes[0].options, { atomic: true });
    assert.equal(JSON.parse(sdk.writes[0].content).id, 'default');
});

test('importa temas personalizados, recarga su archivo y permite activarlos', async () => {
    const sdk = createSdk();
    const storage = createStorage();
    const service = createThemeService({
        getSdk: () => sdk,
        root: createRoot(),
        storage
    });

    await service.initialize();
    const imported = await service.importThemeDefinition(makeCustomTheme());
    assert.equal(imported.id, 'midnight-blue');

    const result = await service.refreshSavedThemes();
    assert.ok(result.themes.some((theme) => theme.id === 'midnight-blue'));

    service.applyTheme('midnight-blue');
    assert.equal(service.getSnapshot().activeThemeId, 'midnight-blue');
    assert.equal(service.getSnapshot().activeTheme.tokens.accent, '#287bd1');
    assert.deepEqual(JSON.parse(storage.getItem(THEME_ACTIVE_STORAGE_KEY)), {
        activeThemeId: 'midnight-blue'
    });
    assert.throws(() => service.applyTheme('not-installed'), /No existe un tema disponible/);
    await assert.rejects(service.importThemeDefinition({
        ...makeCustomTheme(),
        id: 'white'
    }), /Ya existe un tema/);
});

test('el proveedor de ajustes persiste solo el ID activo y permite respaldarlo', async () => {
    const storage = createStorage();
    const sdk = createSdk();
    const service = createThemeService({
        getSdk: () => sdk,
        root: createRoot(),
        storage
    });
    await service.initialize();

    const provider = createThemeSettingsProvider(service, storage);
    assert.equal(provider.id, 'theme.active');
    assert.deepEqual(provider.readSettings(), { activeThemeId: 'default', defaultThemeId: 'default' });

    provider.applySettings({ activeThemeId: 'black', defaultThemeId: 'white' });
    assert.deepEqual(provider.readSettings(), { activeThemeId: 'black', defaultThemeId: 'white' });
    assert.equal(service.getSnapshot().activeThemeId, 'black');
    assert.equal(service.getSnapshot().defaultThemeId, 'white');

    assert.equal(provider.getImportWarnings({ activeThemeId: 'black' }).length, 0);
    assert.equal(provider.getImportWarnings({ activeThemeId: 'midnight-blue' }).length, 1);
    assert.equal(provider.getImportWarnings({ activeThemeId: 'black', defaultThemeId: 'custom-night' }).length, 1);

    const registry = createSettingsRegistry();
    registerThemeSettingsProvider(registry, service, storage);
    assert.ok(registry.has('theme.active'));
    assert.deepEqual(registry.getProvider('theme.active').readSettings(), {
        activeThemeId: 'black',
        defaultThemeId: 'white'
    });
});


test('crea, duplica, renombra y actualiza temas personalizados sin modificar los integrados', async () => {
    const sdk = createSdk();
    const service = createThemeService({
        getSdk: () => sdk,
        root: createRoot(),
        storage: createStorage()
    });
    await service.initialize();

    const created = await service.createTheme('Mi tema');
    assert.equal(created.id, 'mi-tema');
    assert.equal(created.name, 'Mi tema');

    const duplicate = await service.duplicateTheme(created.id, 'Mi copia');
    assert.equal(duplicate.id, 'mi-copia');

    const renamed = await service.renameTheme(duplicate.id, 'Tema renombrado');
    assert.equal(renamed.name, 'Tema renombrado');

    const updated = await service.updateThemeDefinition({
        ...renamed,
        tokens: { ...renamed.tokens, accent: '#123456' }
    });
    assert.equal(updated.tokens.accent, '#123456');
    assert.equal(JSON.parse(sdk.documents.get(
        THEME_DIRECTORY + String.fromCharCode(92) + 'mi-copia.json'
    )).tokens.accent, '#123456');

    await assert.rejects(service.updateThemeDefinition({
        ...BUILT_IN_THEMES[1],
        name: 'White modificado'
    }), /integrados no se pueden modificar/);
});

test('persiste el tema predeterminado de forma independiente y elimina personalizados a la papelera', async () => {
    const sdk = createSdk();
    const storage = createStorage();
    const service = createThemeService({
        getSdk: () => sdk,
        root: createRoot(),
        storage
    });
    await service.initialize();

    const custom = await service.createTheme('Tema temporal');
    service.setDefaultTheme(custom.id);
    assert.equal(storage.getItem(THEME_DEFAULT_STORAGE_KEY), custom.id);
    assert.equal(service.getSnapshot().defaultThemeId, custom.id);

    service.applyTheme(custom.id);
    await service.deleteTheme(custom.id);
    assert.equal(sdk.documents.has(
        THEME_DIRECTORY + String.fromCharCode(92) + custom.id + '.json'
    ), false);
    assert.equal(service.getSnapshot().activeThemeId, 'default');
    assert.equal(service.getSnapshot().defaultThemeId, 'default');
    await assert.rejects(service.deleteTheme('default'), /integrados no se pueden eliminar/);
});

test('rechaza sobrescribir IDs existentes y permite importar con un ID alternativo explícito', async () => {
    const sdk = createSdk();
    const service = createThemeService({
        getSdk: () => sdk,
        root: createRoot(),
        storage: createStorage()
    });
    await service.initialize();
    await service.createTheme('Tema original');

    await assert.rejects(
        service.importThemeDefinition(makeCustomTheme('tema-original')),
        /Ya existe.*ID/
    );
    const imported = await service.importThemeDefinition(
        makeCustomTheme('tema-original'),
        { newId: 'tema-original-importado' }
    );
    assert.equal(imported.id, 'tema-original-importado');
    assert.ok(service.getSnapshot().themes.some(
        (theme) => theme.id === 'tema-original'
    ));
    assert.ok(service.getSnapshot().themes.some(
        (theme) => theme.id === 'tema-original-importado'
    ));
});



test('previsualiza tokens en vivo sin cambiar el tema activo y revierte al cancelar', async () => {
    const root = createRoot();
    const service = createThemeService({
        getSdk: () => createSdk(),
        root,
        storage: createStorage()
    });
    await service.initialize();

    const activeAccent = BUILT_IN_THEMES[0].tokens.accent;
    const preview = service.previewThemeDefinition(makeCustomTheme());

    assert.equal(preview.id, 'midnight-blue');
    assert.equal(service.getSnapshot().activeThemeId, 'default');
    assert.equal(service.getSnapshot().previewTheme.id, 'midnight-blue');
    assert.equal(root.properties.get('--cs-accent'), '#287bd1');
    assert.equal(root.attributes.get('data-crayonshell-theme'), 'default');
    assert.equal(root.attributes.get('data-crayonshell-theme-preview'), 'midnight-blue');

    service.cancelThemePreview();
    assert.equal(service.getSnapshot().activeThemeId, 'default');
    assert.equal(service.getSnapshot().previewTheme, null);
    assert.equal(root.properties.get('--cs-accent'), activeAccent);
    assert.equal(root.attributes.has('data-crayonshell-theme-preview'), false);
});

test('cambiar el tema predeterminado no altera la selección activa', async () => {
    const storage = createStorage();
    const root = createRoot();
    const service = createThemeService({
        getSdk: () => createSdk(),
        root,
        storage
    });
    await service.initialize();

    service.setDefaultTheme('white');

    assert.equal(service.getSnapshot().defaultThemeId, 'white');
    assert.equal(service.getSnapshot().activeThemeId, 'default');
    assert.deepEqual(JSON.parse(storage.getItem(THEME_ACTIVE_STORAGE_KEY)), { activeThemeId: 'default' });
    assert.equal(storage.getItem(THEME_DEFAULT_STORAGE_KEY), 'white');
    assert.equal(root.properties.get('--cs-app-background'), BUILT_IN_THEMES[0].tokens.appBackground);
});
