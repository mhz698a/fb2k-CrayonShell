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

test('exposes the Yearbook year and filename without extension in details', () => {
    const chapteredVideo = {
        ...item,
        path: 'E:\\\\_Internal\\\\2026\\\\23. music\\\\Rite of Spring.mp4',
        absolutePath: 'E:\\\\_Internal\\\\2026\\\\23. music\\\\Rite of Spring.mp4',
        details: '2026. Rite of Spring.mp4 [Video]'
    };

    assert.equal(
        formatItemLine(chapteredVideo, -1, 'stopped', {
            firstLine: '{index} :: {details} ({year}) / {filenameWithoutExtension}',
            secondLine: '{duration}'
        }),
        '        5 :: 2026. Rite of Spring (2026) / Rite of Spring'
    );
});

test('omits the year prefix from details when the playlist path has no Yearbook year', () => {
    const noYear = {
        ...item,
        path: 'C:\\\\Videos\\\\Rite of Spring.mp4',
        details: 'Rite of Spring.mp4 [Video]'
    };

    assert.equal(
        formatItemLine(noYear, -1, 'stopped', { firstLine: '{details} · {year}' }),
        '        Rite of Spring · '
    );
});

test('uses metadata and filename fallbacks and retains unknown template fields literally', () => {
    const noTags = { ...item, title: '', artist: '', details: '' };
    assert.equal(
        formatItemSubtitle(noTags, { secondLine: '{metadata} {unknown}' }),
        'Track Name {unknown}'
    );
});
