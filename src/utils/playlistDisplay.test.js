import test from 'node:test';
import assert from 'node:assert/strict';
import {
    formatItemLine,
    formatItemSubtitle
} from './playlistDisplay.js';

const item = {
    index: 4,
    path: 'C:\\Music\\Track Name.mp3',
    absolutePath: 'C:\\Music\\Track Name.mp3',
    details: '2026. Track Name',
    duration: '03:25',
    title: 'Track Title',
    artist: 'Artist Name',
    subsong: 2
};

test('preserves the existing first and second line formats by default', () => {
    assert.equal(
        formatItemLine(item, -1, 'stopped'),
        '        5 :: 2026. Track Name'
    );
    assert.equal(
        formatItemSubtitle(item),
        '03:25 - Track Title - Artist Name'
    );
});

test('interpolates available fields in customized playlist templates', () => {
    const settings = {
        firstLine: '{index}. {title} ({subsong})',
        secondLine: '{artist} · {duration} · {filenameWithoutExtension}'
    };
    assert.equal(formatItemLine(item, 4, 'playing', settings), '▶   5. Track Title (2)');
    assert.equal(formatItemSubtitle(item, settings), 'Artist Name · 03:25 · Track Name');
});

test('uses metadata and filename fallbacks and retains unknown template fields literally', () => {
    const noTags = { ...item, title: '', artist: '', details: '' };
    assert.equal(
        formatItemSubtitle(noTags, { secondLine: '{metadata} {unknown}' }),
        'Track Name {unknown}'
    );
});
