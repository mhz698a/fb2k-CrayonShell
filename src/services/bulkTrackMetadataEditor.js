import {
    getPlaylistPhysicalPath,
    normalizePlaylistSubsong
} from '../features/playlist/playlistFileReferences.js';
import { normalizeMediaPath, stripSubsongSuffix } from '../features/fileOperations/fileName.js';
import { TRACK_TAG_FIELDS, normalizeTrackTagMetadata, normalizeTrackTagValues, parseTrackTagEditorValue } from './trackMetadataEditor.js';
import { transformTagText } from './tagTextUtilities.js';

export const BULK_METADATA_PROBE_THRESHOLD = 40;
export const BULK_METADATA_WRITE_TIMEOUT_MS = 30_000;
export const BULK_METADATA_PROBE_TIMEOUT_MS = 120_000;

function normalizeEventPath(value) {
    return normalizeMediaPath(stripSubsongSuffix(String(value || '')));
}

function readSubsongSuffix(value) {
    const match = String(value || '').match(/\|subsong:(\d+)$/i);
    return match ? Number(match[1]) : null;
}

function targetKey(physicalPath, subsong) {
    return normalizeEventPath(physicalPath) + '|' + String(normalizePlaylistSubsong(subsong));
}

function eventKey(event) {
    const suffixSubsong = readSubsongSuffix(event?.path);
    const eventSubsong = event?.subsong === null || event?.subsong === undefined
        ? (suffixSubsong ?? 0)
        : normalizePlaylistSubsong(event.subsong);
    return targetKey(event?.path, eventSubsong);
}

function formatTargetPath(row, basePath, subsong) {
    const requestedPath = String(row?.handle || row?.path || row?.absolutePath || '').trim();
    if (readSubsongSuffix(requestedPath) !== null) return requestedPath;
    return subsong > 0 ? basePath + '|subsong:' + String(subsong) : requestedPath;
}

/**
 * Deduplicates repeated playlist references to the same physical file/subsong,
 * while retaining every original playlist row for refresh and diagnostics.
 */
export function buildBulkMetadataTargets(rows, playlistGuid, playlistIndex) {
    const targets = new Map();
    const skipped = [];

    (Array.isArray(rows) ? rows : []).forEach((row) => {
        const sourcePath = String(row?.handle || row?.path || row?.absolutePath || '').trim();
        const physicalPath = getPlaylistPhysicalPath(row)
            || normalizeMediaPath(stripSubsongSuffix(sourcePath));
        const rawIndex = row?.index;
        const rowIndex = rawIndex === null || rawIndex === undefined || String(rawIndex).trim() === ''
            ? NaN
            : Number(rawIndex);
        const isLocalWindowsPath = /^[a-z]:[\\/]/i.test(String(physicalPath || ''))
            || /^\\\\/.test(String(physicalPath || ''));
        if (!sourcePath || !physicalPath || !isLocalWindowsPath
            || !Number.isSafeInteger(rowIndex) || rowIndex < 0) {
            skipped.push({
                index: Number.isSafeInteger(rowIndex) ? rowIndex : -1,
                path: sourcePath,
                reason: 'No se pudo resolver una fila de playlist con ruta física válida.'
            });
            return;
        }

        const suffixSubsong = [
            row?.handle,
            row?.path,
            row?.absolutePath,
            sourcePath
        ].map(readSubsongSuffix).find((value) => value !== null) ?? null;
        const itemSubsong = row?.subsong === null || row?.subsong === undefined
            ? (suffixSubsong ?? 0)
            : normalizePlaylistSubsong(row.subsong);
        const subsong = suffixSubsong ?? itemSubsong;
        const path = formatTargetPath(row, sourcePath, subsong);
        const physicalKey = normalizeEventPath(physicalPath);
        const key = targetKey(physicalPath, subsong);
        const playlistRow = Object.freeze({
            index: rowIndex,
            handle: String(row.handle || ''),
            path: String(row.path || ''),
            absolutePath: String(row.absolutePath || ''),
            subsong
        });

        const existing = targets.get(key);
        if (existing) {
            existing.rows.push(playlistRow);
            return;
        }

        targets.set(key, {
            key,
            path,
            physicalPath,
            physicalKey,
            subsong,
            playlistGuid: String(playlistGuid || ''),
            playlistIndex: Number(playlistIndex),
            index: Number(row.index),
            handle: String(row.handle || ''),
            rows: [playlistRow],
            tags: {},
            readSuccess: false,
            readError: ''
        });
    });

    return {
        targets: Array.from(targets.values()).map((target) => Object.freeze({
            ...target,
            rows: Object.freeze(target.rows.slice())
        })),
        skipped: Object.freeze(skipped)
    };
}

function mapReadResult(target, result) {
    if (!result || result.success !== true) {
        return Object.freeze({
            ...target,
            readSuccess: false,
            readError: String(result?.error || result?.failure || 'No se pudieron leer las etiquetas.'),
            tags: {}
        });
    }
    return Object.freeze({
        ...target,
        readSuccess: true,
        readError: '',
        tags: normalizeTrackTagMetadata(result.tags)
    });
}

async function readBulkTrackMetadataInChunks(sdk, entries, options = {}) {
    if (typeof sdk?.metadata?.readBatch !== 'function') {
        throw new Error('El SDK no ofrece metadata.readBatch para recuperar las rutas rechazadas por el sondeo.');
    }
    const chunkSize = 40;
    const results = [];

    for (let offset = 0; offset < entries.length; offset += chunkSize) {
        const chunk = entries.slice(offset, offset + chunkSize);
        let response = null;
        let chunkError = null;
        try {
            response = await sdk.metadata.readBatch(chunk.map((entry) => entry.path));
        } catch (failure) {
            chunkError = failure?.message || String(failure);
        }

        const chunkResults = Array.isArray(response?.results) ? response.results : [];
        chunk.forEach((target, index) => {
            results.push(chunkResults[index] || {
                success: false,
                path: target.path,
                error: String(response?.error || chunkError
                    || 'El host no devolvió un resultado para esta ruta.')
            });
        });
        options.onProgress?.({
            phase: 'reading-fallback',
            completed: results.length,
            total: entries.length
        });
    }

    return entries.map((target, index) => mapReadResult(target, results[index]));
}

/**
 * Uses readBatch for small selections and the cancellable worker-thread probe
 * for larger ones, keeping large selections off the host UI thread.
 */
export async function readBulkTrackMetadata(sdk, targets, options = {}) {
    const entries = Array.isArray(targets) ? targets : [];
    if (entries.length === 0) return [];
    if (!sdk?.metadata) throw new Error('El SDK no ofrece el servicio de metadatos.');

    const threshold = Number.isInteger(options.probeThreshold)
        ? Math.max(1, options.probeThreshold)
        : BULK_METADATA_PROBE_THRESHOLD;

    if (entries.length <= threshold) {
        if (typeof sdk.metadata.readBatch !== 'function') {
            throw new Error('foo-webview-sdk no ofrece metadata.readBatch.');
        }
        const response = await sdk.metadata.readBatch(entries.map((entry) => entry.path));
        if (!response || (response.success === false && !Array.isArray(response.results))) {
            throw new Error(response?.error || 'No se pudieron leer las etiquetas seleccionadas.');
        }
        const results = Array.isArray(response.results) ? response.results : [];
        return entries.map((target, index) => mapReadResult(target, results[index]));
    }

    if (typeof sdk.metadata.probeBatchAsync !== 'function' || typeof sdk.on !== 'function') {
        return readBulkTrackMetadataInChunks(sdk, entries, options);
    }

    const timeoutMs = Number.isFinite(options.timeoutMs)
        ? Math.max(1000, Number(options.timeoutMs))
        : BULK_METADATA_PROBE_TIMEOUT_MS;
    const resultsByPath = new Map();
    let operationId = '';
    let completed = false;
    let timer = null;
    let unsubscribeProgress = null;
    let unsubscribeComplete = null;
    const earlyEvents = [];

    let resolveComplete;
    let rejectComplete;
    const completion = new Promise((resolve, reject) => {
        resolveComplete = resolve;
        rejectComplete = reject;
    });

    const consumeProgress = (event) => {
        if (!event || event.operationId !== operationId) return;
        for (const result of Array.isArray(event.results) ? event.results : []) {
            const suffixSubsong = readSubsongSuffix(result.path);
            const subsong = result.subsong === null || result.subsong === undefined
                ? (suffixSubsong ?? 0)
                : normalizePlaylistSubsong(result.subsong);
            resultsByPath.set(targetKey(result.path, subsong), result);
        }
        options.onProgress?.({
            phase: 'reading',
            completed: Number(event.done) || resultsByPath.size,
            total: Number(event.total) || entries.length
        });
    };

    const consumeComplete = (event) => {
        if (!event || event.operationId !== operationId || completed) return;
        completed = true;
        if (event.cancelled) {
            rejectComplete(new Error('La lectura de metadatos fue cancelada antes de completar todas las pistas.'));
            return;
        }
        resolveComplete(event);
    };

    try {
        unsubscribeProgress = sdk.on('metadata:probeProgress', (event) => {
            if (!operationId) earlyEvents.push(['progress', event]);
            else consumeProgress(event);
        });
        unsubscribeComplete = sdk.on('metadata:probeComplete', (event) => {
            if (!operationId) earlyEvents.push(['complete', event]);
            else consumeComplete(event);
        });

        timer = setTimeout(() => {
            if (completed) return;
            completed = true;
            if (operationId && typeof sdk.metadata.cancelProbe === 'function') {
                try {
                    Promise.resolve(sdk.metadata.cancelProbe(operationId)).catch(() => {});
                } catch {
                    // Timeout remains authoritative if cancellation itself throws.
                }
            }
            const error = new Error('La lectura masiva de etiquetas superó el tiempo permitido.');
            error.code = 'METADATA_PROBE_TIMEOUT';
            rejectComplete(error);
        }, timeoutMs);

        const receipt = await sdk.metadata.probeBatchAsync(
            entries.map((entry) => entry.path),
            { includeTags: true }
        );
        if (!receipt || receipt.success === false || !receipt.operationId) {
            const error = new Error(receipt?.error || 'No se pudo iniciar la lectura masiva de metadatos.');
            if (receipt?.code) error.code = receipt.code;
            throw error;
        }
        operationId = String(receipt.operationId);

        earlyEvents.forEach(([type, event]) => {
            if (type === 'progress') consumeProgress(event);
            else consumeComplete(event);
        });
        earlyEvents.length = 0;
        await completion;

        return entries.map((target) => mapReadResult(
            target,
            resultsByPath.get(target.key) || {
                success: false,
                error: 'El host no devolvió un resultado para esta pista.'
            }
        ));
    } catch (failure) {
        if (!operationId && ['PERMISSION_DENIED', 'INVALID_PARAMS'].includes(failure?.code)) {
            return readBulkTrackMetadataInChunks(sdk, entries, options);
        }
        throw failure;
    } finally {
        if (timer !== null) clearTimeout(timer);
        if (typeof unsubscribeProgress === 'function') unsubscribeProgress();
        if (typeof unsubscribeComplete === 'function') unsubscribeComplete();
    }
}

export function deriveBulkTagFieldStates(metadataRows) {
    const rows = (Array.isArray(metadataRows) ? metadataRows : [])
        .filter((row) => row?.readSuccess === true);
    const states = {};

    TRACK_TAG_FIELDS.forEach(([, key]) => {
        const values = rows.map((row) => {
            const normalized = normalizeTrackTagMetadata(row.tags);
            const fieldValues = normalized[key] || [];
            if (key === 'COMMENT') return fieldValues.length ? [fieldValues.join('\n')] : [];
            return fieldValues;
        });
        const first = values[0] || [];
        const common = values.length > 0 && values.every((candidate) => (
            candidate.length === first.length
            && candidate.every((value, index) => value === first[index])
        ));

        states[key] = Object.freeze({
            state: rows.length === 0
                ? 'unavailable'
                : common
                    ? first.length ? 'common' : 'empty'
                    : 'mixed',
            values: common ? first.slice() : [],
            text: common ? (key === 'COMMENT' ? first[0] || '' : first.join('\n')) : ''
        });
    });

    return Object.freeze(states);
}

/**
 * A typed replacement overrides a field for every selected target. A
 * transformation instead runs over each target's original values separately,
 * preserving existing per-track differences.
 */
export function buildBulkMetadataWritePlans(metadataRows, drafts = {}, transforms = {}) {
    const plans = [];
    const sourceRows = (Array.isArray(metadataRows) ? metadataRows : [])
        .filter((row) => row?.readSuccess === true);

    sourceRows.forEach((row) => {
        const original = normalizeTrackTagMetadata(row.tags);
        const tags = {};

        TRACK_TAG_FIELDS.forEach(([, key]) => {
            let nextValues = null;
            let changed = false;

            if (Object.hasOwn(drafts, key)) {
                const raw = String(drafts[key] ?? '');
                nextValues = key === 'COMMENT'
                    ? (raw.trim() ? [raw] : [])
                    : parseTrackTagEditorValue(raw);
                changed = true;
            } else if (transforms[key]) {
                const previous = original[key] || [];
                if (previous.length > 0) {
                    nextValues = key === 'COMMENT'
                        ? [transformTagText(previous.join('\n'), transforms[key])]
                        : previous.map((value) => transformTagText(value, transforms[key]));
                    changed = true;
                }
            }

            if (!changed) return;
            const previousValues = key === 'COMMENT'
                ? (original[key]?.length ? [original[key].join('\n')] : [])
                : normalizeTrackTagValues(original[key]);
            const equal = nextValues.length === previousValues.length
                && nextValues.every((value, index) => value === previousValues[index]);
            if (!equal) tags[key] = nextValues.length > 0 ? nextValues : null;
        });

        if (Object.keys(tags).length > 0) {
            plans.push(Object.freeze({
                key: row.key,
                path: row.path,
                physicalPath: row.physicalPath,
                physicalKey: row.physicalKey || normalizeEventPath(row.physicalPath),
                subsong: normalizePlaylistSubsong(row.subsong),
                playlistGuid: row.playlistGuid,
                playlistIndex: row.playlistIndex,
                index: row.index,
                handle: row.handle,
                rows: row.rows,
                tags: Object.freeze(tags)
            }));
        }
    });

    return plans;
}

function validateBulkMetadataWritePlans(plans) {
    for (const plan of plans) {
        if (!plan?.tags || typeof plan.tags !== 'object' || Array.isArray(plan.tags)
            || Object.keys(plan.tags).length === 0) {
            throw new TypeError('Cada pista debe contener al menos un campo de etiqueta modificado.');
        }
        for (const [field, value] of Object.entries(plan.tags)) {
            if (value === null) continue;
            const values = Array.isArray(value) ? value : [value];
            if (values.some((entry) => typeof entry !== 'string'
                || entry.length === 0 || entry.includes(String.fromCharCode(0)))) {
                throw new TypeError('El campo ' + field
                    + ' contiene un valor vacío o un carácter NUL no admitido.');
            }
        }
    }
}

function extractWritableTimestamps(snapshot) {
    const values = snapshot?.timestamps && typeof snapshot.timestamps === 'object'
        ? snapshot.timestamps
        : snapshot;
    const result = {};

    ['creationTime', 'lastAccessTime', 'lastWriteTime'].forEach((field) => {
        const value = values?.[field];
        if (value?.readable !== true
            || !Number.isSafeInteger(value.unixMilliseconds)
            || value.unixMilliseconds < 0) {
            const error = new Error(
                'No se pueden preservar las fechas originales de Windows. La fecha '
                + field + ' no está disponible.'
            );
            error.code = 'TIMESTAMP_SNAPSHOT_UNAVAILABLE';
            throw error;
        }
        result[field] = value.unixMilliseconds;
    });

    return result;
}

function createWriteEventRegistry(sdk, timeoutMs) {
    if (typeof sdk?.on !== 'function') {
        throw new Error('foo-webview-sdk no permite escuchar metadata:writeComplete.');
    }

    const pending = new Map();
    let disposed = false;
    const unsubscribe = sdk.on('metadata:writeComplete', (event) => {
        if (disposed || event?.operation !== 'write') return;
        const key = eventKey(event);
        const entry = pending.get(key);
        if (!entry) return;
        pending.delete(key);
        clearTimeout(entry.timer);
        entry.resolve({ event });
    });

    function expect(plan) {
        const key = targetKey(plan.path, plan.subsong);
        if (pending.has(key)) throw new Error('Hay dos escrituras pendientes para el mismo archivo/subsong.');

        let resolvePromise;
        const promise = new Promise((resolve) => { resolvePromise = resolve; });
        const timer = setTimeout(() => {
            if (!pending.has(key)) return;
            pending.delete(key);
            resolvePromise({ timeout: true });
        }, timeoutMs);
        pending.set(key, { resolve: resolvePromise, timer });
        return promise;
    }

    function settle(plan, result) {
        const key = targetKey(plan.path, plan.subsong);
        const entry = pending.get(key);
        if (!entry) return;
        pending.delete(key);
        clearTimeout(entry.timer);
        entry.resolve(result);
    }

    function dispose() {
        if (disposed) return;
        disposed = true;
        if (typeof unsubscribe === 'function') unsubscribe();
        pending.forEach((entry) => {
            clearTimeout(entry.timer);
            entry.resolve({ cancelled: true });
        });
        pending.clear();
    }

    return { expect, settle, dispose };
}

function makeResult(plan, status, details = {}) {
    return {
        key: plan.key,
        path: plan.path,
        physicalPath: plan.physicalPath,
        subsong: plan.subsong,
        index: plan.index,
        status,
        tagsApplied: details.tagsApplied === true,
        dispatched: details.dispatched === true,
        error: details.error || '',
        timestampError: details.timestampError || ''
    };
}

function findBatchError(plan, errors) {
    const exact = errors.find((entry) => {
        const suffixSubsong = readSubsongSuffix(entry?.path);
        const eventSubsong = entry?.subsong === null || entry?.subsong === undefined
            ? (suffixSubsong ?? plan.subsong)
            : normalizePlaylistSubsong(entry.subsong);
        return normalizeEventPath(entry?.path) === normalizeEventPath(plan.path)
            && eventSubsong === plan.subsong;
    });
    if (exact) return exact;
    const samePath = errors.filter((entry) => (
        normalizeEventPath(entry?.path) === normalizeEventPath(plan.path)
    ));
    return samePath.length === 1 ? samePath[0] : null;
}

/**
 * Preflights Windows timestamps once per physical file. Independent files are
 * dispatched through writeBatch; multiple subsongs in one container are
 * serialized to avoid concurrent writes to the same physical file.
 */
export async function writeBulkTrackMetadataPlans({
    sdk,
    plans,
    readTimestamps,
    restoreTimestamps,
    timeoutMs = BULK_METADATA_WRITE_TIMEOUT_MS,
    onProgress
}) {
    const entries = Array.isArray(plans) ? plans.slice() : [];
    if (entries.length === 0) return { results: [], completed: 0, failed: 0, unknown: 0 };
    if (typeof sdk?.metadata?.writeBatch !== 'function'
        || typeof sdk?.metadata?.write !== 'function') {
        throw new Error('El SDK no ofrece metadata.writeBatch y metadata.write para edición masiva.');
    }
    if (typeof readTimestamps !== 'function' || typeof restoreTimestamps !== 'function') {
        throw new Error('No están disponibles los servicios de preservación de fechas de Windows.');
    }
    validateBulkMetadataWritePlans(entries);

    if (entries.some((entry) => !Number.isInteger(entry.playlistIndex)
        || entry.playlistIndex < 0 || !Number.isInteger(entry.index) || entry.index < 0)) {
        const error = new Error('Una o más pistas no tienen una fila válida para preservar las fechas de Windows.');
        error.code = 'TIMESTAMP_COORDINATES_UNAVAILABLE';
        throw error;
    }

    const grouped = new Map();
    entries.forEach((entry) => {
        const key = normalizeEventPath(entry.physicalPath);
        if (!key) throw new Error('Una pista no tiene una ruta física válida.');
        if (!grouped.has(key)) grouped.set(key, []);
        grouped.get(key).push(entry);
    });
    const groups = Array.from(grouped.entries()).map(([physicalKey, groupPlans]) => ({
        physicalKey,
        physicalPath: groupPlans[0].physicalPath,
        plans: groupPlans
    }));

    // No writes begin until all physical files have a complete timestamp snapshot.
    const snapshots = await Promise.all(groups.map(async (group) => {
        const representative = group.plans[0];
        const raw = await readTimestamps(representative.playlistIndex, representative.index);
        return {
            ...group,
            representative,
            timestamps: extractWritableTimestamps(raw)
        };
    }));

    const registry = createWriteEventRegistry(sdk, timeoutMs);
    const results = new Map();
    let processedCount = 0;
    const report = (plan, result) => {
        results.set(plan.key, result);
        processedCount += 1;
        onProgress?.({
            phase: 'writing',
            completed: processedCount,
            total: entries.length,
            currentPath: plan.path,
            result
        });
    };

    const singletonPlans = snapshots
        .filter((group) => group.plans.length === 1)
        .flatMap((group) => group.plans);
    const multiGroups = snapshots.filter((group) => group.plans.length > 1);

    async function dispatchIndependentBatch() {
        if (singletonPlans.length === 0) return;
        const waiting = new Map();
        singletonPlans.forEach((plan) => waiting.set(plan.key, registry.expect(plan)));

        let response;
        try {
            response = await sdk.metadata.writeBatch(singletonPlans.map((plan) => ({
                path: plan.path,
                tags: plan.tags
            })));
        } catch (failure) {
            singletonPlans.forEach((plan) => {
                registry.settle(plan, { cancelled: true });
                report(plan, makeResult(plan, 'unknown', {
                    dispatched: true,
                    error: 'El SDK no confirmó si el lote llegó a despacharse: '
                        + (failure?.message || String(failure))
                }));
            });
            return;
        }

        const errors = Array.isArray(response?.errors) ? response.errors : [];
        const wholeBatchRejected = response?.success === false
            && (response.code === 'PERMISSION_DENIED'
                || response.code === 'INVALID_PARAMS'
                || (Number(response.failCount) === singletonPlans.length
                    && Number(response.successCount) === 0
                    && errors.length === 0));
        if (wholeBatchRejected) {
            singletonPlans.forEach((plan) => {
                registry.settle(plan, { cancelled: true });
                report(plan, makeResult(plan, 'failed', {
                    error: response?.error || 'El host rechazó todo el lote antes de despachar escrituras.'
                }));
            });
        }

        for (const plan of wholeBatchRejected ? [] : singletonPlans) {
            const batchError = findBatchError(plan, errors);
            if (batchError) {
                registry.settle(plan, { cancelled: true });
                report(plan, makeResult(plan, 'failed', {
                    error: String(batchError.error?.message || batchError.error || 'El SDK rechazó esta pista antes de despachar la escritura.')
                }));
            } else if (response?.success === false && errors.length === 0) {
                registry.settle(plan, { cancelled: true });
                report(plan, makeResult(plan, 'failed', {
                    error: response?.error || 'El SDK rechazó el lote de etiquetas.'
                }));
            }
        }

        const pendingPlans = singletonPlans.filter((plan) => !results.has(plan.key));
        const completions = await Promise.all(pendingPlans.map(async (plan) => {
            const completion = await waiting.get(plan.key);
            if (completion?.event?.success === true) {
                report(plan, makeResult(plan, 'completed', { tagsApplied: true, dispatched: true }));
            } else if (completion?.event) {
                report(plan, makeResult(plan, 'failed', {
                    dispatched: true,
                    error: 'foobar2000 no pudo escribir las etiquetas. Estado: '
                        + String(completion.event.status || completion.event.code || 'error')
                }));
            } else if (completion?.timeout) {
                report(plan, makeResult(plan, 'unknown', {
                    dispatched: true,
                    error: 'No llegó metadata:writeComplete. El resultado físico de la escritura es incierto.'
                }));
            } else {
                report(plan, makeResult(plan, 'unknown', {
                    error: 'No se pudo confirmar el resultado de la escritura.'
                }));
            }
            return plan;
        }));
        return completions;
    }

    async function dispatchSerializedGroup(group) {
        let stopAfterUncertainWrite = false;
        for (const plan of group.plans) {
            if (stopAfterUncertainWrite) {
                report(plan, makeResult(plan, 'skipped', {
                    error: 'Omitida porque la escritura anterior del mismo archivo no pudo confirmarse.'
                }));
                continue;
            }

            const completionPromise = registry.expect(plan);
            let receipt;
            try {
                receipt = await sdk.metadata.write(plan.path, plan.tags);
            } catch (failure) {
                registry.settle(plan, { cancelled: true });
                report(plan, makeResult(plan, 'failed', {
                    error: failure?.message || String(failure)
                }));
                continue;
            }

            if (!receipt || receipt.success === false) {
                registry.settle(plan, { cancelled: true });
                report(plan, makeResult(plan, 'failed', {
                    error: receipt?.error || 'foobar2000 rechazó la escritura de etiquetas.'
                }));
                continue;
            }
            if (receipt.dispatched === false || receipt.note === 'No tags to update') {
                registry.settle(plan, { cancelled: true });
                report(plan, makeResult(plan, 'unchanged'));
                continue;
            }

            const completion = await completionPromise;
            if (completion?.event?.success === true) {
                report(plan, makeResult(plan, 'completed', { tagsApplied: true, dispatched: true }));
            } else if (completion?.event) {
                report(plan, makeResult(plan, 'failed', {
                    dispatched: true,
                    error: 'foobar2000 no pudo escribir las etiquetas. Estado: '
                        + String(completion.event.status || completion.event.code || 'error')
                }));
            } else {
                report(plan, makeResult(plan, 'unknown', {
                    dispatched: true,
                    error: 'No llegó metadata:writeComplete. Se detuvieron las escrituras restantes de este archivo.'
                }));
                stopAfterUncertainWrite = true;
            }
        }
    }

    try {
        await Promise.all([
            dispatchIndependentBatch(),
            ...multiGroups.map(dispatchSerializedGroup)
        ]);

        const timestampRestorations = await Promise.all(snapshots.map(async (group) => {
            const groupResults = group.plans.map((plan) => results.get(plan.key)).filter(Boolean);
            const hasUncertainWrite = groupResults.some((result) => result.status === 'unknown');
            const hadDispatch = groupResults.some((result) => result.dispatched === true);
            if (!hadDispatch || hasUncertainWrite) {
                return { physicalKey: group.physicalKey, restored: false, skipped: true };
            }

            try {
                await restoreTimestamps(
                    group.representative.playlistIndex,
                    group.representative.index,
                    group.timestamps
                );
                return { physicalKey: group.physicalKey, restored: true };
            } catch (failure) {
                group.plans.forEach((plan) => {
                    const current = results.get(plan.key);
                    if (current?.status === 'completed') {
                        results.set(plan.key, {
                            ...current,
                            status: 'timestamp-failed',
                            timestampError: failure?.message || String(failure)
                        });
                    } else if (current && current.status !== 'unknown' && current.status !== 'skipped') {
                        results.set(plan.key, {
                            ...current,
                            timestampError: failure?.message || String(failure)
                        });
                    }
                });
                return {
                    physicalKey: group.physicalKey,
                    restored: false,
                    error: failure?.message || String(failure)
                };
            }
        }));

        const finalResults = entries.map((plan) => results.get(plan.key) || makeResult(plan, 'unknown', {
            error: 'La operación no devolvió un resultado para esta pista.'
        }));
        return {
            results: finalResults,
            completed: finalResults.filter((entry) => entry.status === 'completed').length,
            timestampFailed: finalResults.filter((entry) => entry.status === 'timestamp-failed').length,
            failed: finalResults.filter((entry) => entry.status === 'failed').length,
            unknown: finalResults.filter((entry) => entry.status === 'unknown').length,
            skipped: finalResults.filter((entry) => entry.status === 'skipped').length,
            timestampRestorations
        };
    } finally {
        registry.dispose();
    }
}
