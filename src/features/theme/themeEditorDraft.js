/**
 * Builds the editable payload for ThemeTokenEditorDialog.
 * Keep backgroundImage attached to the draft so color previews and saves
 * cannot silently clear the selected theme background.
 */
export function createThemeTokenEditorDraft(theme) {
    if (!theme || typeof theme !== 'object' || !theme.tokens
        || typeof theme.tokens !== 'object' || Array.isArray(theme.tokens)) {
        throw new TypeError('Se requiere una definición de tema válida para editar.');
    }

    return {
        id: theme.id,
        name: theme.name,
        description: theme.description || '',
        backgroundImage: theme.backgroundImage || '',
        tokens: { ...theme.tokens }
    };
}
