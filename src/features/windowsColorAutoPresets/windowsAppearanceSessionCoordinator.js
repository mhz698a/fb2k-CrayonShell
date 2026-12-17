const VALID_APPEARANCE_MODES = new Set(['dark-accent', 'light-taskbar']);
const HEX_COLOR_PATTERN = /^#[0-9a-f]{6}$/i;

function normalizeIntent(value) {
    const mode = String(value?.mode || '').trim().toLowerCase();
    const color = String(value?.color || '').trim().toLowerCase();
    if (!VALID_APPEARANCE_MODES.has(mode)) {
        throw new TypeError('El modo de apariencia de Windows no es válido.');
    }
    if (!HEX_COLOR_PATTERN.test(color)) {
        throw new TypeError('El Accent de Windows debe usar el formato #RRGGBB.');
    }
    return Object.freeze({ mode, color });
}

function messageOf(error, fallback) {
    return error?.message || String(error || fallback);
}

function operationErrorDetails(error) {
    return {
        message: messageOf(error, 'Error desconocido'),
        code: error?.code || null,
        httpStatus: Number.isInteger(error?.status) ? error.status : null,
        win32Error: Number.isInteger(error?.win32Error) ? error.win32Error : null,
        response: error?.responsePayload && typeof error.responsePayload === 'object'
            ? error.responsePayload : null
    };
}

export function createWindowsAppearanceSessionCoordinator({
    bridgeService,
    now = () => new Date().toISOString()
} = {}) {
    if (!bridgeService
        || typeof bridgeService.connect !== 'function'
        || typeof bridgeService.queryWindowsAppearanceCapabilities !== 'function'
        || typeof bridgeService.applyWindowsAppearance !== 'function'
        || typeof bridgeService.restoreWindowsAppearance !== 'function') {
        throw new TypeError('Windows Appearance Session Coordinator requiere un cliente Bridge compatible.');
    }

    let sequence = 0;
    let queue = Promise.resolve();
    let lastIntentSignature = null;
    let state = {
        status: 'idle',
        mode: null,
        color: null,
        sessionActive: false,
        baselineCaptured: false,
        capabilities: null,
        response: null,
        error: null,
        errorDetails: null,
        bridge: bridgeService.getSnapshot?.() || null,
        updatedAt: null
    };
    const listeners = new Set();

    function getState() {
        return {
            ...state,
            capabilities: state.capabilities ? { ...state.capabilities } : null,
            response: state.response ? { ...state.response } : null,
            bridge: state.bridge ? { ...state.bridge } : null
        };
    }

    function publish(patch) {
        state = {
            ...state,
            ...patch,
            bridge: bridgeService.getSnapshot?.() || state.bridge,
            updatedAt: now()
        };
        const snapshot = getState();
        for (const listener of listeners) {
            try {
                listener(snapshot);
            } catch (error) {
                console.error('[Windows Appearance Session] Error notificando el estado.', error);
            }
        }
        return snapshot;
    }

    function subscribe(listener) {
        if (typeof listener !== 'function') {
            throw new TypeError('El suscriptor de la sesión de apariencia debe ser una función.');
        }
        listeners.add(listener);
        return () => listeners.delete(listener);
    }

    function enqueue(operation) {
        queue = queue.catch(() => undefined).then(operation);
        return queue;
    }

    async function connectAndCheck(generation) {
        const connection = bridgeService.getSnapshot?.().connected === true
            ? bridgeService.getSnapshot()
            : await bridgeService.connect();
        if (generation !== sequence) return { stale: true };
        if (!connection?.connected) {
            throw new Error(connection?.error || 'Windows Bridge no está conectado.');
        }
        const capabilities = await bridgeService.queryWindowsAppearanceCapabilities();
        if (generation !== sequence) return { stale: true };
        if (capabilities?.supported !== true) {
            throw new Error(capabilities?.reason
                || 'Windows Bridge no admite la operación de apariencia en este entorno.');
        }
        return { connection, capabilities };
    }

    function apply(value) {
        let intent;
        try {
            intent = normalizeIntent(value);
        } catch (error) {
            return Promise.resolve(publish({
                status: 'error',
                error: messageOf(error, 'La intención de apariencia no es válida.')
            }));
        }

        const signature = intent.mode + '|' + intent.color;
        if (signature === lastIntentSignature
            && state.status === 'applied'
            && bridgeService.getSnapshot?.().connected === true) {
            return Promise.resolve(getState());
        }

        const generation = ++sequence;
        return enqueue(async () => {
            if (generation !== sequence) return getState();
            publish({
                status: 'applying',
                mode: intent.mode,
                color: intent.color,
                response: null,
                error: null,
                errorDetails: null
            });
            try {
                const ready = await connectAndCheck(generation);
                if (ready.stale || generation !== sequence) return getState();
                const response = await bridgeService.applyWindowsAppearance(
                    intent.mode, intent.color
                );
                if (generation !== sequence) return getState();
                if (response?.success !== true || response?.status !== 'applied') {
                    throw new Error(response?.error
                        || response?.message
                        || 'Windows Bridge no confirmó la aplicación de la apariencia.');
                }

                lastIntentSignature = signature;
                return publish({
                    status: 'applied',
                    mode: intent.mode,
                    color: intent.color,
                    sessionActive: response.sessionActive !== false,
                    baselineCaptured: response.sessionActive !== false,
                    capabilities: ready.capabilities,
                    response,
                    error: null
                });
            } catch (error) {
                lastIntentSignature = null;
                return publish({
                    status: 'error',
                    mode: intent.mode,
                    color: intent.color,
                    // A failed transition must not discard knowledge of a
                    // previously established native session.
                    sessionActive: state.sessionActive,
                    baselineCaptured: state.baselineCaptured,
                    error: messageOf(error, 'No se pudo aplicar la apariencia de Windows.'),
                    errorDetails: operationErrorDetails(error)
                });
            }
        });
    }

    function restore({ force = false } = {}) {
        if (!force && !state.sessionActive && !state.baselineCaptured) {
            return Promise.resolve(getState());
        }
        const generation = ++sequence;
        return enqueue(async () => {
            if (generation !== sequence) return getState();
            publish({
                status: 'restoring',
                response: null,
                error: null,
                errorDetails: null
            });
            try {
                const connection = bridgeService.getSnapshot?.().connected === true
                    ? bridgeService.getSnapshot()
                    : await bridgeService.connect();
                if (generation !== sequence) return getState();
                if (!connection?.connected) {
                    throw new Error(connection?.error || 'Windows Bridge no está conectado.');
                }
                const response = await bridgeService.restoreWindowsAppearance();
                if (generation !== sequence) return getState();
                if (response?.success !== true
                    || !['restored', 'restored-with-external-changes'].includes(response?.status)) {
                    throw new Error(response?.error
                        || response?.message
                        || 'Windows Bridge no confirmó la restauración de la apariencia.');
                }
                lastIntentSignature = null;
                const externalChangesPreserved =
                    response.status === 'restored-with-external-changes'
                    || response.externalChangesPreserved === true;
                return publish({
                    status: externalChangesPreserved
                        ? 'restored-with-external-changes' : 'restored',
                    mode: null,
                    color: null,
                    sessionActive: false,
                    baselineCaptured: false,
                    response,
                    error: null
                });
            } catch (error) {
                return publish({
                    status: 'error',
                    sessionActive: true,
                    baselineCaptured: true,
                    error: messageOf(error, 'No se pudo restaurar la apariencia original de Windows.'),
                    errorDetails: operationErrorDetails(error)
                });
            }
        });
    }

    function stop() {
        // Native ownership belongs to Windows Bridge. Stopping this frontend
        // observer must not discard or restore the durable native session.
        sequence += 1;
        lastIntentSignature = null;
    }

    return Object.freeze({
        apply,
        restore,
        stop,
        getState,
        subscribe
    });
}
