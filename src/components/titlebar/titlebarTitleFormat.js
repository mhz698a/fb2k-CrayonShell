import { getFooSdk } from '../../services/fooSdk.js';
import { extractPlaylistYear } from '../../services/playlistFormats.js';

/**
 * Evaluates file-specific presentation fields through foobar2000.
 * The Yearbook year is resolved separately against the configured root,
 * never from fixed character positions in the physical path.
 */
export const TITLEBAR_TITLE_FORMATS = Object.freeze({
    filename: '%filename%',
    folderName: '$directory(%path%,1)',
    video: '$if($strstr(%filename_ext%,.mp4),1,$if($strstr(%filename_ext%,.mkv),1,0))'
});

function clean(value) {
    return typeof value === 'string' ? value.replace(/[\r\n\t]+/g, ' ').trim() : '';
}

/** Evaluates the now-playing file through the native Title Formatting API. */
export async function evaluateTitlebarTrackTitleFormat(trackPath, internalBasePath = '', getSdk = getFooSdk) {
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
        year: extractPlaylistYear(clean(response.path) || path, internalBasePath),
        filename: clean(response.filename),
        folderName: clean(response.folderName),
        isVideo: clean(response.video) === '1'
    });
}
