import test from 'node:test';
import assert from 'node:assert/strict';
import { createBackgroundAutoPresetController } from './backgroundAutoPresetController.js';
import { resolveBackgroundImageForTrack } from './backgroundAutoPresetResolver.js';
const SONG = 'backgrounds/bg_11111111111111111111111111111111.webp';
const FOLDER = 'backgrounds/bg_22222222222222222222222222222222.webp';
const THEME = 'backgrounds/bg_33333333333333333333333333333333.webp';
const DEFAULT = 'backgrounds/bg_44444444444444444444444444444444.webp';
const TRACK = 'C:\\Music\\2026\\Artist\\track.flac';
function createHarness({ settings, available = {}, theme = {} }) {
    const imageService = {
        async loadImageDataUrl(reference) {
            if (!Object.hasOwn(available, reference)) throw new Error('missing ' + reference);
            return available[reference];
        }
    };
    const autoPresetService = {
        async initialize() {},
        resolve: (track, options) => resolveBackgroundImageForTrack(settings, track, options),
        subscribe: () => () => {}
    };
    return createBackgroundAutoPresetController({
        imageService, autoPresetService,
        getThemeSnapshot: () => theme,
        subscribeThemeUpdates: () => () => {},
        subscribePlayback: () => () => {}
    });
}
test('controller loads exact song background and preserves CUE subsong identity', async () => {
    const controller = createHarness({
        settings: { songRules: [{ id: 'cue', path: 'C:\\Music\\2026\\Artist\\album.cue', subsong: 3, image: SONG }] },
        available: { [SONG]: 'data:image/webp;base64,SONG' }
    });
    const result = await controller.syncTrack({ path: 'C:\\Music\\2026\\Artist\\album.cue', subsong: 3 });
    assert.equal(result.source, 'song');
    assert.equal(result.subsong, 3);
    assert.equal(result.imageReference, SONG);
});
test('an unreadable song background falls through to the deepest readable folder', async () => {
    const controller = createHarness({
        settings: {
            songRules: [{ id: 'broken', path: TRACK, image: SONG }],
            subfolderRules: [{ id: 'artist', path: 'C:\\Music\\2026\\Artist', image: FOLDER }],
            defaultImage: DEFAULT
        },
        available: { [FOLDER]: 'data:image/webp;base64,FOLDER' },
        theme: { activeThemeId: 'night' }
    });
    const result = await controller.syncTrack(TRACK);
    assert.equal(result.source, 'subfolder');
    assert.equal(result.imageReference, FOLDER);
    assert.match(result.error, /song: missing/);
});
test('unavailable theme image falls through to the global default', async () => {
    const controller = createHarness({
        settings: { defaultImage: DEFAULT },
        available: { [DEFAULT]: 'data:image/webp;base64,DEFAULT' },
        theme: { activeThemeId: 'custom', activeTheme: { backgroundImage: THEME } }
    });
    const result = await controller.syncTrack('');
    assert.equal(result.source, 'default');
    assert.equal(result.imageReference, DEFAULT);
});
test('no readable candidate resolves to the neutral theme surface', async () => {
    const controller = createHarness({
        settings: { defaultImage: DEFAULT },
        theme: { activeThemeId: 'custom', activeTheme: { backgroundImage: THEME } }
    });
    const result = await controller.syncTrack('');
    assert.equal(result.status, 'neutral');
    assert.equal(result.source, 'neutral');
    assert.equal(result.imageSource, '');
});
test('a stale image read cannot overwrite the latest playing track', async () => {
    let resolveSlow;
    let slowStarted = false;
    const imageService = {
        async loadImageDataUrl(reference) {
            if (reference === SONG) {
                slowStarted = true;
                return new Promise((resolve) => { resolveSlow = resolve; });
            }
            return 'data:image/webp;base64,LATEST';
        }
    };
    const settings = {
        songRules: [
            { id: 'slow', path: 'C:\\Music\\slow.flac', image: SONG },
            { id: 'new', path: 'C:\\Music\\new.flac', image: FOLDER }
        ]
    };
    const autoPresetService = {
        async initialize() {},
        resolve: (track, options) => resolveBackgroundImageForTrack(settings, track, options),
        subscribe: () => () => {}
    };
    const controller = createBackgroundAutoPresetController({
        imageService, autoPresetService,
        getThemeSnapshot: () => ({}),
        subscribeThemeUpdates: () => () => {},
        subscribePlayback: () => () => {}
    });
    const slow = controller.syncTrack('C:\\Music\\slow.flac');
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(slowStarted, true);
    const latest = await controller.syncTrack('C:\\Music\\new.flac');
    resolveSlow('data:image/webp;base64,OLD');
    await slow;
    assert.equal(latest.imageReference, FOLDER);
    assert.equal(controller.getSnapshot().trackPath, 'c:\\music\\new.flac');
    assert.equal(controller.getSnapshot().imageReference, FOLDER);
});
