import { normalizeMediaPath, stripSubsongSuffix } from './fileName.js';

function parentDirectory(path) {
    const value = String(path || '').replace(/[\\/]+$/, '');
    const separator = Math.max(value.lastIndexOf('\\'), value.lastIndexOf('/'));
    return separator < 0 ? '' : value.slice(0, separator + 1);
}

function joinWindowsPath(directory, name) {
    const base = String(directory || '').replace(/[\\/]+$/, '');
    const separator = /\\/.test(directory) ? '\\' : '/';
    return base + separator + String(name || '').replace(/^[\\/]+/, '');
}

function isAbsoluteWindowsPath(path) {
    return /^[a-z]:[\\/]/i.test(path) || /^\\\\/.test(path);
}

function isPathWithinDirectory(path, directory) {
    const candidate = normalizeMediaPath(path).replace(/[\\/]+$/, '');
    const root = normalizeMediaPath(directory).replace(/[\\/]+$/, '');
    return Boolean(candidate && root && (candidate === root || candidate.startsWith(root + String.fromCharCode(92))));
}

function resolveCueReference(cuePath, reference) {
    const raw = String(reference || '').trim().replace(/^"|"$/g, '');
    if (!raw || /[\u0000-\u001f]/.test(raw)) return '';
    if (isAbsoluteWindowsPath(raw)) return normalizeMediaPath(raw);

    const parent = parentDirectory(cuePath);
    if (!parent) return '';
    const separator = /\\/.test(parent) ? '\\' : '/';
    const segments = (parent + raw.replace(/[\\/]/g, separator)).split(/[\\/]+/);
    const resolved = [];
    const isUnc = /^\\\\/.test(parent);
    const minimumRootSegments = isUnc ? 2 : 1;
    for (const segment of segments) {
        if (!segment || segment === '.') continue;
        if (segment === '..') {
            if (resolved.length <= minimumRootSegments) return '';
            resolved.pop();
            continue;
        }
        resolved.push(segment);
    }
    if (resolved.length < minimumRootSegments) return '';
    return normalizeMediaPath(resolved.join(separator));
}

export function parseCueFileReferences(content, cuePath) {
    if (typeof content !== 'string' || !content.trim()) {
        return Object.freeze({ references: Object.freeze([]), error: 'El CUE está vacío o no se pudo leer como texto.' });
    }
    const lines = content.replace(/^\uFEFF/, '').split(/\r?\n/);
    const references = [];
    let hasFileDirective = false;

    for (let index = 0; index < lines.length; index += 1) {
        const line = lines[index];
        if (!/^\s*FILE\b/i.test(line)) continue;
        hasFileDirective = true;
        const quotedMatch = line.match(/^\s*FILE\s+"([^"]+)"\s+([^\s]+)\s*$/i);
        const unquotedMatch = line.match(/^\s*FILE\s+([^\s"]+)\s+([^\s]+)\s*$/i);
        const match = quotedMatch
            ? [quotedMatch[0], quotedMatch[1], quotedMatch[2]]
            : unquotedMatch ? [unquotedMatch[0], unquotedMatch[1], unquotedMatch[2]] : null;
        if (!match) {
            return Object.freeze({
                references: Object.freeze(references),
                error: 'El CUE contiene una directiva FILE que no se puede interpretar sin ambigüedad (línea ' + (index + 1) + ').'
            });
        }
        const resolvedPath = resolveCueReference(cuePath, match[1]);
        if (!resolvedPath) {
            return Object.freeze({
                references: Object.freeze(references),
                error: 'El CUE contiene una ruta FILE que no se pudo resolver (línea ' + (index + 1) + ').'
            });
        }
        references.push(Object.freeze({
            path: match[1],
            normalizedPath: resolvedPath,
            type: match[2],
            line: index + 1
        }));
    }

    if (!hasFileDirective || references.length === 0) {
        return Object.freeze({
            references: Object.freeze([]),
            error: 'El CUE no contiene directivas FILE válidas; sus dependencias no se pueden verificar.'
        });
    }
    return Object.freeze({ references: Object.freeze(references), error: '' });
}

function getListEntries(response) {
    if (Array.isArray(response?.files)) return response.files;
    if (Array.isArray(response?.items)) return response.items;
    return null;
}

function getEntryName(entry) {
    if (typeof entry === 'string') return entry;
    return String(entry?.name || entry?.path || '');
}

/**
 * Checks CUE files in the configured library root when all selected sources
 * are inside it. Otherwise checks each source directory. An unreadable or
 * malformed sidecar blocks the affected source group instead of guessing.
 */
export async function inspectBulkCutPasteCueDependencies(sdk, files = [], options = {}) {
    const errors = new Map();
    const directories = new Map();

    for (const file of Array.isArray(files) ? files : []) {
        const sourcePath = stripSubsongSuffix(file?.path || '');
        const key = file?.normalizedPath || normalizeMediaPath(sourcePath);
        if (/\.cue$/i.test(sourcePath)) {
            errors.set(key, 'Los archivos CUE externos se bloquean: moverlos como archivos independientes puede romper las referencias del paquete.');
            continue;
        }
        const directory = parentDirectory(sourcePath);
        if (!directory) {
            errors.set(key, 'No se pudo resolver la carpeta del archivo para comprobar dependencias CUE.');
            continue;
        }
        const group = directories.get(normalizeMediaPath(directory)) || { directory, files: [] };
        group.files.push({ key, path: sourcePath });
        directories.set(normalizeMediaPath(directory), group);
    }

    const allFiles = Array.from(directories.values()).flatMap(group => group.files);
    const searchRoot = String(options.searchRoot || '').trim();
    const rootCoversAll = Boolean(searchRoot && allFiles.length > 0
        && allFiles.every(file => isPathWithinDirectory(file.path, searchRoot)));
    let rootCuePaths = null;

    if (rootCoversAll) {
        try {
            if (typeof sdk?.file?.list !== 'function') throw new Error('foo-webview-sdk no ofrece file.list.');
            const listing = await sdk.file.list(searchRoot, { pattern: '*.cue', recursive: true });
            const entries = getListEntries(listing);
            if (!listing || listing.success === false || !entries) {
                throw new Error(listing?.error || 'No se pudo enumerar la raíz de biblioteca.');
            }
            rootCuePaths = entries.map(getEntryName).filter(name => /\.cue$/i.test(name))
                .map(name => isAbsoluteWindowsPath(name) ? name : joinWindowsPath(searchRoot, name));
        } catch (error) {
            const reason = 'No se pudo inspeccionar toda la raíz de biblioteca para detectar CUE externos: '
                + (error?.message || String(error));
            allFiles.forEach(file => errors.set(file.key, reason));
        }
    }

    for (const group of directories.values()) {
        let cuePaths;
        if (rootCoversAll) {
            cuePaths = rootCuePaths || [];
        } else {
            let listing;
            try {
                if (typeof sdk?.file?.list !== 'function') {
                    throw new Error('foo-webview-sdk no ofrece file.list para comprobar los CUE laterales.');
                }
                listing = await sdk.file.list(group.directory, { pattern: '*.cue' });
                if (!listing || listing.success === false) {
                    throw new Error(listing?.error || 'No se pudo enumerar la carpeta para buscar CUE laterales.');
                }
            } catch (error) {
                const reason = 'No se pudieron comprobar las dependencias CUE de la carpeta: '
                    + (error?.message || String(error));
                group.files.forEach(file => errors.set(file.key, reason));
                continue;
            }
            const entries = getListEntries(listing);
            if (!entries) {
                const reason = 'El host no devolvió una lista verificable de CUE laterales.';
                group.files.forEach(file => errors.set(file.key, reason));
                continue;
            }
            cuePaths = entries.map(getEntryName).filter(name => /\.cue$/i.test(name))
                .map(name => isAbsoluteWindowsPath(name) ? name : joinWindowsPath(group.directory, name));
        }

        if (rootCoversAll && !rootCuePaths) continue;
        for (const cuePath of cuePaths) {
            let response;
            try {
                if (typeof sdk?.file?.read !== 'function') throw new Error('foo-webview-sdk no ofrece file.read para inspeccionar CUE.');
                response = await sdk.file.read(cuePath);
                if (!response || response.success === false || typeof response.content !== 'string') {
                    throw new Error(response?.error || 'El host no devolvió el contenido del CUE.');
                }
            } catch (error) {
                const reason = 'No se pudo leer el CUE lateral "' + cuePath + '": ' + (error?.message || String(error));
                group.files.forEach(file => errors.set(file.key, reason));
                continue;
            }

            const parsed = parseCueFileReferences(response.content, cuePath);
            if (parsed.error) {
                const reason = 'Dependencia CUE ambigua en "' + cuePath + '": ' + parsed.error;
                group.files.forEach(file => errors.set(file.key, reason));
                continue;
            }
            const referenced = new Set(parsed.references.map(entry => entry.normalizedPath));
            group.files.forEach(file => {
                if (referenced.has(normalizeMediaPath(file.path))) {
                    errors.set(file.key, 'El archivo está referenciado por el CUE lateral "' + cuePath + '"; moverlo por separado rompería el paquete.');
                }
            });
        }
    }

    return Object.freeze({
        errors,
        checkedDirectoryCount: directories.size,
        blockedFileCount: errors.size
    });
}
