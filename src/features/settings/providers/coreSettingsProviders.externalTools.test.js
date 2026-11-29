import assert from 'node:assert/strict';
import test from 'node:test';
import { createCoreSettingsProviders } from './coreSettingsProviders.js';
import { DEFAULT_EXTERNAL_TOOLS_CONFIG } from '../../activitybar/config/externalTools.js';

function createStorage() {
    const values = new Map();
    return {
        getItem(key) { return values.get(key) ?? null; },
        setItem(key, value) { values.set(key, String(value)); }
    };
}

test('external-tools ignora la antigua ruta de Structure y conserva sus campos propios', () => {
    const storage = createStorage();
    const provider = createCoreSettingsProviders(storage).find(
        (entry) => entry.id === 'external-tools'
    );
    assert.ok(provider);
    const normalized = provider.validateSettings({
        ...DEFAULT_EXTERNAL_TOOLS_CONFIG,
        pythonExecutable: 'python.exe',
        structureRepositoryPath: 'D:\\Legacy\\Structure'
    });
    provider.applySettings(normalized);
    const saved = provider.readSettings();
    assert.equal(saved.pythonExecutable, 'python.exe');
    assert.equal(Object.hasOwn(saved, 'structureRepositoryPath'), false);
});
