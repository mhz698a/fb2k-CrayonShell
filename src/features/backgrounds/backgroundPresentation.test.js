import test from 'node:test';
import assert from 'node:assert/strict';
import {
    DEFAULT_BACKGROUND_PRESENTATION,
    normalizeBackgroundImageSource,
    normalizeBackgroundPresentation
} from './backgroundPresentation.js';

test('background presentation uses readable defaults', () => {
    assert.deepEqual(normalizeBackgroundPresentation(), {
        enabled: true,
        fit: 'cover',
        position: { x: 50, y: 50 },
        opacity: 1,
        zoom: 1,
        activityPanelOpacity: 1,
        applyToActivityPanels: false,
        blur: 0,
        overlayOpacity: 0
    });
    assert.equal(DEFAULT_BACKGROUND_PRESENTATION.fit, 'cover');
    assert.equal(DEFAULT_BACKGROUND_PRESENTATION.enabled, true);
});

test('background presentation accepts contain and custom positioning', () => {
    assert.deepEqual(normalizeBackgroundPresentation({
        enabled: false,
        fit: 'contain',
        position: { x: 24, y: 78 },
        opacity: 0.8,
        zoom: 1.75,
        activityPanelOpacity: 0.56,
        applyToActivityPanels: true,
        blur: 4,
        overlayOpacity: 0.2
    }), {
        enabled: false,
        fit: 'contain',
        position: { x: 24, y: 78 },
        opacity: 0.8,
        zoom: 1.75,
        activityPanelOpacity: 0.56,
        applyToActivityPanels: true,
        blur: 4,
        overlayOpacity: 0.2
    });
});

test('invalid fit values fall back to cover', () => {
    assert.equal(normalizeBackgroundPresentation({ fit: 'stretch' }).fit, 'cover');
});

test('presentation values are clamped to supported limits', () => {
    assert.deepEqual(normalizeBackgroundPresentation({
        position: { x: -10, y: 120 },
        opacity: 4,
        zoom: 8,
        activityPanelOpacity: -1,
        blur: 80,
        overlayOpacity: 1
    }), {
        enabled: true,
        fit: 'cover',
        position: { x: 0, y: 100 },
        opacity: 1,
        zoom: 3,
        activityPanelOpacity: 0,
        applyToActivityPanels: false,
        blur: 12,
        overlayOpacity: 0.65
    });
});

test('non-numeric presentation values use safe defaults', () => {
    assert.deepEqual(normalizeBackgroundPresentation({
        position: { x: 'center', y: null },
        opacity: 'opaque',
        zoom: 'far',
        activityPanelOpacity: Number.NaN,
        blur: Number.NaN,
        overlayOpacity: {}
    }), {
        enabled: true,
        fit: 'cover',
        position: { x: 50, y: 50 },
        opacity: 1,
        zoom: 1,
        activityPanelOpacity: 1,
        applyToActivityPanels: false,
        blur: 0,
        overlayOpacity: 0
    });
});

test('only validated local image representations are accepted', () => {
    assert.equal(
        normalizeBackgroundImageSource('data:image/webp;base64,AAAA'),
        'data:image/webp;base64,AAAA'
    );
    assert.equal(normalizeBackgroundImageSource('blob:http://localhost/image-id').startsWith('blob:'), true);
    assert.equal(normalizeBackgroundImageSource('https://example.com/image.webp'), '');
    assert.equal(normalizeBackgroundImageSource('javascript:alert(1)'), '');
    assert.equal(normalizeBackgroundImageSource(''), '');
});


test('legacy in-memory presentation state defaults fields added in schema v2', () => {
    const legacyPresentation = normalizeBackgroundPresentation({
        enabled: true,
        fit: 'contain',
        position: { x: 42, y: 68 },
        opacity: 0.74,
        blur: 2,
        overlayOpacity: 0.16
    });

    assert.equal(legacyPresentation.zoom, 1);
    assert.equal(legacyPresentation.activityPanelOpacity, 1);
    assert.equal(legacyPresentation.applyToActivityPanels, false);
    assert.equal(Number.isFinite(Math.round(legacyPresentation.zoom * 100)), true);
    assert.equal(Number.isFinite(Math.round(legacyPresentation.activityPanelOpacity * 100)), true);
});
