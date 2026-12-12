async function renderDataUrlAsPngBlob(dataUrl, ImageConstructor, createCanvas) {
    const image = new ImageConstructor();
    if (typeof image.decode === 'function') {
        image.src = dataUrl;
        await image.decode();
    } else {
        await new Promise((resolve, reject) => {
            image.onload = resolve;
            image.onerror = () => reject(new Error('No se pudo preparar la imagen para el portapapeles.'));
            image.src = dataUrl;
        });
    }

    const canvas = createCanvas();
    canvas.width = image.naturalWidth || image.width;
    canvas.height = image.naturalHeight || image.height;
    if (!canvas.width || !canvas.height) {
        throw new Error('La imagen no tiene dimensiones válidas.');
    }

    const context = canvas.getContext('2d');
    if (!context) throw new Error('No se pudo crear el contexto de imagen.');
    context.drawImage(image, 0, 0);

    return new Promise((resolve, reject) => {
        canvas.toBlob((blob) => {
            if (blob) resolve(blob);
            else reject(new Error('No se pudo convertir la imagen a PNG.'));
        }, 'image/png');
    });
}

export async function copyArtworkDataUrlToClipboard(dataUrl, options = {}) {
    const source = String(dataUrl ?? '').trim();
    if (!/^data:image\/[a-z0-9.+-]+(?:;[^,]*)?,/i.test(source)) {
        throw new TypeError('El artwork no contiene una imagen válida.');
    }

    const clipboard = options.clipboard ?? globalThis.navigator?.clipboard;
    const ClipboardItemConstructor = options.ClipboardItem ?? globalThis.ClipboardItem;
    const ImageConstructor = options.Image ?? globalThis.Image;
    const createCanvas = options.createCanvas
        ?? (() => globalThis.document?.createElement('canvas'));

    if (!clipboard || typeof clipboard.write !== 'function'
        || typeof ClipboardItemConstructor !== 'function') {
        throw new Error('Este WebView2 no permite escribir imágenes binarias en el portapapeles.');
    }
    if (typeof ImageConstructor !== 'function' || typeof createCanvas !== 'function') {
        throw new Error('El entorno no permite preparar la imagen para el portapapeles.');
    }

    // Promise<Blob> keeps clipboard.write inside the original context-menu gesture.
    const pngBlob = renderDataUrlAsPngBlob(source, ImageConstructor, createCanvas);
    let writePromise;
    try {
        writePromise = clipboard.write([
            new ClipboardItemConstructor({ 'image/png': pngBlob })
        ]);
    } catch (error) {
        void pngBlob.catch(() => {});
        throw error;
    }

    await Promise.all([writePromise, pngBlob]);
    return true;
}
