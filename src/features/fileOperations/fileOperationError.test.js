import test from 'node:test';
import assert from 'node:assert/strict';
import {
    buildFileOperationTraceback,
    copyFileOperationTraceback
} from './fileOperationError.js';

test('includes operation, error stack, cause and context in the traceback', () => {
    const cause = new Error('native bridge failed');
    const error = new Error('move failed', { cause });
    error.code = 'MOVE_FAILED';

    const report = buildFileOperationTraceback({
        operation: 'Paste Selection',
        error,
        context: { source: 'E:\\Music\\Track.flac', destination: 'E:\\Music\\New\\Track.flac' },
        timestamp: '2026-12-11T00:00:00.000Z',
        url: 'http://localhost:5173/'
    });

    assert.match(report, /Paste Selection/);
    assert.match(report, /MOVE_FAILED/);
    assert.match(report, /move failed/);
    assert.match(report, /native bridge failed/);
    assert.match(report, /E:\\Music/);
});

test('redacts credentials in diagnostic context', () => {
    const report = buildFileOperationTraceback({
        operation: 'Cut Selection',
        error: new Error('volume lookup failed'),
        context: { token: 'secret-token', authorization: 'Bearer abc', sourcePath: 'C:\\Music\\Track.mp3' }
    });

    assert.doesNotMatch(report, /secret-token/);
    assert.doesNotMatch(report, /Bearer abc/);
    assert.match(report, /REDACTED/);
    assert.match(report, /C:\\Music/);
});

test('copies through the supplied system clipboard writer', async () => {
    let copied = '';
    const result = await copyFileOperationTraceback('traceback text', {
        writeSystemClipboard: async (value) => { copied = value; }
    });
    assert.equal(result, true);
    assert.equal(copied, 'traceback text');
});

test('falls back to a document textarea when clipboard writers are unavailable', async () => {
    let removed = false;
    let selected = false;
    const textarea = {
        value: '',
        style: {},
        setAttribute() {},
        focus() {},
        select() { selected = true; },
        remove() { removed = true; }
    };
    const documentObject = {
        body: { appendChild() {} },
        createElement: () => textarea,
        execCommand: (command) => command === 'copy'
    };
    const result = await copyFileOperationTraceback('traceback text', { document: documentObject, clipboard: null });
    assert.equal(result, true);
    assert.equal(textarea.value, 'traceback text');
    assert.equal(selected, true);
    assert.equal(removed, true);
});


test('includes rollback failures and error details in traceback', () => {
    const operationError = new Error('playlist reconciliation failed');
    operationError.code = 'PLAYLIST_SYNC_FAILED';
    operationError.details = { completed: ['A.flac'], pending: ['B.flac'] };
    operationError.rollbackError = new Error('native file rollback failed');

    const report = buildFileOperationTraceback({
        operation: 'Paste Selection',
        error: operationError
    });

    assert.match(report, /PLAYLIST_SYNC_FAILED/);
    assert.match(report, /completed/);
    assert.match(report, /pending/);
    assert.match(report, /native file rollback failed/);
});


test('preserves structured SDK error details when the error is not an Error instance', () => {
    const report = buildFileOperationTraceback({
        operation: 'Paste Selection',
        error: {
            message: 'SDK move failed',
            code: 'ACCESS_DENIED',
            reason: 'sharing-violation',
            details: { win32Error: 32 },
            rollbackError: { message: 'rollback also failed', code: 'ROLLBACK_FAILED' }
        }
    });

    assert.match(report, /ACCESS_DENIED/);
    assert.match(report, /sharing-violation/);
    assert.match(report, /win32Error/);
    assert.match(report, /rollback also failed/);
    assert.match(report, /ROLLBACK_FAILED/);
});
