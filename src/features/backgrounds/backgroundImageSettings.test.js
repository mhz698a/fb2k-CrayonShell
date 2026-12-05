import test from 'node:test';
import assert from 'node:assert/strict';
import {
    DEFAULT_BACKGROUND_SETTINGS,
    getBackgroundImageReferences,
    normalizeBackgroundImageReference,
    normalizeBackgroundImageSettings,
    serializeBackgroundImageSettings
} from './backgroundImageSettings.js';

const IMAGE = 'backgrounds/bg_0123456789abcdef0123456789abcdef.webp';

test('background settings normalize empty defaults and theme assignment', () => {
    assert.deepEqual(normalizeBackgroundImageSettings(), {
        version: 1,
        defaultImage: '',
        themeImages: {},
        songRules: [],
        subfolderRules: []
    });
    assert.deepEqual(normalizeBackgroundImageSettings({
        defaultImage: IMAGE,
        themeImages: { 'custom-night': IMAGE }
    }), {
        version: 1,
        defaultImage: IMAGE,
        themeImages: { 'custom-night': IMAGE },
        songRules: [],
        subfolderRules: []
    });
    assert.equal(DEFAULT_BACKGROUND_SETTINGS.version, 1);
});

test('shared image references reject absolute paths and traversal', () => {
    assert.equal(normalizeBackgroundImageReference(IMAGE), IMAGE);
    assert.throws(() => normalizeBackgroundImageReference('C:\\images\\cover.png'));
    assert.throws(() => normalizeBackgroundImageReference('../backgrounds/bg_0123456789abcdef0123456789abcdef.webp'));
    assert.throws(() => normalizeBackgroundImageReference('backgrounds/../../external.png'));
    assert.throws(() => normalizeBackgroundImageReference('https://example.com/image.webp'));
});

test('theme assignment requires a valid theme id and relative image reference', () => {
    assert.throws(() => normalizeBackgroundImageSettings({
        themeImages: { '../outside': IMAGE }
    }));
    assert.throws(() => normalizeBackgroundImageSettings({
        themeImages: { 'custom-night': 'C:\\Images\\cover.webp' }
    }));
});

test('settings serialization remains ordinary editable JSON without image bytes', () => {
    const json = serializeBackgroundImageSettings({
        defaultImage: IMAGE,
        themeImages: { 'custom-night': IMAGE }
    });
    const parsed = JSON.parse(json);
    assert.equal(parsed.defaultImage, IMAGE);
    assert.equal(parsed.themeImages['custom-night'], IMAGE);
    assert.equal(json.includes('base64'), false);
});

test('reference diagnostics list the global default and theme references', () => {
    assert.deepEqual(getBackgroundImageReferences({
        defaultImage: IMAGE,
        themeImages: { 'custom-night': IMAGE }
    }), [
        { reference: IMAGE, owner: 'default', label: 'Fondo predeterminado' },
        { reference: IMAGE, owner: 'theme', ownerId: 'custom-night', label: 'Tema custom-night' }
    ]);
});
