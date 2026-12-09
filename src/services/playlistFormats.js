function normalizePlaylistPath(value) {
    let path = String(value || '').trim();
    if (!path) return '';

    path = path.replace(/^file:\/\//i, '');
    if (/^\/[a-z]:[\\/]/i.test(path)) path = path.slice(1);

    const subsongIndex = path.toLocaleLowerCase('en-US').indexOf('|subsong:');
    if (subsongIndex >= 0) path = path.slice(0, subsongIndex);

    return path.replace(/\//g, '\\').replace(/[\\]+$/, '');
}

/**
 * Obtiene el primer directorio de cuatro dígitos dentro de la raíz configurada
 * de Yearbook. No depende de la letra de unidad ni de la profundidad de carpetas.
 */
export function extractPlaylistYear(pathValue, internalBasePath) {
    const path = normalizePlaylistPath(pathValue);
    const root = normalizePlaylistPath(internalBasePath);
    if (!path || !root) return '';

    const normalizedPath = path.toLocaleLowerCase('en-US');
    const normalizedRoot = root.toLocaleLowerCase('en-US');
    if (!normalizedPath.startsWith(normalizedRoot + '\\')) return '';

    const relativePath = path.slice(root.length).replace(/^[\\]+/, '');
    const segments = relativePath.split('\\').filter(Boolean);
    return segments.find((segment) => /^\d{4}$/.test(segment)) || '';
}

export function addPlaylistYearToDetails(details, path, internalBasePath) {
    const formattedDetails = String(details || '');
    const year = extractPlaylistYear(path, internalBasePath);
    return year ? year + '. ' + formattedDetails : formattedDetails;
}

export const PLAYLIST_FORMATS = {
    duration:
        "$ifgreater($div(%length_seconds%,3600),9," +
        "$div(%length_seconds%,3600)," +
        "0$div(%length_seconds%,3600))" +
        ":" +
        "$ifgreater($mod($div(%length_seconds%,60),60),9," +
        "$mod($div(%length_seconds%,60),60)," +
        "0$mod($div(%length_seconds%,60),60))" +
        ":" +
        "$ifgreater($mod(%length_seconds%,60),9," +
        "$mod(%length_seconds%,60)," +
        "0$mod(%length_seconds%,60))",
    details:
        "$if(%path%,%filename% ,$if(%Artist%,%Artist% - )%Title%)" +
        "$if($strstr($lower(%filename_ext%),.mp4),$ascii('[')Video$ascii(']') ,)" +
        "$if($strstr($lower(%filename_ext%),.mkv),$ascii('[')Video$ascii(']') ,)" +
        "$if($strstr($lower(%filename_ext%),.webm),$ascii('[')Video$ascii(']') ,)" +
        "$ifgreater(%totaltracks%,1,$ascii('[[')%title%$ascii(']]') ,)",
    title: "%title%",
    artist: "%artist%"
};
