import assert from 'node:assert/strict';
import test from 'node:test';
import {
    CUSTOM_TITLEBAR_HEIGHT_CSS,
    CUSTOM_TITLEBAR_MAX_HEIGHT_PHYSICAL,
    CUSTOM_TITLEBAR_MIN_HEIGHT_PHYSICAL,
    getPhysicalTitlebarHeight,
    getTitlebarFolderMarkerLabel,
    getTitlebarStructureLabel,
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

test('construye la etiqueta y el caption a partir de la clasificación Structure', () => {
    const resolution = {
        domain: 'manifiesto_de_dorothy',
        superdomain: 'redimere_de_dorothy',
        year: 2027
    };

    assert.equal(
        getTitlebarStructureLabel(resolution),
        'manifiesto_de_dorothy · redimere_de_dorothy · 2027'
    );
    assert.equal(
        getTitlebarWindowCaption(resolution),
        'CrayonShell — manifiesto_de_dorothy · redimere_de_dorothy · 2027'
    );
    assert.equal(getTitlebarStructureLabel(null), '');
    assert.equal(getTitlebarWindowCaption(null), 'CrayonShell');
});

test('incorpora los marcadores heredados al texto visible y al caption nativo', () => {
    const markers = [
        { type: 'superdomainbase.registrytheme' },
        { type: 'domainbase.registry' },
        { type: 'base.theme' }
    ];

    assert.equal(getTitlebarFolderMarkerLabel(markers[0]), 'Superdominio: Registro + tema');
    assert.equal(
        getTitlebarStructureLabel(null, markers),
        'Superdominio: Registro + tema · Dominio: Registro · Base: Tema'
    );
    assert.equal(
        getTitlebarWindowCaption(null, markers),
        'CrayonShell — Superdominio: Registro + tema · Dominio: Registro · Base: Tema'
    );
});

test('lee los estados maximizado y pantalla completa de eventos extensibles', () => {
    assert.equal(readMaximizedState({ maximized: true }), true);
    assert.equal(readMaximizedState({ isMaximized: false }), false);
    assert.equal(readMaximizedState({ focused: true }), null);
    assert.equal(readFullscreenState({ fullscreen: true }), true);
    assert.equal(readFullscreenState({ isFullscreen: false }), false);
    assert.equal(readFullscreenState({ maximized: true }), null);
});
