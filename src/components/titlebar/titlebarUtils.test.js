import assert from 'node:assert/strict';
import test from 'node:test';
import {
    CUSTOM_TITLEBAR_HEIGHT_CSS,
    CUSTOM_TITLEBAR_MAX_HEIGHT_PHYSICAL,
    CUSTOM_TITLEBAR_MIN_HEIGHT_PHYSICAL,
    getPhysicalTitlebarHeight,
    getTitlebarWindowCaption,
    isStandaloneWindowMode,
    readFullscreenState,
    readMaximizedState
} from './titlebarUtils.js';

test('solo activa el marco personalizado en modo Standalone', () => {
    assert.equal(isStandaloneWindowMode({
        success: true,
        mode: 'standalone',
        panelMode: false
    }), true);
    assert.equal(isStandaloneWindowMode({
        success: true,
        mode: 'cui',
        panelMode: true
    }), false);
    assert.equal(isStandaloneWindowMode({
        success: true,
        mode: 'dui',
        panelMode: true
    }), false);
    assert.equal(isStandaloneWindowMode({
        success: false,
        mode: 'standalone',
        panelMode: false
    }), false);
});

test('calcula el alto físico del titlebar respetando los límites del host', () => {
    assert.equal(getPhysicalTitlebarHeight(1), CUSTOM_TITLEBAR_HEIGHT_CSS);
    assert.equal(getPhysicalTitlebarHeight(1.5), 51);
    assert.equal(getPhysicalTitlebarHeight(0), CUSTOM_TITLEBAR_HEIGHT_CSS);
    assert.equal(getPhysicalTitlebarHeight(10), CUSTOM_TITLEBAR_MAX_HEIGHT_PHYSICAL);
    assert.ok(getPhysicalTitlebarHeight(0.25) >= CUSTOM_TITLEBAR_MIN_HEIGHT_PHYSICAL);
});

test('Stopped siempre restaura el caption del producto', () => {
    assert.equal(getTitlebarWindowCaption({
        playbackState: 'stopped',
        formattedTrack: { year: '2026', filename: 'old', isVideo: true },
        folderClassification: '[old]'
    }), 'CrayonShell');
    assert.equal(getTitlebarWindowCaption({ playbackState: 'opening' }), 'CrayonShell');
});

test('Playing y Paused muestran los campos devueltos por Title Formatting', () => {
    const formattedTrack = {
        year: '2026',
        filename: 'northern-lights',
        folderName: '23. _d.rt',
        isVideo: false
    };
    const folderClassification = '[23. _live_domain_from_json.registrytheme]';
    const expected = '2026. northern-lights ' + folderClassification;

    assert.equal(getTitlebarWindowCaption({
        playbackState: 'playing',
        formattedTrack,
        folderClassification
    }), expected);
    assert.equal(getTitlebarWindowCaption({
        playbackState: 'paused',
        formattedTrack,
        folderClassification
    }), expected);
});

test('compone año, archivo, clasificación y Video en una sola cadena ordenada', () => {
    assert.equal(getTitlebarWindowCaption({
        playbackState: 'playing',
        formattedTrack: {
            year: '2026',
            filename: 'clip',
            folderName: '23. _d.rt',
            isVideo: true
        },
        folderClassification: '[23. _live_domain_from_json.registrytheme]'
    }), '2026. clip [23. _live_domain_from_json.registrytheme] [Video]');
});

test('conserva el año literal que entrega Title Formatting y omite clasificaciones sin marcador', () => {
    assert.equal(getTitlebarWindowCaption({
        playbackState: 'playing',
        formattedTrack: { year: '00', filename: 'track', isVideo: false }
    }), '00. track');
    assert.equal(getTitlebarWindowCaption({
        playbackState: 'playing',
        formattedTrack: { year: '', filename: 'track', isVideo: false }
    }), 'track');
});

test('produce un único texto en una línea y normaliza espacios en los campos recibidos', () => {
    const caption = getTitlebarWindowCaption({
        playbackState: 'playing',
        formattedTrack: { filename: 'single-line', isVideo: false },
        folderClassification: '[23_domain\nsubdomain.registrytheme]'
    });
    assert.equal(typeof caption, 'string');
    assert.equal(caption, 'single-line [23_domain subdomain.registrytheme]');
    assert.doesNotMatch(caption, /[\r\n]/);
    assert.doesNotMatch(caption, /\s{2,}/);
});

test('lee los estados maximizado y pantalla completa de eventos extensibles', () => {
    assert.equal(readMaximizedState({ maximized: true }), true);
    assert.equal(readMaximizedState({ isMaximized: false }), false);
    assert.equal(readMaximizedState({ focused: true }), null);
    assert.equal(readFullscreenState({ fullscreen: true }), true);
    assert.equal(readFullscreenState({ isFullscreen: false }), false);
    assert.equal(readFullscreenState({ maximized: true }), null);
});
