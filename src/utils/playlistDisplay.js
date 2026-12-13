import { DEFAULT_PLAYLIST_DISPLAY_SETTINGS } from '../features/playlist/playlistDisplaySettings.js';

function fileName(path) {
    const value = String(path || '').replace(/\\/g, '/');
    const tail = value.slice(value.lastIndexOf('/') + 1);

    try {
        return decodeURIComponent(tail) || value;
    } catch {
        return tail || value;
    }
}

function fileNameWithoutExtension(path) {
    const name = fileName(path);
    const extensionIndex = name.lastIndexOf('.');
    return extensionIndex > 0 ? name.slice(0, extensionIndex) : name;
}

function getMetadataLabel(item) {
    const title = String(item.title || '').trim();
    const artist = String(item.artist || '').trim();

    if (title) return title + ' - ' + (artist || '?');
    if (artist) return artist;
    return fileNameWithoutExtension(item.path) || '(sin nombre)';
}

function interpolateTemplate(template, values) {
    const source = typeof template === 'string' ? template : '';
    return source.replace(/\{([a-zA-Z][a-zA-Z0-9]*)\}/g, (match, key) => (
        Object.hasOwn(values, key) ? String(values[key] ?? '') : match
    ));
}

function extractYearFromDetails(details) {
    const match = String(details || '').match(/^\s*(\d{4})\.\s+/);
    return match ? match[1] : '';
}

function buildTemplateValues(item) {
    const filename = fileName(item.path);
    const filenameWithoutExtension = fileNameWithoutExtension(item.path);
    const year = extractYearFromDetails(item.details);
    const details = filenameWithoutExtension
        ? (year ? year + '. ' : '') + filenameWithoutExtension
        : String(item.details || filename || '(sin nombre)');

    return {
        index: Number.isInteger(Number(item.index)) ? Number(item.index) + 1 : '',
        details,
        year,
        filename,
        filenameWithoutExtension,
        path: String(item.absolutePath || item.path || ''),
        duration: item.duration || '00:00:00',
        title: String(item.title || '').trim(),
        artist: String(item.artist || '').trim(),
        metadata: getMetadataLabel(item),
        subsong: item.subsong === null || item.subsong === undefined ? '' : String(item.subsong)
    };
}

export function formatItemLine(item, playingItemIndex, playbackState, settings = DEFAULT_PLAYLIST_DISPLAY_SETTINGS) {
    const marker = item.index !== playingItemIndex
        ? '        '
        : playbackState === 'paused'
            ? '❚❚   '
            : '▶   ';
    const values = buildTemplateValues(item);
    const template = settings?.firstLine ?? DEFAULT_PLAYLIST_DISPLAY_SETTINGS.firstLine;
    return marker + interpolateTemplate(template, values);
}

export function formatItemSubtitle(item, settings = DEFAULT_PLAYLIST_DISPLAY_SETTINGS) {
    const values = buildTemplateValues(item);
    const template = settings?.secondLine ?? DEFAULT_PLAYLIST_DISPLAY_SETTINGS.secondLine;
    return interpolateTemplate(template, values);
}
