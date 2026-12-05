function normalize(value) {
    return String(value || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLocaleLowerCase();
}

function fuzzyScore(text, token) {
    if (!text || !token) return null;
    if (text.includes(token)) {
        const position = text.indexOf(token);
        return 30 - Math.min(position, 24) + (position === 0 ? 24 : 0);
    }

    let cursor = 0;
    let score = 0;
    let previous = -2;

    for (const character of token) {
        const position = text.indexOf(character, cursor);
        if (position < 0) return null;

        const consecutive = position === previous + 1;
        score += consecutive ? 7 : Math.max(0, 4 - (position - cursor));
        if (position === 0 || /[\s_\-./\\]/.test(text[position - 1])) score += 8;

        previous = position;
        cursor = position + 1;
    }

    return score - text.length * 0.002;
}

function scoreItem(item, tokens) {
    const fields = [
        normalize(item.title),
        normalize(item.artist),
        normalize(item.details),
        normalize(item.path)
    ].filter(Boolean);

    let total = 0;
    for (const token of tokens) {
        const candidates = fields.map((field, index) => {
            const value = fuzzyScore(field, token);
            return value === null ? null : value + (index === 0 ? 3 : index === 1 ? 2 : 0);
        }).filter((value) => value !== null);

        if (candidates.length === 0) return null;
        total += Math.max(...candidates);
    }

    return total;
}

export function rankPlaylistItems(items, query) {
    const tokens = normalize(query).trim().split(/\s+/).filter(Boolean);
    if (tokens.length === 0) return [];

    return (Array.isArray(items) ? items : [])
        .map((item) => ({ item, score: scoreItem(item, tokens) }))
        .filter((entry) => entry.score !== null)
        .sort((left, right) => right.score - left.score
            || Number(left.item.index) - Number(right.item.index))
        .map((entry) => entry.item);
}
const GLOBAL_FIELD_PRIORITY = Object.freeze([
    ['title', 14],
    ['artist', 10],
    ['album', 7],
    ['albumArtist', 5],
    ['date', 3],
    ['year', 3],
    ['location.yearLabel', 2],
    ['location.subfolderLabel', 2],
    ['subfolder', 2],
    ['directoryPath', 1],
    ['absolutePath', 0],
    ['path', 0]
]);

function readNestedValue(value, path) {
    return path.split('.').reduce((current, key) => current?.[key], value);
}

/**
 * Ranks global library rows while prioritizing descriptive metadata over paths.
 * The same fuzzyScore/normalize implementation is shared with the active-playlist search.
 */
export function rankGlobalSpotlightItems(items, query) {
    const tokens = normalize(query).trim().split(/\s+/).filter(Boolean);
    if (tokens.length === 0) return [];

    return (Array.isArray(items) ? items : [])
        .map((item) => {
            let total = 0;

            for (const token of tokens) {
                let best = null;

                GLOBAL_FIELD_PRIORITY.forEach(([field, priority]) => {
                    const candidate = normalize(readNestedValue(item, field));
                    const value = fuzzyScore(candidate, token);
                    if (value === null) return;

                    const weighted = value + priority;
                    if (best === null || weighted > best) best = weighted;
                });

                // Native library.search is authoritative: a term may match a field
                // that was not projected into the lightweight Spotlight row.
                // Keep that candidate at the bottom instead of silently dropping it.
                total += best === null ? 0 : best;
            }

            return { item, score: total };
        })
        .filter((entry) => entry.score !== null)
        .sort((left, right) => (
            right.score - left.score
            || Number(left.item.libraryIndex ?? left.item.index ?? 0)
                - Number(right.item.libraryIndex ?? right.item.index ?? 0)
            || String(left.item.handle || '').localeCompare(String(right.item.handle || ''), 'en')
        ))
        .map((entry) => entry.item);
}
