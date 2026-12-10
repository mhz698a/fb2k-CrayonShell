import test from 'node:test';
import assert from 'node:assert/strict';
import { copyArtworkDataUrlToClipboard } from './artworkClipboard.js';

test('writes a PNG Blob as image clipboard data, not HTML or text', async () => {
    const pngBlob = new Blob(['png-image-bytes'], { type: 'image/png' });
    let clipboardItems = null;
    class FakeImage {
        naturalWidth = 32;
        naturalHeight = 24;
        async decode() {}
        set src(value) { this.source = value; }
    }
    class FakeClipboardItem {
        constructor(values) {
            this.values = values;
        }
    }
    const canvas = {
        width: 0,
        height: 0,
        getContext: () => ({ drawImage() {} }),
        toBlob(callback, type) {
            assert.equal(type, 'image/png');
            callback(pngBlob);
        }
    };

    const copied = await copyArtworkDataUrlToClipboard(
        'data:image/jpeg;base64,ZmFrZQ==',
        {
            clipboard: {
                write: async (items) => {
                    clipboardItems = items;
                    await items[0].values['image/png'];
                }
            },
            ClipboardItem: FakeClipboardItem,
            Image: FakeImage,
            createCanvas: () => canvas
        }
    );

    assert.equal(copied, true);
    assert.equal(clipboardItems.length, 1);
    assert.equal(await clipboardItems[0].values['image/png'], pngBlob);
    assert.equal(pngBlob.type, 'image/png');
});

test('rejects non-image data and unsupported image clipboard APIs', async () => {
    await assert.rejects(
        copyArtworkDataUrlToClipboard('data:text/plain,not-an-image'),
        /imagen válida/
    );
    await assert.rejects(
        copyArtworkDataUrlToClipboard('data:image/png;base64,ZmFrZQ==', {
            clipboard: {},
            ClipboardItem: null
        }),
        /no permite escribir imágenes binarias/
    );
});
