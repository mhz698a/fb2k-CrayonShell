function decodeHtmlEntities(value) {
    return String(value ?? '')
        .replace(/&nbsp;/gi, ' ')
        .replace(/&amp;/gi, '&')
        .replace(/&quot;/gi, '"')
        .replace(/&#39;|&apos;/gi, "'")
        .replace(/&lt;/gi, '<')
        .replace(/&gt;/gi, '>')
        .replace(/&#(\d+);/g, (_, digits) => {
            const codePoint = Number(digits);
            return Number.isInteger(codePoint) && codePoint >= 0 && codePoint <= 0x10ffff
                ? String.fromCodePoint(codePoint)
                : _;
        })
        .replace(/&#x([0-9a-f]+);/gi, (_, digits) => {
            const codePoint = Number.parseInt(digits, 16);
            return Number.isInteger(codePoint) && codePoint >= 0 && codePoint <= 0x10ffff
                ? String.fromCodePoint(codePoint)
                : _;
        });
}

function extractText(markup) {
    return decodeHtmlEntities(String(markup ?? '')
        .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
        .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
        .replace(/<[^>]*>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim());
}

export function normalizeNewgroundsId(value) {
    const id = String(value ?? '').trim();
    return /^\d{1,20}$/.test(id) ? id : '';
}

export function extractNewgroundsIdFromText(value) {
    const text = String(value ?? '').trim();
    return normalizeNewgroundsId(text)
        || text.match(/\bID\s*[:#]\s*(\d{1,20})\b/i)?.[1]
        || text.match(/newgrounds(?:\.com)?\/audio\/listen\/(\d+)/i)?.[1]
        || '';
}

export function buildNewgroundsAudioUrl(value) {
    const id = normalizeNewgroundsId(value);
    if (!id) throw new TypeError('El ID de Newgrounds debe contener solo números.');
    return 'https://www.newgrounds.com/audio/listen/' + id;
}

export function parseNewgroundsAudioPage(html, idValue) {
    const id = normalizeNewgroundsId(idValue);
    if (!id) throw new TypeError('El ID de Newgrounds debe contener solo números.');

    const source = String(html ?? '');
    if (!source.trim()) throw new Error('Newgrounds devolvió una página vacía.');
    if (/<[^>]*\bid\s*=\s*["']pageerror["'][^>]*>/i.test(source)) {
        const error = new Error('El audio de Newgrounds no existe o fue eliminado.');
        error.code = 'NEWGROUNDS_NOT_FOUND';
        throw error;
    }

    const titleMatch = source.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
    const title = titleMatch ? extractText(titleMatch[1]) : 'song ' + id;

    const authorMatch = source.match(
        /<div\b[^>]*class\s*=\s*["'][^"']*\bauthorlinks\b[^"']*["'][^>]*>[\s\S]*?<h4\b[^>]*>[\s\S]*?<a\b[^>]*>([\s\S]*?)<\/a>/i
    );
    const artist = authorMatch ? extractText(authorMatch[1]) : 'Unknown Artist';
    const url = buildNewgroundsAudioUrl(id);

    return Object.freeze({
        id,
        title: title || 'song ' + id,
        artist: artist || 'Unknown Artist',
        url
    });
}

const audioMetadataCache = new Map();
const audioMetadataRequests = new Map();
const MAX_AUDIO_METADATA_CACHE_ENTRIES = 128;

export function clearNewgroundsAudioMetadataCache() {
    audioMetadataCache.clear();
    audioMetadataRequests.clear();
}

export async function fetchNewgroundsAudioMetadata(sdk, idValue) {
    const id = normalizeNewgroundsId(idValue);
    if (!id) throw new TypeError('Selecciona un ID numérico de Newgrounds.');

    const cached = audioMetadataCache.get(id);
    if (cached) {
        audioMetadataCache.delete(id);
        audioMetadataCache.set(id, cached);
        return cached;
    }

    const pending = audioMetadataRequests.get(id);
    if (pending) return pending;

    if (typeof sdk?.http?.request !== 'function') {
        const error = new Error('El SDK no expone HTTP para consultar Newgrounds.');
        error.code = 'HTTP_API_UNAVAILABLE';
        throw error;
    }

    const request = (async () => {
        const url = buildNewgroundsAudioUrl(id);
        let response;
        try {
            response = await sdk.http.request(url, {
                headers: {
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
                    Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8',
                    'Accept-Language': 'en-US,en;q=0.5'
                },
                timeout: 20_000,
                redirect: 'follow',
                responseType: 'text'
            });
        } catch (failure) {
            const error = new Error(
                'No se pudieron consultar los metadatos de Newgrounds. '
                + (failure?.message || String(failure))
            );
            error.code = failure?.code || 'NEWGROUNDS_REQUEST_FAILED';
            error.cause = failure;
            throw error;
        }

        if (response?.success === false) {
            const error = new Error(response.error || 'La solicitud a Newgrounds falló.');
            error.code = response.code || 'NEWGROUNDS_REQUEST_FAILED';
            throw error;
        }
        if (Number(response?.status) !== 200) {
            const error = new Error('Newgrounds respondió HTTP ' + String(response?.status || 'desconocido') + '.');
            error.code = 'NEWGROUNDS_HTTP_ERROR';
            error.status = response?.status;
            throw error;
        }

        const metadata = parseNewgroundsAudioPage(response.body, id);
        audioMetadataCache.set(id, metadata);
        while (audioMetadataCache.size > MAX_AUDIO_METADATA_CACHE_ENTRIES) {
            const oldestId = audioMetadataCache.keys().next().value;
            audioMetadataCache.delete(oldestId);
        }
        return metadata;
    })();

    audioMetadataRequests.set(id, request);
    try {
        return await request;
    } finally {
        if (audioMetadataRequests.get(id) === request) {
            audioMetadataRequests.delete(id);
        }
    }
}
