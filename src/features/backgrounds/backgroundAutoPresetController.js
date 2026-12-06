import {
    getPlaybackTrackContext,
    getPlaybackTrackPath,
    subscribePlaybackTrackContext
} from '../playbackAutomation/playbackTrackContext.js';
import { themeService } from '../theme/index.js';
import { toBackgroundLibraryImageReference } from '../theme/themePresets.js';
import { backgroundImageService } from './backgroundImageService.js';
import { backgroundAutoPresetService } from './backgroundAutoPresetService.js';

function getTrackSubsong(value) {
    const track = value?.track && typeof value.track === 'object' ? value.track
        : value?.currentTrack && typeof value.currentTrack === 'object' ? value.currentTrack : value;
    const raw = track && typeof track === 'object' ? track.subsong : undefined;
    if (raw !== undefined && raw !== null && Number.isSafeInteger(Number(raw)) && Number(raw) >= 0) {
        return Number(raw);
    }
    const suffix = String(track?.handle || track?.path || '').match(/\|subsong:(\d+)$/i);
    return suffix ? Number(suffix[1]) : 0;
}

export function createBackgroundAutoPresetController({
    imageService = backgroundImageService,
    autoPresetService = backgroundAutoPresetService,
    getThemeSnapshot = () => themeService.getSnapshot(),
    subscribeThemeUpdates = (listener) => themeService.subscribe(listener),
    subscribePlayback = subscribePlaybackTrackContext
} = {}) {
    let state = {
        status: 'idle',
        imageSource: '',
        imageReference: '',
        source: 'neutral',
        trackPath: '',
        subsong: 0,
        matchedPath: '',
        ruleId: null,
        error: '',
        updatedAt: null
    };
    let currentTrack = { path: '', subsong: 0 };
    let started = false;
    let requestSequence = 0;
    const listeners = new Set();
    const unsubscribers = [];

    function publish(patch) {
        state = { ...state, ...patch, updatedAt: new Date().toISOString() };
        for (const listener of listeners) {
            try {
                listener({ ...state });
            } catch (error) {
                console.error('[BackgroundAutoPresets] Error notificando un cambio.', error);
            }
        }
        return { ...state };
    }

    function getSnapshot() {
        return { ...state };
    }

    function subscribe(listener) {
        if (typeof listener !== 'function') {
            throw new TypeError('El suscriptor de Background Auto-Presets debe ser una función.');
        }
        listeners.add(listener);
        listener(getSnapshot());
        return () => listeners.delete(listener);
    }

    async function syncTrack(trackValue = currentTrack) {
        currentTrack = {
            path: getPlaybackTrackPath(trackValue),
            subsong: getTrackSubsong(trackValue)
        };
        const request = ++requestSequence;

        try {
            await autoPresetService.initialize();
            if (request !== requestSequence) return { stale: true };

            const theme = getThemeSnapshot() || {};
            const activeTheme = theme.activeTheme || {};
            let activeThemeImage = '';
            try {
                activeThemeImage = toBackgroundLibraryImageReference(activeTheme.backgroundImage);
            } catch (error) {
                console.warn('[BackgroundAutoPresets] La referencia de fondo del tema no es válida.',
                    error?.message || error);
            }
            const resolved = autoPresetService.resolve(currentTrack, {
                activeThemeId: theme.activeThemeId,
                activeThemeImage
            });
            const errors = [];

            for (const candidate of resolved.candidates) {
                try {
                    const imageSource = await imageService.loadImageDataUrl(candidate.reference);
                    if (request !== requestSequence) return { stale: true };
                    return publish({
                        status: 'active',
                        imageSource,
                        imageReference: candidate.reference,
                        source: candidate.source,
                        trackPath: currentTrack.path,
                        subsong: currentTrack.subsong,
                        matchedPath: candidate.matchedPath,
                        ruleId: candidate.ruleId,
                        error: errors.join(' | ')
                    });
                } catch (error) {
                    errors.push(candidate.source + ': ' + (error?.message || String(error)));
                }
            }

            if (request !== requestSequence) return { stale: true };
            return publish({
                status: 'neutral',
                imageSource: '',
                imageReference: '',
                source: 'neutral',
                trackPath: currentTrack.path,
                subsong: currentTrack.subsong,
                matchedPath: '',
                ruleId: null,
                error: errors.join(' | ')
            });
        } catch (error) {
            if (request !== requestSequence) return { stale: true };
            return publish({
                status: 'error',
                imageSource: '',
                imageReference: '',
                source: 'neutral',
                trackPath: currentTrack.path,
                subsong: currentTrack.subsong,
                matchedPath: '',
                ruleId: null,
                error: error?.message || String(error)
            });
        }
    }

    function handlePlaybackContext(event) {
        if (event?.type === 'trackChanged') void syncTrack(event.context);
        else if (event?.type === 'stopped') void syncTrack('');
    }

    function refreshCurrentTrack() {
        void syncTrack(currentTrack);
    }

    function start(initialTrack = null) {
        if (started) return () => stop();
        started = true;

        if (initialTrack) {
            currentTrack = {
                path: getPlaybackTrackPath(initialTrack),
                subsong: getTrackSubsong(initialTrack)
            };
        }

        try {
            unsubscribers.push(subscribePlayback(handlePlaybackContext));
            unsubscribers.push(subscribeThemeUpdates(refreshCurrentTrack));
            unsubscribers.push(autoPresetService.subscribe(refreshCurrentTrack));
        } catch (error) {
            publish({ status: 'error', error: error?.message || String(error) });
        }

        void autoPresetService.initialize()
            .then(() => {
                const latestContext = getPlaybackTrackContext();
                const startingTrack = latestContext?.path ? latestContext : currentTrack;
                return syncTrack(startingTrack);
            })
            .catch((error) => {
                publish({
                    status: 'error',
                    imageSource: '',
                    imageReference: '',
                    source: 'neutral',
                    error: error?.message || String(error)
                });
            });

        return () => stop();
    }

    function stop() {
        requestSequence += 1;
        while (unsubscribers.length) {
            try {
                unsubscribers.pop()?.();
            } catch {
                // Continue disposing the remaining subscriptions.
            }
        }
        started = false;
    }

    return Object.freeze({ start, stop, syncTrack, getSnapshot, subscribe });
}

export const backgroundAutoPresetController = createBackgroundAutoPresetController();

export function startBackgroundAutoPresetController(initialTrack) {
    return backgroundAutoPresetController.start(initialTrack);
}
