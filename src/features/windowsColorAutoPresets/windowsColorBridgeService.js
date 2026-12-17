import { getFooSdk } from '../../services/fooSdk.js';

export const WINDOWS_COLOR_BRIDGE_DESCRIPTOR_PATH =
    '%profile%\\foo_crayonshell_windows_bridge\\service.json';

const DESCRIPTOR_SERVICE = 'crayonshell-windows';
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const INSTANCE_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const BASE_URL_PATTERN = /^http:\/\/127\.0\.0\.1:(\d{1,5})$/;
const DESCRIPTOR_MAX_AGE_MS = 25 * 60 * 60 * 1000;

function createBridgeError(message, code = 'WINDOWS_BRIDGE_ERROR', status = 0) {
    const error = new Error(message);
    error.code = code;
    error.status = status;
    return error;
}

export function normalizeWindowsBridgeDescriptor(value, now = Date.now()) {
    if (!value || typeof value !== 'object' || Array.isArray(value)
        || value.success !== true
        || value.service !== DESCRIPTOR_SERVICE
        || value.protocolVersion !== 1) {
        throw createBridgeError(
            'El descriptor no corresponde a una instancia compatible de Windows Bridge.',
            'INVALID_DESCRIPTOR'
        );
    }

    const match = typeof value.baseUrl === 'string'
        ? value.baseUrl.match(BASE_URL_PATTERN)
        : null;
    const port = match ? Number(match[1]) : 0;
    if (!match || !Number.isInteger(port) || port < 1 || port > 65535) {
        throw createBridgeError('El descriptor contiene una dirección loopback no válida.', 'INVALID_DESCRIPTOR');
    }
    if (!Number.isSafeInteger(value.pid) || value.pid <= 0
        || typeof value.token !== 'string' || !TOKEN_PATTERN.test(value.token)
        || typeof value.instanceId !== 'string' || !INSTANCE_PATTERN.test(value.instanceId)
        || !Number.isSafeInteger(value.expiresAt)
        || value.expiresAt <= now
        || value.expiresAt > now + DESCRIPTOR_MAX_AGE_MS) {
        throw createBridgeError(
            'El descriptor contiene credenciales, proceso o expiración no válidos.',
            'INVALID_DESCRIPTOR'
        );
    }

    return Object.freeze({
        pid: value.pid,
        baseUrl: value.baseUrl,
        token: value.token,
        instanceId: value.instanceId,
        expiresAt: value.expiresAt,
        protocolVersion: value.protocolVersion
    });
}

export function createWindowsColorBridgeService({
    getSdk = getFooSdk,
    fetchImpl = (...args) => globalThis.fetch(...args),
    now = () => Date.now(),
    timeoutMs = 4000,
    descriptorRefreshMs = 60000
} = {}) {
    let descriptor = null;
    let lastDescriptorReadAt = 0;
    let state = {
        status: 'disconnected',
        connected: false,
        agentConnected: false,
        descriptorExpiresAt: null,
        instanceId: null,
        agentProcessId: null,
        error: null,
        updatedAt: null
    };
    const listeners = new Set();

    function publish(patch) {
        state = {
            ...state,
            ...patch,
            ...(patch.connected === false && !Object.prototype.hasOwnProperty.call(patch, 'agentProcessId')
                ? { agentProcessId: null } : {}),
            updatedAt: new Date(now()).toISOString()
        };
        for (const listener of listeners) {
            try {
                listener({ ...state });
            } catch (error) {
                console.error('[Windows Color Bridge] Error notificando el estado.', error);
            }
        }
        return { ...state };
    }

    function getSnapshot() {
        return { ...state };
    }

    function subscribe(listener) {
        if (typeof listener !== 'function') {
            throw new TypeError('El suscriptor de Windows Color Bridge debe ser una función.');
        }
        listeners.add(listener);
        return () => listeners.delete(listener);
    }

    async function readDescriptor({ force = false } = {}) {
        const currentTime = now();
        if (!force && descriptor && descriptor.expiresAt > currentTime
            && currentTime - lastDescriptorReadAt < descriptorRefreshMs) {
            return descriptor;
        }

        let sdk;
        try {
            sdk = getSdk();
        } catch (error) {
            descriptor = null;
            lastDescriptorReadAt = currentTime;
            publish({
                status: 'unavailable',
                connected: false,
                agentConnected: false,
                descriptorExpiresAt: null,
                instanceId: null,
                error: error?.message || String(error)
            });
            throw createBridgeError(
                'El SDK del host no está disponible para descubrir Windows Bridge.',
                'NATIVE_SDK_UNAVAILABLE'
            );
        }

        if (typeof sdk?.file?.read !== 'function') {
            descriptor = null;
            publish({
                status: 'unavailable',
                connected: false,
                agentConnected: false,
                error: 'El SDK del host no ofrece file.read para descubrir Windows Bridge.'
            });
            throw createBridgeError(
                'El SDK del host no puede leer el descriptor de Windows Bridge.',
                'DESCRIPTOR_READ_UNAVAILABLE'
            );
        }

        let response;
        try {
            response = await sdk.file.read(WINDOWS_COLOR_BRIDGE_DESCRIPTOR_PATH);
        } catch (error) {
            descriptor = null;
            lastDescriptorReadAt = now();
            publish({
                status: 'unavailable',
                connected: false,
                agentConnected: false,
                descriptorExpiresAt: null,
                instanceId: null,
                error: error?.message || String(error)
            });
            throw createBridgeError(
                'No se pudo leer el descriptor de Windows Bridge.',
                'DESCRIPTOR_READ_FAILED'
            );
        }

        if (!response || response.success !== true || typeof response.content !== 'string') {
            descriptor = null;
            lastDescriptorReadAt = now();
            const code = response?.code || 'BRIDGE_NOT_INSTALLED';
            publish({
                status: 'unavailable',
                connected: false,
                agentConnected: false,
                descriptorExpiresAt: null,
                instanceId: null,
                error: typeof response?.error === 'string' && response.error.trim()
                    ? (response.error.toLowerCase().includes('windows bridge')
                        ? response.error
                        : 'Windows Bridge no está disponible: ' + response.error)
                    : 'Windows Bridge no está instalado o todavía no ha iniciado.'
            });
            throw createBridgeError(
                'Windows Bridge no está disponible en el perfil actual.',
                code
            );
        }

        try {
            const parsed = JSON.parse(response.content);
            const previousDescriptor = descriptor;
            const refreshedDescriptor = normalizeWindowsBridgeDescriptor(parsed, now());
            const sameInstance = previousDescriptor
                && previousDescriptor.pid === refreshedDescriptor.pid
                && previousDescriptor.baseUrl === refreshedDescriptor.baseUrl
                && previousDescriptor.token === refreshedDescriptor.token
                && previousDescriptor.instanceId === refreshedDescriptor.instanceId;
            const keepHealthyConnection = sameInstance
                && state.connected === true
                && state.agentConnected === true;
            descriptor = refreshedDescriptor;
            lastDescriptorReadAt = now();
            if (!keepHealthyConnection) {
                publish({
                    status: 'discovered',
                    connected: false,
                    agentConnected: false,
                    descriptorExpiresAt: descriptor.expiresAt,
                    instanceId: descriptor.instanceId,
                    error: null
                });
            }
            return descriptor;
        } catch (error) {
            descriptor = null;
            lastDescriptorReadAt = now();
            publish({
                status: 'invalid-descriptor',
                connected: false,
                agentConnected: false,
                descriptorExpiresAt: null,
                instanceId: null,
                error: error?.message || String(error)
            });
            throw error?.code
                ? error
                : createBridgeError('El descriptor de Windows Bridge no contiene JSON válido.', 'INVALID_DESCRIPTOR');
        }
    }

    async function fetchJson(path, {
        method = 'GET',
        body,
        retryUnauthorized = true,
        retryConnection = true
    } = {}) {
        const currentDescriptor = await readDescriptor();
        if (typeof fetchImpl !== 'function') {
            throw createBridgeError('fetch no está disponible en este WebView2.', 'FETCH_UNAVAILABLE');
        }

        const perform = async (activeDescriptor) => {
            const controller = typeof AbortController === 'function'
                ? new AbortController()
                : null;
            const timer = controller
                ? setTimeout(() => controller.abort(), timeoutMs)
                : null;
            const headers = {
                Accept: 'application/json',
                Authorization: 'Bearer ' + activeDescriptor.token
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
            if (controller) options.signal = controller.signal;

            try {
                const response = await fetchImpl(activeDescriptor.baseUrl + path, options);
                let payload = null;
                try {
                    payload = await response.json();
                } catch {
                    payload = null;
                }
                return { response, payload };
            } finally {
                if (timer !== null) clearTimeout(timer);
            }
        };

        let result;
        try {
            result = await perform(currentDescriptor);
        } catch (error) {
            if (retryConnection) {
                descriptor = null;
                try {
                    await readDescriptor({ force: true });
                    return fetchJson(path, {
                        method,
                        body,
                        retryUnauthorized: false,
                        retryConnection: false
                    });
                } catch {
                    // Preserve the connection error below. Discovery has already
                    // published a useful unavailable/invalid-descriptor state.
                }
            }
            const code = error?.name === 'AbortError' ? 'REQUEST_TIMEOUT' : 'BRIDGE_CONNECTION_FAILED';
            publish({
                status: 'degraded',
                connected: false,
                agentConnected: false,
                error: error?.message || 'No se pudo contactar con Windows Bridge.'
            });
            throw createBridgeError(
                code === 'REQUEST_TIMEOUT'
                    ? 'Windows Bridge excedió el tiempo máximo de respuesta.'
                    : 'No se pudo conectar con el servicio local de Windows Bridge.',
                code
            );
        }

        if (result.response.status === 401 && retryUnauthorized) {
            await readDescriptor({ force: true });
            return fetchJson(path, { method, body, retryUnauthorized: false });
        }

        if (!result.response.ok) {
            const nestedError = result.payload?.error
                && typeof result.payload.error === 'object'
                ? result.payload.error
                : null;
            const message = typeof nestedError?.message === 'string'
                ? nestedError.message
                : typeof result.payload?.message === 'string'
                    ? result.payload.message
                    : 'Windows Bridge respondió con HTTP ' + result.response.status + '.';
            const code = nestedError?.code || result.payload?.code
                || result.payload?.status || result.payload?.state || 'BRIDGE_HTTP_ERROR';
            const win32Error = Number.isInteger(nestedError?.win32Error)
                ? nestedError.win32Error
                : Number.isInteger(result.payload?.win32Error)
                    ? result.payload.win32Error
                    : null;
            const detail = [
                message,
                code !== 'BRIDGE_HTTP_ERROR' ? code : null,
                win32Error !== null ? 'Win32 ' + win32Error : null
            ].filter(Boolean).join(' · ');
            const error = createBridgeError(detail, code, result.response.status);
            error.win32Error = win32Error;
            error.responsePayload = result.payload;
            publish({
                status: result.response.status >= 500 ? 'degraded' : 'connected',
                error: detail
            });
            throw error;
        }

        if (!result.payload || typeof result.payload !== 'object' || Array.isArray(result.payload)) {
            throw createBridgeError('Windows Bridge devolvió una respuesta JSON no válida.', 'INVALID_BRIDGE_RESPONSE');
        }
        return result.payload;
    }

    async function connect(options = {}) {
        try {
            if (options.force === true) {
                // Revalidate the descriptor without dropping a healthy connection
                // when it still belongs to the same Bridge process instance.
                lastDescriptorReadAt = 0;
            }
            const health = await fetchJson('/api/v1/system/health');
            if (health.success !== true || health.service !== DESCRIPTOR_SERVICE
                || health.agentConnected !== true) {
                publish({
                    status: 'degraded',
                    connected: false,
                    agentConnected: false,
                    error: 'El servicio está presente, pero Windows Agent todavía no está conectado.'
                });
                return getSnapshot();
            }

            const agent = await fetchJson('/api/v1/agent/health');
            if (agent.success !== true || agent.agent !== 'connected') {
                publish({
                    status: 'degraded',
                    connected: false,
                    agentConnected: false,
                    error: 'Windows Agent no confirmó el heartbeat.'
                });
                return getSnapshot();
            }

            publish({
                status: 'connected',
                connected: true,
                agentConnected: true,
                agentProcessId: Number.isSafeInteger(agent.agentProcessId)
                    ? agent.agentProcessId : null,
                error: null
            });
            return getSnapshot();
        } catch (error) {
            if (state.status !== 'invalid-descriptor' && state.status !== 'unavailable') {
                publish({
                    status: 'disconnected',
                    connected: false,
                    agentConnected: false,
                    error: error?.message || String(error)
                });
            }
            return getSnapshot();
        }
    }

    async function queryWindowsAppearanceCapabilities() {
        return fetchJson('/api/v1/windows-appearance/capabilities');
    }

    async function queryWindowsAppearanceStatus() {
        return fetchJson('/api/v1/windows-appearance/status');
    }

    async function applyWindowsAppearance(mode, color) {
        const normalizedMode = String(mode || '').trim().toLowerCase();
        const normalizedColor = String(color || '').trim().toLowerCase();
        if (!['dark-accent', 'light-taskbar'].includes(normalizedMode)
            || !/^#[0-9a-f]{6}$/.test(normalizedColor)) {
            throw createBridgeError(
                'La intención de apariencia debe incluir un modo y un color #RRGGBB válidos.',
                'INVALID_WINDOWS_APPEARANCE'
            );
        }
        return fetchJson('/api/v1/windows-appearance/apply', {
            method: 'POST',
            body: { mode: normalizedMode, color: normalizedColor }
        });
    }

    async function restoreWindowsAppearance() {
        return fetchJson('/api/v1/windows-appearance/restore', {
            method: 'POST',
            body: {}
        });
    }

    async function queryAccentCapabilities() {
        return fetchJson('/api/v1/accent/capabilities');
    }

    async function queryTaskbarCapabilities() {
        return fetchJson('/api/v1/taskbar/capabilities');
    }

    async function applyAccent(color) {
        return fetchJson('/api/v1/accent/apply', {
            method: 'POST',
            body: { color }
        });
    }

    async function restoreAccent() {
        return fetchJson('/api/v1/accent/restore', {
            method: 'POST',
            body: {}
        });
    }

    async function applyTaskbar(color, alpha) {
        return fetchJson('/api/v1/taskbar/apply', {
            method: 'POST',
            body: { color, alpha }
        });
    }

    async function queryTaskbarStatus() {
        return fetchJson('/api/v1/taskbar/status');
    }

    async function restoreTaskbar() {
        return fetchJson('/api/v1/taskbar/restore', {
            method: 'POST',
            body: {}
        });
    }

    return Object.freeze({
        connect,
        getSnapshot,
        subscribe,
        queryWindowsAppearanceCapabilities,
        queryWindowsAppearanceStatus,
        applyWindowsAppearance,
        restoreWindowsAppearance,
        queryAccentCapabilities,
        queryTaskbarCapabilities,
        applyAccent,
        restoreAccent,
        applyTaskbar,
        queryTaskbarStatus,
        restoreTaskbar,
        refreshDescriptor: () => readDescriptor({ force: true })
    });
}
