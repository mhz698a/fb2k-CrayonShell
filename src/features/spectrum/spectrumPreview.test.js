import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_SPECTRUM_SETTINGS } from './spectrumSettings.js';
import { createSpectrumPreviewFrame } from './spectrumPreview.js';

test('crea una señal de previsualización de bandas sin depender de playback', () => {
    const frame = createSpectrumPreviewFrame({
        ...DEFAULT_SPECTRUM_SETTINGS,
        bands: 48
    }, 1.25);

    assert.equal(frame.length, 48);
    assert.ok(frame.every((value) => Number.isFinite(value) && value >= 0 && value <= 1));
});

test('crea dos canales sintéticos cuando la salida FFT está configurada en estéreo', () => {
    const frame = createSpectrumPreviewFrame({
        ...DEFAULT_SPECTRUM_SETTINGS,
        output: 'bins',
        channels: 'stereo',
        fftSize: 4096
    }, 0.5);

    assert.ok(Array.isArray(frame.left));
    assert.ok(Array.isArray(frame.right));
    assert.equal(frame.left.length, 32);
    assert.equal(frame.right.length, 32);
    assert.notDeepEqual(frame.left, frame.right);
});

test('la señal de previsualización evoluciona con el tiempo sin datos del reproductor', () => {
    const settings = {
        ...DEFAULT_SPECTRUM_SETTINGS,
        decay: 0.8
    };
    const first = createSpectrumPreviewFrame(settings, 0);
    const second = createSpectrumPreviewFrame(settings, 1.2);

    assert.equal(first.length, second.length);
    assert.notDeepEqual(first, second);
});

test('mantiene los valores de la señal dentro del rango de dibujo', () => {
    const frame = createSpectrumPreviewFrame({
        ...DEFAULT_SPECTRUM_SETTINGS,
        sensitivity: 3
    }, 25);

    assert.ok(frame.every((value) => Number.isFinite(value) && value >= 0 && value <= 1));
});
