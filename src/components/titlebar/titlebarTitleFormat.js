import { getFooSdk } from '../../services/fooSdk.js';

/**
 * These expressions mirror the fields used by foo_ui_cui_titlebar.txt:
 * the year comes from the fixed %path% substring, and the folder, filename
 * and video marker are evaluated by foobar2000 itself.
 */
export const TITLEBAR_TITLE_FORMATS = Object.freeze({
    year: '$ifgreater($len(%path%),17,$substr(%path%,14,17),00)',
    filename: '%filename%',
    folderName: '$directory(%path%,1)',
    video: '$if($strstr(%filename_ext%,.mp4),1,$if($strstr(%filename_ext%,.mkv),1,0))'
});

function clean(value) {
    return typeof value === 'string' ? value.replace(/[\r\n\t]+/g, ' ').trim() : '';
}

/** Evaluates the now-playing file through the native Title Formatting API. */
export async function evaluateTitlebarTrackTitleFormat(trackPath, getSdk = getFooSdk) {
    const path = typeof trackPath === 'string' ? trackPath.trim() : '';
    if (!path) return null;

    const sdk = getSdk();
    if (typeof sdk?.titleformat?.evalFields !== 'function') {
        throw new Error('El SDK no expone fb.titleformat.evalFields().');
    }

    const response = await sdk.titleformat.evalFields(path, TITLEBAR_TITLE_FORMATS);
    if (!response || response.success === false) {
        const error = new Error(
            response?.error || 'foobar2000 no pudo evaluar el title formatting de la pista.'
        );
        error.code = response?.code || 'TITLE_FORMAT_FAILED';
        throw error;
    }

    return Object.freeze({
        path: clean(response.path) || path,
        year: clean(response.year),
        filename: clean(response.filename),
        folderName: clean(response.folderName),
        isVideo: clean(response.video) === '1'
    });
}
