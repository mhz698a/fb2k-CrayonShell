import { getFooSdk } from '../../services/fooSdk.js';

export const WINDOWS_WALLPAPER_BRIDGE_DESCRIPTOR_PATH =
    '%profile%\\foo_crayonshell_windows_bridge\\service.json';

const DESCRIPTOR_SERVICE = 'crayonshell-windows';
const IMAGE_REFERENCE_PATTERN = /^backgrounds\/(bg_[a-f0-9]{32}\.(?:png|jpg|webp))$/i;
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const INSTANCE_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const BASE_URL_PATTERN = /^http:\/\/127\.0\.0\.1:(\d{1,5})$/;
const DESCRIPTOR_MAX_AGE_MS = 25 * 60 * 60 * 1000;
const REQUEST_HISTORY_LIMIT = 12;
const RESPONSE_BODY_LIMIT = 2400;

function createWallpaperBridgeError(message, code = 'WINDOWS_WALLPAPER_BRIDGE_ERROR', details = {}) {
    const error = new Error(message);
    error.code = code;
    Object.assign(error, details);
    return error;
}

function normalizeDescriptor(value, now = Date.now()) {
    const match = typeof value?.baseUrl === 'string' ? value.baseUrl.match(BASE_URL_PATTERN) : null;
    const port = match ? Number(match[1]) : 0;
    if (!value || value.success !== true || value.service !== DESCRIPTOR_SERVICE
        || value.protocolVersion !== 1 || !match || port < 1 || port > 65535
        || !Number.isSafeInteger(value.pid) || value.pid <= 0
        || typeof value.token !== 'string' || !TOKEN_PATTERN.test(value.token)
        || typeof value.instanceId !== 'string' || !INSTANCE_PATTERN.test(value.instanceId)
        || !Number.isSafeInteger(value.expiresAt) || value.expiresAt <= now
        || value.expiresAt > now + DESCRIPTOR_MAX_AGE_MS) {
        throw createWallpaperBridgeError('El descriptor de Windows Bridge no es válido.', 'INVALID_DESCRIPTOR');
    }
    return value;
}

function publicDescriptor(value) {
    if (!value) return null;
    const match = value.baseUrl.match(BASE_URL_PATTERN);
    return {
        service: value.service,
        baseUrl: value.baseUrl,
        port: match ? Number(match[1]) : null,
        pid: value.pid,
        instanceId: value.instanceId,
        protocolVersion: value.protocolVersion,
        expiresAt: new Date(value.expiresAt).toISOString()
    };
}

function summarizePayload(payload) {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null;
    const summary = {};
    for (const key of [
        'success', 'service', 'protocolVersion', 'agentConnected', 'agent',
        'agentProcessId', 'agentStartError', 'supported', 'recoveryReady',
        'perMonitor', 'monitorCount', 'state', 'status', 'hresult', 'win32Error',
        'externalChangesPreserved'
    ]) {
        if (payload[key] !== undefined) summary[key] = payload[key];
    }
    if (payload.error && typeof payload.error === 'object') {
        summary.error = {};
        for (const key of ['code', 'message', 'win32Error', 'hresult']) {
            if (payload.error[key] !== undefined) summary.error[key] = payload.error[key];
        }
    }
    if (payload.message !== undefined) summary.message = String(payload.message);
    return summary;
}

function describeError(error, fallbackPhase = '') {
    return {
        message: error?.message || String(error || 'Error desconocido.'),
        code: error?.code || 'WINDOWS_WALLPAPER_BRIDGE_ERROR',
        phase: error?.phase || fallbackPhase || 'unknown',
        method: error?.method || '',
        endpoint: error?.endpoint || '',
        httpStatus: Number.isFinite(error?.httpStatus) ? error.httpStatus : null,
        win32Error: Number.isFinite(error?.win32Error) ? error.win32Error : null,
        agentStartError: Number.isFinite(error?.agentStartError) ? error.agentStartError : null,
        agentProcessId: Number.isFinite(error?.agentProcessId) ? error.agentProcessId : null,
        hresult: Number.isFinite(error?.hresult) ? error.hresult : null,
        responseState: error?.responseState || '',
        responseBody: error?.responseBody || ''
    };
}

function readWin32Error(payload) {
    const value = payload?.error?.win32Error ?? payload?.win32Error;
    return Number.isFinite(Number(value)) ? Number(value) : null;
}

function readHresult(payload) {
    const value = payload?.error?.hresult ?? payload?.hresult;
    return Number.isFinite(Number(value)) ? Number(value) : null;
}

export function createWindowsWallpaperBridgeService({
    getSdk = getFooSdk,
    fetchImpl = (...args) => globalThis.fetch(...args),
    now = () => Date.now(),
    timeoutMs = 5000
} = {}) {
    let descriptor = null;
    let requestSequence = 0;
    let state = {
        status: 'disconnected',
        connected: false,
        agentConnected: false,
        phase: 'idle',
        descriptorStatus: 'unknown',
        descriptor: null,
        descriptorError: null,
        systemHealth: null,
        agentHealth: null,
        wallpaperCapabilities: null,
        wallpaperStatus: null,
        activeRequest: null,
        lastRequest: null,
        requests: [],
        lastError: null,
        diagnosticUpdatedAt: null,
        updatedAt: null
    };
    const listeners = new Set();

    function publish(patch) {
        state = { ...state, ...patch, updatedAt: new Date(now()).toISOString() };
        listeners.forEach((listener) => {
            try { listener(getSnapshot()); } catch (error) {
                console.error('[Windows Wallpaper Bridge] Error notificando un cambio.', error);
            }
        });
        return getSnapshot();
    }

    function getSnapshot() {
        return {
            ...state,
            descriptor: state.descriptor ? { ...state.descriptor } : null,
            systemHealth: state.systemHealth ? { ...state.systemHealth } : null,
            agentHealth: state.agentHealth ? { ...state.agentHealth } : null,
            wallpaperCapabilities: state.wallpaperCapabilities ? { ...state.wallpaperCapabilities } : null,
            wallpaperStatus: state.wallpaperStatus ? { ...state.wallpaperStatus } : null,
            activeRequest: state.activeRequest ? { ...state.activeRequest } : null,
            lastRequest: state.lastRequest ? { ...state.lastRequest } : null,
            lastError: state.lastError ? { ...state.lastError } : null,
            requests: state.requests.map((request) => ({ ...request }))
        };
    }

    function subscribe(listener) {
        if (typeof listener !== 'function') {
            throw new TypeError('El suscriptor de Windows Wallpaper Bridge debe ser una función.');
        }
        listeners.add(listener);
        listener(getSnapshot());
        return () => listeners.delete(listener);
    }

    function recordRequest(request) {
        const requests = [...state.requests, request].slice(-REQUEST_HISTORY_LIMIT);
        publish({
            activeRequest: null,
            lastRequest: request,
            requests
        });
    }

    async function readDescriptor() {
        publish({ phase: 'descriptor-read', descriptorStatus: 'reading', descriptorError: null });
        try {
            const sdk = getSdk();
            if (typeof sdk?.file?.read !== 'function') {
                throw createWallpaperBridgeError(
                    'El SDK no puede leer el descriptor de Windows Bridge.',
                    'DESCRIPTOR_READ_UNAVAILABLE'
                );
            }
            const response = await sdk.file.read(WINDOWS_WALLPAPER_BRIDGE_DESCRIPTOR_PATH);
            if (response?.success !== true || typeof response.content !== 'string') {
                throw createWallpaperBridgeError(
                    'Windows Bridge no está instalado o todavía no ha iniciado.',
                    response?.code || 'BRIDGE_NOT_INSTALLED',
                    { phase: 'descriptor-read' }
                );
            }
            try {
                descriptor = normalizeDescriptor(JSON.parse(response.content), now());
            } catch (error) {
                descriptor = null;
                throw error?.code ? error : createWallpaperBridgeError(
                    'El descriptor de Windows Bridge contiene JSON no válido.',
                    'INVALID_DESCRIPTOR',
                    { phase: 'descriptor-parse' }
                );
            }
            publish({
                phase: 'descriptor-ready',
                descriptorStatus: 'ready',
                descriptor: publicDescriptor(descriptor),
                descriptorError: null
            });
            return descriptor;
        } catch (error) {
            const details = describeError(error, 'descriptor-read');
            publish({
                phase: details.phase,
                descriptorStatus: 'error',
                descriptor: null,
                descriptorError: details,
                lastError: details
            });
            throw error?.code ? error : createWallpaperBridgeError(
                error?.message || 'No se pudo leer el descriptor de Windows Bridge.',
                'DESCRIPTOR_READ_FAILED',
                details
            );
        }
    }

    async function readResponse(response) {
        if (typeof response?.text === 'function') {
            const raw = await response.text();
            let payload = null;
            try { payload = raw ? JSON.parse(raw) : null; } catch { /* Keep the raw response for diagnostics. */ }
            return { payload, raw };
        }
        if (typeof response?.json === 'function') {
            try {
                const payload = await response.json();
                return { payload, raw: JSON.stringify(payload ?? null) };
            } catch {
                return { payload: null, raw: '' };
            }
        }
        return { payload: null, raw: '' };
    }

    async function fetchJson(path, method = 'GET', body, phase = path) {
        const startedAt = now();
        const request = {
            id: ++requestSequence,
            phase,
            method,
            endpoint: path,
            baseUrl: '',
            descriptorPid: null,
            startedAt: new Date(startedAt).toISOString(),
            completedAt: null,
            durationMs: null,
            httpStatus: null,
            ok: false,
            response: null,
            responseBody: '',
            error: null
        };
        publish({ phase, activeRequest: { ...request } });

        let timeout = null;
        try {
            const active = descriptor && descriptor.expiresAt > now()
                ? descriptor
                : await readDescriptor();
            request.baseUrl = active.baseUrl;
            request.descriptorPid = active.pid;
            publish({ phase, activeRequest: { ...request } });

            if (typeof fetchImpl !== 'function') {
                throw createWallpaperBridgeError(
                    'fetch no está disponible en este WebView2.',
                    'FETCH_UNAVAILABLE',
                    { phase, method, endpoint: path }
                );
            }

            const abort = typeof AbortController === 'function' ? new AbortController() : null;
            if (abort) timeout = setTimeout(() => abort.abort(), timeoutMs);
            const headers = {
                Accept: 'application/json',
                Authorization: 'Bearer ' + active.token
            };
            const options = {
                method,
                headers,
                cache: 'no-store',
                credentials: 'omit',
                mode: 'cors',
                redirect: 'error'
            };
            if (body !== undefined) {
                headers['Content-Type'] = 'application/json';
                options.body = JSON.stringify(body);
            }
            if (abort) options.signal = abort.signal;

            const response = await fetchImpl(active.baseUrl + path, options);
            const decoded = await readResponse(response);
            const payload = decoded.payload;
            request.httpStatus = Number.isFinite(response?.status) ? response.status : null;
            request.ok = response?.ok === true;
            request.response = summarizePayload(payload);
            request.responseBody = String(decoded.raw || '').slice(0, RESPONSE_BODY_LIMIT);
            request.completedAt = new Date(now()).toISOString();
            request.durationMs = Math.max(0, now() - startedAt);

            if (!response?.ok) {
                const responseError = payload?.error || {};
                const detail = responseError.message || payload?.message
                    || 'Windows Bridge respondió con HTTP ' + request.httpStatus + '.';
                throw createWallpaperBridgeError(
                    detail,
                    responseError.code || payload?.code || 'BRIDGE_HTTP_ERROR',
                    {
                        phase,
                        method,
                        endpoint: path,
                        httpStatus: request.httpStatus,
                        win32Error: readWin32Error(payload),
                        agentStartError: Number.isFinite(Number(payload?.agentStartError))
                            ? Number(payload.agentStartError) : null,
                        agentProcessId: Number.isFinite(Number(payload?.agentProcessId))
                            ? Number(payload.agentProcessId) : null,
                        hresult: readHresult(payload),
                        responseState: payload?.state || payload?.status || '',
                        responseBody: request.responseBody
                    }
                );
            }

            if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
                throw createWallpaperBridgeError(
                    'Windows Bridge devolvió una respuesta no válida.',
                    'INVALID_BRIDGE_RESPONSE',
                    {
                        phase, method, endpoint: path,
                        httpStatus: request.httpStatus,
                        responseBody: request.responseBody
                    }
                );
            }

            recordRequest(request);
            return payload;
        } catch (error) {
            const wrapped = error?.code ? error : createWallpaperBridgeError(
                error?.name === 'AbortError'
                    ? 'Windows Bridge excedió el tiempo de respuesta.'
                    : error?.message || 'No se pudo conectar con Windows Bridge.',
                error?.name === 'AbortError' ? 'REQUEST_TIMEOUT' : 'BRIDGE_CONNECTION_FAILED',
                { phase, method, endpoint: path }
            );
            const details = describeError(wrapped, phase);
            request.completedAt = new Date(now()).toISOString();
            request.durationMs = Math.max(0, now() - startedAt);
            request.error = details;
            if (!request.responseBody && details.responseBody) {
                request.responseBody = details.responseBody;
            }
            recordRequest(request);
            const transportFailure = request.httpStatus === null;
            const agentFailure = details.code === 'WINDOWS_AGENT_UNAVAILABLE'
                || phase === 'agent-health'
                || phase === 'system-health';
            publish({
                status: transportFailure || agentFailure ? 'degraded' : state.status,
                connected: transportFailure || agentFailure ? false : state.connected,
                agentConnected: transportFailure || agentFailure ? false : state.agentConnected,
                phase,
                lastError: details
            });
            throw wrapped;
        } finally {
            if (timeout !== null) clearTimeout(timeout);
        }
    }

    async function connect() {
        const probe = async () => {
            const health = await fetchJson(
                '/api/v1/system/health', 'GET', undefined, 'system-health'
            );
            publish({ systemHealth: summarizePayload(health) });

            const agent = await fetchJson(
                '/api/v1/agent/health', 'GET', undefined, 'agent-health'
            );
            publish({ agentHealth: summarizePayload(agent) });

            const connected = health?.success === true
                && health.service === DESCRIPTOR_SERVICE
                && health.agentConnected === true
                && agent?.success === true
                && agent.agent === 'connected';
            if (!connected) {
                throw createWallpaperBridgeError(
                    agent?.message || health?.message || 'Windows Agent no confirmó la conexión.',
                    'WINDOWS_AGENT_NOT_CONNECTED',
                    { phase: 'agent-health', responseState: agent?.agent || health?.agentConnected }
                );
            }
            return publish({
                status: 'connected',
                connected: true,
                agentConnected: true,
                phase: 'connected',
                error: null,
                lastError: null
            });
        };

        try {
            return await probe();
        } catch (firstError) {
            // A real HTTP response (especially 503) proves that the active
            // descriptor reached the local service. Do not retry the same
            // failing endpoint with the same descriptor and hide the first error.
            const shouldRefreshDescriptor = firstError?.httpStatus == null
                || firstError.httpStatus === 401;
            if (!shouldRefreshDescriptor) {
                const details = describeError(firstError, state.phase);
                return publish({
                    status: 'unavailable',
                    connected: false,
                    agentConnected: false,
                    phase: details.phase,
                    error: details.message,
                    lastError: details
                });
            }

            descriptor = null;
            try {
                await readDescriptor();
                return await probe();
            } catch (retryError) {
                const details = describeError(retryError, state.phase);
                const firstFailure = describeError(firstError, 'descriptor-refresh');
                return publish({
                    status: 'unavailable',
                    connected: false,
                    agentConnected: false,
                    phase: details.phase,
                    error: details.message || firstFailure.message,
                    lastError: { ...details, previousFailure: firstFailure }
                });
            }
        }
    }

    async function queryCapabilities() {
        const result = await fetchJson(
            '/api/v1/wallpaper/capabilities', 'GET', undefined, 'wallpaper-capabilities'
        );
        publish({ wallpaperCapabilities: summarizePayload(result) });
        return result;
    }

    async function queryStatus() {
        const result = await fetchJson(
            '/api/v1/wallpaper/status', 'GET', undefined, 'wallpaper-status'
        );
        publish({ wallpaperStatus: summarizePayload(result) });
        return result;
    }

    async function diagnose() {
        publish({
            phase: 'diagnostic-start',
            diagnosticUpdatedAt: null,
            wallpaperCapabilities: null,
            wallpaperStatus: null
        });
        const connection = await connect();
        if (!connection.connected) {
            return publish({
                phase: 'diagnostic-complete',
                diagnosticUpdatedAt: new Date(now()).toISOString()
            });
        }

        try { await queryCapabilities(); } catch { /* The failed request remains in the diagnostic history. */ }
        try { await queryStatus(); } catch { /* The failed request remains in the diagnostic history. */ }
        return publish({
            phase: 'diagnostic-complete',
            diagnosticUpdatedAt: new Date(now()).toISOString()
        });
    }

    async function resolveImagePath(reference) {
        const match = String(reference || '').trim().match(IMAGE_REFERENCE_PATTERN);
        if (!match) {
            throw createWallpaperBridgeError(
                'La referencia no pertenece a la biblioteca de fondos de CrayonShell.',
                'INVALID_IMAGE_REFERENCE',
                { phase: 'resolve-image-reference' }
            );
        }
        const sdk = getSdk();
        if (typeof sdk?.misc?.getProfilePath !== 'function') {
            throw createWallpaperBridgeError(
                'El SDK no puede resolver la ruta del perfil de foobar2000.',
                'PROFILE_PATH_UNAVAILABLE',
                { phase: 'resolve-profile-path' }
            );
        }
        const profile = await sdk.misc.getProfilePath();
        const profilePath = String(profile?.path || profile?.value || '')
            .trim().replace(/[\\/]+$/, '');
        if (profile?.success !== true || !profilePath) {
            throw createWallpaperBridgeError(
                'foobar2000 no devolvió una ruta de perfil válida.',
                'PROFILE_PATH_UNAVAILABLE',
                { phase: 'resolve-profile-path' }
            );
        }
        return profilePath + '\\CrayonShell\\backgrounds\\' + match[1];
    }

    async function applyImageReference(reference) {
        return applyImage(await resolveImagePath(reference));
    }

    async function applyImage(path) {
        if (typeof path !== 'string' || !path.trim()) {
            throw createWallpaperBridgeError('La ruta de imagen no es válida.', 'INVALID_WALLPAPER_PATH');
        }
        return fetchJson('/api/v1/wallpaper/apply', 'POST', { path }, 'wallpaper-apply-image');
    }

    async function applyColor(color) {
        if (typeof color !== 'string' || !/^#[0-9a-f]{6}$/i.test(color)) {
            throw createWallpaperBridgeError('El color debe usar #RRGGBB.', 'INVALID_WALLPAPER_COLOR');
        }
        return fetchJson('/api/v1/wallpaper/apply', 'POST', { color }, 'wallpaper-apply-color');
    }

    async function restore() {
        return fetchJson('/api/v1/wallpaper/restore', 'POST', {}, 'wallpaper-restore');
    }

    return Object.freeze({
        connect,
        diagnose,
        getSnapshot,
        subscribe,
        queryCapabilities,
        queryStatus,
        applyImage,
        applyImageReference,
        resolveImagePath,
        applyColor,
        applySolidColor: applyColor,
        restore,
        refreshDescriptor: readDescriptor
    });
}

export const windowsWallpaperBridgeService = createWindowsWallpaperBridgeService();
