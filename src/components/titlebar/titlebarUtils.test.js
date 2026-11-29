import assert from 'node:assert/strict';
import test from 'node:test';
import {
    CUSTOM_TITLEBAR_HEIGHT_CSS,
    CUSTOM_TITLEBAR_MAX_HEIGHT_PHYSICAL,
    CUSTOM_TITLEBAR_MIN_HEIGHT_PHYSICAL,
    getPhysicalTitlebarHeight,
    getTitlebarTrackFilename,
    getTitlebarTrackFolderName,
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

test('Playing y Paused muestran año, archivo y clasificación resuelta de la carpeta inmediata', () => {
    const track = {
        title: 'TITLE tag que debe ignorarse',
        artist: 'Example Artist',
        absolutePath: 'E:\\\\_Internal\\\\2026\\\\23. _d.rt\\\\northern-lights.flac'
    };
    const folderClassification = '[23. _manifiesto_de_dorothy.registrytheme]';
    const expected = '2026. northern-lights ' + folderClassification;

    assert.equal(getTitlebarWindowCaption({
        playbackState: 'playing',
        track,
        year: 2026,
        folderClassification
    }), expected);
    assert.equal(getTitlebarWindowCaption({
        playbackState: 'paused',
        track,
        year: 2026,
        folderClassification
    }), expected);
    assert.equal(getTitlebarTrackFolderName(track), '23. _d.rt');
});

test('mantiene vídeo y resolución en el mismo caption, en el orden del script CUI', () => {
    assert.equal(getTitlebarWindowCaption({
        playbackState: 'playing',
        track: { path: 'E:\\\\_Internal\\\\2026\\\\23. _d.rt\\\\clip.mkv' },
        year: 2026,
        folderClassification: '[23. _manifiesto_de_dorothy.registrytheme]'
    }), '2026. clip [Video] [23. _manifiesto_de_dorothy.registrytheme]');
});

test('el año mantiene el punto final y se omite la clasificación si no hay marcador', () => {
    assert.equal(getTitlebarWindowCaption({
        playbackState: 'playing',
        track: { title: 'Untitled', path: 'D:\\\\Music\\\\track.flac' },
        year: 2024,
        resolution: null
    }), '2024. track');
});

test('prefiere el nombre del archivo aunque exista una etiqueta TITLE', () => {
    const track = { title: 'Etiqueta TITLE incorrecta', absolutePath: 'E:\\\\Music\\\\song-file.mkv' };
    assert.equal(getTitlebarTrackFilename(track), 'song-file');
    assert.equal(getTitlebarWindowCaption({
        playbackState: 'playing',
        track
    }), 'song-file [Video]');
});


test('mantiene el caption en una línea y conserva visible la clasificación', () => {
    const caption = getTitlebarWindowCaption({
        playbackState: 'playing',
        track: { path: 'C:\\\\Music\\\\single-line.flac' },
        folderClassification: '[23_domain\nsubdomain.registrytheme]'
    });
    assert.equal(caption, 'single-line [23_domain subdomain.registrytheme]');
    assert.doesNotMatch(caption, /[\r\n]/);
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
