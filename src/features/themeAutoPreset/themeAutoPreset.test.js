import assert from 'node:assert/strict';
import test from 'node:test';
import {
    THEME_AUTO_PRESET_SETTINGS_STORAGE_KEY,
    createThemeAutoPresetRule,
    getThemeTrackDirectory,
    normalizeThemeAutoPresetPath,
    normalizeThemeAutoPresetSettings,
    readThemeAutoPresetSettings,
    writeThemeAutoPresetSettings
} from './themeAutoPresetSettings.js';
import { resolveThemeAutoPreset } from './themePresetResolver.js';
import { createThemeAutoPresetController } from './themeAutoPresetController.js';

function createStorage() {
    const values = new Map();
    return {
        getItem(key) { return values.get(key) ?? null; },
        setItem(key, value) { values.set(key, String(value)); },
        values
    };
}

const themes = [
    { id: 'default', name: 'Default' },
    { id: 'white', name: 'White' },
    { id: 'black', name: 'Black' },
    { id: 'custom-blue', name: 'Custom Blue' }
];

function createSettings() {
    return {
        enabled: true,
        folderRules: [
            { id: 'folder-root', path: 'D:\\Music', themeId: 'white', priority: 1 },
            { id: 'folder-deep', path: 'D:\\Music\\Classical', themeId: 'black', priority: 0 }
        ],
        trackRules: [
            { id: 'track-specific', path: 'D:\\Music\\Classical\\special.flac', themeId: 'custom-blue' }
        ]
    };
}

test('Theme Auto-Preset settings are versioned and persist independently from DSP rules', () => {
    const storage = createStorage();
    const settings = createSettings();
    writeThemeAutoPresetSettings(settings, storage);

    assert.deepEqual(readThemeAutoPresetSettings(storage), normalizeThemeAutoPresetSettings(settings));
    assert.deepEqual(
        JSON.parse(storage.getItem(THEME_AUTO_PRESET_SETTINGS_STORAGE_KEY)),
        { version: 1, ...normalizeThemeAutoPresetSettings(settings) }
    );
});

test('normalizes file URLs and local Windows paths consistently', () => {
    assert.equal(
        normalizeThemeAutoPresetPath('file:///D:/Music/Classical/Track.flac'),
        'd:\\music\\classical\\track.flac'
    );
    assert.equal(
        getThemeTrackDirectory('D:\\Music\\Album\\Track.flac'),
        'D:\\Music\\Album'
    );
    assert.equal(getThemeTrackDirectory('https://radio.example/live'), '');
    assert.equal(getThemeTrackDirectory('relative/Track.flac'), '');
});

test('track-specific rules win over all containing folders', () => {
    const result = resolveThemeAutoPreset(createSettings(), 'd:/music/classical/SPECIAL.flac', {
        themes,
        defaultThemeId: 'default'
    });
    assert.equal(result.themeId, 'custom-blue');
    assert.equal(result.source, 'track');
    assert.equal(result.ruleId, 'track-specific');
});

test('deepest containing folder wins before a higher-priority parent rule', () => {
    const settings = createSettings();
    settings.folderRules[0].priority = 1000;
    assert.equal(
        resolveThemeAutoPreset(settings, 'D:\\Music\\Classical\\Symphony.flac', {
            themes,
            defaultThemeId: 'default'
        }).themeId,
        'black'
    );
    assert.equal(
        resolveThemeAutoPreset(settings, 'D:\\Music\\Rock\\Song.flac', {
            themes,
            defaultThemeId: 'default'
        }).themeId,
        'white'
    );
});

test('priority chooses between multiple rules matching the same track or folder', () => {
    const settings = {
        enabled: true,
        folderRules: [
            { id: 'low', path: 'D:\\Music', themeId: 'white', priority: 1 },
            { id: 'high', path: 'D:\\Music', themeId: 'black', priority: 20, enabled: true }
        ],
        trackRules: []
    };
    assert.equal(
        resolveThemeAutoPreset(settings, 'D:\\Music\\Track.flac', { themes, defaultThemeId: 'default' }).themeId,
        'black'
    );
});


test('a no-match track and an empty stopped context preserve the manually selected theme', () => {
    const settings = createSettings();
    const options = {
        themes,
        defaultThemeId: 'default',
        preferredThemeId: 'white'
    };

    assert.deepEqual(
        resolveThemeAutoPreset(settings, 'E:\\Other\\Track.flac', options),
        { themeId: 'white', source: 'manual', ruleId: null, matchedPath: '' }
    );
    assert.equal(resolveThemeAutoPreset(settings, '', options).themeId, 'white');
    assert.equal(resolveThemeAutoPreset({ enabled: false }, '', options).themeId, 'white');
});

test('disabled rules are skipped and the default theme is used for streams and non-matches', () => {
    const settings = createSettings();
    settings.folderRules.forEach((rule) => { rule.enabled = false; });
    settings.trackRules.forEach((rule) => { rule.enabled = false; });

    assert.equal(resolveThemeAutoPreset(settings, 'D:\\Music\\Classical\\special.flac', {
        themes,
        defaultThemeId: 'white'
    }).themeId, 'white');
    assert.equal(resolveThemeAutoPreset(settings, 'https://radio.example/live', {
        themes,
        defaultThemeId: 'white'
    }).themeId, 'white');
});

test('global disable and deleted theme references fall back safely', () => {
    const settings = createSettings();
    settings.enabled = false;
    assert.equal(resolveThemeAutoPreset(settings, 'D:\\Music\\Classical\\special.flac', {
        themes,
        defaultThemeId: 'white'
    }).source, 'disabled');
    settings.enabled = true;
    settings.trackRules[0].themeId = 'deleted-theme';
    assert.equal(resolveThemeAutoPreset(settings, 'D:\\Music\\Classical\\special.flac', {
        themes,
        defaultThemeId: 'white'
    }).themeId, 'black');
});

test('rejects relative paths and invalid rule identifiers or priorities', () => {
    assert.throws(() => normalizeThemeAutoPresetSettings({
        folderRules: [
            { id: 'same', path: 'D:\\Music', themeId: 'white' },
            { id: 'same', path: 'D:\\Music\\Classical', themeId: 'black' }
        ]
    }), /identificador/);
    assert.throws(() => normalizeThemeAutoPresetSettings({
        trackRules: [{ id: 'relative', path: 'Music/Track.flac', themeId: 'white' }]
    }), /ruta absoluta local/);
    assert.throws(() => normalizeThemeAutoPresetSettings({
        trackRules: [{ id: 'bad', path: 'D:\\Music\\Track.flac', themeId: 'white', priority: 'bad' }]
    }), /numérica/);
});

test('rule factory creates enabled rules with a bounded numeric priority', () => {
    const rule = createThemeAutoPresetRule('D:\\Music', 'WHITE', { priority: 4 });
    assert.equal(rule.themeId, 'white');
    assert.equal(rule.enabled, true);
    assert.equal(rule.priority, 4);
});

test('controller applies a rule and restores the manually selected theme when playback stops', () => {
    const handlers = new Map();
    const applied = [];
    const applyOptions = [];
    let activeThemeId = 'white';
    const snapshot = () => ({
        themes,
        defaultThemeId: 'default',
        preferredThemeId: 'white',
        activeThemeId,
        activeTheme: themes.find((theme) => theme.id === activeThemeId)
    });
    const controller = createThemeAutoPresetController({
        getSettings: () => createSettings(),
        getThemeSnapshot: snapshot,
        applyTheme: (id, options) => {
            activeThemeId = id;
            applied.push(id);
            applyOptions.push(options);
        },
        isAvailable: () => true,
        subscribeEvents: (name, handler) => {
            handlers.set(name, handler);
            return () => handlers.delete(name);
        }
    });

    controller.start();
    handlers.get('playback:trackChanged')({
        track: { absolutePath: 'D:\\Music\\Classical\\special.flac' }
    });
    assert.equal(controller.getState().activeThemeId, 'custom-blue');
    assert.equal(controller.getState().activationSource, 'track');

    handlers.get('playback:trackChanged')({
        track: { absolutePath: 'D:\\Music\\Classical\\special.flac' }
    });
    assert.deepEqual(applied, ['custom-blue']);

    handlers.get('playback:stopped')({ reason: 'user' });
    assert.equal(controller.getState().activeThemeId, 'white');
    assert.equal(controller.getState().activationSource, 'manual');
    assert.deepEqual(applied, ['custom-blue', 'white']);
    assert.deepEqual(applyOptions, [{ persist: false }, { persist: false }]);
    controller.stop();
});

test('publishes the current theme before downstream automation starts when no track is playing', () => {
    const controller = createThemeAutoPresetController({
        getSettings: () => createSettings(),
        getThemeSnapshot: () => ({
            themes,
            defaultThemeId: 'default',
            preferredThemeId: 'white',
            activeThemeId: 'white',
            activeTheme: themes.find((theme) => theme.id === 'white')
        }),
        getCurrentTrackPath: () => '',
        isAvailable: () => true,
        subscribeEvents: () => () => {},
        subscribeThemeUpdates: () => () => {}
    });

    controller.start();
    const state = controller.getState();

    assert.equal(state.status, 'active');
    assert.equal(state.activeThemeId, 'white');
    assert.equal(state.targetThemeId, 'white');
    assert.equal(state.activationSource, 'initial');
    assert.equal(state.trackPath, '');
    controller.stop();
});

test('a newly disabled rule takes effect when the next track is resolved', () => {
    let activeThemeId = 'default';
    const applied = [];
    const settings = createSettings();
    const controller = createThemeAutoPresetController({
        getSettings: () => settings,
        getThemeSnapshot: () => ({
            themes,
            defaultThemeId: 'default',
            activeThemeId,
            activeTheme: themes.find((theme) => theme.id === activeThemeId)
        }),
        applyTheme: (id) => {
            activeThemeId = id;
            applied.push(id);
        },
        isAvailable: () => true,
        subscribeEvents: () => () => {}
    });
    controller.syncTrack('D:\\Music\\Classical\\special.flac');
    assert.equal(activeThemeId, 'custom-blue');
    settings.trackRules[0].enabled = false;
    controller.syncTrack('D:\\Music\\Classical\\special.flac', { force: true });
    assert.equal(activeThemeId, 'black');
    assert.deepEqual(applied, ['custom-blue', 'black']);
});


test('re-resolves the current track when saved themes or the Theme Engine default change', () => {
    let activeThemeId = 'default';
    const themesAvailable = [themes[0]];
    let themeUpdateListener = null;
    const settings = createSettings();
    const applied = [];
    const controller = createThemeAutoPresetController({
        getSettings: () => settings,
        getThemeSnapshot: () => ({
            themes: themesAvailable,
            defaultThemeId: 'default',
            activeThemeId,
            activeTheme: themes.find((theme) => theme.id === activeThemeId)
        }),
        applyTheme: (id) => {
            activeThemeId = id;
            applied.push(id);
        },
        isAvailable: () => true,
        subscribeEvents: () => () => {},
        subscribeThemeUpdates: (listener) => {
            themeUpdateListener = listener;
            return () => { themeUpdateListener = null; };
        }
    });

    controller.start();
    controller.syncTrack('D:\\Music\\Classical\\special.flac');
    assert.equal(activeThemeId, 'default');

    themesAvailable.push(...themes.slice(1));
    themeUpdateListener?.({
        themes: themesAvailable,
        defaultThemeId: 'default'
    });
    assert.equal(activeThemeId, 'custom-blue');
    assert.deepEqual(applied, ['custom-blue']);
    controller.stop();
});


test('controller restores the current track auto-preset after restart or HMR', () => {
    const currentTrackPath = 'D:\\Music\\Classical\\special.flac';
    const applied = [];
    let activeThemeId = 'white';
    const controller = createThemeAutoPresetController({
        getSettings: () => createSettings(),
        getThemeSnapshot: () => ({
            themes,
            defaultThemeId: 'default',
            preferredThemeId: 'white',
            activeThemeId,
            activeTheme: themes.find((theme) => theme.id === activeThemeId)
        }),
        applyTheme: (id, options) => {
            activeThemeId = id;
            applied.push({ id, options });
        },
        getCurrentTrackPath: () => currentTrackPath,
        isAvailable: () => true,
        subscribeEvents: () => () => {},
        subscribeThemeUpdates: () => () => {}
    });

    controller.start();
    assert.equal(activeThemeId, 'custom-blue');
    assert.equal(controller.getState().trackPath, currentTrackPath);

    // Simulate Theme Engine re-applying its persisted manual theme after HMR.
    controller.stop();
    activeThemeId = 'white';
    controller.start();
    assert.equal(activeThemeId, 'custom-blue');
    assert.deepEqual(applied.map((entry) => entry.id), ['custom-blue', 'custom-blue']);

    controller.stop();
});

test('applies a newly assigned folder theme to the same playing track without waiting for trackChanged', () => {
    const currentTrackPath = 'D:\\Music\\Classical\\NowPlaying.flac';
    const settings = {
        enabled: true,
        folderRules: [],
        trackRules: []
    };
    let activeThemeId = 'default';
    const applied = [];
    const controller = createThemeAutoPresetController({
        getSettings: () => settings,
        getThemeSnapshot: () => ({
            themes,
            defaultThemeId: 'default',
            activeThemeId,
            activeTheme: themes.find((theme) => theme.id === activeThemeId)
        }),
        applyTheme: (id) => {
            activeThemeId = id;
            applied.push(id);
        },
        isAvailable: () => true,
        subscribeEvents: () => () => {}
    });

    // Resolve once before adding the assignment: the default remains active.
    controller.syncTrack(currentTrackPath);
    assert.equal(activeThemeId, 'default');

    // Simulate saving a folder rule from the quick "Asignar Tema" dialog.
    settings.folderRules.push(createThemeAutoPresetRule('D:\\Music\\Classical', 'black'));

    // Re-evaluate the same track immediately; no playback:trackChanged event occurs.
    const result = controller.syncTrack(currentTrackPath, { force: true });
    assert.equal(result.status, 'active');
    assert.equal(result.activationSource, 'folder');
    assert.equal(result.matchedPath, 'D:\\Music\\Classical');
    assert.equal(activeThemeId, 'black');
    assert.deepEqual(applied, ['black']);
    controller.stop();
});
