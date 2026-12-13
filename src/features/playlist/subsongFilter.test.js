import assert from 'node:assert/strict';
import test from 'node:test';
import { shouldExcludeTrackForSubsongFilter } from './subsongFilter.js';

test('does not exclude any row when filtering is disabled', () => {
    assert.equal(shouldExcludeTrackForSubsongFilter({ subsong: 1 }, false), false);
    assert.equal(shouldExcludeTrackForSubsongFilter({ subsong: 42 }, true), true);
    assert.equal(shouldExcludeTrackForSubsongFilter({ subsong: 42 }), false);
});

test('keeps whole-file rows and excludes finite positive numeric subsongs', () => {
    assert.equal(shouldExcludeTrackForSubsongFilter({ subsong: 0 }), false);
    assert.equal(shouldExcludeTrackForSubsongFilter({ subsong: 1 }, true), true);
    assert.equal(shouldExcludeTrackForSubsongFilter({ subsong: 12 }, true), true);
    assert.equal(shouldExcludeTrackForSubsongFilter({ subsong: 0.5 }, true), true);
});

test('keeps missing, non-numeric, non-finite and negative values', () => {
    for (const track of [
        {},
        { subsong: undefined },
        { subsong: null },
        { subsong: '2' },
        { subsong: Number.NaN },
        { subsong: Number.POSITIVE_INFINITY },
        { subsong: Number.NEGATIVE_INFINITY },
        { subsong: -1 }
    ]) {
        assert.equal(shouldExcludeTrackForSubsongFilter(track, true), false);
    }
});

test('does not infer subsongs from unrelated row metadata', () => {
    assert.equal(shouldExcludeTrackForSubsongFilter({
        path: 'E:\\Music\\album.cue',
        trackNumber: 4,
        title: 'Track 04'
    }, true), false);
    assert.equal(shouldExcludeTrackForSubsongFilter(null, true), false);
    assert.equal(shouldExcludeTrackForSubsongFilter('not a track', true), false);
});
