test('expone los campos de códec de vídeo y contenedor por separado', () => {
    assert.equal(TRACK_PROPERTY_FORMATS.codec, '%codec%');
    assert.equal(TRACK_PROPERTY_FORMATS.videoCodec, '%video_codec%');
    assert.equal(TRACK_PROPERTY_FORMATS.container, '%container%');

    const video = TRACK_PROPERTY_GROUPS.find((group) => group.id === 'video');
    assert.ok(video);
    assert.ok(video.fields.some(([label, key]) => label === 'Códec de vídeo' && key === 'videoCodec'));
    assert.ok(video.fields.some(([label, key]) => label === 'Contenedor' && key === 'container'));
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {
    TRACK_PROPERTY_FORMATS,
    TRACK_PROPERTY_GROUPS
} from './trackProperties.js';

test('expone Total Tracks y Total Discs en el panel de propiedades', () => {
    assert.equal(TRACK_PROPERTY_FORMATS.totalTracks, '%totaltracks%');
    assert.equal(TRACK_PROPERTY_FORMATS.totalDiscs, '%totaldiscs%');

    const tags = TRACK_PROPERTY_GROUPS.find((group) => group.id === 'tags');
    assert.ok(tags);
    assert.ok(tags.fields.some(([label, key]) => label === 'Pistas totales' && key === 'totalTracks'));
    assert.ok(tags.fields.some(([label, key]) => label === 'Discos totales' && key === 'totalDiscs'));
});
