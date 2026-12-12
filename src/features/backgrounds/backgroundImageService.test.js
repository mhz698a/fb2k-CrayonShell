import test from 'node:test';
import assert from 'node:assert/strict';
import { createBackgroundImageService, BACKGROUND_IMAGE_DIRECTORY, BACKGROUND_SETTINGS_PATH } from './backgroundImageService.js';

const PNG_BYTES = Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52
]);
const PNG_BASE64 = PNG_BYTES.toString('base64');
const DIMENSIONS = async () => ({ width: 320, height: 180 });

function createMockSdk({ sourceBase64 = PNG_BASE64, sourceSize = PNG_BYTES.length } = {}) {
    const files = new Map();
    const writes = [];
    const deletes = [];
    const sdk = {
        dialog: {
            async openFile() {
                return { success: true, canceled: false, filePaths: ['C:\\User\\Pictures\\wallpaper.png'] };
            }
        },
        file: {
            async mkdir() { return { success: true, created: true }; },
            async read(path, options = {}) {
                if (path === BACKGROUND_SETTINGS_PATH) {
                    const stored = files.get(path);
                    return stored
                        ? { success: true, content: stored, size: stored.length }
                        : { success: false, code: 'NOT_FOUND', error: 'Not found' };
                }
                if (path === 'C:\\User\\Pictures\\wallpaper.png') {
                    return { success: true, content: sourceBase64, size: sourceSize, encoding: 'base64' };
                }
                const stored = files.get(path);
                if (!stored) return { success: false, code: 'NOT_FOUND', error: 'Not found' };
                return { success: true, content: stored, size: Buffer.from(stored.replace(/^base64:/, ''), 'base64').length, encoding: 'base64' };
            },
            async write(path, content, options = {}) {
                writes.push({ path, content, options });
                files.set(path, content.startsWith('base64:') ? content.slice(7) : content);
                return { success: true, bytesWritten: content.length };
            },
            async list(path) {
                return {
                    success: true,
                    files: [...files.keys()]
                        .filter((name) => name.startsWith(path + '\\'))
                        .map((name) => name.slice((path + '\\').length))
                };
            },
            async getInfo(path) {
                const content = files.get(path);
                if (!content) return { success: true, exists: false };
                return {
                    success: true,
                    exists: true,
                    isFile: true,
                    size: Buffer.from(content, 'base64').length,
                    modified: 1000
                };
            },
            async delete(path, options) {
                deletes.push({ path, options });
                files.delete(path);
                return { success: true };
            }
        }
    };
    return { sdk, files, writes, deletes };
}

test('imports a validated image into the one shared profile folder', async () => {
    const mock = createMockSdk();
    const service = createBackgroundImageService({
        getSdk: () => mock.sdk,
        getImageDimensions: DIMENSIONS
    });

    const result = await service.pickAndImport();

    assert.equal(result.imported.length, 1);
    assert.equal(result.failures.length, 0);
    assert.match(result.imported[0].reference, /^backgrounds\/bg_[a-f0-9]{32}\.png$/);
    assert.equal(mock.writes[0].path.startsWith(BACKGROUND_IMAGE_DIRECTORY + '\\'), true);
    assert.deepEqual(mock.writes[0].options, { encoding: 'binary', atomic: true });
    assert.equal(mock.writes[0].content.startsWith('base64:'), true);
    assert.equal(mock.files.has(BACKGROUND_SETTINGS_PATH), false);
    assert.equal(service.getSnapshot().images.length, 1);
    assert.equal(service.getSnapshot().images[0].reference, result.imported[0].reference);
});

test('rejects unsupported content before writing to the image library', async () => {
    const mock = createMockSdk({ sourceBase64: Buffer.from('not an image').toString('base64') });
    const service = createBackgroundImageService({
        getSdk: () => mock.sdk,
        getImageDimensions: DIMENSIONS
    });

    const result = await service.pickAndImport();
    assert.equal(result.imported.length, 0);
    assert.equal(result.failures.length, 1);
    assert.match(result.failures[0].message, /PNG, JPEG o WebP/);
    assert.equal(mock.writes.length, 0);
});

test('rejects image files larger than 20 MiB before decoding or writing', async () => {
    const mock = createMockSdk({ sourceSize: 20 * 1024 * 1024 + 1 });
    const service = createBackgroundImageService({
        getSdk: () => mock.sdk,
        getImageDimensions: DIMENSIONS
    });
    const result = await service.pickAndImport();
    assert.equal(result.imported.length, 0);
    assert.match(result.failures[0].message, /20 MiB/);
    assert.equal(mock.writes.length, 0);
});

test('rejects images whose decoded dimensions exceed the configured bounds', async () => {
    const mock = createMockSdk();
    const service = createBackgroundImageService({
        getSdk: () => mock.sdk,
        getImageDimensions: async () => ({ width: 9000, height: 1000 })
    });
    const result = await service.pickAndImport();
    assert.equal(result.imported.length, 0);
    assert.match(result.failures[0].message, /8192 px/);
    assert.equal(mock.writes.length, 0);
});

test('assigns a shared image to custom themes and stores only relative references', async () => {
    const mock = createMockSdk();
    const service = createBackgroundImageService({
        getSdk: () => mock.sdk,
        getImageDimensions: DIMENSIONS
    });
    const imported = await service.pickAndImport();
    const reference = imported.imported[0].reference;

    await service.setThemeImage('custom-night', reference);

    const configPath = BACKGROUND_SETTINGS_PATH;
    const config = JSON.parse(mock.files.get(configPath));
    assert.equal(config.themeImages['custom-night'], reference);
    assert.equal(JSON.stringify(config).includes('base64'), false);
});

test('built-in themes cannot receive a background assignment', async () => {
    const mock = createMockSdk();
    const service = createBackgroundImageService({ getSdk: () => mock.sdk, getImageDimensions: DIMENSIONS });
    const imported = await service.pickAndImport();
    await assert.rejects(service.setThemeImage('default', imported.imported[0].reference), {
        code: 'BUILT_IN_THEME'
    });
});

test('global default can be assigned and a referenced image cannot be deleted', async () => {
    const mock = createMockSdk();
    const service = createBackgroundImageService({ getSdk: () => mock.sdk, getImageDimensions: DIMENSIONS });
    const imported = await service.pickAndImport();
    const reference = imported.imported[0].reference;

    await service.setDefaultImage(reference);
    await assert.rejects(service.deleteImage(reference), { code: 'BACKGROUND_IMAGE_IN_USE' });
    assert.equal(mock.deletes.length, 0);
});

test('unreferenced images can be moved to the recycle bin', async () => {
    const mock = createMockSdk();
    const service = createBackgroundImageService({ getSdk: () => mock.sdk, getImageDimensions: DIMENSIONS });
    const imported = await service.pickAndImport();
    await service.deleteImage(imported.imported[0].reference);
    assert.equal(mock.deletes.length, 1);
    assert.deepEqual(mock.deletes[0].options, { moveToTrash: true });
});

test('image data is loaded as a validated local Data URL', async () => {
    const mock = createMockSdk();
    const service = createBackgroundImageService({ getSdk: () => mock.sdk, getImageDimensions: DIMENSIONS });
    const imported = await service.pickAndImport();
    const dataUrl = await service.loadImageDataUrl(imported.imported[0].reference);
    assert.equal(dataUrl.startsWith('data:image/png;base64,'), true);
});


test('song and subfolder rules persist their image references and protect assets from deletion', async () => {
    const mock = createMockSdk();
    const service = createBackgroundImageService({
        getSdk: () => mock.sdk,
        getImageDimensions: DIMENSIONS
    });
    const imported = await service.pickAndImport();
    const reference = imported.imported[0].reference;

    await service.updateSettings({
        ...service.getSnapshot().settings,
        songRules: [{
            id: 'song-rule',
            path: 'C:\\Music\\track.flac',
            subsong: 2,
            image: reference
        }],
        subfolderRules: [{
            id: 'folder-rule',
            path: 'C:\\Music\\Artist',
            image: reference
        }]
    });

    const stored = JSON.parse(mock.files.get(BACKGROUND_SETTINGS_PATH));
    assert.equal(stored.songRules[0].subsong, 2);
    assert.equal(stored.subfolderRules[0].image, reference);
    await assert.rejects(service.deleteImage(reference), { code: 'BACKGROUND_IMAGE_IN_USE' });
});

test('image service verifies a rule reference exists in the shared image library', async () => {
    const mock = createMockSdk();
    const service = createBackgroundImageService({
        getSdk: () => mock.sdk,
        getImageDimensions: DIMENSIONS
    });
    await service.initialize();
    await assert.rejects(
        service.verifyImageReference('backgrounds/bg_ffffffffffffffffffffffffffffffff.webp'),
        { code: 'BACKGROUND_IMAGE_NOT_FOUND' }
    );
});


test('theme JSON references supplied by ThemeService prevent deleting a shared image', async () => {
    const mock = createMockSdk();
    const service = createBackgroundImageService({
        getSdk: () => mock.sdk,
        getImageDimensions: DIMENSIONS
    });
    const imported = await service.pickAndImport();
    const reference = imported.imported[0].reference;

    service.setThemeReferenceProvider(() => [{
        reference,
        owner: 'theme',
        ownerId: 'custom-night',
        label: 'Tema custom-night'
    }]);

    await assert.rejects(service.deleteImage(reference), {
        code: 'BACKGROUND_IMAGE_IN_USE'
    });
    assert.equal(mock.deletes.length, 0);
    assert.match(service.getReferences(reference)[0].label, /custom-night/);
});


test('imports a validated clipboard image into the shared background library', async () => {
    const mock = createMockSdk();
    const service = createBackgroundImageService({
        getSdk: () => mock.sdk,
        getImageDimensions: DIMENSIONS
    });

    const result = await service.importClipboardImage(PNG_BASE64, PNG_BYTES.length);

    assert.equal(result.imported.length, 1);
    assert.equal(result.failures.length, 0);
    assert.match(result.imported[0].reference, /^backgrounds\\/bg_[a-f0-9]{32}\\.png$/);
    assert.equal(mock.writes[0].path.startsWith(BACKGROUND_IMAGE_DIRECTORY + '\\\\'), true);
    assert.deepEqual(mock.writes[0].options, { encoding: 'binary', atomic: true });
    assert.equal(mock.writes[0].content, 'base64:' + PNG_BASE64);
    assert.equal(service.getSnapshot().images.length, 1);
});

test('rejects unsupported clipboard content before storing any file', async () => {
    const mock = createMockSdk();
    const service = createBackgroundImageService({
        getSdk: () => mock.sdk,
        getImageDimensions: DIMENSIONS
    });

    await assert.rejects(
        service.importClipboardImage(Buffer.from('clipboard text').toString('base64'), 14),
        /PNG, JPEG o WebP/
    );
    assert.equal(mock.writes.length, 0);
});
