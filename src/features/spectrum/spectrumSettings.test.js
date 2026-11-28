import assert from 'node:assert/strict';
import test from 'node:test';
import {
    DEFAULT_SPECTRUM_SETTINGS,
    SPECTRUM_SETTINGS_STORAGE_KEY,
    normalizeSpectrumSettings,
    readSpectrumSettings,
    resolveSpectrumAppearance,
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

test('Spectrum mantiene la sincronización con el tema global desactivada por defecto', () => {
    assert.equal(DEFAULT_SPECTRUM_SETTINGS.syncThemeColors, false);
    assert.equal(normalizeSpectrumSettings({}).syncThemeColors, false);
    assert.equal(normalizeSpectrumSettings({ syncThemeColors: 'true' }).syncThemeColors, false);
    assert.equal(normalizeSpectrumSettings({ syncThemeColors: true }).syncThemeColors, true);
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
        surfaceBackground: '#080808',
        accentStrong: '#0969a8',
        accent: '#168de2',
        accentHover: '#239df2'
    });

    assert.deepEqual(appearance, {
        backgroundColor: '#080808',
        barColorStart: '#0969a8',
        barColorMid: '#168de2',
        barColorEnd: '#239df2'
    });
});

test('conserva los colores manuales cuando la sincronización está desactivada', () => {
    const settings = normalizeSpectrumSettings({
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
        syncThemeColors: true
    }, storage);

    assert.equal(saved.syncThemeColors, true);
    assert.ok(storage.getItem(SPECTRUM_SETTINGS_STORAGE_KEY));
    assert.equal(readSpectrumSettings(storage).syncThemeColors, true);
});
