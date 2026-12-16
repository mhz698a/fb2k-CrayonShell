import test from 'node:test';
import assert from 'node:assert/strict';
import {
    DEFAULT_WINDOWS_WALLPAPER_SETTINGS,
    normalizeWindowsWallpaperSettings
} from './windowsWallpaperSettings.js';

test('keeps restore as the default wallpaper fallback', () => {
    assert.equal(DEFAULT_WINDOWS_WALLPAPER_SETTINGS.fallbackMode, 'restore');
    assert.equal(normalizeWindowsWallpaperSettings({}).fallbackMode, 'restore');
});

test('accepts the Accent rule as a wallpaper fallback without changing the saved solid color', () => {
    const settings = normalizeWindowsWallpaperSettings({
        enabled: true,
        fallbackMode: 'accent',
        fallbackColor: '#123456'
    });

    assert.equal(settings.fallbackMode, 'accent');
    assert.equal(settings.fallbackColor, '#123456');
});

test('continues to normalize existing solid and restore fallback settings', () => {
    assert.equal(normalizeWindowsWallpaperSettings({ fallbackMode: 'solid' }).fallbackMode, 'solid');
    assert.equal(normalizeWindowsWallpaperSettings({ fallbackMode: 'restore' }).fallbackMode, 'restore');
    assert.equal(normalizeWindowsWallpaperSettings({ fallbackMode: 'unknown' }).fallbackMode, 'restore');
});
