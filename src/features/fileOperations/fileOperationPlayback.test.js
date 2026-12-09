import test from 'node:test';
import assert from 'node:assert/strict';
import {
    buildPlaybackPath,
    formatFileOperationError,
    readFileOperationPlaybackSnapshot,
    stopPlaybackAndWaitForRelease
} from './fileOperationPlayback.js';

test('reads live playback state and track path from the SDK', async () => {
    const snapshot = await readFileOperationPlaybackSnapshot({
        player: {
            getState: async () => ({ success: true, state: 'playing' }),
            getCurrentTrack: async () => ({
                success: true,
                found: true,
                track: { path: 'E:\\Music\\Current.flac' }
            })
        }
    });
    assert.deepEqual(snapshot, {
        state: 'playing',
        currentTrackPath: 'E:\\Music\\Current.flac'
    });
});

test('uses the controller snapshot only when the SDK track omits its path', async () => {
    const snapshot = await readFileOperationPlaybackSnapshot({
        player: {
            getState: async () => ({ success: true, state: 'paused' }),
            getCurrentTrack: async () => ({ success: true, found: true, track: {} })
        }
    }, {
        currentTrackPath: 'E:\\Music\\Fallback.flac'
    });
    assert.equal(snapshot.state, 'paused');
    assert.equal(snapshot.currentTrackPath, 'E:\\Music\\Fallback.flac');
});

test('waits for foobar2000 to report stopped before releasing the file operation', async () => {
    const states = ['playing', 'playing', 'stopped'];
    const waits = [];
    let stopCalls = 0;
    await stopPlaybackAndWaitForRelease({
        player: {
            stop: async () => { stopCalls += 1; return { success: true }; },
            getState: async () => ({ success: true, state: states.shift() || 'stopped' })
        }
    }, {
        intervalMs: 25,
        releaseDelayMs: 100,
        wait: async (duration) => waits.push(duration)
    });
    assert.equal(stopCalls, 1);
    assert.deepEqual(waits, [25, 25, 100]);
});

test('does not continue when playback never confirms stopped', async () => {
    await assert.rejects(
        stopPlaybackAndWaitForRelease({
            player: {
                stop: async () => ({ success: true }),
                getState: async () => ({ success: true, state: 'playing' })
            }
        }, {
            attempts: 2,
            intervalMs: 0,
            releaseDelayMs: 0,
            wait: async () => {}
        }),
        /no confirmó que la pista se detuviera/
    );
});

test('preserves subsong identity when resuming a moved file', () => {
    assert.equal(buildPlaybackPath('E:\\Music\\Disc.cue', 0), 'E:\\Music\\Disc.cue');
    assert.equal(buildPlaybackPath('E:\\Music\\Disc.cue', 3), 'E:\\Music\\Disc.cue|subsong:3');
});

test('shows native error codes and reasons to the user', () => {
    assert.equal(
        formatFileOperationError({
            message: 'No se pudo mover el archivo.',
            code: 'ACCESS_DENIED',
            details: { reason: 'sharing-violation' }
        }),
        'No se pudo mover el archivo. · Código: ACCESS_DENIED · Motivo: sharing-violation'
    );
});
