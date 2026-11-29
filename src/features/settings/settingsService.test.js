import assert from 'node:assert/strict';
import test from 'node:test';
import { createSettingsRegistry } from './settingsRegistry.js';
import { createDiagnosticsRegistry } from './diagnosticsRegistry.js';
import { createSettingsService } from './settingsService.js';

function createProvider(id, initialValue = 'initial', overrides = {}) {
    let value = initialValue;
    return {
        id,
        label: id,
        description: 'Provider ' + id,
        version: 1,
        order: 10,
        readSettings: () => ({ value }),
        validateSettings(candidate) {
            if (!candidate || typeof candidate.value !== 'string') {
                throw new TypeError('value must be a string');
            }
            return { value: candidate.value.trim() };
        },
        applySettings(candidate) {
            value = candidate.value;
            return value;
        },
        getValue: () => value,
        ...overrides
    };
}

test('central service reads and validates settings without exposing provider storage', () => {
    const registry = createSettingsRegistry();
    const provider = createProvider('core.ui');
    registry.register(provider);
    const service = createSettingsService({ registry });

    assert.deepEqual(service.getSettings('core.ui'), { value: 'initial' });
    assert.deepEqual(service.getSnapshot(), {
        revision: 1,
        providers: [{
            id: 'core.ui',
            label: 'core.ui',
            description: 'Provider core.ui',
            version: 1,
            order: 10,
            status: 'ready',
            settings: { value: 'initial' },
            error: null
        }]
    });
    assert.deepEqual(service.validateSettings('core.ui', { value: ' next ' }), {
        value: 'next'
    });
});

test('central service applies normalized settings through the owning provider', () => {
    const registry = createSettingsRegistry();
    const provider = createProvider('external-tools');
    registry.register(provider);
    const service = createSettingsService({ registry });

    assert.equal(service.applySettings('external-tools', { value: ' updated ' }), 'updated');
    assert.equal(provider.getValue(), 'updated');
    assert.throws(() => service.applySettings('missing', { value: 'x' }), /No existe un proveedor/);
});

test('successful writes notify subscribers and advance the service revision', () => {
    const registry = createSettingsRegistry();
    registry.register(createProvider('core.ui'));
    const service = createSettingsService({ registry });
    const events = [];
    const unsubscribe = service.subscribe((event) => events.push(event));

    service.applySettings('core.ui', { value: 'updated' });

    assert.equal(events.length, 1);
    assert.equal(events[0].type, 'settings-applied');
    assert.deepEqual(events[0].providerIds, ['core.ui']);
    assert.equal(service.getSnapshot().revision, 2);
    unsubscribe();
});

test('snapshot isolates a provider read failure instead of hiding other settings', () => {
    const registry = createSettingsRegistry();
    registry.registerMany([
        createProvider('good'),
        createProvider('broken', 'bad', {
            readSettings() { throw new Error('Storage unavailable'); }
        })
    ]);
    const service = createSettingsService({ registry });
    const snapshot = service.getSnapshot();

    assert.equal(snapshot.providers.find((entry) => entry.id === 'good').status, 'ready');
    assert.equal(snapshot.providers.find((entry) => entry.id === 'broken').status, 'error');
    assert.match(snapshot.providers.find((entry) => entry.id === 'broken').error, /Storage unavailable/);
});

test('diagnostics are read-only, centrally collected and failures are isolated per module', async () => {
    const registry = createSettingsRegistry();
    const diagnosticsRegistry = createDiagnosticsRegistry({
        now: () => new Date('2026-11-28T12:00:00.000Z')
    });
    diagnosticsRegistry.registerMany([
        {
            id: 'host.bridge',
            label: 'Host bridge',
            category: 'host',
            readDiagnostics: () => ({ connected: true })
        },
        {
            id: 'structure.source',
            label: 'Structure source',
            category: 'structure',
            readDiagnostics: () => { throw new Error('Access denied'); }
        }
    ]);
    const service = createSettingsService({ registry, diagnosticsRegistry });

    assert.deepEqual(service.getDiagnosticsProviders().map((entry) => entry.id), [
        'host.bridge',
        'structure.source'
    ]);

    const snapshot = await service.collectDiagnostics();
    assert.equal(snapshot.providers[0].status, 'ready');
    assert.deepEqual(snapshot.providers[0].data, { connected: true });
    assert.equal(snapshot.providers[1].status, 'error');
    assert.equal(snapshot.providers[1].error, 'Access denied');
    assert.equal(snapshot.checkedAt, '2026-11-28T12:00:00.000Z');
});

test('subscriptions observe settings and diagnostics registry changes', () => {
    const registry = createSettingsRegistry();
    const diagnosticsRegistry = createDiagnosticsRegistry();
    const service = createSettingsService({ registry, diagnosticsRegistry });
    let notifications = 0;
    const unsubscribe = service.subscribe(() => { notifications += 1; });

    registry.register(createProvider('playlist'));
    diagnosticsRegistry.register({
        id: 'playlist.runtime',
        label: 'Playlist runtime',
        readDiagnostics: () => ({ ready: true })
    });

    unsubscribe();
    registry.register(createProvider('core.ui'));
    assert.equal(notifications, 2);
});

test('central service exposes the existing portable backup contract', () => {
    const registry = createSettingsRegistry();
    registry.register(createProvider('core.ui'));
    const service = createSettingsService({ registry });
    const backup = service.createBackup({ now: () => new Date('2026-11-28T12:00:00.000Z') });

    assert.equal(backup.format, 'crayonshell-settings');
    assert.equal(service.inspectBackup(backup).canApply, true);
    assert.match(service.serializeBackup(), /"crayonshell-settings"/);
});
