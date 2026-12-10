import test from 'node:test';
import assert from 'node:assert/strict';
import {
    replaceEnumerationPlaylistRows,
    restoreEnumerationPlaylistRows,
    resolveEnumerationPlaylistRows
} from './enumerationPlaylistSync.js';

function createPlaylistSdk(initialTracks, options = {}) {
    const tracks = initialTracks.slice();
    let insertCount = 0;
    let version = 'v0';
    return {
        tracks,
        sdk: {
            playlist: {
                async removeTracks(playlistIndex, indices, expectedVersion) {
                    assert.equal(playlistIndex, 0);
                    if (expectedVersion !== version) {
                        return { success: false, code: 'STALE_TARGET', error: 'Content version changed' };
                    }
                    for (const index of indices.slice().sort((a, b) => b - a)) {
                        if (index < 0 || index >= tracks.length) {
                            return { success: false, error: 'INVALID_INDEX' };
                        }
                        tracks.splice(index, 1);
                    }
                    version = 'v' + (Number(version.slice(1)) + 1);
                    return { success: true, contentVersion: version };
                },
                async insertTracks(playlistIndex, index, entries, expectedVersion) {
                    assert.equal(playlistIndex, 0);
                    insertCount += 1;
                    if (typeof options.beforeInsert === 'function') {
                        const mutation = await options.beforeInsert({ index, entries, insertCount, tracks, version, expectedVersion });
                        if (mutation?.bumpVersion === true) {
                            version = 'v' + (Number(version.slice(1)) + 1);
                        }
                    }
                    if (expectedVersion !== version) {
                        return { success: false, code: 'STALE_TARGET', error: 'Content version changed' };
                    }
                    if (typeof options.failInsert === 'function'
                        && options.failInsert({ index, entries, insertCount })) {
                        return { success: false, error: 'SIMULATED_INSERT_FAILURE' };
                    }
                    tracks.splice(index, 0, ...entries.map((entry) => ({
                        path: entry.path,
                        subsong: entry.subsong || 0
                    })));
                    version = 'v' + (Number(version.slice(1)) + 1);
                    return { success: true, contentVersion: version };
                }
            }
        }
    };
}

test('replaces all affected playlist rows from highest index to lowest without changing their positions', async () => {
    const playlist = createPlaylistSdk([
        { path: 'C:\\Music\\001. A.mp3', subsong: 0 },
        { path: 'C:\\Music\\002. B.mp3', subsong: 0 },
        { path: 'C:\\Music\\001. A.mp3', subsong: 0 },
        { path: 'C:\\Music\\003. C.mp3', subsong: 0 }
    ]);
    const progress = [];
    const updates = await replaceEnumerationPlaylistRows(playlist.sdk, 0, [
        {
            sourcePath: 'C:\\Music\\001. A.mp3',
            targetPath: 'C:\\Music\\002. A.mp3',
            rows: [
                { index: 0, subsong: 0, handle: 'a1' },
                { index: 2, subsong: 0, handle: 'a2' }
            ]
        },
        {
            sourcePath: 'C:\\Music\\002. B.mp3',
            targetPath: 'C:\\Music\\001. B.mp3',
            rows: [{ index: 1, subsong: 0, handle: 'b' }]
        }
    ], { contentVersion: 'v0', onProgress: (value) => progress.push(value) });

    assert.deepEqual(playlist.tracks.map((entry) => entry.path), [
        'C:\\Music\\002. A.mp3',
        'C:\\Music\\001. B.mp3',
        'C:\\Music\\002. A.mp3',
        'C:\\Music\\003. C.mp3'
    ]);
    assert.deepEqual(updates.map((entry) => entry.index), [2, 1, 0]);
    assert.equal(updates.every((entry) => entry.removed && entry.inserted), true);
    assert.equal(progress.at(-1).completed, 3);
});

test('restores original playlist rows after a partial insertion failure', async () => {
    const playlist = createPlaylistSdk([
        { path: 'C:\\Music\\001. A.mp3', subsong: 0 },
        { path: 'C:\\Music\\002. B.mp3', subsong: 0 }
    ], {
        failInsert: ({ insertCount }) => insertCount === 2
    });
    let capturedUpdates = [];

    await assert.rejects(
        replaceEnumerationPlaylistRows(playlist.sdk, 0, [
            {
                sourcePath: 'C:\\Music\\001. A.mp3',
                targetPath: 'C:\\Music\\002. A.mp3',
                rows: [{ index: 0 }]
            },
            {
                sourcePath: 'C:\\Music\\002. B.mp3',
                targetPath: 'C:\\Music\\001. B.mp3',
                rows: [{ index: 1 }]
            }
        ], { contentVersion: 'v0' }).catch((error) => {
            capturedUpdates = error.enumerationPlaylistUpdates;
            capturedUpdates.contentVersion = error.enumerationPlaylistContentVersion;
            throw error;
        }),
        /No se pudo insertar la nueva ruta/
    );

    assert.deepEqual(playlist.tracks, [
        { path: 'C:\\Music\\001. B.mp3', subsong: 0 }
    ]);
    // Only the first row has a new reference; the second is still removed.
    assert.equal(capturedUpdates[0].inserted, true);
    assert.equal(capturedUpdates[1].removed, true);
    await restoreEnumerationPlaylistRows(playlist.sdk, 0, capturedUpdates, {
        contentVersion: capturedUpdates.contentVersion
    });
    assert.deepEqual(playlist.tracks, [
        { path: 'C:\\Music\\001. A.mp3', subsong: 0 },
        { path: 'C:\\Music\\002. B.mp3', subsong: 0 }
    ]);
});

test('rejects duplicate playlist indices that point to different physical files', async () => {
    const playlist = createPlaylistSdk([]);
    await assert.rejects(
        replaceEnumerationPlaylistRows(playlist.sdk, 0, [
            {
                sourcePath: 'C:\\Music\\A.mp3',
                targetPath: 'C:\\Music\\1. A.mp3',
                rows: [{ index: 0 }]
            },
            {
                sourcePath: 'C:\\Music\\B.mp3',
                targetPath: 'C:\\Music\\1. B.mp3',
                rows: [{ index: 0 }]
            }
        ], { contentVersion: 'v0' }),
        /aparece asociado a varios archivos/
    );
});


test('keeps playlist rows that foobar2000 already updated after file rename', async () => {
    const destination = 'C:\\Music\\002. A.mp3';
    const playlist = createPlaylistSdk([
        { path: destination, subsong: 0 }
    ]);

    const updates = await replaceEnumerationPlaylistRows(playlist.sdk, 0, [
        {
            sourcePath: 'C:\\Music\\001. A.mp3',
            targetPath: destination,
            rows: [{ index: 0, subsong: 0, handle: 'a1' }]
        }
    ], {
        contentVersion: 'v0',
        alreadyUpdatedIndices: [0]
    });

    assert.deepEqual(playlist.tracks, [
        { path: destination, subsong: 0 }
    ]);
    assert.equal(updates[0].removed, true);
    assert.equal(updates[0].inserted, true);
    assert.equal(updates.contentVersion, 'v0');
});


test('resolves renamed enumeration rows by live paths instead of stale playlist indices', () => {
    const sourceA = 'E:\\\\Yearbook\\\\2026\\\\23. music\\\\01. A.mp3';
    const targetA = 'E:\\\\Yearbook\\\\2026\\\\23. music\\\\02. A.mp3';
    const sourceB = 'E:\\\\Yearbook\\\\2026\\\\23. music\\\\02. B.mp3';
    const targetB = 'E:\\\\Yearbook\\\\2026\\\\23. music\\\\01. B.mp3';
    const tracks = [
        ...Array.from({ length: 23 }, (_, index) => ({
            index,
            path: 'E:\\\\Unrelated\\\\' + String(index + 1) + '.mp3',
            subsong: 0,
            handle: 'unrelated-' + index
        })),
        { index: 23, path: 'E:\\\\Unrelated\\\\Still Not Affected.mp3', subsong: 0, handle: 'untouched-23' },
        { index: 24, path: targetA, subsong: 0, handle: 'new-a' },
        { index: 25, path: sourceB, subsong: 0, handle: 'old-b' },
        { index: 26, path: targetA, subsong: 0, handle: 'new-a-duplicate' }
    ];

    const resolved = resolveEnumerationPlaylistRows([
        {
            originalName: '01. A.mp3',
            sourcePath: sourceA,
            targetPath: targetA,
            rows: [
                { index: 23, subsong: 0, handle: 'old-a' },
                { index: 24, subsong: 0, handle: 'old-a-duplicate' }
            ]
        },
        {
            originalName: '02. B.mp3',
            sourcePath: sourceB,
            targetPath: targetB,
            rows: [{ index: 25, subsong: 0, handle: 'old-b' }]
        }
    ], tracks);

    assert.deepEqual(
        resolved.manifestItems.map((file) => file.rows.map((row) => row.index)),
        [[24, 26], [25]]
    );
    assert.deepEqual(resolved.alreadyUpdatedIndices, [24, 26]);
    assert.equal(
        tracks[23].path,
        'E:\\\\Unrelated\\\\Still Not Affected.mp3',
        'the unrelated row at the stale index must remain untouched'
    );
});

test('reconciles renamed rows that foobar2000 moved to new live indices without treating them as missing', () => {
    const resolved = resolveEnumerationPlaylistRows([
        {
            originalName: '01. A.mp3',
            sourcePath: 'C:\\\\Music\\\\01. A.mp3',
            targetPath: 'C:\\\\Music\\\\02. A.mp3',
            rows: [{ index: 0, subsong: 0, handle: 'a' }]
        },
        {
            originalName: '02. B.mp3',
            sourcePath: 'C:\\\\Music\\\\02. B.mp3',
            targetPath: 'C:\\\\Music\\\\01. B.mp3',
            rows: [{ index: 2, subsong: 0, handle: 'b' }]
        }
    ], [
        { index: 0, path: 'C:\\\\Music\\\\Unrelated.mp3', subsong: 0, handle: 'u0' },
        { index: 1, path: 'C:\\\\Music\\\\02. A.mp3', subsong: 0, handle: 'a-live' },
        { index: 2, path: 'C:\\\\Music\\\\01. B.mp3', subsong: 0, handle: 'b-live' }
    ], {
        allowMissing: true,
        originalPlaylistTrackCount: 3
    });

    assert.deepEqual(resolved.missingRows, []);
    assert.deepEqual(resolved.alreadyUpdatedIndices, [1, 2]);
    assert.deepEqual(
        resolved.manifestItems.map((file) => file.rows[0].currentIndex),
        [1, 2]
    );
});

test('uses path when absolutePath is stale after foobar2000 has updated a playlist row', () => {
    const resolved = resolveEnumerationPlaylistRows([
        {
            sourcePath: 'C:\\\\Music\\\\25. A.mp3',
            targetPath: 'C:\\\\Music\\\\01. A.mp3',
            rows: [{ index: 0, subsong: 0, handle: 'stable-a' }]
        }
    ], [
        {
            index: 0,
            absolutePath: 'C:\\\\Music\\\\_old-cache_\\\\25. A.mp3',
            path: 'C:\\\\Music\\\\01. A.mp3',
            subsong: 0,
            handle: 'stable-a'
        }
    ], {
        allowMissing: true,
        originalPlaylistTrackCount: 1
    });

    assert.deepEqual(resolved.missingRows, []);
    assert.deepEqual(resolved.alreadyUpdatedIndices, [0]);
    assert.equal(resolved.manifestItems[0].rows[0].currentPath, 'c:\\\\music\\\\01. a.mp3');
});

test('retries STALE_TARGET after refreshing the playlist and recalculating affected rows', async () => {
    const sourceA = 'C:\\\\Music\\\\01. A.mp3';
    const targetA = 'C:\\\\Music\\\\02. A.mp3';
    const sourceB = 'C:\\\\Music\\\\02. B.mp3';
    const targetB = 'C:\\\\Music\\\\01. B.mp3';
    const playlist = createPlaylistSdk([
        { path: sourceA, subsong: 0, handle: 'a' },
        { path: sourceB, subsong: 0, handle: 'b' },
        { path: 'C:\\\\Music\\\\Unrelated.mp3', subsong: 0, handle: 'other' }
    ], {
        beforeInsert: ({ insertCount, tracks, version }) => {
            if (insertCount !== 1) return;
            // Simulate foobar2000 updating another renamed reference between
            // removeTracks and insertTracks, invalidating the previous version.
            tracks[0].path = targetA;
            return { bumpVersion: true };
        }
    });
    const initialTracks = playlist.tracks.map((track, index) => ({ ...track, index }));
    const resolved = resolveEnumerationPlaylistRows([
        { sourcePath: sourceA, targetPath: targetA, rows: [{ index: 0, subsong: 0, handle: 'a' }] },
        { sourcePath: sourceB, targetPath: targetB, rows: [{ index: 1, subsong: 0, handle: 'b' }] }
    ], initialTracks, {
        allowMissing: true,
        originalPlaylistTrackCount: 3
    });

    let firstRefresh = true;
    const updates = await replaceEnumerationPlaylistRows(
        playlist.sdk,
        0,
        resolved.manifestItems,
        {
            contentVersion: 'v0',
            alreadyUpdatedIndices: resolved.alreadyUpdatedIndices,
            originalPlaylistTrackCount: 3,
            readPlaylistSnapshot: async () => {
                const snapshotTracks = playlist.tracks.map((track, index) => ({ ...track, index }));
                const snapshot = { tracks: snapshotTracks, contentVersion: firstRefresh ? 'v2' : 'v2' };
                firstRefresh = false;
                return snapshot;
            }
        }
    );

    assert.deepEqual(playlist.tracks.map((track) => track.path), [
        targetA,
        targetB,
        'C:\\\\Music\\\\Unrelated.mp3'
    ]);
    assert.equal(updates.every((update) => update.inserted), true);
    assert.equal(updates.contentVersion, 'v3');
});

test('uses stable playlist handles before original indices when swapped paths cross', () => {
    const resolved = resolveEnumerationPlaylistRows([
        {
            sourcePath: 'C:\\\\Music\\\\01. Same.mp3',
            targetPath: 'C:\\\\Music\\\\02. Same.mp3',
            rows: [{ index: 0, subsong: 0, handle: 'handle-a' }]
        },
        {
            sourcePath: 'C:\\\\Music\\\\02. Same.mp3',
            targetPath: 'C:\\\\Music\\\\01. Same.mp3',
            rows: [{ index: 1, subsong: 0, handle: 'handle-b' }]
        }
    ], [
        { index: 0, path: 'C:\\\\Music\\\\01. Same.mp3', subsong: 0, handle: 'handle-b' },
        { index: 1, path: 'C:\\\\Music\\\\02. Same.mp3', subsong: 0, handle: 'handle-a' }
    ], {
        allowMissing: true,
        originalPlaylistTrackCount: 2
    });

    assert.deepEqual(resolved.missingRows, []);
    assert.deepEqual(
        resolved.manifestItems.map((file) => ({
            currentIndex: file.rows[0].currentIndex,
            currentPath: file.rows[0].currentPath
        })),
        [
            { currentIndex: 1, currentPath: 'c:\\\\music\\\\02. same.mp3' },
            { currentIndex: 0, currentPath: 'c:\\\\music\\\\01. same.mp3' }
        ]
    );
});

test('disambiguates swapped source and target paths by original playlist positions', () => {
    const resolved = resolveEnumerationPlaylistRows([
        {
            sourcePath: 'C:\\\\Music\\\\01. Same.mp3',
            targetPath: 'C:\\\\Music\\\\02. Same.mp3',
            rows: [{ index: 0, subsong: 0, handle: 'original-a' }]
        },
        {
            sourcePath: 'C:\\\\Music\\\\02. Same.mp3',
            targetPath: 'C:\\\\Music\\\\01. Same.mp3',
            rows: [{ index: 1, subsong: 0, handle: 'original-b' }]
        }
    ], [
        { index: 0, path: 'C:\\\\Music\\\\02. Same.mp3', subsong: 0, handle: 'renamed-a' },
        { index: 1, path: 'C:\\\\Music\\\\01. Same.mp3', subsong: 0, handle: 'renamed-b' }
    ], {
        allowMissing: true,
        originalPlaylistTrackCount: 2
    });

    assert.deepEqual(resolved.missingRows, []);
    assert.deepEqual(resolved.alreadyUpdatedIndices, [0, 1]);
    assert.deepEqual(
        resolved.manifestItems.map((file) => file.rows[0].currentIndex),
        [0, 1]
    );
});

test('reconstructs two missing renamed rows at their original positions', async () => {
    const sourceA = 'C:\\\\Music\\\\25. Deathly Story (η).mp3';
    const targetA = 'C:\\\\Music\\\\01. Deathly Story (η).mp3';
    const sourceB = 'C:\\\\Music\\\\74. Resurgence of The Great Watches (η).mp3';
    const targetB = 'C:\\\\Music\\\\02. Resurgence of The Great Watches (η).mp3';
    const playlist = createPlaylistSdk([
        { index: 0, path: 'C:\\\\Music\\\\Before.mp3', subsong: 0 },
        { index: 1, path: 'C:\\\\Music\\\\Between.mp3', subsong: 0 }
    ]);
    const resolved = resolveEnumerationPlaylistRows([
        { sourcePath: sourceA, targetPath: targetA, rows: [{ index: 1, subsong: 0 }] },
        { sourcePath: sourceB, targetPath: targetB, rows: [{ index: 3, subsong: 0 }] }
    ], playlist.tracks.map((track, index) => ({ ...track, index })), {
        allowMissing: true,
        originalPlaylistTrackCount: 4
    });

    assert.deepEqual(resolved.missingRows.map((row) => row.index), [1, 3]);
    await replaceEnumerationPlaylistRows(playlist.sdk, 0, resolved.manifestItems, {
        contentVersion: 'v0',
        alreadyUpdatedIndices: resolved.alreadyUpdatedIndices
    });

    assert.deepEqual(playlist.tracks.map((entry) => entry.path), [
        'C:\\\\Music\\\\Before.mp3',
        targetA,
        'C:\\\\Music\\\\Between.mp3',
        targetB
    ]);
});

test('recalculates a surviving row index after an earlier affected row disappears', async () => {
    const sourceA = 'C:\\\\Music\\\\25. A.mp3';
    const targetA = 'C:\\\\Music\\\\01. A.mp3';
    const sourceB = 'C:\\\\Music\\\\74. B.mp3';
    const targetB = 'C:\\\\Music\\\\02. B.mp3';
    const playlist = createPlaylistSdk([
        { index: 0, path: 'C:\\\\Music\\\\Before.mp3', subsong: 0 },
        { index: 1, path: 'C:\\\\Music\\\\Middle.mp3', subsong: 0 },
        { index: 2, path: sourceB, subsong: 0 },
        { index: 3, path: 'C:\\\\Music\\\\After.mp3', subsong: 0 }
    ]);
    const resolved = resolveEnumerationPlaylistRows([
        { sourcePath: sourceA, targetPath: targetA, rows: [{ index: 1, subsong: 0 }] },
        { sourcePath: sourceB, targetPath: targetB, rows: [{ index: 3, subsong: 0 }] }
    ], playlist.tracks, {
        allowMissing: true,
        originalPlaylistTrackCount: 5
    });

    assert.equal(resolved.manifestItems[1].rows[0].currentIndex, 2);
    assert.equal(resolved.missingRows[0].index, 1);
    await replaceEnumerationPlaylistRows(playlist.sdk, 0, resolved.manifestItems, {
        contentVersion: 'v0',
        alreadyUpdatedIndices: resolved.alreadyUpdatedIndices
    });

    assert.deepEqual(playlist.tracks.map((entry) => entry.path), [
        'C:\\\\Music\\\\Before.mp3',
        targetA,
        'C:\\\\Music\\\\Middle.mp3',
        targetB,
        'C:\\\\Music\\\\After.mp3'
    ]);
});

test('rebuilds missing rows around a reference foobar2000 already updated', async () => {
    const sourceA = 'C:\\\\Music\\\\25. A.mp3';
    const targetA = 'C:\\\\Music\\\\01. A.mp3';
    const sourceB = 'C:\\\\Music\\\\74. B.mp3';
    const targetB = 'C:\\\\Music\\\\02. B.mp3';
    const sourceC = 'C:\\\\Music\\\\75. C.mp3';
    const targetC = 'C:\\\\Music\\\\03. C.mp3';
    const playlist = createPlaylistSdk([
        { index: 0, path: 'C:\\\\Music\\\\Before.mp3', subsong: 0 },
        { index: 1, path: targetB, subsong: 0 },
        { index: 2, path: 'C:\\\\Music\\\\Middle.mp3', subsong: 0 }
    ]);
    const resolved = resolveEnumerationPlaylistRows([
        { sourcePath: sourceA, targetPath: targetA, rows: [{ index: 1, subsong: 0 }] },
        { sourcePath: sourceB, targetPath: targetB, rows: [{ index: 2, subsong: 0 }] },
        { sourcePath: sourceC, targetPath: targetC, rows: [{ index: 4, subsong: 0 }] }
    ], playlist.tracks.map((track, index) => ({ ...track, index })), {
        allowMissing: true,
        originalPlaylistTrackCount: 5
    });

    assert.deepEqual(resolved.missingRows.map((row) => row.index), [1, 4]);
    assert.deepEqual(resolved.alreadyUpdatedIndices, [1]);
    await replaceEnumerationPlaylistRows(playlist.sdk, 0, resolved.manifestItems, {
        contentVersion: 'v0',
        alreadyUpdatedIndices: resolved.alreadyUpdatedIndices
    });

    assert.deepEqual(playlist.tracks.map((entry) => entry.path), [
        'C:\\\\Music\\\\Before.mp3',
        targetA,
        targetB,
        'C:\\\\Music\\\\Middle.mp3',
        targetC
    ]);
});

test('infers original playlist positions when recovering a legacy manifest', () => {
    const resolved = resolveEnumerationPlaylistRows([
        {
            sourcePath: 'C:\\\\Music\\\\25. A.mp3',
            targetPath: 'C:\\\\Music\\\\01. A.mp3',
            rows: [{ index: 1, subsong: 0 }]
        },
        {
            sourcePath: 'C:\\\\Music\\\\74. B.mp3',
            targetPath: 'C:\\\\Music\\\\02. B.mp3',
            rows: [{ index: 3, subsong: 0 }]
        }
    ], [
        { index: 0, path: 'C:\\\\Music\\\\Before.mp3', subsong: 0 },
        { index: 1, path: 'C:\\\\Music\\\\Between.mp3', subsong: 0 },
        { index: 2, path: 'C:\\\\Music\\\\74. B.mp3', subsong: 0 }
    ], {
        allowMissing: true,
        inferOriginalPlaylistTrackCount: true
    });

    assert.equal(resolved.originalPlaylistTrackCount, 4);
    assert.equal(resolved.playlistTrackCountInferred, true);
    assert.deepEqual(resolved.missingRows.map((row) => row.index), [1]);
    assert.equal(resolved.manifestItems[1].rows[0].currentIndex, 2);
});

test('does not allow missing-row reconstruction with a legacy manifest lacking playlist size', () => {
    assert.throws(
        () => resolveEnumerationPlaylistRows([
            {
                sourcePath: 'C:\\\\Music\\\\25. A.mp3',
                targetPath: 'C:\\\\Music\\\\01. A.mp3',
                rows: [{ index: 1, subsong: 0 }]
            }
        ], [], { allowMissing: true }),
        /sin conocer o inferir el tamaño original de la playlist/
    );
});

test('rejects missing rows when playlist size changed for an unrelated reason', () => {
    assert.throws(
        () => resolveEnumerationPlaylistRows([
            {
                sourcePath: 'C:\\\\Music\\\\25. A.mp3',
                targetPath: 'C:\\\\Music\\\\01. A.mp3',
                rows: [{ index: 1, subsong: 0 }]
            }
        ], [
            { index: 0, path: 'C:\\\\Music\\\\Other.mp3', subsong: 0 }
        ], {
            allowMissing: true,
            originalPlaylistTrackCount: 5
        }),
        /cantidad de filas de la playlist cambió/
    );
});

test('reconciles STALE_TARGET during rollback using a fresh playlist snapshot', async () => {
    const sourceA = 'C:\\\\Music\\\\01. A.mp3';
    const targetA = 'C:\\\\Music\\\\02. A.mp3';
    const sourceB = 'C:\\\\Music\\\\02. B.mp3';
    const targetB = 'C:\\\\Music\\\\01. B.mp3';
    const playlist = createPlaylistSdk([
        { path: targetA, subsong: 0, handle: 'a' },
        { path: targetB, subsong: 0, handle: 'b' },
        { path: 'C:\\\\Music\\\\Unrelated.mp3', subsong: 0, handle: 'other' }
    ], {
        beforeInsert: ({ insertCount, tracks }) => {
            if (insertCount !== 1) return;
            tracks[0].path = sourceA;
            return { bumpVersion: true };
        }
    });

    const restored = await restoreEnumerationPlaylistRows(
        playlist.sdk,
        0,
        [
            {
                index: 0,
                originalIndex: 0,
                sourcePath: sourceA,
                targetPath: targetA,
                subsong: 0,
                handle: 'a',
                removed: true,
                inserted: true
            },
            {
                index: 1,
                originalIndex: 1,
                sourcePath: sourceB,
                targetPath: targetB,
                subsong: 0,
                handle: 'b',
                removed: true,
                inserted: true
            }
        ],
        {
            contentVersion: 'v0',
            originalPlaylistTrackCount: 3,
            readPlaylistSnapshot: async () => ({
                tracks: playlist.tracks.map((track, index) => ({ ...track, index })),
                contentVersion: 'v2'
            })
        }
    );

    assert.equal(restored.restoredRows, 2);
    assert.deepEqual(playlist.tracks.map((track) => track.path), [
        sourceA,
        sourceB,
        'C:\\\\Music\\\\Unrelated.mp3'
    ]);
});

test('restores missing references in ascending original-index order', async () => {
    const playlist = createPlaylistSdk([
        { path: 'C:\\\\Music\\\\Before.mp3', subsong: 0 },
        { path: 'C:\\\\Music\\\\Between.mp3', subsong: 0 }
    ]);
    await restoreEnumerationPlaylistRows(playlist.sdk, 0, [
        {
            index: 1,
            sourcePath: 'C:\\\\Music\\\\25. A.mp3',
            targetPath: 'C:\\\\Music\\\\01. A.mp3',
            subsong: 0,
            removed: true,
            inserted: false
        },
        {
            index: 3,
            sourcePath: 'C:\\\\Music\\\\74. B.mp3',
            targetPath: 'C:\\\\Music\\\\02. B.mp3',
            subsong: 0,
            removed: true,
            inserted: false
        }
    ], { contentVersion: 'v0' });

    assert.deepEqual(playlist.tracks.map((entry) => entry.path), [
        'C:\\\\Music\\\\Before.mp3',
        'C:\\\\Music\\\\25. A.mp3',
        'C:\\\\Music\\\\Between.mp3',
        'C:\\\\Music\\\\74. B.mp3'
    ]);
});

test('rejects enumeration reconciliation when a live reference is missing', () => {
    assert.throws(
        () => resolveEnumerationPlaylistRows([
            {
                originalName: '01. A.mp3',
                sourcePath: 'E:\\\\Music\\\\01. A.mp3',
                targetPath: 'E:\\\\Music\\\\02. A.mp3',
                rows: [{ index: 23, subsong: 0 }]
            }
        ], [
            { index: 23, path: 'E:\\\\Music\\\\Unrelated.mp3', subsong: 0 }
        ]),
        /No se pudieron reconciliar las referencias/
    );
});
