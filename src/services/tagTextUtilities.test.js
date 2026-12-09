import test from 'node:test';
import assert from 'node:assert/strict';
import {
    addNewgroundsEtaSuffix,
    appendIdToTagTitle,
    appendNewgroundsComment,
    cleanHyphens,
    cleanUnderscores,
    cleanUnderscoresAndHyphens,
    formatCalendarDateForTag,
    formatLowerCase,
    formatSentenceCase,
    formatTitleCase,
    formatUpperCase,
    transformTagText
} from './tagTextUtilities.js';

test('cleans underscores, hyphens and the legacy (_) marker', () => {
    assert.equal(cleanUnderscores('  Artist_(Live)_Version  '), 'Artist (Live) Version');
    assert.equal(cleanHyphens('Artist-Name---Live'), 'Artist Name Live');
    assert.equal(cleanUnderscoresAndHyphens('Artist_-_Live'), 'Artist Live');
});

test('formats sentence, lower, upper and title case while preserving the Newgrounds suffix', () => {
    assert.equal(formatSentenceCase('hELLO_WORLD (η)'), 'Hello world (η)');
    assert.equal(formatLowerCase('HELLO_WORLD (η)'), 'hello world (η)');
    assert.equal(formatUpperCase('hello_world (η)'), 'HELLO WORLD (η)');
    assert.equal(formatTitleCase('hELLO_wORLD (η)'), 'Hello World (η)');
});

test('adds the Newgrounds suffix once and migrates the legacy integerNG marker', () => {
    assert.equal(addNewgroundsEtaSuffix('Track integerNG'), 'Track (η)');
    assert.equal(addNewgroundsEtaSuffix('Track_integerNG'), 'Track (η)');
    assert.equal(addNewgroundsEtaSuffix('Track (η)'), 'Track (η)');
});

test('exposes the original text operations through a single dispatcher', () => {
    assert.equal(transformTagText('a_b', 'cleanUnderscores'), 'a b');
    assert.throws(() => transformTagText('x', 'unsupported'), /desconocida/);
});

test('appends a Newgrounds ID without duplicating an existing ID suffix', () => {
    assert.equal(appendIdToTagTitle('Track', '12345'), 'Track (ID: 12345)');
    assert.equal(appendIdToTagTitle('Track (ID: 12345)', '12345'), 'Track (ID: 12345)');
    assert.throws(() => appendIdToTagTitle('Track', '12x'), /solo números/);
});

test('formats the Newgrounds metadata block like the legacy NumHand panel', () => {
    assert.equal(
        appendNewgroundsComment('Existing comment', {
            id: '12345',
            title: 'A song',
            artist: 'An artist'
        }),
        'Existing comment\nTitle: A song\nArtist: An artist\nID: 12345\nURL: https://www.newgrounds.com/audio/listen/12345'
    );
});

test('formats native date input values in the original YYYY/MM/DD convention', () => {
    assert.equal(formatCalendarDateForTag('2026-12-08'), '2026/12/08');
    assert.equal(formatCalendarDateForTag('invalid'), '');
});
