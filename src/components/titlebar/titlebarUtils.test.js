import assert from 'node:assert/strict';
import test from 'node:test';
import {
    CUSTOM_TITLEBAR_HEIGHT_CSS,
    CUSTOM_TITLEBAR_MAX_HEIGHT_PHYSICAL,
    CUSTOM_TITLEBAR_MIN_HEIGHT_PHYSICAL,
    getPhysicalTitlebarHeight,
    getTitlebarTrackFilename,
    getTitlebarWindowCaption,
    isStandaloneWindowMode,
    isTitlebarVideoTrack,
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
        track: { title: 'Canción anterior', path: 'E:\\\\Music\\\\old.flac' },
        year: 2026
    }), 'CrayonShell');
    assert.equal(getTitlebarWindowCaption({ playbackState: 'opening' }), 'CrayonShell');
    assert.equal(getTitlebarWindowCaption({ playbackState: 'playing' }), 'CrayonShell');
});

test('Playing y Paused muestran año, nombre de archivo, dominio y superdominio en una sola línea', () => {
    const track = {
        title: 'TITLE tag que debe ignorarse',
        artist: 'Example Artist',
        absolutePath: 'E:\\\\_Internal\\\\2026\\\\Album\\\\northern-lights.flac'
    };
    const resolution = {
        year: 2026,
        domain: 'manifiesto_de_dorothy',
        superdomain: 'redimere_de_dorothy'
    };
    const expected = '2026 · northern-lights · manifiesto_de_dorothy · redimere_de_dorothy';

    assert.equal(getTitlebarWindowCaption({
        playbackState: 'playing',
        track,
        year: 2026,
        resolution
    }), expected);
    assert.equal(getTitlebarWindowCaption({
        playbackState: 'paused',
        track,
        year: 2026,
        resolution
    }), expected);
});

test('el año y los dominios se muestran solo cuando están disponibles', () => {
    assert.equal(getTitlebarWindowCaption({
        playbackState: 'playing',
        track: { title: 'Untitled', path: 'D:\\\\Music\\\\track.flac' },
        year: 2024,
        resolution: null
    }), '2024 · track');
});

test('prefiere el nombre del archivo aunque exista una etiqueta TITLE', () => {
    const track = { title: 'Etiqueta TITLE incorrecta', absolutePath: 'E:\\\\Music\\\\song-file.mkv' };
    assert.equal(getTitlebarTrackFilename(track), 'song-file');
    assert.equal(getTitlebarWindowCaption({
        playbackState: 'playing',
        track
    }), 'song-file · [Video]');
});


test('mantiene todo el caption en una sola línea', () => {
    const caption = getTitlebarWindowCaption({
        playbackState: 'playing',
        track: { path: 'C:\\\\Music\\\\single-line.flac' },
        resolution: {
            domain: 'domain\nsubdomain',
            superdomain: 'superdomain'
        }
    });
    assert.equal(caption, 'single-line · domain subdomain · superdomain');
    assert.doesNotMatch(caption, /[\\r\\n]/);
});

test('identifica videos únicamente por las extensiones heredadas MP4 y MKV', () => {
    assert.equal(isTitlebarVideoTrack({ path: 'E:\\\\Video\\\\clip.MP4' }), true);
    assert.equal(isTitlebarVideoTrack({ path: 'E:\\\\Video\\\\clip.mkv' }), true);
    assert.equal(isTitlebarVideoTrack({ path: 'E:\\\\Audio\\\\clip.mp3' }), false);
    assert.equal(isTitlebarVideoTrack(null), false);
});

test('lee los estados maximizado y pantalla completa de eventos extensibles', () => {
    assert.equal(readMaximizedState({ maximized: true }), true);
    assert.equal(readMaximizedState({ isMaximized: false }), false);
    assert.equal(readMaximizedState({ focused: true }), null);
    assert.equal(readFullscreenState({ fullscreen: true }), true);
    assert.equal(readFullscreenState({ isFullscreen: false }), false);
    assert.equal(readFullscreenState({ maximized: true }), null);
});
