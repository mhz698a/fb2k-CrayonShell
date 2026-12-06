import assert from 'node:assert/strict';
import test from 'node:test';
import {
    DEFAULT_SPECTRUM_SETTINGS,
    SPECTRUM_SETTINGS_STORAGE_KEY,
    normalizeSpectrumSettings,
    readSpectrumSettings,
    resolveSpectrumAppearance,
    resolveSpectrumCanvasSettings,
    writeSpectrumSettings
} from './spectrumSettings.js';

function createStorage() {
    const values = new Map();
    return {
        getItem(key) {
            return values.get(key) ?? null;
        },
        setItem(key, value) {
            values.set(key, String(value));
        }
    };
}

test('Spectrum sincroniza con el tema global por defecto y conserva el modo manual explícito', () => {
    assert.equal(DEFAULT_SPECTRUM_SETTINGS.syncThemeColors, true);
    assert.equal(normalizeSpectrumSettings({}).syncThemeColors, true);
    assert.equal(normalizeSpectrumSettings({ syncThemeColors: false }).syncThemeColors, false);
    assert.equal(normalizeSpectrumSettings({ syncThemeColors: 'true' }).syncThemeColors, false);
    assert.equal(normalizeSpectrumSettings({ syncThemeColors: true }).syncThemeColors, true);
});

test('completa ajustes previos que todavía no contienen backgroundOpacity', () => {
    const legacySnapshot = { ...DEFAULT_SPECTRUM_SETTINGS };
    delete legacySnapshot.backgroundOpacity;

    const normalized = normalizeSpectrumSettings(legacySnapshot);
    assert.equal(normalized.backgroundOpacity, 1);
    assert.equal(Number.isFinite(normalized.backgroundOpacity), true);
});

test('normaliza la opacidad independiente del fondo Spectrum entre 0 y 100 por ciento', () => {
    assert.equal(DEFAULT_SPECTRUM_SETTINGS.backgroundOpacity, 1);
    assert.equal(normalizeSpectrumSettings({}).backgroundOpacity, 1);
    assert.equal(normalizeSpectrumSettings({ backgroundOpacity: 0.35 }).backgroundOpacity, 0.35);
    assert.equal(normalizeSpectrumSettings({ backgroundOpacity: 0 }).backgroundOpacity, 0);
    assert.equal(normalizeSpectrumSettings({ backgroundOpacity: -1 }).backgroundOpacity, 0);
    assert.equal(normalizeSpectrumSettings({ backgroundOpacity: 2 }).backgroundOpacity, 1);
    assert.equal(normalizeSpectrumSettings({ backgroundOpacity: 'invalid' }).backgroundOpacity, 1);
});

test('el Spectrum principal refleja la presentación borrador sin modificar el análisis de audio activo', () => {
    const current = normalizeSpectrumSettings({
        ...DEFAULT_SPECTRUM_SETTINGS,
        output: 'bins',
        channels: 'stereo',
        fftSize: 8192,
        backgroundOpacity: 1,
        backgroundColor: '#101418'
    });
    const draft = normalizeSpectrumSettings({
        ...current,
        output: 'bands',
        bands: 48,
        backgroundOpacity: 0.25,
        backgroundColor: '#334455',
        barColorStart: '#112233',
        barColorMid: '#445566',
        barColorEnd: '#778899'
    });

    const displayed = resolveSpectrumCanvasSettings(current, draft, true);
    assert.equal(displayed.output, 'bins');
    assert.equal(displayed.channels, 'stereo');
    assert.equal(displayed.fftSize, 8192);
    assert.equal(displayed.backgroundOpacity, 0.25);
    assert.equal(displayed.backgroundColor, '#334455');
    assert.equal(displayed.barColorStart, '#112233');
    assert.equal(displayed.barColorMid, '#445566');
    assert.equal(displayed.barColorEnd, '#778899');

    const restored = resolveSpectrumCanvasSettings(current, draft, false);
    assert.equal(restored.backgroundOpacity, 1);
    assert.equal(restored.backgroundColor, '#101418');
});

test('resuelve la paleta del tema activo cuando la sincronización está activada', () => {
    const settings = normalizeSpectrumSettings({
        syncThemeColors: true,
        backgroundColor: '#101418',
        barColorStart: '#1477b8',
        barColorMid: '#29a9d8',
        barColorEnd: '#79d7e8'
    });
    const appearance = resolveSpectrumAppearance(settings, {
        spectrumBackground: '#05070a',
        spectrumBarColorStart: '#0a5c94',
        spectrumBarColorMid: '#1485ba',
        spectrumBarColorEnd: '#45c9e8'
    });

    assert.deepEqual(appearance, {
        backgroundColor: '#05070a',
        barColorStart: '#0a5c94',
        barColorMid: '#1485ba',
        barColorEnd: '#45c9e8'
    });
});

test('conserva los colores manuales cuando la sincronización está desactivada', () => {
    const settings = normalizeSpectrumSettings({
        syncThemeColors: false,
        backgroundColor: '#101418',
        barColorStart: '#1477b8',
        barColorMid: '#29a9d8',
        barColorEnd: '#79d7e8'
    });
    const appearance = resolveSpectrumAppearance(settings, {
        surfaceBackground: '#ffffff',
        accentStrong: '#000000',
        accent: '#ff0000',
        accentHover: '#00ff00'
    });

    assert.deepEqual(appearance, {
        backgroundColor: '#101418',
        barColorStart: '#1477b8',
        barColorMid: '#29a9d8',
        barColorEnd: '#79d7e8'
    });
});

test('usa los colores manuales como fallback si un token de tema no está disponible', () => {
    const settings = normalizeSpectrumSettings({
        syncThemeColors: true,
        backgroundColor: '#101418',
        barColorStart: '#1477b8',
        barColorMid: '#29a9d8',
        barColorEnd: '#79d7e8'
    });
    const appearance = resolveSpectrumAppearance(settings, {
        surfaceBackground: '',
        accentStrong: '#0969a8',
        accent: 'blue',
        accentHover: '#239df2'
    });

    assert.deepEqual(appearance, {
        backgroundColor: '#101418',
        barColorStart: '#0969a8',
        barColorMid: '#29a9d8',
        barColorEnd: '#239df2'
    });
});

test('persiste y restaura la preferencia de sincronización de colores', () => {
    const storage = createStorage();
    const saved = writeSpectrumSettings({
        ...DEFAULT_SPECTRUM_SETTINGS,
        syncThemeColors: true,
        backgroundOpacity: 0.37
    }, storage);

    assert.equal(saved.syncThemeColors, true);
    assert.equal(saved.backgroundOpacity, 0.37);
    assert.ok(storage.getItem(SPECTRUM_SETTINGS_STORAGE_KEY));
    assert.equal(readSpectrumSettings(storage).syncThemeColors, true);
    assert.equal(readSpectrumSettings(storage).backgroundOpacity, 0.37);
});


test('Spectrum acepta rgba, hsl y alpha de los tokens de temas personalizados', () => {
    const settings = normalizeSpectrumSettings({
        syncThemeColors: true,
        backgroundColor: '#101418',
        barColorStart: '#1477b8',
        barColorMid: '#29a9d8',
        barColorEnd: '#79d7e8'
    });
    const appearance = resolveSpectrumAppearance(settings, {
        surfaceBackground: 'rgba(12, 18, 24, .92)',
        accentStrong: 'hsl(205, 82%, 42%)',
        accent: 'hsla(195, 75%, 52%, .88)',
        accentHover: '#239df2'
    });

    assert.deepEqual(appearance, {
        backgroundColor: 'rgba(12, 18, 24, .92)',
        barColorStart: 'hsl(205, 82%, 42%)',
        barColorMid: 'hsla(195, 75%, 52%, .88)',
        barColorEnd: '#239df2'
    });
});

test('Spectrum rechaza nombres CSS arbitrarios y usa los colores manuales como fallback', () => {
    const settings = normalizeSpectrumSettings({
        syncThemeColors: true,
        backgroundColor: '#101418',
        barColorStart: '#1477b8',
        barColorMid: '#29a9d8',
        barColorEnd: '#79d7e8'
    });
    const appearance = resolveSpectrumAppearance(settings, {
        surfaceBackground: 'not-a-color',
        accentStrong: 'var(--external-color)',
        accent: 'blue',
        accentHover: 'url(data:image/svg+xml,evil)'
    });

    assert.deepEqual(appearance, {
        backgroundColor: '#101418',
        barColorStart: '#1477b8',
        barColorMid: '#29a9d8',
        barColorEnd: '#79d7e8'
    });
});
