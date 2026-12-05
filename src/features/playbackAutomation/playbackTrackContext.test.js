import test from 'node:test';
import assert from 'node:assert/strict';
import { createPlaybackTrackContext, shouldPublishPlaybackTrackChange } from './playbackTrackContext.js';
test('track context retains the subsong index for CUE entries', () => {
    const context = createPlaybackTrackContext({
        path: 'file:///C:/Music/Album.cue',
        absolutePath: 'C:\\Music\\Album.cue',
        subsong: 4
    });
    assert.equal(context.path, 'C:\\Music\\Album.cue');
    assert.equal(context.subsong, 4);
});
test('a CUE subsong change on the same path publishes a track change', () => {
    assert.equal(shouldPublishPlaybackTrackChange({
        currentPath: 'C:\\Music\\Album.cue',
        previousPath: 'C:\\Music\\Album.cue',
        currentSubsong: 4,
        previousSubsong: 3,
        playbackState: 'playing',
        previousPlaybackState: 'playing'
    }), true);
});
