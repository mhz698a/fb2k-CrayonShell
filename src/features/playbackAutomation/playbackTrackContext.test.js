import assert from 'node:assert/strict';
import test from 'node:test';
import {
    createPlaybackTrackContext,
    createPlaybackTrackContextService,
    getPlaybackTrackPath
} from './playbackTrackContext.js';

test('extracts the canonical local path from track, currentTrack and context payloads', () => {
    assert.equal(getPlaybackTrackPath(' D:\\Music\\Song.flac '), 'D:\\Music\\Song.flac');
    assert.equal(getPlaybackTrackPath({
        track: { path: 'file:///D:/Music/old.flac', absolutePath: 'D:\\Music\\Song.flac' }
    }), 'D:\\Music\\Song.flac');
    assert.equal(getPlaybackTrackPath({
        currentTrack: { path: 'D:\\Music\\Current.flac' }
    }), 'D:\\Music\\Current.flac');
    assert.equal(getPlaybackTrackPath({ path: 'D:\\Music\\Context.flac' }), 'D:\\Music\\Context.flac');
    assert.equal(getPlaybackTrackPath({}), '');
});

test('creates immutable contexts with event metadata and monotonically increasing sequence values', () => {
    const context = createPlaybackTrackContext(
        { track: { absolutePath: 'D:\\Music\\Song.flac' } },
        { source: 'native', sequence: 12, reason: 'trackChanged', receivedAt: '2026-12-04T12:00:00.000Z' }
    );
    assert.equal(context.path, 'D:\\Music\\Song.flac');
    assert.equal(context.source, 'native');
    assert.equal(context.sequence, 12);
    assert.equal(context.reason, 'trackChanged');
    assert.equal(Object.isFrozen(context), true);
});

test('broadcasts one shared track context to independent subscribers and releases native events after the last subscriber leaves', () => {
    const handlers = new Map();
    const subscribeCalls = [];
    const service = createPlaybackTrackContextService({
        isAvailable: () => true,
        subscribeEvents: (name, handler) => {
            subscribeCalls.push(name);
            handlers.set(name, handler);
            return () => handlers.delete(name);
        }
    });
    const receivedA = [];
    const receivedB = [];
    const unsubscribeA = service.subscribe((event) => receivedA.push(event));
    const unsubscribeB = service.subscribe((event) => receivedB.push(event));

    assert.deepEqual(subscribeCalls, ['playback:trackChanged', 'playback:stopped']);
    assert.equal(handlers.size, 2);

    service.publishTrackChanged(
        { path: 'D:\\Music\\Song.flac' },
        { source: 'playback-controller' }
    );
    assert.equal(receivedA.length, 1);
    assert.equal(receivedB.length, 1);
    assert.equal(receivedA[0], receivedB[0]);
    assert.equal(receivedA[0].context, receivedB[0].context);
    assert.equal(receivedA[0].context.path, 'D:\\Music\\Song.flac');
    assert.equal(service.getSnapshot().sequence, receivedA[0].context.sequence);

    unsubscribeA();
    assert.equal(handlers.size, 2);
    unsubscribeB();
    assert.equal(handlers.size, 0);
});

test('a failing consumer does not prevent other automation consumers from receiving a playback context', () => {
    const service = createPlaybackTrackContextService({
        isAvailable: () => false,
        subscribeEvents: () => () => {}
    });
    const received = [];
    const unsubscribeA = service.subscribe(() => {
        throw new Error('consumer failure');
    });
    const unsubscribeB = service.subscribe((event) => received.push(event));

    const originalError = console.error;
    console.error = () => {};
    try {
        service.publishTrackChanged('D:\\Music\\Song.flac', { source: 'test' });
    } finally {
        console.error = originalError;
    }

    assert.equal(received.length, 1);
    assert.equal(received[0].context.path, 'D:\\Music\\Song.flac');
    unsubscribeA();
    unsubscribeB();
});
