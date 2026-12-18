import test from 'node:test';
import assert from 'node:assert/strict';
import {
    normalizeArtworkDataUrl,
    normalizeArtworkResponse
} from '../src/services/artwork.js';

function base64FromBytes(bytes) {
    return Buffer.from(bytes).toString('base64');
}

test('detecta PNG y corrige application/octet-stream en el data URL', () => {
    const bytes = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
    const dataUrl = 'data:application/octet-stream;base64,' + base64FromBytes(bytes);
    const result = normalizeArtworkDataUrl(dataUrl, 'application/octet-stream');

    assert.equal(result.mimeType, 'image/png');
    assert.equal(result.dataUrl, 'data:image/png;base64,' + base64FromBytes(bytes));
});

test('detecta JPEG aunque el MIME del SDK indique otro tipo genérico', () => {
    const bytes = [0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10];
    const dataUrl = 'data:application/octet-stream;base64,' + base64FromBytes(bytes);
    const result = normalizeArtworkDataUrl(dataUrl, 'application/octet-stream');

    assert.equal(result.mimeType, 'image/jpeg');
    assert.match(result.dataUrl, /^data:image\/jpeg;base64,/);
});

test('detecta WebP y conserva los parámetros del data URL', () => {
    const bytes = [0x52, 0x49, 0x46, 0x46, 0x00, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50];
    const dataUrl = 'data:application/octet-stream;charset=binary;base64,' + base64FromBytes(bytes);
    const result = normalizeArtworkDataUrl(dataUrl);

    assert.equal(result.mimeType, 'image/webp');
    assert.match(result.dataUrl, /^data:image\/webp;charset=binary;base64,/);
});

test('conserva un MIME de imagen válido cuando no puede reconocer la firma', () => {
    const dataUrl = 'data:image/png;base64,AA==';
    const result = normalizeArtworkDataUrl(dataUrl);

    assert.equal(result.mimeType, 'image/png');
    assert.equal(result.dataUrl, dataUrl);
});

test('rechaza respuestas sin data URL en lugar de pasarlas al elemento img', () => {
    assert.throws(
        () => normalizeArtworkDataUrl('application/octet-stream;base64,AA=='),
        /data URL válido/
    );
});

test('normaliza metadatos de una respuesta disponible', () => {
    const dataUrl = 'data:application/octet-stream;base64,' + base64FromBytes([0xff, 0xd8, 0xff]);
    const result = normalizeArtworkResponse({
        success: true,
        available: true,
        dataUrl,
        mimeType: 'application/octet-stream',
        type: 'front',
        width: 640,
        height: 480,
        size: 1234
    });

    assert.equal(result.available, true);
    assert.equal(result.mimeType, 'image/jpeg');
    assert.equal(result.width, 640);
    assert.equal(result.height, 480);
    assert.equal(result.size, 1234);
});

test('conserva el estado no disponible sin intentar decodificar la imagen', () => {
    const result = normalizeArtworkResponse({ success: true, available: false });
    assert.equal(result.available, false);
    assert.equal(result.dataUrl, '');
});

test('convierte errores del SDK en excepciones identificables', () => {
    assert.throws(
        () => normalizeArtworkResponse({ success: false, error: 'Lectura rechazada', code: 'ARTWORK_READ_FAILED' }),
        (error) => error.code === 'ARTWORK_READ_FAILED' && /Lectura rechazada/.test(error.message)
    );
});
