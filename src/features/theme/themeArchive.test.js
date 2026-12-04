import assert from 'node:assert/strict';
import test from 'node:test';
import { BUILT_IN_THEMES } from './themePresets.js';
import { createThemeArchive, readThemeArchive } from './themeArchive.js';

test('exporta e importa un archivo ZIP con theme.json en la raíz', async () => {
    const theme = {
        ...BUILT_IN_THEMES[2],
        id: 'archive-test',
        name: 'Archive Test'
    };
    const archive = createThemeArchive(theme);
    assert.equal(new DataView(archive.buffer).getUint32(0, true), 0x04034b50);

    const restored = await readThemeArchive(archive);
    assert.equal(restored.format, 'crayonshell-theme');
    assert.equal(restored.formatVersion, 2);
    assert.equal(restored.id, 'archive-test');
    assert.equal(restored.name, 'Archive Test');
    assert.deepEqual(restored.tokens, theme.tokens);
});

test('rechaza archivos ZIP sin theme.json', async () => {
    const invalid = new Uint8Array(22);
    assert.equal(await readThemeArchive(invalid).then(() => false, () => true), true);
});
