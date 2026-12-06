import { normalizeSpectrumSettings } from './spectrumSettings.js';

function createPreviewSeries(settings, timeSeconds, phaseOffset = 0) {
    const count = settings.output === 'bands'
        ? settings.bands
        : Math.max(16, Math.min(128, Math.floor(settings.fftSize / 128)));
    const motionSpeed = 0.75 + settings.fps / 60;
    const motionDepth = 0.04 + (1 - settings.decay) * 1.35;
    const sensitivity = settings.sensitivity / 1.5;

    return Array.from({ length: count }, (_, index) => {
        const position = (index + 0.5) / count;
        const lowPeak = 0.62 * Math.exp(-Math.pow((position - 0.16) / 0.15, 2));
        const midPeak = 0.48 * Math.exp(-Math.pow((position - 0.48) / 0.2, 2));
        const highPeak = 0.34 * Math.exp(-Math.pow((position - 0.82) / 0.11, 2));
        const detail = 0.055 + 0.035 * Math.sin(index * 0.91 + phaseOffset);
        const envelope = lowPeak + midPeak + highPeak + detail;
        const movement = 0.86 + motionDepth * Math.sin(
            timeSeconds * motionSpeed * 2.2 + index * 0.29 + phaseOffset
        );
        const value = envelope * movement * sensitivity;
        return Math.max(0.015, Math.min(1, Number.isFinite(value) ? value : 0.015));
    });
}

/**
 * Creates a deterministic synthetic signal for the settings preview.
 * It does not use playback data or subscribe to the host audio stream.
 */
export function createSpectrumPreviewFrame(value, timeSeconds = 0) {
    const settings = normalizeSpectrumSettings(value);
    const time = Number.isFinite(Number(timeSeconds)) ? Number(timeSeconds) : 0;
    const left = createPreviewSeries(settings, time);
    if (settings.output === 'bins' && settings.channels === 'stereo') {
        return {
            left,
            right: createPreviewSeries(settings, time, 0.82)
        };
    }
    return left;
}
