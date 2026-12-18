import { invoke } from './foobarApi.js';
import {
    buildServiceDescriptorPath,
    parseServiceDescriptor,
    formatWindowsFileMetadataError
} from './windowsFileMetadataFormat.js';

const DESCRIPTOR_READ_ATTEMPTS = 5;
const DESCRIPTOR_RETRY_DELAY_MS = 200;
let connectionPromise = null;
let connection = null;

export { formatFileSize, formatWindowsTimestamp } from './windowsFileMetadataFormat.js';

function delay(milliseconds) {
    return new Promise(resolve => setTimeout(resolve, milliseconds));
}

async function readServiceDescriptor() {
    const profile = await invoke('misc.getProfilePath');
    const profilePath = profile?.path || profile?.value;
    const descriptorPath = buildServiceDescriptorPath(profilePath);

    let lastError = null;
    for (let attempt = 0; attempt < DESCRIPTOR_READ_ATTEMPTS; attempt += 1) {
        try {
            // Both APIs are built into foo_ui_webview2. file.read applies the
            // host's Read path policy, which explicitly includes the FB2K profile.
            const file = await invoke('file.read', { path: descriptorPath });
            if (typeof file?.content !== 'string') {
                throw new Error('foo_ui_webview2 no devolvió el contenido del descriptor.');
            }
            return parseServiceDescriptor(file.content);
        } catch (error) {
            lastError = error;
            const transient = error?.code === 'NOT_FOUND'
                || error?.code === 'INVALID_PATH'
                || error?.code === 'OPERATION_FAILED';
            if (!transient || attempt === DESCRIPTOR_READ_ATTEMPTS - 1) break;
            await delay(DESCRIPTOR_RETRY_DELAY_MS);
        }
    }

    if (lastError?.code === 'NOT_FOUND' || lastError?.code === 'INVALID_PATH') {
        throw new Error(
            'No se encontró el descriptor local. Comprueba que foo_crayonshell_bridge esté iniciado.'
        );
    }
    throw lastError || new Error('No se pudo leer el descriptor local de CrayonShell.');
}

async function getLocalNetworkAccessState() {
    if (!globalThis.navigator?.permissions
        || typeof globalThis.navigator.permissions.query !== 'function') {
        return 'no disponible en este runtime';
    }

    try {
        const permission = await globalThis.navigator.permissions.query({
            name: 'local-network-access'
        });
        return permission?.state || 'desconocido';
    } catch {
        return 'no soportado por este runtime';
    }
}

function getCurrentOrigin() {
    return typeof window !== 'undefined' && window.location
        ? window.location.origin
        : 'origen desconocido';
}

async function getConnection(forceRefresh = false) {
    if (!forceRefresh && connection && connection.expiresAt > Date.now()) return connection;
    if (connection && connection.expiresAt <= Date.now()) connection = null;
    if (!forceRefresh && connectionPromise) return connectionPromise;

    connectionPromise = (async () => {
        const nextConnection = await readServiceDescriptor();
        connection = nextConnection;
        return nextConnection;
    })();

    try {
        return await connectionPromise;
    } finally {
        connectionPromise = null;
    }
}

async function requestFileMetadata(playlistIndex, itemIndex, signal, retryUnauthorized) {
    const current = await getConnection();
    const url = current.baseUrl
        + '/api/v1/playlists/' + playlistIndex
        + '/items/' + itemIndex
        + '/timestamps';

    let response;
    try {
        response = await fetch(url, {
            method: 'GET',
            headers: {
                Authorization: 'Bearer ' + current.token
            },
            cache: 'no-store',
            credentials: 'omit',
            redirect: 'error',
            // Explicitly classify the destination as loopback for Chromium.
            targetAddressSpace: 'loopback',
            signal
        });
    } catch (failure) {
        if (failure?.name === 'AbortError') throw failure;
        if (retryUnauthorized && !signal?.aborted) {
            connection = null;
            await getConnection(true);
            return requestFileMetadata(playlistIndex, itemIndex, signal, false);
        }
        const permissionState = await getLocalNetworkAccessState();
        const origin = getCurrentOrigin();
        const detail = failure?.message
            ? ' Detalle del navegador: ' + failure.message
            : '';
        const lnaHint = permissionState === 'denied'
            ? ' El runtime tiene denegado el permiso de acceso a la red local para este origen.'
            : permissionState === 'prompt'
                ? ' El runtime indica que el permiso de acceso a la red local requiere autorización.'
                : '';
        const error = new Error(
            'No se pudo completar la conexión HTTP con el servicio local. '
            + 'Origen actual: ' + origin + '. '
            + 'Permiso de red local: ' + permissionState + '.'
            + lnaHint
            + detail
        );
        error.code = 'LOCAL_HTTP_FETCH_FAILED';
        error.cause = failure;
        throw error;
    }

    if (response.status === 401 && retryUnauthorized) {
        connection = null;
        await getConnection(true);
        return requestFileMetadata(playlistIndex, itemIndex, signal, false);
    }

    let payload;
    try {
        payload = await response.json();
    } catch {
        throw new Error('El servicio local devolvió una respuesta JSON no válida.');
    }

    if (!response.ok || payload?.success !== true || !payload.data) {
        const message = formatWindowsFileMetadataError(payload, response.status);
        const error = new Error(message);
        error.code = payload?.error?.code || 'HTTP_' + response.status;
        throw error;
    }

    return payload.data;
}


const MEDIA_TOOL_IDS = Object.freeze([
    'metaflac',
    'mkvextract',
    'mkvpropedit',
    'mp4box'
]);

const PROCESS_JOB_ID_PATTERN = /^[0-9a-f]{32}$/;

async function requestMediaToolBridge(path, options = {}, retry = true) {
    const current = await getConnection();
    let response;

    try {
        response = await fetch(current.baseUrl + path, {
            method: options.method || 'GET',
            headers: {
                Authorization: 'Bearer ' + current.token,
                ...(options.body ? { 'Content-Type': 'application/json' } : {})
            },
            ...(options.body ? { body: JSON.stringify(options.body) } : {}),
            cache: 'no-store',
            credentials: 'omit',
            redirect: 'error',
            targetAddressSpace: 'loopback',
            signal: options.signal
        });
    } catch (failure) {
        if (failure?.name === 'AbortError') throw failure;
        if (retry && options.retryOnConnectionFailure !== false
            && !options.signal?.aborted) {
            connection = null;
            await getConnection(true);
            return requestMediaToolBridge(path, options, false);
        }

        const permissionState = await getLocalNetworkAccessState();
        const error = new Error(
            'No se pudo conectar con el administrador de herramientas del Bridge. '
            + 'Permiso de red local: ' + permissionState + '.'
            + (failure?.message ? ' Detalle: ' + failure.message : '')
        );
        error.code = 'LOCAL_HTTP_FETCH_FAILED';
        error.cause = failure;
        throw error;
    }

    if (response.status === 401 && retry) {
        connection = null;
        await getConnection(true);
        return requestMediaToolBridge(path, options, false);
    }

    let payload;
    try {
        payload = await response.json();
    } catch {
        throw new Error('El Bridge devolvió una respuesta de herramientas que no es JSON válido.');
    }

    if (!response.ok || payload?.success !== true || !payload.data) {
        const error = new Error(
            payload?.error?.message
            || payload?.error?.code
            || 'La operación de herramientas externas no se pudo completar.'
        );
        error.code = payload?.error?.code || 'HTTP_' + response.status;
        error.status = response.status;
        throw error;
    }

    return payload.data;
}

export async function listWindowsBridgeMediaTools(signal) {
    const data = await requestMediaToolBridge('/api/v1/tools', { signal });
    if (!Array.isArray(data.tools)) {
        throw new Error('El Bridge no devolvió una lista válida de herramientas.');
    }

    const tools = data.tools.filter((entry) => (
        entry && MEDIA_TOOL_IDS.includes(entry.id)
    ));
    return MEDIA_TOOL_IDS.map((id) => {
        const entry = tools.find((candidate) => candidate.id === id);
        return {
            id,
            verified: entry?.verified === true,
            version: typeof entry?.version === 'string' ? entry.version : null,
            architecture: typeof entry?.architecture === 'string'
                ? entry.architecture
                : null
        };
    });
}

export async function verifyWindowsBridgeMediaTool(toolId, executablePath, signal) {
    if (!MEDIA_TOOL_IDS.includes(toolId)) {
        throw new TypeError('La herramienta seleccionada no pertenece a la lista permitida.');
    }
    if (typeof executablePath !== 'string' || !executablePath.trim()
        || executablePath.trim().length > 2048) {
        throw new TypeError('Indica la ruta completa del ejecutable.');
    }

    const normalizedPath = executablePath.trim();
    if (!/^(?:[a-z]:[\\/]|\\\\)/i.test(normalizedPath)) {
        throw new TypeError('La ruta del ejecutable debe ser absoluta en Windows.');
    }

    const data = await requestMediaToolBridge(
        '/api/v1/tools/' + toolId + '/verify',
        {
            method: 'POST',
            body: { executablePath: normalizedPath },
            signal
        }
    );

    if (typeof data.jobId !== 'string'
        || !PROCESS_JOB_ID_PATTERN.test(data.jobId)
        || data.toolId !== toolId) {
        throw new Error('El Bridge devolvió un identificador de verificación inválido.');
    }
    return data;
}


export async function saveWindowsBridgeFlacCuesheet(
    playlistIndex,
    itemIndex,
    cuesheetText,
    signal
) {
    if (!Number.isInteger(playlistIndex) || playlistIndex < 0
        || !Number.isInteger(itemIndex) || itemIndex < 0) {
        throw new TypeError('Los índices de playlist y pista deben ser enteros no negativos.');
    }
    if (typeof cuesheetText !== 'string'
        || !cuesheetText.trim()
        || new TextEncoder().encode(cuesheetText).byteLength > 16 * 1024) {
        const error = new Error('El CUESHEET propuesto está vacío o supera el límite de 16 KiB.');
        error.code = 'FLAC_CUESHEET_TEXT_INVALID';
        throw error;
    }

    // A lost response after POST is ambiguous: do not automatically replay a
    // mutation that may already have been queued by the Bridge.
    let queued;
    try {
        queued = await requestMediaToolBridge(
            '/api/v1/playlists/' + playlistIndex
                + '/items/' + itemIndex
                + '/flac-cuesheet',
            {
                method: 'POST',
                body: { cuesheetText },
                signal,
                retryOnConnectionFailure: false
            }
        );
    } catch (failure) {
        failure.mutationOutcomeUnknown = failure?.code === 'LOCAL_HTTP_FETCH_FAILED';
        if (failure.mutationOutcomeUnknown) {
            failure.message = (failure.message || 'No se pudo confirmar la respuesta del Bridge.')
                + ' La solicitud pudo haber sido aceptada antes de perderse la conexión; no vuelvas a enviar la edición hasta revisar el estado del archivo.';
        }
        throw failure;
    }

    if (typeof queued.jobId !== 'string'
        || !PROCESS_JOB_ID_PATTERN.test(queued.jobId)
        || queued.operation !== 'edit-flac-cuesheet'
        || queued.status !== 'queued') {
        const error = new Error('El Bridge no confirmó un trabajo de edición FLAC válido.');
        error.code = 'FLAC_CUESHEET_JOB_RESPONSE_INVALID';
        throw error;
    }

    const deadline = Date.now() + (10 * 60 * 1000);
    while (Date.now() < deadline) {
        let snapshot;
        try {
            snapshot = await getWindowsBridgeMediaToolJob(queued.jobId, signal);
        } catch (failure) {
            failure.jobId = queued.jobId;
            failure.code = failure.code || 'FLAC_CUESHEET_STATUS_UNAVAILABLE';
            failure.message = (failure.message || 'No se pudo consultar el trabajo.')
                + ' El trabajo puede continuar en el Bridge. Identificador: '
                + queued.jobId + '. No vuelvas a enviar la edición.';
            throw failure;
        }
        if (snapshot.operation !== 'edit-flac-cuesheet') {
            const error = new Error('El Bridge devolvió un trabajo que no corresponde a edición CUESHEET FLAC.');
            error.code = 'FLAC_CUESHEET_JOB_TYPE_MISMATCH';
            error.jobId = queued.jobId;
            throw error;
        }

        if (snapshot.status === 'succeeded') {
            if (snapshot.result?.success !== true) {
                const error = new Error('El Bridge cerró el trabajo sin confirmar la escritura.');
                error.code = 'FLAC_CUESHEET_COMMIT_UNCONFIRMED';
                error.jobId = queued.jobId;
                throw error;
            }
            return Object.freeze({
                jobId: queued.jobId,
                operation: snapshot.operation,
                status: snapshot.status,
                result: snapshot.result
            });
        }

        if (snapshot.status === 'failed'
            || snapshot.status === 'cancelled'
            || snapshot.status === 'superseded') {
            const result = snapshot.result || {};
            const error = new Error(
                result.diagnostic
                || result.errorCode
                || 'La transacción CUESHEET FLAC no se pudo completar.'
            );
            error.code = result.errorCode || 'FLAC_CUESHEET_TRANSACTION_FAILED';
            error.jobId = queued.jobId;
            error.rollbackAttempted = result.rollbackAttempted === true;
            error.rollbackSucceeded = result.rollbackSucceeded === true;
            error.recoveryFileRetained = result.recoveryFileRetained === true;
            error.recoveryFilePath = typeof result.recoveryFilePath === 'string'
                ? result.recoveryFilePath : '';
            throw error;
        }

        await new Promise((resolve, reject) => {
            let onAbort = null;
            const timeout = setTimeout(() => {
                if (onAbort) signal.removeEventListener('abort', onAbort);
                resolve();
            }, 400);
            if (!signal) return;
            if (signal.aborted) {
                clearTimeout(timeout);
                reject(signal.reason || new DOMException('Operación cancelada.', 'AbortError'));
                return;
            }
            onAbort = () => {
                clearTimeout(timeout);
                signal.removeEventListener('abort', onAbort);
                reject(signal.reason || new DOMException('Operación cancelada.', 'AbortError'));
            };
            signal.addEventListener('abort', onAbort, { once: true });
        });
    }

    const error = new Error(
        'El trabajo de edición FLAC sigue sin resultado terminal. El Bridge puede continuar procesándolo; consulta el trabajo antes de volver a enviar la operación.'
    );
    error.code = 'FLAC_CUESHEET_JOB_TIMEOUT';
    error.jobId = queued.jobId;
    throw error;
}

export async function getWindowsBridgeMediaToolJob(jobId, signal) {
    if (typeof jobId !== 'string' || !PROCESS_JOB_ID_PATTERN.test(jobId)) {
        throw new TypeError('El identificador del trabajo de verificación no es válido.');
    }
    return requestMediaToolBridge('/api/v1/process-jobs/' + jobId, { signal });
}

export async function cancelWindowsBridgeMediaToolJob(jobId, signal) {
    if (typeof jobId !== 'string' || !PROCESS_JOB_ID_PATTERN.test(jobId)) {
        throw new TypeError('El identificador del trabajo de verificación no es válido.');
    }
    return requestMediaToolBridge(
        '/api/v1/process-jobs/' + jobId,
        { method: 'DELETE', signal }
    );
}

export function resetWindowsFileMetadataConnection() {
    connection = null;
    connectionPromise = null;
}

export async function readWindowsFileMetadata(playlistIndex, itemIndex, signal) {
    if (!Number.isInteger(playlistIndex) || playlistIndex < 0
        || !Number.isInteger(itemIndex) || itemIndex < 0) {
        throw new TypeError('Los índices de playlist y pista deben ser enteros no negativos.');
    }

    return requestFileMetadata(playlistIndex, itemIndex, signal, true);
}


async function requestFileVolumeIdentity(playlistIndex, itemIndex, retryUnauthorized) {
    const current = await getConnection();
    const url = current.baseUrl
        + '/api/v1/playlists/' + playlistIndex
        + '/items/' + itemIndex
        + '/volume';

    let response;
    try {
        response = await fetch(url, {
            method: 'GET',
            headers: {
                Authorization: 'Bearer ' + current.token
            },
            cache: 'no-store',
            credentials: 'omit',
            redirect: 'error',
            targetAddressSpace: 'loopback'
        });
    } catch (failure) {
        const permissionState = await getLocalNetworkAccessState();
        const origin = getCurrentOrigin();
        const detail = failure?.message
            ? ' Detalle del navegador: ' + failure.message
            : '';
        const lnaHint = permissionState === 'denied'
            ? ' El runtime tiene denegado el permiso de acceso a la red local para este origen.'
            : permissionState === 'prompt'
                ? ' El runtime indica que el permiso de acceso a la red local requiere autorización.'
                : '';
        const error = new Error(
            'No se pudo completar la consulta de identidad de volumen en el servicio local. '
            + 'Origen actual: ' + origin + '. '
            + 'Permiso de red local: ' + permissionState + '.'
            + lnaHint
            + detail
        );
        error.code = 'LOCAL_HTTP_FETCH_FAILED';
        error.cause = failure;
        throw error;
    }

    if (response.status === 401 && retryUnauthorized) {
        connection = null;
        await getConnection(true);
        return requestFileVolumeIdentity(playlistIndex, itemIndex, false);
    }

    let payload;
    try {
        payload = await response.json();
    } catch {
        throw new Error('El servicio local devolvió una respuesta de volumen no válida.');
    }

    if (!response.ok || payload?.success !== true || !payload.data) {
        const message = payload?.error?.message
            || payload?.error?.code
            || 'No se pudo determinar el volumen del archivo.';
        const error = new Error(message);
        error.code = payload?.error?.code || 'HTTP_' + response.status;
        error.status = response.status;
        throw error;
    }

    const volumeIdentity = String(payload.data.volumeIdentity || '').trim().toLowerCase();
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(volumeIdentity)) {
        const error = new Error('Windows no devolvió un GUID de volumen válido.');
        error.code = 'VOLUME_IDENTITY_UNAVAILABLE';
        throw error;
    }

    return {
        playlistIndex,
        itemIndex,
        volumeIdentity
    };
}



const WRITABLE_TIMESTAMP_FIELDS = Object.freeze([
    'creationTime',
    'lastAccessTime',
    'lastWriteTime'
]);

function validateTimestampWritePayload(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
        throw new TypeError('Las fechas de Windows deben enviarse como un objeto.');
    }

    const payload = {};
    WRITABLE_TIMESTAMP_FIELDS.forEach((field) => {
        if (!Object.hasOwn(value, field)) return;
        const timestamp = value[field];
        if (!Number.isSafeInteger(timestamp) || timestamp < 0) {
            throw new TypeError('La fecha ' + field + ' no es un timestamp Unix válido.');
        }
        payload[field] = timestamp;
    });

    if (Object.keys(payload).length === 0) {
        throw new TypeError('No hay fechas de Windows modificables para restaurar.');
    }
    if (Object.hasOwn(value, 'changeTime')) {
        const error = new TypeError('ChangeTime de Windows es de solo lectura y no se puede restaurar.');
        error.code = 'TIMESTAMP_FIELD_NOT_WRITABLE';
        throw error;
    }

    const unknownFields = Object.keys(value).filter(
        (field) => !WRITABLE_TIMESTAMP_FIELDS.includes(field)
    );
    if (unknownFields.length > 0) {
        throw new TypeError('La solicitud contiene campos de fecha desconocidos: ' + unknownFields.join(', '));
    }

    return payload;
}

async function readTimestampJob(current, jobId, retryUnauthorized) {
    const url = current.baseUrl + '/api/v1/jobs/' + encodeURIComponent(jobId);
    let response;
    try {
        response = await fetch(url, {
            method: 'GET',
            headers: { Authorization: 'Bearer ' + current.token },
            cache: 'no-store',
            credentials: 'omit',
            redirect: 'error',
            targetAddressSpace: 'loopback'
        });
    } catch (failure) {
        const error = new Error(
            'No se pudo consultar el estado de restauración de fechas en el servicio local. '
            + (failure?.message || '')
        );
        error.code = 'LOCAL_HTTP_FETCH_FAILED';
        error.cause = failure;
        throw error;
    }

    if (response.status === 401 && retryUnauthorized) {
        connection = null;
        const refreshed = await getConnection(true);
        return readTimestampJob(refreshed, jobId, false);
    }

    let payload;
    try {
        payload = await response.json();
    } catch {
        throw new Error('El servicio local devolvió un estado de trabajo JSON no válido.');
    }

    if (!response.ok || payload?.success !== true || !payload.data) {
        const error = new Error(
            payload?.error?.message
            || 'No se pudo consultar el trabajo de restauración de fechas.'
        );
        error.code = payload?.error?.code || 'HTTP_' + response.status;
        error.status = response.status;
        throw error;
    }

    return payload.data;
}

/**
 * Restores the three writable Windows timestamps through the Bridge PATCH job API.
 * The function returns only after the Bridge reports a verified terminal success.
 */
export async function writeWindowsFileTimestamps(
    playlistIndex,
    itemIndex,
    timestampValues,
    options = {}
) {
    if (!Number.isInteger(playlistIndex) || playlistIndex < 0
        || !Number.isInteger(itemIndex) || itemIndex < 0) {
        throw new TypeError('Los índices de playlist y pista deben ser enteros no negativos.');
    }

    const timestamps = validateTimestampWritePayload(timestampValues);
    const timeoutMs = Number.isFinite(options.timeoutMs)
        ? Math.max(1000, Number(options.timeoutMs))
        : 20_000;
    const pollIntervalMs = Number.isFinite(options.pollIntervalMs)
        ? Math.max(25, Number(options.pollIntervalMs))
        : 150;
    const wait = typeof options.wait === 'function' ? options.wait : delay;

    let current = await getConnection();
    const url = current.baseUrl
        + '/api/v1/playlists/' + playlistIndex
        + '/items/' + itemIndex
        + '/timestamps';

    let response;
    try {
        response = await fetch(url, {
            method: 'PATCH',
            headers: {
                Authorization: 'Bearer ' + current.token,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify(timestamps),
            cache: 'no-store',
            credentials: 'omit',
            redirect: 'error',
            targetAddressSpace: 'loopback'
        });
    } catch (failure) {
        const error = new Error(
            'No se pudo enviar la restauración de fechas al servicio local. '
            + (failure?.message || '')
        );
        error.code = 'LOCAL_HTTP_FETCH_FAILED';
        error.cause = failure;
        throw error;
    }

    if (response.status === 401) {
        connection = null;
        current = await getConnection(true);
        try {
            response = await fetch(
                current.baseUrl
                    + '/api/v1/playlists/' + playlistIndex
                    + '/items/' + itemIndex
                    + '/timestamps',
                {
                    method: 'PATCH',
                    headers: {
                        Authorization: 'Bearer ' + current.token,
                        'Content-Type': 'application/json'
                    },
                    body: JSON.stringify(timestamps),
                    cache: 'no-store',
                    credentials: 'omit',
                    redirect: 'error',
                    targetAddressSpace: 'loopback'
                }
            );
        } catch (failure) {
            const error = new Error(
                'No se pudo reintentar la restauración de fechas en el servicio local. '
                + (failure?.message || '')
            );
            error.code = 'LOCAL_HTTP_FETCH_FAILED';
            error.cause = failure;
            throw error;
        }
    }

    let receipt;
    try {
        receipt = await response.json();
    } catch {
        throw new Error('El servicio local devolvió una respuesta de restauración no válida.');
    }

    if (!response.ok || receipt?.success !== true || !receipt.data) {
        const error = new Error(formatWindowsFileMetadataError(receipt, response.status));
        error.code = receipt?.error?.code || 'HTTP_' + response.status;
        error.status = response.status;
        throw error;
    }

    const jobId = String(receipt.data.jobId || '').trim();
    if (!/^[A-Za-z0-9_-]{16,128}$/.test(jobId)) {
        const error = new Error('El servicio local no devolvió un identificador de restauración válido.');
        error.code = 'INVALID_TIMESTAMP_JOB';
        throw error;
    }

    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        current = await getConnection();
        const job = await readTimestampJob(current, jobId, true);
        const status = String(job.status || '').toLowerCase();

        if (status === 'succeeded') {
            return Object.freeze({
                ...job,
                jobId,
                timestamps
            });
        }

        if (status === 'completed_unverified') {
            const error = new Error(
                'Windows aplicó las fechas, pero el Bridge no pudo verificar los valores restaurados.'
            );
            error.code = 'TIMESTAMP_RESTORE_UNVERIFIED';
            error.job = job;
            throw error;
        }

        if (status === 'failed' || status === 'cancelled') {
            const error = new Error(
                job.error?.message
                || job.message
                || 'Windows no pudo restaurar las fechas originales del archivo.'
            );
            error.code = job.error?.code || 'TIMESTAMP_RESTORE_FAILED';
            error.job = job;
            throw error;
        }

        if (status !== 'queued' && status !== 'running') {
            const error = new Error('El Bridge devolvió un estado de restauración desconocido: ' + status);
            error.code = 'UNKNOWN_TIMESTAMP_JOB_STATUS';
            error.job = job;
            throw error;
        }

        await wait(pollIntervalMs);
    }

    const timeoutError = new Error(
        'Se agotó el tiempo de espera para verificar la restauración de las fechas de Windows.'
    );
    timeoutError.code = 'TIMESTAMP_RESTORE_TIMEOUT';
    timeoutError.jobId = jobId;
    throw timeoutError;
}



export async function readWindowsBridgeFlacCuesheet(playlistIndex, itemIndex, signal) {
    if (!Number.isInteger(playlistIndex) || playlistIndex < 0
        || !Number.isInteger(itemIndex) || itemIndex < 0) {
        throw new TypeError('Los índices de playlist y pista deben ser enteros no negativos.');
    }

    let data;
    try {
        data = await requestMediaToolBridge(
            '/api/v1/playlists/' + playlistIndex
                + '/items/' + itemIndex
                + '/flac-cuesheet',
            { signal }
        );
    } catch (failure) {
        if (failure?.code === 'ROUTE_NOT_FOUND') {
            const error = new Error(
                'El Bridge instalado no incluye la lectura de CUESHEET FLAC. Se requiere la versión que incorpora la etapa 5.8.'
            );
            error.code = 'FLAC_CUESHEET_READER_UNAVAILABLE';
            error.cause = failure;
            throw error;
        }
        throw failure;
    }

    if (data.format !== 'flac'
        || !['cuesheet', 'no-cuesheet'].includes(data.status)) {
        const error = new Error('El Bridge no devolvió un estado FLAC CUESHEET válido.');
        error.code = 'FLAC_CUESHEET_RESPONSE_INVALID';
        throw error;
    }

    if (data.status === 'no-cuesheet') {
        if (!Number.isInteger(data.sampleRate) || data.sampleRate < 0
            || !Number.isInteger(data.channels) || data.channels < 1
            || !Number.isInteger(data.bitsPerSample) || data.bitsPerSample < 1
            || typeof data.totalSamples !== 'string' || !/^\d+$/.test(data.totalSamples)
            || typeof data.isCdStream !== 'boolean') {
            const error = new Error('El Bridge no devolvió STREAMINFO suficiente para crear un CUESHEET.');
            error.code = 'FLAC_CUESHEET_STREAMINFO_INVALID';
            throw error;
        }
        return Object.freeze({
            format: 'flac',
            status: 'no-cuesheet',
            isCd: null,
            isCdStream: data.isCdStream,
            leadInSamples: null,
            sampleRate: data.sampleRate,
            channels: data.channels,
            bitsPerSample: data.bitsPerSample,
            totalSamples: data.totalSamples,
            mediaCatalogNumber: '',
            tracks: [],
            cuesheetText: null
        });
    }

    if (typeof data.isCd !== 'boolean'
        || !Number.isInteger(data.sampleRate)
        || data.sampleRate < 0
        || !Number.isInteger(data.channels) || data.channels < 1
        || !Number.isInteger(data.bitsPerSample) || data.bitsPerSample < 1
        || typeof data.isCdStream !== 'boolean'
        || typeof data.leadInSamples !== 'string'
        || !/^\d+$/.test(data.leadInSamples)
        || typeof data.totalSamples !== 'string'
        || !/^\d+$/.test(data.totalSamples)
        || !Array.isArray(data.tracks)) {
        const error = new Error('El Bridge devolvió metadatos nativos FLAC incompletos.');
        error.code = 'FLAC_CUESHEET_NATIVE_METADATA_INVALID';
        throw error;
    }

    const tracks = data.tracks.map((track) => {
        if (!Number.isInteger(track?.number)
            || typeof track.offsetSamples !== 'string'
            || !/^\d+$/.test(track.offsetSamples)
            || typeof track.isrc !== 'string'
            || typeof track.nonAudio !== 'boolean'
            || typeof track.preEmphasis !== 'boolean'
            || !Array.isArray(track.indexes)) {
            const error = new Error('El Bridge devolvió una pista CUESHEET nativa inválida.');
            error.code = 'FLAC_CUESHEET_TRACK_INVALID';
            throw error;
        }
        return Object.freeze({
            number: track.number,
            offsetSamples: track.offsetSamples,
            isrc: track.isrc,
            nonAudio: track.nonAudio,
            preEmphasis: track.preEmphasis,
            indexes: Object.freeze(track.indexes.map((index) => {
                if (!Number.isInteger(index?.number)
                    || typeof index.offsetSamples !== 'string'
                    || !/^\d+$/.test(index.offsetSamples)) {
                    const error = new Error('El Bridge devolvió un índice CUESHEET nativo inválido.');
                    error.code = 'FLAC_CUESHEET_INDEX_INVALID';
                    throw error;
                }
                return Object.freeze({
                    number: index.number,
                    offsetSamples: index.offsetSamples
                });
            }))
        });
    });

    if (data.isCd && (typeof data.cuesheetText !== 'string'
        || !data.cuesheetText.trim())) {
        const error = new Error('El Bridge no devolvió el CUE exportado para el CUESHEET CD-DA.');
        error.code = 'FLAC_CUESHEET_EXPORT_MISSING';
        throw error;
    }

    return Object.freeze({
        format: 'flac',
        status: 'cuesheet',
        isCd: data.isCd,
        isCdStream: data.isCdStream,
        leadInSamples: data.leadInSamples,
        sampleRate: data.sampleRate,
        channels: data.channels,
        bitsPerSample: data.bitsPerSample,
        totalSamples: data.totalSamples,
        mediaCatalogNumber: typeof data.mediaCatalogNumber === 'string'
            ? data.mediaCatalogNumber : '',
        tracks: Object.freeze(tracks),
        cuesheetText: typeof data.cuesheetText === 'string'
            ? data.cuesheetText : null
    });
}

export async function readMp3Id3Chapters(playlistIndex, itemIndex, signal) {
    if (!Number.isInteger(playlistIndex) || playlistIndex < 0
        || !Number.isInteger(itemIndex) || itemIndex < 0) {
        throw new TypeError('Los índices de playlist y pista deben ser enteros no negativos.');
    }

    async function request(retryUnauthorized) {
        const current = await getConnection();
        const url = current.baseUrl
            + '/api/v1/playlists/' + playlistIndex
            + '/items/' + itemIndex
            + '/chapters';

        let response;
        try {
            response = await fetch(url, {
                method: 'GET',
                headers: { Authorization: 'Bearer ' + current.token },
                cache: 'no-store',
                credentials: 'omit',
                redirect: 'error',
                targetAddressSpace: 'loopback',
                signal
            });
        } catch (failure) {
            if (failure?.name === 'AbortError') throw failure;
            const permissionState = await getLocalNetworkAccessState();
            const origin = getCurrentOrigin();
            const detail = failure?.message
                ? ' Detalle del navegador: ' + failure.message
                : '';
            const error = new Error(
                'No se pudo consultar los capítulos ID3v2 mediante el Bridge. '
                + 'Origen actual: ' + origin + '. '
                + 'Permiso de red local: ' + permissionState + '.'
                + detail
            );
            error.code = 'LOCAL_HTTP_FETCH_FAILED';
            error.cause = failure;
            throw error;
        }

        if (response.status === 401 && retryUnauthorized && !signal?.aborted) {
            connection = null;
            await getConnection(true);
            return request(false);
        }

        let payload;
        try {
            payload = await response.json();
        } catch {
            throw new Error('El servicio local devolvió una respuesta de capítulos no válida.');
        }

        if (!response.ok || payload?.success !== true || !payload.data) {
            const bridgeUnavailable = response.status === 404
                && payload?.error?.code === 'ROUTE_NOT_FOUND';
            const message = bridgeUnavailable
                ? 'El foo_crayonshell_bridge instalado no incluye lectura de capítulos MP3. Se requiere la versión 0.1.4 o posterior.'
                : payload?.error?.message
                    || payload?.error?.code
                    || 'No se pudieron leer los capítulos ID3v2 del MP3.';
            const error = new Error(message);
            error.code = payload?.error?.code || 'HTTP_' + response.status;
            error.status = response.status;
            throw error;
        }

        return payload.data;
    }

    return request(true);
}

export async function readWindowsPathVolumeIdentity(nativePath) {
    const path = typeof nativePath === 'string' ? nativePath.trim() : '';
    if (!/^(?:[a-z]:[\\/]|\\\\[^\\/]+[\\/][^\\/]+)/i.test(path)) {
        throw new TypeError('La carpeta destino debe tener una ruta absoluta local de Windows.');
    }

    const data = await requestMediaToolBridge(
        '/api/v1/filesystem/volume?path=' + encodeURIComponent(path)
    );
    const volumeIdentity = String(data.volumeIdentity || '').trim().toLowerCase();
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(volumeIdentity)) {
        const error = new Error('El Bridge no devolvió un GUID de volumen válido para la carpeta destino.');
        error.code = 'VOLUME_IDENTITY_UNAVAILABLE';
        throw error;
    }
    return { volumeIdentity };
}

export async function readWindowsVolumeIdentity(playlistIndex, itemIndex) {
    if (!Number.isInteger(playlistIndex) || playlistIndex < 0
        || !Number.isInteger(itemIndex) || itemIndex < 0) {
        throw new TypeError('Los índices de playlist y pista deben ser enteros no negativos.');
    }

    return requestFileVolumeIdentity(playlistIndex, itemIndex, true);
}
