import { getFooSdk } from '../../services/fooSdk.js';
import {
    getPlaybackTrackContext,
    getPlaybackTrackPath,
    subscribePlaybackTrackContext
} from '../playbackAutomation/playbackTrackContext.js';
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
    applyTheme = (themeId, options) => themeService.applyTheme(themeId, options),
    subscribeEvents = subscribePlaybackEvent,
    subscribeTrackContext = null,
    subscribeThemeUpdates = (listener) => themeService.subscribe(listener),
    getCurrentTrackPath = () => getPlaybackTrackContext()?.path || '',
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
    let lastObservedActiveThemeId = null;
    let applyingThemeInternally = false;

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

    function publishCurrentTheme(snapshot = getThemeSnapshot(), source = 'initial', status = 'active') {
        const activeThemeId = snapshot?.activeThemeId || null;
        const activeTheme = snapshot?.activeTheme
            || snapshot?.themes?.find((theme) => theme.id === activeThemeId)
            || null;
        return publish({
            status,
            activeThemeId,
            activeThemeName: activeTheme?.name || activeThemeId || '',
            targetThemeId: activeThemeId,
            activationSource: source,
            trackPath: '',
            matchedPath: '',
            ruleId: null,
            error: ''
        });
    }

    function syncTrack(trackPath, options = {}) {
        trackPath = getPlaybackTrackPath(trackPath);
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
                defaultThemeId: themeSnapshot.defaultThemeId,
                preferredThemeId: themeSnapshot.preferredThemeId
            });
            const targetTheme = themeSnapshot.themes?.find((theme) => theme.id === resolved.themeId);

            if (!targetTheme) {
                throw new Error('El tema resuelto no está disponible: ' + resolved.themeId);
            }
            if (sequence !== requestSequence) return getState();

            if (themeSnapshot.activeThemeId !== resolved.themeId) {
                applyingThemeInternally = true;
                try {
                    applyTheme(resolved.themeId, { persist: false });
                } finally {
                    applyingThemeInternally = false;
                }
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

    function handleThemeServiceChanged(snapshot = getThemeSnapshot()) {
        const signature = getThemeCatalogSignature(snapshot);
        const activeThemeId = snapshot?.activeThemeId || null;
        const activeThemeChanged = lastObservedActiveThemeId !== null
            && activeThemeId !== lastObservedActiveThemeId;
        const catalogChanged = lastThemeCatalogSignature !== null
            && signature !== lastThemeCatalogSignature;

        lastThemeCatalogSignature = signature;
        lastObservedActiveThemeId = activeThemeId;

        if (activeThemeChanged && !applyingThemeInternally) {
            const activeTheme = snapshot.activeTheme
                || snapshot.themes?.find((theme) => theme.id === activeThemeId);
            publish({
                status: 'external',
                activeThemeId,
                activeThemeName: activeTheme?.name || activeThemeId || '',
                targetThemeId: activeThemeId,
                activationSource: 'external',
                matchedPath: '',
                ruleId: null,
                error: ''
            });
        }

        // A catalog/default change can invalidate a saved rule. Re-resolve even
        // after a manual selection so stale theme IDs always fall back safely.
        if (catalogChanged && state.trackPath) {
            syncTrack(state.trackPath, { force: true });
        } else if (catalogChanged && !applyingThemeInternally) {
            publishCurrentTheme(snapshot, 'external');
        }
    }

    function handleTrackChanged(payload) {
        const path = getPlaybackTrackPath(payload) || extractTrackPath(payload);
        if (path) syncTrack(path);
    }

    function handlePlaybackContext(event) {
        if (event?.type === 'trackChanged') handleTrackChanged(event.context);
        else if (event?.type === 'stopped') handleStopped(event.context);
    }

    function handleStopped(payload) {
        const reason = String(payload?.reason || '');
        if (reason === 'starting_another' || reason === 'shutting_down') return;
        syncTrack('');
    }

    function syncCurrentPlaybackTrack() {
        let currentPath = '';
        try {
            currentPath = getPlaybackTrackPath(getCurrentTrackPath());
        } catch (error) {
            console.error('[Theme Auto-Presets] Could not read the current playback context.', error);
        }
        return currentPath ? syncTrack(currentPath, { force: true }) : null;
    }

    function start() {
        if (started) {
            // HMR and repeated initialization must still re-apply the current rule.
            const resolved = syncCurrentPlaybackTrack();
            if (!resolved && state.status !== 'unavailable') {
                publishCurrentTheme(getThemeSnapshot(), 'initial');
            }
            return () => stop();
        }
        started = true;
        const initialSnapshot = getThemeSnapshot();
        lastThemeCatalogSignature = getThemeCatalogSignature(initialSnapshot);
        lastObservedActiveThemeId = initialSnapshot.activeThemeId || null;

        if (!isAvailable()) {
            // Playback automation may be unavailable, but manually selected
            // Theme Engine changes must still reach Windows Color Auto-Presets.
            unsubscribers.push(subscribeThemeUpdates(handleThemeServiceChanged));
            publishCurrentTheme(initialSnapshot, 'initial', 'unavailable');
            return () => stop();
        }
        const trackContextUnsubscribe = typeof subscribeTrackContext === 'function'
            ? subscribeTrackContext(handlePlaybackContext)
            : subscribeEvents === subscribePlaybackEvent
                ? subscribePlaybackTrackContext(handlePlaybackContext)
                : (() => {
                    const unsubscribeTrack = subscribeEvents('playback:trackChanged', handleTrackChanged);
                    const unsubscribeStopped = subscribeEvents('playback:stopped', handleStopped);
                    return () => {
                        unsubscribeStopped?.();
                        unsubscribeTrack?.();
                    };
                })();
        unsubscribers.push(
            trackContextUnsubscribe,
            subscribeThemeUpdates(handleThemeServiceChanged)
        );
        const resolved = syncCurrentPlaybackTrack();
        if (!resolved) publishCurrentTheme(initialSnapshot, 'initial');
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
        lastObservedActiveThemeId = null;
        applyingThemeInternally = false;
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

export function getEffectiveThemeAutoPresetSnapshot() {
    const snapshot = themeService.getSnapshot();
    const resolved = themeAutoPresetController.getState();
    const activeThemeId = String(resolved.activeThemeId || '').trim().toLowerCase();
    if (!activeThemeId || activeThemeId === snapshot.activeThemeId) return snapshot;

    const activeTheme = snapshot.themes?.find((theme) => theme.id === activeThemeId);
    if (!activeTheme) return snapshot;
    return { ...snapshot, activeThemeId, activeTheme };
}

export function subscribeThemeAutoPresetState(listener) {
    return themeAutoPresetController.subscribe(listener);
}

export function syncThemeAutoPresetTrack(path, options) {
    return themeAutoPresetController.syncTrack(path, options);
}
