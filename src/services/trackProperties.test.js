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
