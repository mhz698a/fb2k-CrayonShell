function preserveEtaSuffix(value, transform) {
    const text = String(value ?? '');
    const marker = text.indexOf(' (η)');
    if (marker < 0) return transform(text);
    return transform(text.slice(0, marker)) + text.slice(marker);
}

function collapseWhitespace(value) {
    return String(value ?? '').trim().split(/\s+/).filter(Boolean).join(' ');
}

export function cleanUnderscores(value) {
    return collapseWhitespace(String(value ?? '').replaceAll('(_)', '').replaceAll('_', ' '));
}

export function cleanHyphens(value) {
    return collapseWhitespace(String(value ?? '').replaceAll('(_)', '').replaceAll('-', ' '));
}

export function cleanUnderscoresAndHyphens(value) {
    return collapseWhitespace(
        String(value ?? '').replaceAll('(_)', '').replaceAll('_', ' ').replaceAll('-', ' ')
    );
}

export function formatSentenceCase(value) {
    return preserveEtaSuffix(value, (text) => {
        const normalized = String(text).replaceAll('_', ' ').trim().toLocaleLowerCase();
        return normalized ? normalized.charAt(0).toLocaleUpperCase() + normalized.slice(1) : '';
    });
}

export function formatLowerCase(value) {
    return preserveEtaSuffix(value, (text) =>
        String(text).replaceAll('_', ' ').toLocaleLowerCase()
    );
}

export function formatUpperCase(value) {
    return preserveEtaSuffix(value, (text) =>
        String(text).replaceAll('_', ' ').toLocaleUpperCase()
    );
}

export function formatTitleCase(value) {
    return preserveEtaSuffix(value, (text) =>
        String(text)
            .replaceAll('_', ' ')
            .toLocaleLowerCase()
            .replace(/(^|[^\p{L}\p{N}])(\p{L})/gu, (_, separator, letter) =>
                separator + letter.toLocaleUpperCase()
            )
    );
}

export function addNewgroundsEtaSuffix(value) {
    let text = String(value ?? '');
    if (text.endsWith('integerNG')) {
        text = text.replace(/(?: _integerNG| integerNG|_integerNG|integerNG)$/u, '').trimEnd();
        return text + ' (η)';
    }
    if (!text.includes(' (η)')) return text.trimEnd() + ' (η)';
    return text;
}

export function transformTagText(value, operation) {
    const operations = {
        cleanUnderscores,
        cleanHyphens,
        cleanUnderscoresAndHyphens,
        sentenceCase: formatSentenceCase,
        lowerCase: formatLowerCase,
        upperCase: formatUpperCase,
        titleCase: formatTitleCase,
        addEta: addNewgroundsEtaSuffix
    };
    const transform = operations[operation];
    if (!transform) throw new TypeError('Operación de texto desconocida: ' + String(operation));
    return transform(value);
}

export function transformTagTextSelection(value, operation, selectionStart, selectionEnd) {
    const text = String(value ?? '');
    const start = Number.isInteger(selectionStart)
        ? Math.max(0, Math.min(text.length, selectionStart))
        : 0;
    const end = Number.isInteger(selectionEnd)
        ? Math.max(0, Math.min(text.length, selectionEnd))
        : 0;

    if (start >= end) return transformTagText(text, operation);
    return text.slice(0, start)
        + transformTagText(text.slice(start, end), operation)
        + text.slice(end);
}

export function appendIdToTagTitle(currentTitle, id) {
    const value = String(currentTitle ?? '').trimEnd();
    const numericId = String(id ?? '').trim();
    if (!/^\d+$/.test(numericId)) {
        throw new TypeError('El ID de Newgrounds debe contener solo números.');
    }
    if (/\(ID:\s*\d+\)$/i.test(value) || value.endsWith('(ID: )')) return value;
    return value ? value + ' (ID: ' + numericId + ')' : '(ID: ' + numericId + ')';
}

export function formatCalendarDateForTag(value) {
    const match = String(value ?? '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    return match ? match[1] + '/' + match[2] + '/' + match[3] : '';
}
