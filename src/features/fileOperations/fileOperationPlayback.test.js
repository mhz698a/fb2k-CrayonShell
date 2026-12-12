import test from 'node:test';
import assert from 'node:assert/strict';
import {
    buildPlaybackPath,
    findPlaybackPlaylistRow,
    formatFileOperationError,
    readFileOperationPlaybackSnapshot,
    resolvePlaybackSubsong,
    resolvePlaybackTrackIdentity,
    stopPlaybackAndWaitForRelease,
    waitForSeekablePlaybackTrack
} from './fileOperationPlayback.js';
import { resolvePlaylistPhysicalFilePlaybackRow } from '../playlist/playlistFileReferences.js';

test('reads live playback state and track path from the SDK', async () => {
    const snapshot = await readFileOperationPlaybackSnapshot({
        player: {
            getState: async () => ({ success: true, state: 'playing' }),
            getCurrentTrack: async () => ({
                success: true,
                found: true,
                track: { path: 'E:\\Music\\Current.flac', handle: 'current-handle', subsong: 2 }
            })
        }
    });
    assert.deepEqual(snapshot, {
        state: 'playing',
        currentTrackPath: 'E:\\Music\\Current.flac',
        currentTrackHandle: 'current-handle',
        currentTrackSubsong: 2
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
    assert.equal(snapshot.currentTrackHandle, '');
    assert.equal(snapshot.currentTrackSubsong, null);
});

test('resolves the active subsong from getCurrentTrack when getPosition omits it', () => {
    assert.equal(
        resolvePlaybackSubsong(
            { position: 48.5 },
            { currentTrackSubsong: 3 },
            { subsong: 1 }
        ),
        3
    );
});

test('falls back to the position response and then the verified playlist row for subsong', () => {
    assert.equal(
        resolvePlaybackSubsong({ subsong: 2 }, { currentTrackSubsong: null }, { subsong: 1 }),
        2
    );
    assert.equal(
        resolvePlaybackSubsong({}, { currentTrackSubsong: null }, { subsong: 4 }),
        4
    );
    assert.equal(resolvePlaybackSubsong({}, {}, null), 0);
});

test('uses getCurrentTrack path when getPosition only reports the playback clock', () => {
    const identity = resolvePlaybackTrackIdentity(
        { position: 228.1283 },
        {
            currentTrackPath: 'E:\\_Internal\\2026\\Track.mp3',
            currentTrackSubsong: 0
        }
    );

    assert.deepEqual(identity, {
        path: 'E:\\_Internal\\2026\\Track.mp3',
        subsong: 0
    });
});

test('resolves the only playlist row when getPosition omits path and subsong', () => {
    const sourcePath = 'E:\\_Internal\\2026\\23. music\\24. End of the Hour (η).mp3';
    const identity = resolvePlaybackTrackIdentity(
        { position: 228.1283 },
        {
            currentTrackPath: sourcePath,
            currentTrackSubsong: 0
        }
    );
    const row = resolvePlaylistPhysicalFilePlaybackRow([
        {
            index: 23,
            handle: sourcePath,
            sourcePath: sourcePath.toLowerCase(),
            subsong: 0
        }
    ], {
        path: identity.path,
        subsong: identity.subsong,
        preferredIndex: -1
    });

    assert.equal(row?.index, 23);
});

test('uses the verified playlist row if both playback APIs omit the media path', () => {
    const identity = resolvePlaybackTrackIdentity(
        { position: 10 },
        { currentTrackPath: '', currentTrackSubsong: null },
        { path: 'E:\\Music\\Disc.cue', subsong: 3 }
    );

    assert.deepEqual(identity, {
        path: 'E:\\Music\\Disc.cue',
        subsong: 3
    });
});

test('prefers the live position path and preserves the current-track subsong', () => {
    const identity = resolvePlaybackTrackIdentity(
        {
            path: 'E:\\Music\\Current.mp3',
            position: 10,
            subsong: 2
        },
        {
            currentTrackPath: 'E:\\Music\\Previous.mp3',
            currentTrackSubsong: 2
        }
    );

    assert.deepEqual(identity, {
        path: 'E:\\Music\\Current.mp3',
        subsong: 2
    });
});

test('uses a verified preferred row when the playback subsong is unavailable without guessing duplicates', () => {
    const rows = [
        { index: 4, path: 'E:\\\\Music\\\\Disc.cue', subsong: 1 },
        { index: 9, path: 'E:\\\\Music\\\\Disc.cue', subsong: 3 }
    ];

    assert.equal(findPlaybackPlaylistRow(rows, 'E:\\\\Music\\\\Disc.cue', null, 9)?.index, 9);
    assert.equal(findPlaybackPlaylistRow(rows, 'E:\\\\Music\\\\Disc.cue', null, -1), null);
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

test('waits until the renamed track is active and seekable before restoring position', async () => {
    const states = [
        { state: 'playing', canSeek: false },
        { state: 'playing', canSeek: true }
    ];
    const positions = [
        { path: 'E:\\Music\\Old Name.flac', subsong: 0, position: 0 },
        { path: 'E:\\Music\\New Name.flac', subsong: 0, position: 0 }
    ];
    const waits = [];
    const result = await waitForSeekablePlaybackTrack({
        player: {
            getState: async () => ({ success: true, ...states.shift() }),
            getPosition: async () => ({ success: true, ...positions.shift() })
        }
    }, 'E:\\Music\\New Name.flac', 0, {
        intervalMs: 75,
        wait: async (duration) => waits.push(duration)
    });

    assert.equal(result.state, 'playing');
    assert.equal(result.path, 'E:\\Music\\New Name.flac');
    assert.deepEqual(waits, [75]);
});

test('waits for the requested CUE subsong, not just the shared file path', async () => {
    let stateReads = 0;
    const waits = [];
    const result = await waitForSeekablePlaybackTrack({
        player: {
            getState: async () => {
                stateReads += 1;
                return { success: true, state: 'playing', canSeek: true };
            },
            getPosition: async () => ({
                success: true,
                path: 'E:\\Music\\Disc.cue',
                subsong: stateReads === 1 ? 1 : 3,
                position: 0
            })
        }
    }, 'E:\\Music\\Disc.cue', 3, {
        intervalMs: 20,
        wait: async (duration) => waits.push(duration)
    });

    assert.equal(result.subsong, 3);
    assert.deepEqual(waits, [20]);
});

test('reports when the renamed track never becomes seekable', async () => {
    await assert.rejects(
        waitForSeekablePlaybackTrack({
            player: {
                getState: async () => ({ success: true, state: 'playing', canSeek: false }),
                getPosition: async () => ({
                    success: true,
                    path: 'E:\\Music\\New Name.flac',
                    subsong: 0,
                    position: 0
                })
            }
        }, 'E:\\Music\\New Name.flac', 0, {
            attempts: 2,
            intervalMs: 0,
            wait: async () => {}
        }),
        (error) => error.code === 'TRACK_NOT_SEEKABLE'
            && /todavía no permite seek/.test(error.message)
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


test('resolves the active playback row by path and subsong instead of falling back to another row', () => {
    const rows = [
        { index: 22, path: 'E:\\Music\\25. Deathly Story.mp3', subsong: 0 },
        { index: 23, path: 'E:\\Music\\26. Detective Descent.mp3', subsong: 0 }
    ];

    assert.equal(
        findPlaybackPlaylistRow(rows, 'E:\\Music\\26. Detective Descent.mp3', 0, 23)?.index,
        23
    );
    assert.equal(
        findPlaybackPlaylistRow(rows, 'E:\\Music\\25. Deathly Story.mp3', 0, -1)?.index,
        22
    );
});
test('does not guess between duplicate playlist rows for the same playback file', () => {
    const rows = [
        { index: 4, path: 'E:\\\\Music\\\\Disc.cue', subsong: 2 },
        { index: 9, path: 'E:\\\\Music\\\\Disc.cue', subsong: 2 }
    ];

    assert.equal(findPlaybackPlaylistRow(rows, 'E:\\\\Music\\\\Disc.cue', 2, -1), null);
    assert.equal(findPlaybackPlaylistRow(rows, 'E:\\\\Music\\\\Disc.cue', 2, 9)?.index, 9);
});


test('restores seek using a native Windows playback path', async () => {
    const result = await waitForSeekablePlaybackTrack({
        player: {
            getState: async () => ({ success: true, state: 'playing', canSeek: true }),
            getPosition: async () => ({
                success: true,
                path: 'E:\\_Internal\\2026\\23. music\\25. Deathly Story.mp3',
                subsong: 0,
                position: 34
            })
        }
    }, 'E:\\_Internal\\2026\\23. music\\25. Deathly Story.mp3', 0, {
        attempts: 1,
        wait: async () => {}
    });

    assert.equal(result.position, 34);
});


test('finds the original playback row by handle when its playlist index changed', () => {
    const rows = [
        { index: 23, path: 'E:\\\\Music\\\\Other.mp3', subsong: 0, handle: 'other' },
        { index: 24, path: 'E:\\\\Music\\\\Current.mp3', subsong: 0, handle: 'current-handle' },
        { index: 25, path: 'E:\\\\Music\\\\Current.mp3', subsong: 0, handle: 'duplicate-handle' }
    ];

    assert.equal(
        findPlaybackPlaylistRow(rows, 'E:\\\\Music\\\\Current.mp3', 0, 23, 'current-handle')?.index,
        24
    );
});
