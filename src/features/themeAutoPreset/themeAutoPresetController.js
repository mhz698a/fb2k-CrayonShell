import { getFooSdk } from '../../services/fooSdk.js';
import { themeService } from '../theme/index.js';
import { readThemeAutoPresetSettings } from './themeAutoPresetSettings.js';
import { resolveThemeAutoPreset } from './themePresetResolver.js';

function hasNativePlaybackBridge() {
    return typeof window !== 'undefined'
        && Boolean(window.fb2k)
        && typeof window.fb2k.invoke === 'function';
}

function subscribePlaybackEvent(eventName, handler) {
    if (!hasNativePlaybackBridge()) return () => {};

    let sdk;
    try {
        sdk = getFooSdk();
    } catch (error) {
        console.error('[Theme Auto-Presets] Could not access the playback event source.', error);
        return () => {};
    }

    if (typeof sdk?.on !== 'function') return () => {};
    const unsubscribe = sdk.on(eventName, handler);
    if (typeof unsubscribe === 'function') return unsubscribe;

    return () => {
        if (typeof sdk.off === 'function') sdk.off(eventName, handler);
    };
}

function extractTrackPath(payload) {
    const track = payload?.track && typeof payload.track === 'object'
        ? payload.track
        : payload?.currentTrack && typeof payload.currentTrack === 'object'
            ? payload.currentTrack
            : payload;
    return String(track?.absolutePath || track?.path || '').trim();
}

export function createThemeAutoPresetController({
    getSettings = readThemeAutoPresetSettings,
    getThemeSnapshot = () => themeService.getSnapshot(),
    applyTheme = (themeId) => themeService.applyTheme(themeId),
    subscribeEvents = subscribePlaybackEvent,
    subscribeThemeUpdates = (listener) => themeService.subscribe(listener),
    isAvailable = hasNativePlaybackBridge
} = {}) {
    let state = {
        status: 'idle',
        activeThemeId: null,
        activeThemeName: '',
        targetThemeId: null,
        activationSource: null,
        trackPath: '',
        matchedPath: '',
        ruleId: null,
        error: '',
        updatedAt: null
    };
    const listeners = new Set();
    const unsubscribers = [];
    let started = false;
    let requestSequence = 0;
    let lastThemeCatalogSignature = null;

    function publish(patch) {
        state = { ...state, ...patch, updatedAt: new Date().toISOString() };
        for (const listener of listeners) {
            try {
                listener({ ...state });
            } catch (error) {
                console.error('[Theme Auto-Presets] Error notifying a state subscriber.', error);
            }
        }
        return { ...state };
    }

    function getState() {
        return { ...state };
    }

    function subscribeState(listener) {
        if (typeof listener !== 'function') {
            throw new TypeError('El suscriptor de Theme Auto-Presets debe ser una función.');
        }
        listeners.add(listener);
        return () => listeners.delete(listener);
    }

    function syncTrack(trackPath, options = {}) {
        const sequence = ++requestSequence;
        if (!isAvailable()) {
            return publish({
                status: 'unavailable',
                error: 'El puente nativo de foobar2000 no está disponible.'
            });
        }

        try {
            const settings = getSettings();
            const themeSnapshot = getThemeSnapshot();
            const resolved = resolveThemeAutoPreset(settings, trackPath, {
                themes: themeSnapshot.themes,
                defaultThemeId: themeSnapshot.defaultThemeId
            });
            const targetTheme = themeSnapshot.themes?.find((theme) => theme.id === resolved.themeId);

            if (!targetTheme) {
                throw new Error('El tema resuelto no está disponible: ' + resolved.themeId);
            }
            if (sequence !== requestSequence) return getState();

            if (themeSnapshot.activeThemeId !== resolved.themeId) {
                applyTheme(resolved.themeId);
            }

            const latestSnapshot = getThemeSnapshot();
            return publish({
                status: latestSnapshot.activeThemeId === resolved.themeId ? 'active' : 'error',
                activeThemeId: latestSnapshot.activeThemeId || null,
                activeThemeName: latestSnapshot.activeTheme?.name || targetTheme.name,
                targetThemeId: resolved.themeId,
                activationSource: resolved.source,
                trackPath: String(trackPath || ''),
                matchedPath: resolved.matchedPath,
                ruleId: resolved.ruleId,
                error: latestSnapshot.activeThemeId === resolved.themeId
                    ? ''
                    : 'El Theme Engine no confirmó el tema solicitado.'
            });
        } catch (error) {
            return publish({
                status: 'error',
                trackPath: String(trackPath || ''),
                error: error?.message || String(error)
            });
        }
    }

    function getThemeCatalogSignature(snapshot) {
        const ids = (snapshot?.themes || []).map((theme) => theme.id).filter(Boolean).sort();
        return [snapshot?.defaultThemeId || '', ...ids].join('|');
    }

    function handleThemeCatalogChanged(snapshot = getThemeSnapshot()) {
        const signature = getThemeCatalogSignature(snapshot);
        if (lastThemeCatalogSignature === null) {
            lastThemeCatalogSignature = signature;
            return;
        }
        if (signature === lastThemeCatalogSignature) return;
        lastThemeCatalogSignature = signature;
        if (state.trackPath || state.status !== 'idle') {
            syncTrack(state.trackPath, { force: true });
        }
    }

    function handleTrackChanged(payload) {
        const path = extractTrackPath(payload);
        if (path) syncTrack(path);
    }

    function handleStopped(payload) {
        const reason = String(payload?.reason || '');
        if (reason === 'starting_another' || reason === 'shutting_down') return;
        syncTrack('');
    }

    function start() {
        if (started || !isAvailable()) return () => stop();
        started = true;
        lastThemeCatalogSignature = getThemeCatalogSignature(getThemeSnapshot());
        unsubscribers.push(
            subscribeEvents('playback:trackChanged', handleTrackChanged),
            subscribeEvents('playback:stopped', handleStopped),
            subscribeThemeUpdates(handleThemeCatalogChanged)
        );
        return () => stop();
    }

    function stop() {
        while (unsubscribers.length) {
            try {
                unsubscribers.pop()?.();
            } catch {
                // Continue disposing remaining listeners.
            }
        }
        started = false;
        lastThemeCatalogSignature = null;
    }

    return Object.freeze({
        start,
        stop,
        getState,
        subscribe: subscribeState,
        syncTrack
    });
}

export const themeAutoPresetController = createThemeAutoPresetController();

export function startThemeAutoPresetController() {
    return themeAutoPresetController.start();
}

export function getThemeAutoPresetState() {
    return themeAutoPresetController.getState();
}

export function subscribeThemeAutoPresetState(listener) {
    return themeAutoPresetController.subscribe(listener);
}

export function syncThemeAutoPresetTrack(path, options) {
    return themeAutoPresetController.syncTrack(path, options);
}
