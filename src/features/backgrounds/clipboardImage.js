const SUPPORTED_IMAGE_TYPES = Object.freeze([
    'image/png',
    'image/jpeg',
    'image/webp'
]);

function encodeBytesAsBase64(bytes, encodeBase64) {
    if (typeof encodeBase64 !== 'function') {
        throw new Error('Este WebView no ofrece codificación Base64 para importar la imagen.');
    }

    let binary = '';
    const chunkSize = 0x8000;
    for (let offset = 0; offset < bytes.length; offset += chunkSize) {
        const chunk = bytes.subarray(offset, Math.min(bytes.length, offset + chunkSize));
        binary += String.fromCharCode(...chunk);
    }
    return encodeBase64(binary);
}

/**
 * Reads one supported image from the system clipboard.
 * Call this function directly from a user-initiated click so Chromium keeps
 * the clipboard permission/user-activation context.
 */
export async function readClipboardImageAsBase64({
    clipboard = globalThis.navigator?.clipboard,
    encodeBase64 = globalThis.btoa,
    maxBytes = 20 * 1024 * 1024
} = {}) {
    if (!clipboard || typeof clipboard.read !== 'function') {
        throw new Error('Este WebView2 no permite leer imágenes del portapapeles.');
    }

    let items;
    try {
        // Invoke read before the first await to preserve the button's user gesture.
        const readPromise = clipboard.read();
        items = await readPromise;
    } catch (error) {
        if (error?.name === 'NotAllowedError') {
            throw new Error('Windows o WebView2 denegó el permiso para leer el portapapeles.');
        }
        throw new Error('No se pudo leer el portapapeles: '
            + (error instanceof Error ? error.message : String(error)));
    }

    for (const item of Array.isArray(items) ? items : []) {
        const types = Array.isArray(item?.types) ? item.types : [];
        const mimeType = SUPPORTED_IMAGE_TYPES.find((candidate) => types.includes(candidate));
        if (!mimeType) continue;
        if (typeof item.getType !== 'function') {
            throw new Error('El portapapeles anunció una imagen, pero no permite leer sus datos.');
        }

        const blob = await item.getType(mimeType);
        const size = Number(blob?.size);
        if (!Number.isFinite(size) || size <= 0) {
            throw new Error('El portapapeles contiene una imagen vacía.');
        }
        if (size > maxBytes) {
            throw new Error('La imagen del portapapeles supera el límite de 20 MiB.');
        }
        if (typeof blob.arrayBuffer !== 'function') {
            throw new Error('Este WebView no puede leer los datos binarios de la imagen.');
        }

        const bytes = new Uint8Array(await blob.arrayBuffer());
        if (bytes.length === 0) throw new Error('La imagen del portapapeles está vacía.');
        return Object.freeze({
            base64: encodeBytesAsBase64(bytes, encodeBase64),
            size,
            mimeType
        });
    }

    throw new Error('El portapapeles no contiene una imagen PNG, JPEG o WebP.');
}
