import test from 'node:test';
import assert from 'node:assert/strict';
import { readClipboardImageAsBase64 } from './clipboardImage.js';

function clipboardWith(types, bytes) {
    const blob = {
        size: bytes.length,
        async arrayBuffer() {
            return Uint8Array.from(bytes).buffer;
        }
    };
    return {
        async read() {
            return [{
                types,
                async getType(type) {
                    assert.equal(types.includes(type), true);
                    return blob;
                }
            }];
        }
    };
}

const encodeBase64 = (binary) => Buffer.from(binary, 'binary').toString('base64');

test('reads PNG data from the clipboard and returns Base64 bytes', async () => {
    const bytes = Uint8Array.from([0x89, 0x50, 0x4e, 0x47]);
    const result = await readClipboardImageAsBase64({
        clipboard: clipboardWith(['text/plain', 'image/png'], bytes),
        encodeBase64
    });

    assert.equal(result.mimeType, 'image/png');
    assert.equal(result.size, bytes.length);
    assert.deepEqual(Buffer.from(result.base64, 'base64'), Buffer.from(bytes));
});

test('prefers a supported image type and ignores text-only clipboard items', async () => {
    const bytes = Uint8Array.from([0xff, 0xd8, 0xff]);
    const result = await readClipboardImageAsBase64({
        clipboard: {
            async read() {
                return [
                    { types: ['text/plain'] },
                    {
                        types: ['image/jpeg'],
                        async getType() {
                            return {
                                size: bytes.length,
                                async arrayBuffer() {
                                    return bytes.buffer.slice(
                                        bytes.byteOffset,
                                        bytes.byteOffset + bytes.byteLength
                                    );
                                }
                            };
                        }
                    }
                ];
            }
        },
        encodeBase64
    });

    assert.equal(result.mimeType, 'image/jpeg');
    assert.deepEqual(Buffer.from(result.base64, 'base64'), Buffer.from(bytes));
});

test('rejects clipboard content without a supported image', async () => {
    await assert.rejects(
        readClipboardImageAsBase64({
            clipboard: clipboardWith(['text/plain'], Uint8Array.from([1])),
            encodeBase64
        }),
        /no contiene una imagen PNG, JPEG o WebP/
    );
});

test('rejects oversized clipboard images before reading their bytes', async () => {
    let readBytes = false;
    await assert.rejects(
        readClipboardImageAsBase64({
            clipboard: {
                async read() {
                    return [{
                        types: ['image/png'],
                        async getType() {
                            return {
                                size: 21 * 1024 * 1024,
                                async arrayBuffer() {
                                    readBytes = true;
                                    return new ArrayBuffer(0);
                                }
                            };
                        }
                    }];
                }
            },
            encodeBase64
        }),
        /supera el límite de 20 MiB/
    );
    assert.equal(readBytes, false);
});

test('reports a missing clipboard read capability', async () => {
    await assert.rejects(
        readClipboardImageAsBase64({ clipboard: {} }),
        /no permite leer imágenes del portapapeles/
    );
});
