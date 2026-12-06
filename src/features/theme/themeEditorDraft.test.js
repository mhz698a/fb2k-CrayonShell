import assert from 'node:assert/strict';
import test from 'node:test';
import { createThemeTokenEditorDraft } from './themeEditorDraft.js';
import { normalizeThemeDefinition } from './themePresets.js';

test('theme color editor drafts retain the assigned background image through color edits and saves', () => {
    const theme = {
        id: 'custom-night',
        name: 'Custom Night',
        description: 'Dark theme',
        backgroundImage: '../backgrounds/bg_1234567890abcdef1234567890abcdef.webp',
        tokens: {
            appBackground: '#101418',
            accent: '#1477b8'
        }
    };

    const draft = createThemeTokenEditorDraft(theme);
    const editedDraft = {
        ...draft,
        tokens: {
            ...draft.tokens,
            accent: '#29a9d8'
        }
    };
    const saved = normalizeThemeDefinition(editedDraft);

    assert.equal(draft.backgroundImage, theme.backgroundImage);
    assert.equal(editedDraft.backgroundImage, theme.backgroundImage);
    assert.equal(saved.backgroundImage, theme.backgroundImage);
    assert.equal(saved.tokens.accent, '#29a9d8');
});

test('theme editor drafts preserve themes that do not have an assigned background', () => {
    const draft = createThemeTokenEditorDraft({
        id: 'custom-no-background',
        name: 'No Background',
        tokens: { accent: '#1477b8' }
    });

    assert.equal(draft.backgroundImage, '');
});
