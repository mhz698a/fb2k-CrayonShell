import test from 'node:test';
import assert from 'node:assert/strict';
import {
    SPOTLIGHT_RESULT_WINDOW_SIZE,
    formatSpotlightDuration,
    formatGlobalSpotlightTitle,
    getGlobalSpotlightLocationLabel,
    formatGlobalSpotlightMetadata,
    getGlobalSpotlightResultKey,
    getNextSpotlightActiveIndex,
    getSpotlightScopeFromHorizontalArrow
} from './spotlightPresentation.js';

test('Spotlight keeps a bounded visible result window', () => {
    assert.equal(SPOTLIGHT_RESULT_WINDOW_SIZE, 80);
});

test('formats durations as mm:ss and h:mm:ss', () => {
    assert.equal(formatSpotlightDuration(65), '1:05');
    assert.equal(formatSpotlightDuration(3661), '1:01:01');
    assert.equal(formatSpotlightDuration(0), '—');
    assert.equal(formatSpotlightDuration(Number.NaN), '—');
});

test('uses a filename when a global result has no title', () => {
    assert.equal(
        formatGlobalSpotlightTitle({ path: 'E:\\Music\\track.flac' }),
        'track.flac'
    );
    assert.equal(formatGlobalSpotlightTitle({ title: 'Song' }), 'Song');
});

test('shows year and subfolder for Yearbook results', () => {
    assert.equal(
        getGlobalSpotlightLocationLabel({
            location: {
                kind: 'yearbook',
                yearLabel: '2024',
                subfolderLabel: '05. Example'
            }
        }),
        'Yearbook · 2024 · 05. Example'
    );
});

test('shows the containing directory for results outside Yearbook', () => {
    assert.equal(
        getGlobalSpotlightLocationLabel({ path: 'E:\\Music\\Artist\\track.flac' }),
        'E:\\Music\\Artist'
    );
    assert.equal(
        getGlobalSpotlightLocationLabel({ path: 'track.flac' }),
        'Fuera de Yearbook'
    );
});

test('includes artist, album and duration to disambiguate equal titles', () => {
    assert.equal(
        formatGlobalSpotlightMetadata({
            artist: 'Artist',
            album: 'Album',
            duration: 125
        }),
        'Artist · Album · 2:05'
    );
    assert.equal(
        formatGlobalSpotlightMetadata({}),
        'Artista desconocido · Álbum desconocido · —'
    );
});

test('distinguishes subsongs while preserving the native handle identity', () => {
    assert.equal(
        getGlobalSpotlightResultKey({ handle: 'native-handle', subsong: 2 }),
        'native-handle::2'
    );
    assert.notEqual(
        getGlobalSpotlightResultKey({ handle: 'native-handle', subsong: 1 }),
        getGlobalSpotlightResultKey({ handle: 'native-handle', subsong: 2 })
    );
});

test('moves the Spotlight active row with bounded Up and Down navigation', () => {
    assert.equal(getNextSpotlightActiveIndex(0, 1, 3), 1);
    assert.equal(getNextSpotlightActiveIndex(1, 1, 3), 2);
    assert.equal(getNextSpotlightActiveIndex(2, 1, 3), 2);
    assert.equal(getNextSpotlightActiveIndex(2, -1, 3), 1);
    assert.equal(getNextSpotlightActiveIndex(0, -1, 3), 0);
    assert.equal(getNextSpotlightActiveIndex(0, 1, 0), 0);
});

test('switches Spotlight scopes with horizontal arrows from search caret boundaries', () => {
    assert.equal(
        getSpotlightScopeFromHorizontalArrow('library', 'ArrowRight', {
            isSearchInput: true,
            selectionStart: 4,
            selectionEnd: 4,
            valueLength: 4
        }),
        'playlist'
    );
    assert.equal(
        getSpotlightScopeFromHorizontalArrow('playlist', 'ArrowLeft', {
            isSearchInput: true,
            selectionStart: 0,
            selectionEnd: 0,
            valueLength: 4
        }),
        'library'
    );
    assert.equal(
        getSpotlightScopeFromHorizontalArrow('library', 'ArrowLeft', {
            isSearchInput: true,
            selectionStart: 0,
            selectionEnd: 0,
            valueLength: 4
        }),
        null
    );
    assert.equal(
        getSpotlightScopeFromHorizontalArrow('playlist', 'ArrowRight', {
            isSearchInput: true,
            selectionStart: 4,
            selectionEnd: 4,
            valueLength: 4
        }),
        null
    );
});

test('preserves horizontal caret movement when text is not at a boundary or selected', () => {
    assert.equal(
        getSpotlightScopeFromHorizontalArrow('library', 'ArrowLeft', {
            isSearchInput: true,
            selectionStart: 2,
            selectionEnd: 2,
            valueLength: 5
        }),
        null
    );
    assert.equal(
        getSpotlightScopeFromHorizontalArrow('library', 'ArrowRight', {
            isSearchInput: true,
            selectionStart: 1,
            selectionEnd: 4,
            valueLength: 5
        }),
        null
    );
    assert.equal(
        getSpotlightScopeFromHorizontalArrow('library', 'ArrowRight'),
        'playlist'
    );
});
