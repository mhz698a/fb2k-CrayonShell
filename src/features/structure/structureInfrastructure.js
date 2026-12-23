const YEAR_RANGE_PATTERN = /^(\d{4})\s*-\s*(\d{4})$/;

export const STRUCTURE_CLASSIFICATION_FORBIDDEN_VALUE = 'forbidden-non-existent';

const FOLDER_MARKERS = Object.freeze([
    ['_b.rt', 'base.registrytheme'],
    ['_d.rt', 'domainbase.registrytheme'],
    ['_s.rt', 'superdomainbase.registrytheme'],
    ['_b.r', 'base.registry'],
    ['_d.r', 'domainbase.registry'],
    ['_s.r', 'superdomainbase.registry'],
    ['_b.t', 'base.theme'],
    ['_d.t', 'domainbase.theme'],
    ['_s.t', 'superdomainbase.theme'],
    ['b.rt', 'base.registrytheme'],
    ['d.rt', 'domainbase.registrytheme'],
    ['s.rt', 'superdomainbase.registrytheme'],
    ['b.r', 'base.registry'],
    ['d.r', 'domainbase.registry'],
    ['s.r', 'superdomainbase.registry'],
    ['b.t', 'base.theme'],
    ['d.t', 'domainbase.theme'],
    ['s.t', 'superdomainbase.theme']
].map(([suffix, type]) => Object.freeze({ suffix, type })));

function requiredString(value, label) {
    const normalized = typeof value === 'string' ? value.trim() : '';
    if (!normalized) {
        throw new TypeError('La infraestructura contiene un valor vacío en ' + label + '.');
    }
    return normalized;
}

function parseYearRange(value, label) {
    const match = String(value || '').trim().match(YEAR_RANGE_PATTERN);
    if (!match) {
        throw new TypeError(
            'El intervalo de ' + label + ' debe tener el formato YYYY-YYYY.'
        );
    }

    const startYear = Number(match[1]);
    const endYear = Number(match[2]);
    if (startYear < 1000 || endYear > 9999 || endYear < startYear) {
        throw new RangeError('El intervalo de ' + label + ' no es válido.');
    }

    return { startYear, endYear };
}

/**
 * Converts the canonical AnuarySignature-Structure JSON schema into a
 * predictable shape for consumers. Ranges are inclusive at both ends.
 */
export function normalizeStructureInfrastructure(value) {
    if (!Array.isArray(value) || value.length === 0) {
        throw new TypeError('infrastructure.json debe contener una lista no vacía.');
    }

    const superIds = new Set();
    const superNames = new Set();
    const domainIds = new Set();
    const domains = [];

    const superdomains = value.map((entry, superIndex) => {
        if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
            throw new TypeError('El superdominio #' + (superIndex + 1) + ' no es válido.');
        }

        const superId = Number(entry.super_id);
        if (!Number.isSafeInteger(superId) || superId < 0 || superIds.has(superId)) {
            throw new TypeError('El identificador de superdominio #' + (superIndex + 1) + ' no es válido o está duplicado.');
        }

        const superdomain = requiredString(entry.superdomain, 'superdomain');
        const normalizedSuperName = superdomain.toLocaleLowerCase();
        if (superNames.has(normalizedSuperName)) {
            throw new TypeError('El nombre de superdominio está duplicado: ' + superdomain + '.');
        }

        if (!Array.isArray(entry.domains) || entry.domains.length === 0) {
            throw new TypeError('El superdominio "' + superdomain + '" debe contener dominios.');
        }

        superIds.add(superId);
        superNames.add(normalizedSuperName);

        const normalizedDomains = entry.domains.map((domainEntry, domainIndex) => {
            if (!domainEntry || typeof domainEntry !== 'object' || Array.isArray(domainEntry)) {
                throw new TypeError(
                    'El dominio #' + (domainIndex + 1) + ' de "' + superdomain + '" no es válido.'
                );
            }

            const id = Number(domainEntry.id);
            if (!Number.isSafeInteger(id) || id < 0 || domainIds.has(id)) {
                throw new TypeError('El identificador de dominio no es válido o está duplicado.');
            }

            const domain = requiredString(domainEntry.domain, 'domain');
            const range = requiredString(domainEntry.range, 'range');
            const { startYear, endYear } = parseYearRange(
                range,
                superdomain + '/' + domain
            );

            domainIds.add(id);
            const classifications = Object.fromEntries(
                Object.entries(domainEntry)
                    .filter(([key]) => !['id', 'domain', 'range'].includes(key))
                    .map(([key, classificationValue]) => [
                        key,
                        classificationValue === null
                            ? STRUCTURE_CLASSIFICATION_FORBIDDEN_VALUE
                            : classificationValue
                    ])
            );
            const normalized = {
                id,
                domain,
                range,
                startYear,
                endYear,
                role: typeof domainEntry.role === 'string' ? domainEntry.role : '',
                gOS: typeof domainEntry['g-OS'] === 'string' ? domainEntry['g-OS'] : '',
                classifications
            };
            domains.push({ ...normalized, superId, superdomain });
            return normalized;
        });

        return {
            superId,
            superdomain,
            domains: normalizedDomains,
            connections: Array.isArray(entry.connections)
                ? entry.connections.map((connection) => (
                    connection && typeof connection === 'object' && !Array.isArray(connection)
                        ? { ...connection }
                        : connection
                ))
                : []
        };
    });

    const orderedRanges = domains.slice().sort(
        (left, right) => left.startYear - right.startYear || left.endYear - right.endYear
    );
    for (let index = 1; index < orderedRanges.length; index += 1) {
        const previous = orderedRanges[index - 1];
        const current = orderedRanges[index];
        if (current.startYear <= previous.endYear) {
            throw new TypeError(
                'Los intervalos de dominio se superponen: '
                + previous.domain + ' y ' + current.domain + '.'
            );
        }
    }

    return { superdomains };
}

/**
 * Resolves a four-digit year from the inclusive ranges in infrastructure.json.
 * Returns null when the year is outside the configured structure.
 */
export function resolveStructureYear(infrastructure, value) {
    const year = typeof value === 'number'
        ? value
        : /^\d{4}$/.test(String(value || '').trim())
            ? Number(value)
            : NaN;

    if (!Number.isInteger(year) || year < 1000 || year > 9999) return null;

    const matches = (infrastructure?.superdomains || []).flatMap((superdomain) => (
        superdomain.domains
            .filter((domain) => year >= domain.startYear && year <= domain.endYear)
            .map((domain) => ({ superdomain, domain }))
    ));

    if (matches.length === 0) return null;
    if (matches.length > 1) {
        throw new Error('La infraestructura devuelve más de un dominio para el año ' + year + '.');
    }

    const [{ superdomain, domain }] = matches;
    return {
        year,
        superId: superdomain.superId,
        superdomain: superdomain.superdomain,
        domainId: domain.id,
        domain: domain.domain,
        range: domain.range,
        startYear: domain.startYear,
        endYear: domain.endYear,
        role: domain.role,
        gOS: domain.gOS,
        classifications: domain.classifications || {}
    };
}

/**
 * Builds the selectable classification properties from the loaded structure.
 * New properties in infrastructure.json become available without code changes.
 */
export function getStructureClassificationOptions(infrastructure) {
    const values = new Set();
    for (const superdomain of infrastructure?.superdomains || []) {
        for (const domain of superdomain.domains || []) {
            Object.keys(domain.classifications || {}).forEach((key) => values.add(key));
        }
    }

    return Object.freeze(
        Array.from(values)
            .sort((left, right) => left.localeCompare(right, 'es', { sensitivity: 'base' }))
            .map((value) => Object.freeze({ value, label: value }))
    );
}

function normalizeWindowsPath(value) {
    return typeof value === 'string' ? value.trim().replace(/\//g, '\\') : '';
}

/**
 * Identifies one of the legacy folder suffixes used by foo_ui_cui_titlebar.txt.
 * The semantic type is stable; suffix preserves whether the original marker
 * included its underscore.
 */
export function resolveStructureFolderMarker(folderName) {
    const raw = typeof folderName === 'string' ? folderName.trim() : '';
    if (!raw) return null;

    const lower = raw.toLocaleLowerCase();

    for (const marker of FOLDER_MARKERS) {
        const suffix = marker.suffix;
        // 1) Coincidencia al final (comportamiento anterior)
        if (lower.endsWith(suffix)) {
            const index = lower.length - suffix.length;
            return {
                ...marker,
                index,
                length: suffix.length,
                matchedText: raw.slice(index, index + suffix.length)
            };
        }

        // 2) Coincidencia como segmento delimitado por '.' o espacio (ej. "23. s.r.ballerina_night")
        const escaped = suffix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const regex = new RegExp(`(^|[\\s._-])${escaped}(?=[\\s._-]|$)`);
        const match = regex.exec(lower);
        if (match) {
            const boundaryOffset = match[1] ? match[1].length : 0;
            const start = match.index + boundaryOffset;
            return {
                ...marker,
                index: start,
                length: suffix.length,
                matchedText: raw.slice(start, start + suffix.length)
            };
        }
    }

    return null;
}

/**
 * Replaces the legacy marker in the immediate folder name with its resolved
 * Structure label. The text before the marker is an existing folder prefix:
 * it is deliberately preserved and never recalculated here.
 *
 * This mirrors the ordered replacements used by the former CUI titlebar:
 * superdomainbase -> resolved superdomain, domainbase -> resolved domain,
 * and base. -> an empty string.
 */
export function resolveStructureFolderCaption(folderName, resolution = null) {
    const name = typeof folderName === 'string' ? folderName.trim() : '';
    const marker = resolveStructureFolderMarker(name);
    if (!marker) return null;

    const isSuperdomainMarker = marker.type.startsWith('superdomainbase.');
    const isDomainMarker = !isSuperdomainMarker && marker.type.startsWith('domainbase.');
    if (isSuperdomainMarker && !resolution?.superdomain) return null;
    if (isDomainMarker && !resolution?.domain) return null;

    const before = name.slice(0, marker.index);
    const after = name.slice(marker.index + marker.length);
    const separator = marker.suffix.startsWith('_') ? '_' : '';

    const resolvedMarker = marker.type
        .replace('superdomainbase', resolution?.superdomain || 'superdomainbase')
        .replace('domainbase', resolution?.domain || 'domainbase')
        .replace('base.', '');

    return '[' + before + separator + resolvedMarker + after + ']';
}

function resolveAnnualArchitectureDisplay(display, resolution) {
    const match = String(display || '').match(/^(_?)(interdomain|hyperdomain|holodomain)(?=\.)/i);
    if (!match) return display;

    // infrastructure.json historically spells this key "hyperdomian".
    const classificationKeys = {
        interdomain: 'interdomain',
        hyperdomain: 'hyperdomian',
        holodomain: 'holodomain'
    };
    const value = resolution?.classifications?.[classificationKeys[match[2].toLowerCase()]];
    if (typeof value !== 'string') return display;

    const denomination = value.trim();
    if (!denomination || denomination === STRUCTURE_CLASSIFICATION_FORBIDDEN_VALUE) {
        return display;
    }

    // Replace only the semantic token; retain the marker prefix and every suffix.
    return match[1] + denomination + display.slice(match[0].length);
}

function resolveVerboseFolderCaption(folderName, descriptorMap, resolution = null) {
    const name = typeof folderName === 'string' ? folderName.trim() : '';
    if (!name || !descriptorMap || typeof descriptorMap !== 'object') return null;

    const prefixMatch = name.match(/^(\d+\.\s*)(.*)$/);
    const prefix = prefixMatch ? prefixMatch[1] : '';
    const body = prefixMatch ? prefixMatch[2] : name;
    const identifiers = Object.keys(descriptorMap).sort((left, right) => right.length - left.length);

    for (const identifier of identifiers) {
        const sourceDisplay = typeof descriptorMap[identifier] === 'string'
            ? descriptorMap[identifier].trim()
            : '';
        if (!sourceDisplay) continue;
        const display = resolution
            ? resolveAnnualArchitectureDisplay(sourceDisplay, resolution)
            : sourceDisplay;

        if (body === identifier) {
            return '[' + prefix + display + ']';
        }
        if (body.startsWith(identifier + '.')) {
            return '[' + prefix + display + body.slice(identifier.length) + ']';
        }
    }

    return null;
}

/**
 * Resolves the nearest folder classification in a track path.
 * Verbose identifiers come directly from the selected JSON map; no identifier
 * list is embedded in the application. Architecture is preferred by default,
 * with Business used as a fallback when it alone defines an identifier.
 */
export function resolveStructureFolderCaptionFromPath(
    filePath,
    resolution = null,
    verboseMaps = null,
    mapType = 'architecture'
) {
    const normalizedPath = normalizeWindowsPath(filePath);
    if (!normalizedPath) return null;

    const segments = normalizedPath.split('\\').filter(Boolean);
    const folderSegments = segments.length > 1 ? segments.slice(0, -1) : segments;
    for (let index = folderSegments.length - 1; index >= 0; index -= 1) {
        const folderName = folderSegments[index];

        // Business labels are an explicit user-selected override. Architecture
        // markers must pass through their annual resolver before a generic
        // Verbose label can claim the same identifier (s.r / d.r / b.r).
        if (mapType === 'business') {
            const businessCaption = resolveVerboseFolderCaption(
                folderName,
                verboseMaps?.business
            );
            if (businessCaption) return businessCaption;
        }

        const legacyCaption = resolveStructureFolderCaption(folderName, resolution);
        if (legacyCaption) return legacyCaption;

        const architectureCaption = resolveVerboseFolderCaption(
            folderName,
            verboseMaps?.architecture,
            resolution
        );
        if (architectureCaption) return architectureCaption;

        if (mapType !== 'business') {
            const businessCaption = resolveVerboseFolderCaption(
                folderName,
                verboseMaps?.business
            );
            if (businessCaption) return businessCaption;
        }
    }

    return null;
}

/**
 * Reads the legacy classification markers from folder names in a media path.
 * The final segment is treated as the media file, not as a folder.
 */
export function resolveStructureFolderMarkersFromPath(filePath) {
    const normalizedPath = normalizeWindowsPath(filePath);
    if (!normalizedPath) return [];

    const segments = normalizedPath.split('\\').filter(Boolean);
    const folderSegments = segments.length > 1 ? segments.slice(0, -1) : segments;

    return folderSegments.flatMap((folderName, depth) => {
        const marker = resolveStructureFolderMarker(folderName);
        return marker ? [{ ...marker, folderName, depth }] : [];
    });
}

export const STRUCTURE_FOLDER_MARKERS = FOLDER_MARKERS;
