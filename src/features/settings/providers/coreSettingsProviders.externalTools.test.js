import assert from 'node:assert/strict';
import test from 'node:test';
import { createCoreSettingsProviders } from './coreSettingsProviders.js';
import { DEFAULT_EXTERNAL_TOOLS_CONFIG } from '../../activitybar/config/externalTools.js';

function createStorage() {
    const values = new Map();
    return {
        getItem(key) {
            return values.get(key) ?? null;
        },
        setItem(key, value) {
            values.set(key, String(value));
        }
    };
}

test('external-tools usa la ruta del perfil como valor predeterminado de Structure', () => {
    assert.equal(
        DEFAULT_EXTERNAL_TOOLS_CONFIG.structureRepositoryPath,
        '%profile%\\AppData\\Local\\AnuarySignature\\Structure'
    );
});

test('external-tools incluye y persiste la ruta de Structure en el proveedor global', () => {
    const storage = createStorage();
    const provider = createCoreSettingsProviders(storage).find(
        (entry) => entry.id === 'external-tools'
    );

    assert.ok(provider);
    const configuration = {
        ...DEFAULT_EXTERNAL_TOOLS_CONFIG,
        structureRepositoryPath: 'D:\\Repos\\AnuarySignature\\Structure'
    };

    const normalized = provider.validateSettings(configuration);
    provider.applySettings(normalized);

    assert.equal(
        provider.readSettings().structureRepositoryPath,
        'D:\\Repos\\AnuarySignature\\Structure'
    );
});
