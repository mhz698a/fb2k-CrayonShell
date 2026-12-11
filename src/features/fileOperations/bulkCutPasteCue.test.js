import test from 'node:test';
import assert from 'node:assert/strict';
import {
    inspectBulkCutPasteCueDependencies,
    parseCueFileReferences
} from './bulkCutPasteCue.js';

function file(path) {
    const normalizedPath = path.toLowerCase();
    return { path, normalizedPath, extension: path.split('.').pop() };
}

test('parses quoted and unquoted CUE FILE references relative to the CUE directory', () => {
    const parsed = parseCueFileReferences(
        'FILE "Disc One.flac" WAVE\nFILE Track02.flac WAVE\nTRACK 01 AUDIO',
        'C:\\Music\\Album\\disc.cue'
    );
    assert.equal(parsed.error, '');
    assert.deepEqual(parsed.references.map(entry => entry.normalizedPath), [
        'c:\\music\\album\\disc one.flac',
        'c:\\music\\album\\track02.flac'
    ]);
});

test('resolves parent-relative CUE references and recognizes absolute paths', () => {
    const parsed = parseCueFileReferences(
        'FILE "..\\Shared\\audio.flac" WAVE\nFILE "D:\\Audio\\absolute.flac" WAVE',
        'C:\\Music\\Album\\disc.cue'
    );
    assert.equal(parsed.error, '');
    assert.deepEqual(parsed.references.map(entry => entry.normalizedPath), [
        'c:\\music\\shared\\audio.flac',
        'd:\\audio\\absolute.flac'
    ]);
});

test('fails closed for malformed or missing FILE directives', () => {
    assert.match(parseCueFileReferences('TRACK 01 AUDIO', 'C:\\Music\\disc.cue').error, /no contiene directivas FILE/);
    assert.match(parseCueFileReferences('FILE "missing close WAVE', 'C:\\Music\\disc.cue').error, /no se puede interpretar/);
});

test('blocks a selected audio file referenced by a CUE sidecar', async () => {
    const sdk = {
        file: {
            list: async () => ({ success: true, files: ['disc.cue'] }),
            read: async () => ({ success: true, content: 'FILE "01. Song.flac" WAVE\nTRACK 01 AUDIO' })
        }
    };
    const result = await inspectBulkCutPasteCueDependencies(sdk, [file('C:\\Music\\01. Song.flac')]);
    assert.match(result.errors.get('c:\\music\\01. song.flac'), /referenciado por el CUE lateral/);
});

test('allows an unrelated file when every CUE sidecar is parsed and does not reference it', async () => {
    const sdk = {
        file: {
            list: async () => ({ success: true, files: ['disc.cue'] }),
            read: async () => ({ success: true, content: 'FILE "Other.flac" WAVE\nTRACK 01 AUDIO' })
        }
    };
    const result = await inspectBulkCutPasteCueDependencies(sdk, [file('C:\\Music\\Song.flac')]);
    assert.equal(result.errors.size, 0);
});

test('blocks the whole source directory when a sidecar cannot be read or parsed', async () => {
    const sdk = {
        file: {
            list: async () => ({ success: true, files: ['broken.cue'] }),
            read: async () => ({ success: false, error: 'access denied' })
        }
    };
    const result = await inspectBulkCutPasteCueDependencies(sdk, [
        file('C:\\Music\\A.flac'),
        file('C:\\Music\\B.flac')
    ]);
    assert.equal(result.errors.size, 2);
});

test('blocks direct CUE selections without scanning them as ordinary audio', async () => {
    const sdk = { file: { list: async () => { throw new Error('must not list'); } } };
    const result = await inspectBulkCutPasteCueDependencies(sdk, [file('C:\\Music\\disc.cue')]);
    assert.match(result.errors.get('c:\\music\\disc.cue'), /archivos CUE externos se bloquean/);
});

test('scans the configured library tree for CUE files outside the source directory', async () => {
    const calls = [];
    const sdk = {
        file: {
            list: async (path, options) => {
                calls.push({ path, options });
                return { success: true, files: ['C:\\Other\\set.cue'] };
            },
            read: async () => ({ success: true, content: 'FILE "..\\Music\\A.flac" WAVE\nTRACK 01 AUDIO' })
        }
    };
    const result = await inspectBulkCutPasteCueDependencies(
        sdk,
        [file('C:\\Music\\A.flac')],
        { searchRoot: 'C:\\' }
    );
    assert.equal(calls.length, 1);
    assert.equal(calls[0].options.recursive, true);
    assert.match(result.errors.get('c:\\music\\a.flac'), /referenciado por el CUE lateral/);
});
