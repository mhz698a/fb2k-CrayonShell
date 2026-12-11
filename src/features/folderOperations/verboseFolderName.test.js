import test from 'node:test';
import assert from 'node:assert/strict';
import {
    buildTraditionalSubfolderName,
    buildVerboseSubfolderName,
    splitNumericFolderPrefix,
    splitVerboseSubfolderName,
    validateSubfolderName
} from './verboseFolderName.js';

const architecture = {
    '_s.rt': '_superdomainbase.registrytheme',
    's.rt': 'superdomainbase.registrytheme',
    '_s.r': '_superdomainbase.registry',
    's.r': 'superdomainbase.registry',
    'b.r': 'base.registry'
};

test('parses and preserves the numeric prefix and verbose suffix', () => {
    assert.deepEqual(
        splitVerboseSubfolderName('23. s.r.ballerina_night', architecture),
        {
            prefix: '23. ',
            raw: 's.r',
            display: 'superdomainbase.registry',
            suffix: 'ballerina_night',
            recognized: true
        }
    );
});

test('matches the longest identifier before shorter overlapping identifiers', () => {
    assert.equal(
        splitVerboseSubfolderName('23. _s.rt.night', architecture).raw,
        '_s.rt'
    );
    assert.equal(
        splitVerboseSubfolderName('23. s.rt.night', architecture).raw,
        's.rt'
    );
});

test('does not guess an identifier for an unrecognized folder name', () => {
    const result = splitVerboseSubfolderName('23. unknown_name', architecture);
    assert.equal(result.recognized, false);
    assert.equal(result.raw, '');
    assert.equal(result.suffix, 'unknown_name');
});

test('Verbose composes the physical name with the raw identifier, not the display label', () => {
    assert.equal(
        buildVerboseSubfolderName({
            prefix: '23. ',
            raw: 's.r',
            suffix: 'ballerina_night'
        }),
        '23. s.r.ballerina_night'
    );
    assert.throws(() => buildVerboseSubfolderName({ prefix: '23. ', suffix: 'night' }), /identificador/);
});

test('Traditional keeps the existing numeric prefix unchanged', () => {
    assert.deepEqual(splitNumericFolderPrefix('23. old_name'), { prefix: '23. ', body: 'old_name' });
    assert.equal(buildTraditionalSubfolderName('23. old_name', 'new_name'), '23. new_name');
    assert.equal(buildTraditionalSubfolderName('plain_name', 'new_name'), 'new_name');
});

test('validates Windows folder components and reserved device names', () => {
    assert.equal(validateSubfolderName('23. s.r.new_folder'), '23. s.r.new_folder');
    for (const invalid of ['', ' ', '.', '..', 'folder\\child', 'name?', 'name.', 'name ', 'CON', 'LPT2.txt']) {
        assert.throws(() => validateSubfolderName(invalid));
    }
});
