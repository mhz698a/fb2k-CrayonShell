import test from 'node:test';
import assert from 'node:assert/strict';
import {
    buildNewgroundsAudioUrl,
    clearNewgroundsAudioMetadataCache,
    fetchNewgroundsAudioMetadata,
    extractNewgroundsIdFromText,
    normalizeNewgroundsId,
    parseNewgroundsAudioPage
} from './newgroundsMetadata.js';

const HTML = '<!doctype html><html><head><title>Song &amp; Artist | Newgrounds</title></head>'
    + '<body><div class="authorlinks"><h4><a href="/audio/artist/example">Artist &amp; Co</a></h4></div></body></html>';

test('accepts only numeric Newgrounds audio IDs', () => {
    assert.equal(normalizeNewgroundsId(' 12345 '), '12345');
    assert.equal(normalizeNewgroundsId('12345abc'), '');
    assert.equal(normalizeNewgroundsId(''), '');
    assert.equal(buildNewgroundsAudioUrl('12345'), 'https://www.newgrounds.com/audio/listen/12345');
    assert.throws(() => buildNewgroundsAudioUrl('abc'), /solo números/);
});

test('extracts the Newgrounds ID stored in Title for dependent Artist lookup', () => {
    assert.equal(extractNewgroundsIdFromText('12345'), '12345');
    assert.equal(extractNewgroundsIdFromText('A Track (ID: 12345)'), '12345');
    assert.equal(extractNewgroundsIdFromText('A Track (id# 987654)'), '987654');
    assert.equal(extractNewgroundsIdFromText('https://www.newgrounds.com/audio/listen/456789'), '456789');
    assert.equal(extractNewgroundsIdFromText('A Track from 2024'), '');
    assert.equal(extractNewgroundsIdFromText(''), '');
});

test('parses title, artist and canonical audio URL from Newgrounds HTML', () => {
    assert.deepEqual(parseNewgroundsAudioPage(HTML, '12345'), {
        id: '12345',
        title: 'Song & Artist | Newgrounds',
        artist: 'Artist & Co',
        url: 'https://www.newgrounds.com/audio/listen/12345'
    });
});

test('reports a deleted or missing Newgrounds audio page', () => {
    assert.throws(
        () => parseNewgroundsAudioPage('<div id="pageerror">not found</div>', '12345'),
        (error) => error.code === 'NEWGROUNDS_NOT_FOUND'
    );
});

test('fetches Newgrounds metadata through the SDK HTTP namespace, without browser CORS', async () => {
    const calls = [];
    const result = await fetchNewgroundsAudioMetadata({
        http: {
            request: async (url, options) => {
                calls.push([url, options]);
                return { success: true, status: 200, body: HTML };
            }
        }
    }, '12345');

    assert.equal(result.title, 'Song & Artist | Newgrounds');
    assert.equal(result.artist, 'Artist & Co');
    assert.deepEqual(calls, [[
        'https://www.newgrounds.com/audio/listen/12345',
        {
            headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
                Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8',
                'Accept-Language': 'en-US,en;q=0.5'
            },
            timeout: 20_000,
            redirect: 'follow',
            responseType: 'text'
        }
    ]]);
});

test('caches Newgrounds metadata by ID and coalesces concurrent field lookups', async () => {
    clearNewgroundsAudioMetadataCache();
    let calls = 0;
    const sdk = {
        http: {
            request: async () => {
                calls += 1;
                await Promise.resolve();
                return { success: true, status: 200, body: HTML };
            }
        }
    };

    const [titleLookup, artistLookup] = await Promise.all([
        fetchNewgroundsAudioMetadata(sdk, '987654'),
        fetchNewgroundsAudioMetadata(sdk, '987654')
    ]);
    assert.equal(titleLookup.title, 'Song & Artist | Newgrounds');
    assert.equal(artistLookup.artist, 'Artist & Co');
    assert.equal(calls, 1);

    const cached = await fetchNewgroundsAudioMetadata({
        http: { request: async () => { throw new Error('No debe consultar otra vez'); } }
    }, '987654');
    assert.equal(cached, titleLookup);
    assert.equal(calls, 1);
    clearNewgroundsAudioMetadataCache();
});

test('rejects non-200 pages and SDK transport failures', async () => {
    clearNewgroundsAudioMetadataCache();
    await assert.rejects(
        fetchNewgroundsAudioMetadata({
            http: { request: async () => ({ success: true, status: 404, body: '' }) }
        }, '12345'),
        (error) => error.code === 'NEWGROUNDS_HTTP_ERROR'
    );
    await assert.rejects(
        fetchNewgroundsAudioMetadata({
            http: { request: async () => { throw new Error('offline'); } }
        }, '12345'),
        /offline/
    );
});
