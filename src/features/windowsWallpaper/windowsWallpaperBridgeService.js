import { getFooSdk } from '../../services/fooSdk.js';

export const WINDOWS_WALLPAPER_BRIDGE_DESCRIPTOR_PATH =
    '%profile%\\foo_crayonshell_windows_bridge\\service.json';

const DESCRIPTOR_SERVICE = 'crayonshell-windows';
const IMAGE_REFERENCE_PATTERN = /^backgrounds\/(bg_[a-f0-9]{32}\.(?:png|jpg|webp))$/i;
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const INSTANCE_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const BASE_URL_PATTERN = /^http:\/\/127\.0\.0\.1:(\d{1,5})$/;
const DESCRIPTOR_MAX_AGE_MS = 25 * 60 * 60 * 1000;

function createWallpaperBridgeError(message, code = 'WINDOWS_WALLPAPER_BRIDGE_ERROR') {
    const error = new Error(message);
    error.code = code;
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

export function createWindowsWallpaperBridgeService({
    getSdk = getFooSdk,
    fetchImpl = (...args) => globalThis.fetch(...args),
    now = () => Date.now(),
    timeoutMs = 5000
} = {}) {
    let descriptor = null;
    let state = { status: 'disconnected', connected: false, agentConnected: false, error: null, updatedAt: null };
    const listeners = new Set();

    function publish(patch) {
        state = { ...state, ...patch, updatedAt: new Date(now()).toISOString() };
        listeners.forEach((listener) => {
            try { listener({ ...state }); } catch (error) {
                console.error('[Windows Wallpaper Bridge] Error notificando un cambio.', error);
            }
        });
        return { ...state };
    }

    function getSnapshot() { return { ...state }; }
    function subscribe(listener) {
        if (typeof listener !== 'function') throw new TypeError('El suscriptor de Windows Wallpaper Bridge debe ser una función.');
        listeners.add(listener);
        listener(getSnapshot());
        return () => listeners.delete(listener);
    }

    async function readDescriptor() {
        const sdk = getSdk();
        if (typeof sdk?.file?.read !== 'function') {
            throw createWallpaperBridgeError('El SDK no puede leer el descriptor de Windows Bridge.', 'DESCRIPTOR_READ_UNAVAILABLE');
        }
        const response = await sdk.file.read(WINDOWS_WALLPAPER_BRIDGE_DESCRIPTOR_PATH);
        if (response?.success !== true || typeof response.content !== 'string') {
            throw createWallpaperBridgeError('Windows Bridge no está instalado o todavía no ha iniciado.', response?.code || 'BRIDGE_NOT_INSTALLED');
        }
        try {
            descriptor = normalizeDescriptor(JSON.parse(response.content), now());
            return descriptor;
        } catch (error) {
            descriptor = null;
            throw error?.code ? error : createWallpaperBridgeError('El descriptor de Windows Bridge contiene JSON no válido.', 'INVALID_DESCRIPTOR');
        }
    }

    async function fetchJson(path, method = 'GET', body) {
        const active = descriptor && descriptor.expiresAt > now() ? descriptor : await readDescriptor();
        if (typeof fetchImpl !== 'function') throw createWallpaperBridgeError('fetch no está disponible en este WebView2.', 'FETCH_UNAVAILABLE');
        const abort = typeof AbortController === 'function' ? new AbortController() : null;
        const timeout = abort ? setTimeout(() => abort.abort(), timeoutMs) : null;
        try {
            const headers = { Accept: 'application/json', Authorization: 'Bearer ' + active.token };
            const options = { method, headers, cache: 'no-store', credentials: 'omit', mode: 'cors', redirect: 'error' };
            if (body !== undefined) {
                headers['Content-Type'] = 'application/json';
                options.body = JSON.stringify(body);
            }
            if (abort) options.signal = abort.signal;
            const response = await fetchImpl(active.baseUrl + path, options);
            let payload = null;
            try { payload = await response.json(); } catch { /* Validate below. */ }
            if (!response.ok) {
                const detail = payload?.error?.message || payload?.message || 'Windows Bridge respondió con HTTP ' + response.status + '.';
                throw createWallpaperBridgeError(detail, payload?.error?.code || payload?.code || 'BRIDGE_HTTP_ERROR');
            }
            if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
                throw createWallpaperBridgeError('Windows Bridge devolvió una respuesta no válida.', 'INVALID_BRIDGE_RESPONSE');
            }
            return payload;
        } catch (error) {
            publish({ status: 'degraded', connected: false, agentConnected: false, error: error?.message || String(error) });
            throw error?.code ? error : createWallpaperBridgeError(
                error?.name === 'AbortError' ? 'Windows Bridge excedió el tiempo de respuesta.' : 'No se pudo conectar con Windows Bridge.',
                error?.name === 'AbortError' ? 'REQUEST_TIMEOUT' : 'BRIDGE_CONNECTION_FAILED'
            );
        } finally {
            if (timeout !== null) clearTimeout(timeout);
        }
    }

    async function connect() {
        const probe = async () => {
            const health = await fetchJson('/api/v1/system/health');
            const agent = await fetchJson('/api/v1/agent/health');
            const connected = health?.success === true && health.service === DESCRIPTOR_SERVICE
                && health.agentConnected === true && agent?.success === true && agent.agent === 'connected';
            if (!connected) {
                throw createWallpaperBridgeError(
                    agent?.message || health?.message || 'Windows Agent no confirmó la conexión.',
                    'WINDOWS_AGENT_NOT_CONNECTED'
                );
            }
            return publish({
                status: 'connected',
                connected: true,
                agentConnected: true,
                error: null
            });
        };

        try {
            return await probe();
        } catch (firstError) {
            // The native component chooses a new loopback port and bearer token
            // each time its local service restarts. A cached, unexpired descriptor
            // can therefore still point to the previous process instance.
            descriptor = null;
            try {
                await readDescriptor();
                return await probe();
            } catch (retryError) {
                return publish({
                    status: 'unavailable',
                    connected: false,
                    agentConnected: false,
                    error: retryError?.message || firstError?.message || String(retryError)
                });
            }
        }
    }

    async function queryCapabilities() { return fetchJson('/api/v1/wallpaper/capabilities'); }
    async function queryStatus() { return fetchJson('/api/v1/wallpaper/status'); }
    async function resolveImagePath(reference) {
        const match = String(reference || '').trim().match(IMAGE_REFERENCE_PATTERN);
        if (!match) throw createWallpaperBridgeError('La referencia no pertenece a la biblioteca de fondos de CrayonShell.', 'INVALID_IMAGE_REFERENCE');
        const sdk = getSdk();
        if (typeof sdk?.misc?.getProfilePath !== 'function') {
            throw createWallpaperBridgeError('El SDK no puede resolver la ruta del perfil de foobar2000.', 'PROFILE_PATH_UNAVAILABLE');
        }
        const profile = await sdk.misc.getProfilePath();
        const profilePath = String(profile?.path || profile?.value || '').trim().replace(/[\\/]+$/, '');
        if (profile?.success !== true || !profilePath) {
            throw createWallpaperBridgeError('foobar2000 no devolvió una ruta de perfil válida.', 'PROFILE_PATH_UNAVAILABLE');
        }
        return profilePath + '\\CrayonShell\\backgrounds\\' + match[1];
    }

    async function applyImageReference(reference) {
        return applyImage(await resolveImagePath(reference));
    }

    async function applyImage(path) {
        if (typeof path !== 'string' || !path.trim()) throw createWallpaperBridgeError('La ruta de imagen no es válida.', 'INVALID_WALLPAPER_PATH');
        return fetchJson('/api/v1/wallpaper/apply', 'POST', { path });
    }
    async function applyColor(color) {
        if (typeof color !== 'string' || !/^#[0-9a-f]{6}$/i.test(color)) throw createWallpaperBridgeError('El color debe usar #RRGGBB.', 'INVALID_WALLPAPER_COLOR');
        return fetchJson('/api/v1/wallpaper/apply', 'POST', { color });
    }
    async function restore() { return fetchJson('/api/v1/wallpaper/restore', 'POST', {}); }

    return Object.freeze({
        connect, getSnapshot, subscribe, queryCapabilities, queryStatus,
        applyImage, applyImageReference, resolveImagePath, applyColor, applySolidColor: applyColor, restore, refreshDescriptor: readDescriptor
    });
}

export const windowsWallpaperBridgeService = createWindowsWallpaperBridgeService();
