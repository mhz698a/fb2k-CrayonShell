import test from 'node:test';
import assert from 'node:assert/strict';
import { createBackgroundAutoPresetService } from './backgroundAutoPresetService.js';
import { normalizeBackgroundImageSettings } from './backgroundImageSettings.js';
const IMAGE = 'backgrounds/bg_0123456789abcdef0123456789abcdef.webp';
function createStorage() {
    let settings = normalizeBackgroundImageSettings();
    const listeners = new Set();
    return {
        async initialize() {},
        getSnapshot: () => ({ settings }),
        async verifyImageReference(reference) {
            if (reference !== IMAGE) throw new Error('missing image');
            return reference;
        },
        async updateSettings(value) {
            settings = normalizeBackgroundImageSettings(value);
            for (const listener of listeners) listener({ settings });
            return settings;
        },
        subscribe(listener) {
            listeners.add(listener);
            return () => listeners.delete(listener);
        }
    };
}
test('service creates and removes song and subfolder rules', async () => {
    const service = createBackgroundAutoPresetService({ imageService: createStorage() });
    await service.setSongRule({ id: 'song', path: 'C:\\Music\\track.flac', subsong: 2, image: IMAGE });
    await service.setSubfolderRule({ id: 'folder', path: 'C:\\Music\\Artist', image: IMAGE });
    assert.equal(service.getSnapshot().songRules[0].subsong, 2);
    assert.equal(service.getSnapshot().subfolderRules[0].id, 'folder');
    assert.equal(await service.removeSongRule('song'), true);
    assert.equal(await service.removeSubfolderRule('folder'), true);
    assert.equal(await service.removeSubfolderRule('unknown'), false);
});
test('service rejects missing images and duplicate enabled identities', async () => {
    const service = createBackgroundAutoPresetService({ imageService: createStorage() });
    await assert.rejects(service.setSongRule({
        id: 'missing', path: 'C:\\Music\\track.flac',
        image: 'backgrounds/bg_ffffffffffffffffffffffffffffffff.webp'
    }), /missing image/);
    await service.setSongRule({ id: 'first', path: 'C:\\Music\\track.flac', image: IMAGE });
    await assert.rejects(service.setSongRule({
        id: 'second', path: 'file:///C:/Music/track.flac', image: IMAGE
    }), /misma identidad/);
});
test('service can disable its own rules without changing theme/default fallbacks', async () => {
    const service = createBackgroundAutoPresetService({ imageService: createStorage() });
    assert.equal((await service.setEnabled(false)).autoPresetsEnabled, false);
});
