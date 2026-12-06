import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_BACKGROUND_SETTINGS, createBackgroundSongRule, createBackgroundSubfolderRule, getBackgroundImageReferences, normalizeBackgroundImageReference, normalizeBackgroundImageSettings, normalizeBackgroundRulePath, normalizeBackgroundSongRule, normalizeBackgroundSubfolderRule, serializeBackgroundImageSettings } from './backgroundImageSettings.js';
const IMAGE = 'backgrounds/bg_0123456789abcdef0123456789abcdef.webp';
const SONG_PATH = 'C:\\Music\\Album\\track.flac';
test('settings default to enabled Auto-Presets and preserve B3 assignments', () => {
    assert.deepEqual(normalizeBackgroundImageSettings(), { version: 1, autoPresetsEnabled: true, defaultImage: '', themeImages: {}, songRules: [], subfolderRules: [] });
    assert.equal(normalizeBackgroundImageSettings({ autoPresetsEnabled: false }).autoPresetsEnabled, false);
    assert.equal(DEFAULT_BACKGROUND_SETTINGS.version, 1);
});
test('image references reject absolute paths and traversal', () => {
    assert.equal(normalizeBackgroundImageReference(IMAGE), IMAGE);
    assert.throws(() => normalizeBackgroundImageReference('C:\\images\\cover.png'));
    assert.throws(() => normalizeBackgroundImageReference('../backgrounds/bg_0123456789abcdef0123456789abcdef.webp'));
    assert.throws(() => normalizeBackgroundImageReference('https://example.com/image.webp'));
});
test('song rules preserve path and CUE subsong identity', () => {
    const rule = normalizeBackgroundSongRule({ id: 'cue', path: 'file:///C:/Music/Album.cue|subsong:4', image: IMAGE });
    assert.equal(rule.path, 'C:\\Music\\Album.cue');
    assert.equal(rule.subsong, 4);
    assert.equal(normalizeBackgroundRulePath('file:///C:/Music/Album.cue'), 'c:\\music\\album.cue');
    assert.throws(() => normalizeBackgroundSongRule({ id: 'bad', path: 'C:\\Music\\Album.cue|subsong:4', subsong: 3, image: IMAGE }));
});
test('subfolder rules require absolute directory paths without subsong suffix', () => {
    assert.equal(normalizeBackgroundSubfolderRule({ id: 'folder', path: 'C:\\Music\\Album\\', image: IMAGE }).path, 'C:\\Music\\Album\\');
    assert.throws(() => normalizeBackgroundSubfolderRule({ id: 'relative', path: '..\\Album', image: IMAGE }));
    assert.throws(() => normalizeBackgroundSubfolderRule({ id: 'subsong', path: 'C:\\Music\\Album|subsong:2', image: IMAGE }));
});
test('enabled duplicate identities are rejected; disabled duplicates are retained', () => {
    assert.throws(() => normalizeBackgroundImageSettings({ songRules: [
        { id: 'a', path: SONG_PATH, image: IMAGE }, { id: 'b', path: 'file:///C:/Music/Album/track.flac', image: IMAGE }
    ] }), /misma identidad/);
    assert.throws(() => normalizeBackgroundImageSettings({ subfolderRules: [
        { id: 'a', path: 'C:\\Music\\Album', image: IMAGE }, { id: 'b', path: 'c:\\music\\album\\', image: IMAGE }
    ] }), /misma identidad/);
    assert.equal(normalizeBackgroundImageSettings({ songRules: [
        { id: 'a', path: SONG_PATH, image: IMAGE, enabled: false }, { id: 'b', path: SONG_PATH, image: IMAGE, enabled: false }
    ] }).songRules.length, 2);
});
test('song and subfolder rule IDs are unique across both collections', () => {
    assert.throws(() => normalizeBackgroundImageSettings({
        songRules: [{ id: 'same', path: SONG_PATH, image: IMAGE }],
        subfolderRules: [{ id: 'same', path: 'C:\\Music\\Album', image: IMAGE }]
    }), /identificadores.*únicos/);
});
test('rule factories return normalized records', () => {
    assert.deepEqual(createBackgroundSongRule(SONG_PATH, IMAGE, { id: 'song', subsong: 2 }), {
        id: 'song', path: SONG_PATH, image: IMAGE, enabled: true, subsong: 2
    });
    assert.equal(createBackgroundSubfolderRule('C:\\Music\\Album', IMAGE, { id: 'folder' }).enabled, true);
});
test('settings JSON has no image bytes and image references include song/folder rules', () => {
    const json = serializeBackgroundImageSettings({
        defaultImage: IMAGE, themeImages: { custom: IMAGE },
        songRules: [{ id: 'song', path: SONG_PATH, subsong: 2, image: IMAGE }],
        subfolderRules: [{ id: 'folder', path: 'C:\\Music\\Album', image: IMAGE }]
    });
    const parsed = JSON.parse(json);
    assert.equal(parsed.songRules[0].subsong, 2);
    assert.equal(json.includes('base64'), false);
    assert.deepEqual(getBackgroundImageReferences(parsed).map((x) => x.owner), ['default', 'theme', 'song', 'subfolder']);
});
