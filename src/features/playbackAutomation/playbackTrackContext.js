import { getFooSdk } from '../../services/fooSdk.js';

function hasNativePlaybackBridge() {
    return typeof window !== 'undefined'
        && Boolean(window.fb2k)
        && typeof window.fb2k.invoke === 'function';
}

function subscribeNativeEvent(eventName, handler) {
    if (!hasNativePlaybackBridge()) return () => {};

    let sdk;
    try {
        sdk = getFooSdk();
    } catch (error) {
        console.error('[PlaybackTrackContext] Could not access playback events.', error);
        return () => {};
    }

    if (typeof sdk?.on !== 'function') return () => {};
    const unsubscribe = sdk.on(eventName, handler);
    if (typeof unsubscribe === 'function') return unsubscribe;

    return () => {
        if (typeof sdk.off === 'function') sdk.off(eventName, handler);
    };
}

export function getPlaybackTrackPath(value) {
    if (typeof value === 'string') return value.trim();
    if (!value || typeof value !== 'object') return '';

    const track = value.track && typeof value.track === 'object'
        ? value.track
        : value.currentTrack && typeof value.currentTrack === 'object'
            ? value.currentTrack
            : value;

    return String(track.absolutePath || track.path || value.absolutePath || value.path || '').trim();
}


export function shouldPublishPlaybackTrackChange({
    currentPath = '',
    previousPath = '',
    currentSubsong = null,
    previousSubsong = null,
    playbackState = 'stopped',
    previousPlaybackState = 'stopped'
} = {}) {
    const path = String(currentPath || '').trim();
    const previous = String(previousPath || '').trim();
    if (!path || playbackState === 'stopped') return false;

    const trackChanged = path !== previous
        || Number(currentSubsong ?? 0) !== Number(previousSubsong ?? 0);
    const startedFromStopped = previousPlaybackState === 'stopped'
        && (playbackState === 'playing' || playbackState === 'opening');
    return trackChanged || startedFromStopped;
}

export function createPlaybackTrackContext(value, metadata = {}) {
    const sourceValue = value && typeof value === 'object' ? value : {};
    const path = getPlaybackTrackPath(value);
    const track = sourceValue.track && typeof sourceValue.track === 'object'
        ? sourceValue.track
        : sourceValue.currentTrack && typeof sourceValue.currentTrack === 'object'
            ? sourceValue.currentTrack
            : sourceValue;
    const rawSubsong = track.subsong ?? sourceValue.subsong;
    const suffix = String(track.handle || track.path || path).match(/\\|subsong:(\\d+)$/i);
    const parsedSubsong = rawSubsong === undefined || rawSubsong === null
        ? suffix ? Number(suffix[1]) : null
        : Number(rawSubsong);
    const subsong = Number.isSafeInteger(parsedSubsong) && parsedSubsong >= 0
        ? parsedSubsong
        : null;
    const sequence = Number(metadata.sequence ?? sourceValue.sequence);

    return Object.freeze({
        path,
        subsong,
        source: String(metadata.source || sourceValue.source || 'unknown'),
        sequence: Number.isSafeInteger(sequence) && sequence >= 0 ? sequence : null,
        reason: String(metadata.reason || sourceValue.reason || ''),
        receivedAt: String(metadata.receivedAt || new Date().toISOString())
    });
}

/**
 * Shares one immutable playback-path context between independent automation
 * controllers. Subscribers are isolated: a failure in one controller never
 * prevents the other controller from receiving the same track event.
 */
export function createPlaybackTrackContextService({
    subscribeEvents = subscribeNativeEvent,
    isAvailable = hasNativePlaybackBridge
} = {}) {
    const listeners = new Set();
    const unsubscribers = [];
    let started = false;
    let sequence = 0;
    let currentContext = createPlaybackTrackContext('', { source: 'idle' });

    function emit(event) {
        for (const listener of listeners) {
            try {
                listener(event);
            } catch (error) {
                console.error('[PlaybackTrackContext] Subscriber failed.', error);
            }
        }
        return event;
    }

    function publishTrackChanged(value, metadata = {}) {
        const context = createPlaybackTrackContext(value, {
            ...metadata,
            sequence: ++sequence
        });
        if (!context.path) return null;
        currentContext = context;
        return emit(Object.freeze({
            type: 'trackChanged',
            context
        }));
    }

    function publishStopped(value = {}, metadata = {}) {
        const reason = String(metadata.reason || value?.reason || '');
        const context = createPlaybackTrackContext('', {
            ...metadata,
            reason,
            sequence: ++sequence
        });
        currentContext = context;
        return emit(Object.freeze({
            type: 'stopped',
            context
        }));
    }

    function handleNativeTrackChanged(payload) {
        publishTrackChanged(payload, { source: 'native' });
    }

    function handleNativeStopped(payload) {
        publishStopped(payload, { source: 'native' });
    }

    function start() {
        if (started || !isAvailable()) return () => stop();
        started = true;
        unsubscribers.push(
            subscribeEvents('playback:trackChanged', handleNativeTrackChanged),
            subscribeEvents('playback:stopped', handleNativeStopped)
        );
        return () => stop();
    }

    function stop() {
        while (unsubscribers.length) {
            try {
                unsubscribers.pop()?.();
            } catch {
                // Continue disposing the remaining native listeners.
            }
        }
        started = false;
    }

    function subscribe(listener) {
        if (typeof listener !== 'function') {
            throw new TypeError('El suscriptor del contexto de reproducción debe ser una función.');
        }
        listeners.add(listener);
        if (listeners.size === 1) start();
        return () => {
            listeners.delete(listener);
            if (listeners.size === 0) stop();
        };
    }

    return Object.freeze({
        start,
        stop,
        subscribe,
        publishTrackChanged,
        publishStopped,
        getSnapshot: () => currentContext
    });
}

export const playbackTrackContextService = createPlaybackTrackContextService();

export function subscribePlaybackTrackContext(listener) {
    return playbackTrackContextService.subscribe(listener);
}

export function publishPlaybackTrackChanged(value, metadata) {
    return playbackTrackContextService.publishTrackChanged(value, metadata);
}

export function publishPlaybackStopped(value, metadata) {
    return playbackTrackContextService.publishStopped(value, metadata);
}

export function getPlaybackTrackContext() {
    return playbackTrackContextService.getSnapshot();
}
