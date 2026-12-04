import assert from 'node:assert/strict';
import test from 'node:test';
import { createDspAutoActivationController } from '../dspAutoPreset/dspAutoActivationController.js';
import { createThemeAutoPresetController } from '../themeAutoPreset/themeAutoPresetController.js';
import { createPlaybackTrackContextService } from './playbackTrackContext.js';

const trackPath = 'D:\\Music\\Classical\\Symphony.flac';

test('one shared playback event reaches independent DSP and Theme Auto-Preset controllers', async () => {
    const sharedContext = createPlaybackTrackContextService({
        isAvailable: () => false,
        subscribeEvents: () => () => {}
    });
    let activePreset = 'Default';
    const appliedPresets = [];
    const dsp = createDspAutoActivationController({
        getSettings: () => ({
            defaultPreset: 'Studio',
            folderRules: [{ id: 'dsp-folder', path: 'D:\\Music', presetName: 'Studio' }],
            trackRules: []
        }),
        getSdk: () => ({
            dsp: {
                async getChain() { return { success: true, activePreset }; },
                async applyPreset(name) {
                    activePreset = name;
                    appliedPresets.push(name);
                    return { success: true };
                }
            }
        }),
        isAvailable: () => true,
        subscribeEvents: () => () => {},
        subscribeTrackContext: (listener) => sharedContext.subscribe(listener)
    });

    const themes = [
        { id: 'default', name: 'Default' },
        { id: 'white', name: 'White' },
        { id: 'black', name: 'Black' }
    ];
    let activeThemeId = 'default';
    let themeListener = null;
    const theme = createThemeAutoPresetController({
        getSettings: () => ({
            enabled: true,
            folderRules: [{ id: 'theme-folder', path: 'D:\\Music\\Classical', themeId: 'black', enabled: true, priority: 0 }],
            trackRules: []
        }),
        getThemeSnapshot: () => ({
            themes,
            defaultThemeId: 'default',
            activeThemeId,
            activeTheme: themes.find((item) => item.id === activeThemeId)
        }),
        applyTheme: (id) => {
            activeThemeId = id;
            themeListener?.({
                themes,
                defaultThemeId: 'default',
                activeThemeId,
                activeTheme: themes.find((item) => item.id === activeThemeId)
            });
        },
        isAvailable: () => true,
        subscribeEvents: () => () => {},
        subscribeTrackContext: (listener) => sharedContext.subscribe(listener),
        subscribeThemeUpdates: (listener) => {
            themeListener = listener;
            return () => { themeListener = null; };
        }
    });

    dsp.start();
    theme.start();
    sharedContext.publishTrackChanged(trackPath, { source: 'test' });
    await new Promise((resolve) => setImmediate(resolve));

    assert.equal(activePreset, 'Studio');
    assert.deepEqual(appliedPresets, ['Studio']);
    assert.equal(dsp.getState().activationSource, 'folder');
    assert.equal(dsp.getState().trackPath, trackPath);
    assert.equal(activeThemeId, 'black');
    assert.equal(theme.getState().activationSource, 'folder');
    assert.equal(theme.getState().activeThemeName, 'Black');

    dsp.stop();
    theme.stop();
    sharedContext.stop();
});

test('DSP no-match and missing default preserve the current host chain instead of clearing it', async () => {
    let applyCount = 0;
    const controller = createDspAutoActivationController({
        getSettings: () => ({ defaultPreset: '', folderRules: [], trackRules: [] }),
        getSdk: () => ({
            dsp: {
                async getChain() { return { success: true, activePreset: 'Manual EQ' }; },
                async applyPreset() { applyCount += 1; return { success: true }; }
            }
        }),
        isAvailable: () => true,
        subscribeEvents: () => () => {}
    });

    const result = await controller.syncTrack({ path: trackPath, source: 'playback-context' });
    assert.equal(result.reason, 'no-preset');
    assert.equal(controller.getState().status, 'unmanaged');
    assert.equal(controller.getState().trackPath, trackPath);
    assert.equal(applyCount, 0);

    await controller.syncTrack('');
    assert.equal(controller.getState().status, 'unmanaged');
    assert.equal(controller.getState().trackPath, '');
    assert.equal(applyCount, 0);

    const stopped = await controller.restoreDefault();
    assert.equal(stopped.reason, 'no-default');
    assert.equal(controller.getState().status, 'unmanaged');
    assert.equal(applyCount, 0);
    controller.stop();
});

test('DSP status records external preset changes without treating them as automatic rules', async () => {
    const handlers = new Map();
    let externalPreset = 'Manual Equalizer';
    const controller = createDspAutoActivationController({
        getSettings: () => ({ defaultPreset: '', folderRules: [], trackRules: [] }),
        getSdk: () => ({
            config: {
                async getActiveDspPreset() {
                    return { success: true, name: externalPreset, isActive: true };
                }
            },
            dsp: {
                async getChain() { return { success: true, activePreset: externalPreset }; }
            }
        }),
        isAvailable: () => true,
        subscribeEvents: (name, listener) => {
            handlers.set(name, listener);
            return () => handlers.delete(name);
        }
    });

    controller.start();
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(controller.getState().status, 'external');
    assert.equal(controller.getState().activationSource, 'external');
    assert.equal(controller.getState().activePreset, 'Manual Equalizer');

    externalPreset = 'Manual Bass';
    handlers.get('audio:dspPresetChanged')?.();
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(controller.getState().status, 'external');
    assert.equal(controller.getState().activePreset, 'Manual Bass');
    controller.stop();
});

test('manual Theme Engine selections are reported as external and are not immediately overridden', () => {
    const themes = [
        { id: 'default', name: 'Default' },
        { id: 'white', name: 'White' },
        { id: 'black', name: 'Black' }
    ];
    let activeThemeId = 'default';
    let themeListener = null;
    const applied = [];
    const snapshot = () => ({
        themes,
        defaultThemeId: 'default',
        activeThemeId,
        activeTheme: themes.find((item) => item.id === activeThemeId)
    });
    const controller = createThemeAutoPresetController({
        getSettings: () => ({
            enabled: true,
            folderRules: [{ id: 'theme-folder', path: 'D:\\Music', themeId: 'black', enabled: true, priority: 0 }],
            trackRules: []
        }),
        getThemeSnapshot: snapshot,
        applyTheme: (id) => {
            activeThemeId = id;
            applied.push(id);
            themeListener?.(snapshot());
        },
        isAvailable: () => true,
        subscribeEvents: () => () => {},
        subscribeTrackContext: () => () => {},
        subscribeThemeUpdates: (listener) => {
            themeListener = listener;
            return () => { themeListener = null; };
        }
    });

    controller.start();
    themeListener?.({ ...snapshot(), activeThemeId: 'white', activeTheme: themes[1] });
    activeThemeId = 'white';
    themeListener?.(snapshot());

    assert.equal(controller.getState().status, 'external');
    assert.equal(controller.getState().activationSource, 'external');
    assert.equal(controller.getState().activeThemeName, 'White');
    assert.deepEqual(applied, []);
    controller.stop();
});
