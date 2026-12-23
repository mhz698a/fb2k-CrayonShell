import test from 'node:test';
import assert from 'node:assert/strict';
import {
    DEFAULT_PLAYLIST_DISPLAY_SETTINGS,
    TITLEBAR_INFRASTRUCTURE_CLASSIFICATION_OPTIONS,
    PLAYLIST_DISPLAY_SETTINGS_STORAGE_KEY,
    PLAYLIST_DISPLAY_TEMPLATE_FIELDS,
    normalizePlaylistDisplaySettings,
    readPlaylistDisplaySettings,
    writePlaylistDisplaySettings
} from './playlistDisplaySettings.js';

test('provides stable defaults for the two playlist lines', () => {
    assert.deepEqual(normalizePlaylistDisplaySettings(), DEFAULT_PLAYLIST_DISPLAY_SETTINGS);
});

test('documents the complete set of playlist template fields, including year and details', () => {
    const tokens = PLAYLIST_DISPLAY_TEMPLATE_FIELDS.map((field) => field.token);
    assert.deepEqual(tokens, [
        '{index}',
        '{details}',
        '{year}',
        '{filename}',
        '{filenameWithoutExtension}',
        '{title}',
        '{artist}',
        '{metadata}',
        '{duration}',
        '{path}',
        '{subsong}'
    ]);
});

test('normalizes each display template and removes control characters', () => {
    assert.deepEqual(normalizePlaylistDisplaySettings({
        firstLine: '  {index}\r\n :: {details} ',
        secondLine: 42
    }), {
        firstLine: '  {index}  :: {details} ',
        secondLine: DEFAULT_PLAYLIST_DISPLAY_SETTINGS.secondLine,
        titlebarInfrastructureClassification: 'subfolder'
    });
});

test('offers Architecture by default and an explicit Business map option', () => {
    assert.equal(DEFAULT_PLAYLIST_DISPLAY_SETTINGS.titlebarInfrastructureClassification, 'subfolder');
    assert.deepEqual(
        TITLEBAR_INFRASTRUCTURE_CLASSIFICATION_OPTIONS.map((option) => option.value),
        ['subfolder', 'subfolder-business', 'domain', 'superdomain']
    );
    assert.equal(
        normalizePlaylistDisplaySettings({
            titlebarInfrastructureClassification: 'subfolder-business'
        }).titlebarInfrastructureClassification,
        'subfolder-business'
    );
});

test('preserves dynamically loaded infrastructure classification property names', () => {
    const normalized = normalizePlaylistDisplaySettings({
        titlebarInfrastructureClassification: 'hyperdomian'
    });
    assert.equal(normalized.titlebarInfrastructureClassification, 'hyperdomian');

    const invalid = normalizePlaylistDisplaySettings({
        titlebarInfrastructureClassification: null
    });
    assert.equal(
        invalid.titlebarInfrastructureClassification,
        DEFAULT_PLAYLIST_DISPLAY_SETTINGS.titlebarInfrastructureClassification
    );
});

test('reads and writes persistent playlist display templates', () => {
    const values = new Map();
    const storage = {
        getItem: (key) => values.get(key) ?? null,
        setItem: (key, value) => values.set(key, value)
    };

    const written = writePlaylistDisplaySettings({
        firstLine: '{title}',
        secondLine: '{artist} · {duration}'
    }, storage);

    assert.deepEqual(written, {
        firstLine: '{title}',
        secondLine: '{artist} · {duration}',
        titlebarInfrastructureClassification: 'subfolder'
    });
    assert.equal(values.has(PLAYLIST_DISPLAY_SETTINGS_STORAGE_KEY), true);
    assert.deepEqual(readPlaylistDisplaySettings(storage), written);
});
