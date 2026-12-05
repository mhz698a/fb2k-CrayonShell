import assert from 'node:assert/strict';
import test from 'node:test';
import {
    rankGlobalSpotlightItems,
    rankPlaylistItems
} from './spotlightSearch.js';

test('global ranking prioritizes title, then artist and album over location/path', () => {
    const items = [
        {
            handle: 'path-one',
            libraryIndex: 0,
            title: 'A different song',
            artist: 'Nemo Project',
            album: 'Live',
            path: 'E:\\Music\\Nemo Project\\song.flac'
        },
        {
            handle: 'path-two',
            libraryIndex: 1,
            title: 'Nemo',
            artist: 'Nightwish',
            album: 'Once',
            path: 'E:\\Music\\Nightwish\\Once\\Nemo.flac'
        }
    ];

    const ranked = rankGlobalSpotlightItems(items, 'Nemo');
    assert.equal(ranked[0].handle, 'path-two');
});

test('global ranking can use Yearbook location labels as supplementary fields', () => {
    const items = [
        {
            handle: 'other',
            libraryIndex: 0,
            title: 'Different',
            artist: 'Someone',
            location: { kind: 'other' },
            path: 'E:\\Music\\Other\\file.flac'
        },
        {
            handle: 'yearbook',
            libraryIndex: 1,
            title: 'Different',
            artist: 'Someone',
            location: {
                kind: 'yearbook',
                yearLabel: '2026',
                subfolderLabel: 'Symphonic'
            },
            path: 'E:\\_Internal\\2026\\Person\\Symphonic\\file.flac'
        }
    ];

    const ranked = rankGlobalSpotlightItems(items, 'Symphonic');
    assert.equal(ranked[0].handle, 'yearbook');
});

test('active-playlist fuzzy ranking retains its existing API and behavior', () => {
    const items = [
        { index: 0, title: 'The Song', artist: 'Other Artist', details: 'Album', path: 'E:\\Music\\one.flac' },
        { index: 1, title: 'Song', artist: 'Artist', details: 'Album', path: 'E:\\Music\\two.flac' }
    ];

    assert.equal(rankPlaylistItems(items, 'Song')[0].index, 1);
});
