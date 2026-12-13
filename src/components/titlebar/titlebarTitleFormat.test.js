import assert from 'node:assert/strict';
import test from 'node:test';
import {
    evaluateTitlebarTrackTitleFormat,
    TITLEBAR_TITLE_FORMATS
} from './titlebarTitleFormat.js';

test('evalúa los campos CUI sobre la ruta de la pista que está en reproducción', async () => {
    const path = 'E:\\_Internal\\2026\\23. _d.rt\\clip.mkv';
    let received = null;
    const formatted = await evaluateTitlebarTrackTitleFormat(path, 'E:\\_Internal', () => ({
        titleformat: {
            async evalFields(receivedPath, fields) {
                received = { path: receivedPath, fields };
                return {
                    success: true,
                    path: receivedPath,
                    infoAvailable: true,
                    filename: 'clip',
                    folderName: '23. _d.rt',
                    video: '1'
                };
            }
        }
    }));

    assert.deepEqual(received, { path, fields: TITLEBAR_TITLE_FORMATS });
    assert.deepEqual(formatted, {
        path,
        year: '2026',
        filename: 'clip',
        folderName: '23. _d.rt',
        isVideo: true
    });
});

test('obtiene el año desde la raíz configurada de Yearbook y evalúa archivo, carpeta y video con Title Formatting', () => {
    assert.equal(Object.hasOwn(TITLEBAR_TITLE_FORMATS, 'year'), false);
    assert.equal(TITLEBAR_TITLE_FORMATS.filename, '%filename%');
    assert.equal(TITLEBAR_TITLE_FORMATS.folderName, '$directory(%path%,1)');
    assert.equal(
        TITLEBAR_TITLE_FORMATS.video,
        '$if($strstr(%filename_ext%,.mp4),1,$if($strstr(%filename_ext%,.mkv),1,0))'
    );
    assert.doesNotMatch(Object.values(TITLEBAR_TITLE_FORMATS).join('\n'), /manifiesto|redimere|origines/i);
});

test('propaga errores del host cuando falla Title Formatting', async () => {
    await assert.rejects(
        () => evaluateTitlebarTrackTitleFormat('E:\\Music\\track.flac', '', () => ({
            titleformat: {
                async evalFields() {
                    return { success: false, code: 'INVALID_PATH', error: 'Invalid path' };
                }
            }
        })),
        (error) => error.code === 'INVALID_PATH' && /Invalid path/.test(error.message)
    );
});

test('no necesita llamar al host cuando no hay pista reproducida', async () => {
    let called = false;
    const result = await evaluateTitlebarTrackTitleFormat('', () => {
        called = true;
        return {};
    });
    assert.equal(result, null);
    assert.equal(called, false);
});
