import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveBackgroundImageForTrack } from './backgroundAutoPresetResolver.js';
const SONG = 'backgrounds/bg_11111111111111111111111111111111.webp';
const FOLDER = 'backgrounds/bg_22222222222222222222222222222222.webp';
const PARENT = 'backgrounds/bg_33333333333333333333333333333333.webp';
const THEME = 'backgrounds/bg_44444444444444444444444444444444.webp';
const DEFAULT = 'backgrounds/bg_55555555555555555555555555555555.webp';
const TRACK = 'C:\\Music\\2026\\Artist\\track.flac';
function config(overrides = {}) {
    return { defaultImage: DEFAULT, themeImages: { custom: THEME }, songRules: [], subfolderRules: [], ...overrides };
}
test('exact song rule wins and matches CUE subsongs', () => {
    const settings = config({ songRules: [{ id: 'cue', path: 'C:\\Music\\2026\\Artist\\album.cue', subsong: 3, image: SONG }] });
    assert.equal(resolveBackgroundImageForTrack(settings, { path: 'C:\\Music\\2026\\Artist\\album.cue', subsong: 3 }).source, 'song');
    assert.equal(resolveBackgroundImageForTrack(settings, { path: 'C:\\Music\\2026\\Artist\\album.cue', subsong: 4 }, { activeThemeId: 'custom' }).source, 'theme');
});
test('only the deepest matching folder is selected, as in DSP and Theme Auto-Presets', () => {
    const resolved = resolveBackgroundImageForTrack(config({ subfolderRules: [
        { id: 'year', path: 'C:\\Music\\2026', image: PARENT },
        { id: 'artist', path: 'C:\\Music\\2026\\Artist', image: FOLDER }
    ] }), TRACK, { activeThemeId: 'custom' });
    assert.deepEqual(resolved.candidates.map((x) => x.source), ['subfolder', 'theme', 'default']);
    assert.equal(resolved.candidates[0].reference, FOLDER);
    assert.equal(resolved.candidates.some((candidate) => candidate.reference === PARENT), false);
});
test('no exact song match falls through to playing folder, theme and default', () => {
    const resolved = resolveBackgroundImageForTrack(config({
        songRules: [{ id: 'other', path: 'C:\\Music\\other.flac', image: SONG }],
        subfolderRules: [{ id: 'artist', path: 'C:\\Music\\2026\\Artist', image: FOLDER }]
    }), TRACK, { activeThemeId: 'custom' });
    assert.deepEqual(resolved.candidates.map((x) => x.source), ['subfolder', 'theme', 'default']);
});
test('disabling Auto-Presets skips only song and folder rules', () => {
    const resolved = resolveBackgroundImageForTrack(config({
        autoPresetsEnabled: false,
        songRules: [{ id: 'song', path: TRACK, image: SONG }],
        subfolderRules: [{ id: 'folder', path: 'C:\\Music\\2026', image: FOLDER }]
    }), TRACK, { activeThemeId: 'custom' });
    assert.deepEqual(resolved.candidates.map((x) => x.source), ['theme', 'default']);
});
test('stop and remote playback skip local song and folder matching', () => {
    const settings = config({
        songRules: [{ id: 'song', path: TRACK, image: SONG }],
        subfolderRules: [{ id: 'folder', path: 'C:\\Music\\2026', image: FOLDER }]
    });
    assert.deepEqual(resolveBackgroundImageForTrack(settings, '', { activeThemeId: 'custom' }).candidates.map((x) => x.source), ['theme', 'default']);
    assert.deepEqual(resolveBackgroundImageForTrack(settings, 'https://radio.example/stream', { activeThemeId: 'custom' }).candidates.map((x) => x.source), ['theme', 'default']);
});
test('invalid theme image falls through to global default', () => {
    const resolved = resolveBackgroundImageForTrack(config(), TRACK, { activeThemeImage: 'C:\\Images\\bad.webp' });
    assert.deepEqual(resolved.candidates.map((x) => x.source), ['default']);
});
test('one image reference is tried once, at its highest priority', () => {
    const resolved = resolveBackgroundImageForTrack(config({ songRules: [{ id: 'song', path: TRACK, image: SONG }], defaultImage: SONG }), TRACK);
    assert.equal(resolved.candidates.length, 1);
    assert.equal(resolved.candidates[0].source, 'song');
});
