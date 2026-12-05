function normalizeSearchValue(value) {
    return String(value ?? '')
        .normalize('NFD')
        .replace(/[\\u0300-\\u036f]/g, '')
        .toLocaleLowerCase()
        .replace(/\\s+/g, '');
}

/**
 * Searches token keys, value types and localized category labels.
 * Whitespace and accents are ignored so "surface background" also matches
 * the camelCase token "surfaceBackground".
 */
export function filterThemeTokenDefinitions(definitions, query, categoryLabels = {}) {
    const normalizedQuery = normalizeSearchValue(query);
    if (!normalizedQuery) return [...definitions];

    return definitions.filter((definition) => {
        const category = categoryLabels[definition.category] || definition.category;
        const searchableText = normalizeSearchValue([
            definition.key,
            definition.type,
            definition.category,
            category
        ].join(' '));
        return searchableText.includes(normalizedQuery);
    });
}
