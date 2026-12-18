import { getFooSdk } from './fooSdk.js';

const IMAGE_MIME_TYPES = new Set([
    'image/avif',
    'image/bmp',
    'image/gif',
    'image/jpeg',
    'image/png',
    'image/svg+xml',
    'image/tiff',
    'image/vnd.microsoft.icon',
    'image/webp'
]);

function decodeDataUrlPrefix(payload, isBase64) {
    try {
        if (isBase64) {
            if (typeof atob !== 'function') return null;
            const sample = String(payload).replace(/\s/g, '').slice(0, 128);
            if (!sample) return null;
            const padded = sample + '='.repeat((4 - sample.length % 4) % 4);
            const binary = atob(padded.replace(/-/g, '+').replace(/_/g, '/'));
            return Uint8Array.from(binary, (character) => character.charCodeAt(0));
        }

        const decoded = decodeURIComponent(String(payload).slice(0, 512));
        return Uint8Array.from(decoded, (character) => character.charCodeAt(0));
    } catch {
        return null;
    }
}

function detectImageMimeType(bytes) {
    if (!bytes || bytes.length < 2) return '';

    const startsWith = (...values) => values.every((value, index) => bytes[index] === value);
    const ascii = (start, length) => Array.from(bytes.slice(start, start + length))
        .map((value) => String.fromCharCode(value))
        .join('');

    if (startsWith(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'image/png';
    if (startsWith(0xff, 0xd8, 0xff)) return 'image/jpeg';
    if (ascii(0, 6) === 'GIF87a' || ascii(0, 6) === 'GIF89a') return 'image/gif';
    if (ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WEBP') return 'image/webp';
    if (ascii(0, 2) === 'BM') return 'image/bmp';
    if (startsWith(0x00, 0x00, 0x01, 0x00)) return 'image/vnd.microsoft.icon';
    if (startsWith(0x49, 0x49, 0x2a, 0x00) || startsWith(0x4d, 0x4d, 0x00, 0x2a)) return 'image/tiff';

    const brand = ascii(8, 4);
    if (ascii(4, 4) === 'ftyp' && (brand === 'avif' || brand === 'avis')) return 'image/avif';

    const textPrefix = ascii(0, Math.min(bytes.length, 256)).replace(/^\uFEFF/, '');
    if (/^\s*(?:<\?xml[\s\S]{0,160}?\?>\s*)?<svg\b/i.test(textPrefix)) {
        return 'image/svg+xml';
    }

    return '';
}

/**
 * Corrects generic or missing data-URL MIME types using the actual image
 * signature. Unknown formats are left untouched and will fail locally in img.onerror.
 */
export function normalizeArtworkDataUrl(dataUrl, responseMimeType = '') {
    const source = String(dataUrl ?? '').trim();
    const match = source.match(/^data:([^,]*),([\s\S]*)$/i);
    if (!match) {
        throw new TypeError('La respuesta de artwork no contiene un data URL válido.');
    }

    const header = match[1] || '';
    const payload = match[2] || '';
    const separatorIndex = header.indexOf(';');
    const declaredMimeType = (separatorIndex >= 0 ? header.slice(0, separatorIndex) : header)
        .trim()
        .toLowerCase();
    const parameters = separatorIndex >= 0 ? header.slice(separatorIndex) : '';
    const isBase64 = /(?:^|;)base64(?:;|$)/i.test(header);
    const detectedMimeType = detectImageMimeType(decodeDataUrlPrefix(payload, isBase64));
    const sdkMimeType = String(responseMimeType || '').split(';', 1)[0].trim().toLowerCase();
    const declaredImageMimeType = IMAGE_MIME_TYPES.has(declaredMimeType) ? declaredMimeType : '';
    const sdkImageMimeType = IMAGE_MIME_TYPES.has(sdkMimeType) ? sdkMimeType : '';
    const mimeType = detectedMimeType || sdkImageMimeType || declaredImageMimeType;

    if (!mimeType || mimeType === declaredMimeType) {
        return { dataUrl: source, mimeType: mimeType || declaredMimeType || sdkMimeType || '' };
    }

    return {
        dataUrl: 'data:' + mimeType + parameters + ',' + payload,
        mimeType
    };
}

export function normalizeArtworkResponse(response) {
    if (!response || typeof response !== 'object') {
        throw new TypeError('La API de artwork no devolvió una respuesta válida.');
    }

    if (response.success === false) {
        const error = new Error(response.error || 'No se pudo consultar el artwork.');
        error.code = response.code || 'ARTWORK_REQUEST_FAILED';
        error.details = response.details;
        throw error;
    }

    const available = Boolean(response.available && response.dataUrl);
    const normalized = available
        ? normalizeArtworkDataUrl(response.dataUrl, response.mimeType)
        : { dataUrl: '', mimeType: String(response.mimeType || '') };

    return {
        available,
        type: response.type || 'front',
        mimeType: normalized.mimeType || '',
        width: Number.isFinite(Number(response.width)) ? Number(response.width) : null,
        height: Number.isFinite(Number(response.height)) ? Number(response.height) : null,
        size: Number.isFinite(Number(response.size)) ? Number(response.size) : null,
        dataUrl: available ? normalized.dataUrl : ''
    };
}

export async function getArtworkForTrack(path, type = 'front') {
    const sdk = getFooSdk();
    if (!sdk.artwork || typeof sdk.artwork.getForTrack !== 'function') {
        throw new Error('El SDK no expone fb.artwork.getForTrack().');
    }

    return normalizeArtworkResponse(await sdk.artwork.getForTrack(path, type));
}
