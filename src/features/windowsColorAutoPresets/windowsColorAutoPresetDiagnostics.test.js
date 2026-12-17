import assert from 'node:assert/strict';
import test from 'node:test';
import {
    createWindowsColorAutoPresetDiagnostics,
    sanitizeWindowsColorDiagnosticValue
} from './windowsColorAutoPresetDiagnostics.js';

function createStorage() {
    const values = new Map();
    return {
        values,
        getItem(key) { return values.get(key) ?? null; },
        setItem(key, value) { values.set(key, String(value)); },
        removeItem(key) { values.delete(key); }
    };
}

test('el registro inicia desactivado y no guarda eventos hasta activarse', () => {
    const storage = createStorage();
    const diagnostics = createWindowsColorAutoPresetDiagnostics({ storage });
    assert.equal(diagnostics.getSnapshot().enabled, false);
    assert.equal(diagnostics.record('ignored-event', {}), null);
    assert.equal(diagnostics.getSnapshot().events.length, 0);
    assert.equal(storage.values.has(diagnostics.storageKey), false);
});

test('activar registra operaciones y conserva el estado tras recrear el servicio', () => {
    const storage = createStorage();
    const diagnostics = createWindowsColorAutoPresetDiagnostics({ storage });
    diagnostics.setEnabled(true);
    diagnostics.record('accent-applied', { color: '#123456', readbackVerified: true });

    const restored = createWindowsColorAutoPresetDiagnostics({ storage });
    assert.equal(restored.getSnapshot().enabled, true);
    assert.equal(restored.getSnapshot().events.length, 2);
    assert.equal(restored.getSnapshot().events[1].event, 'accent-applied');
});

test('desactivar deja constancia y detiene el registro posterior', () => {
    const diagnostics = createWindowsColorAutoPresetDiagnostics({ storage: createStorage() });
    diagnostics.setEnabled(true);
    diagnostics.setEnabled(false);
    diagnostics.record('must-not-appear', {});
    const snapshot = diagnostics.getSnapshot();
    assert.equal(snapshot.enabled, false);
    assert.equal(snapshot.events.at(-1).event, 'diagnostics-disabled');
    assert.equal(snapshot.events.some((event) => event.event === 'must-not-appear'), false);
});

test('limita el historial a 240 eventos', () => {
    const diagnostics = createWindowsColorAutoPresetDiagnostics({ storage: createStorage() });
    diagnostics.setEnabled(true);
    for (let index = 0; index < 260; index += 1) {
        diagnostics.record('event', { index });
    }
    const events = diagnostics.getSnapshot().events;
    assert.equal(events.length, 240);
    assert.equal(events.at(-1).details.index, 259);
});

test('conserva los 96 pasos nativos completos de una operación Accent', () => {
    const steps = Array.from({ length: 96 }, (_, index) => ({ stage: 'registry-write', index }));
    const value = sanitizeWindowsColorDiagnosticValue({ operationTrace: { steps } });
    assert.equal(value.operationTrace.steps.length, 96);
    assert.equal(value.operationTrace.steps[95].index, 95);
});

test('conserva los 240 eventos y las 96 etapas nativas en la exportación', () => {
    const nativeSteps = Array.from({ length: 96 }, (_, index) => ({
        stage: 'registry-readback',
        targetIndex: index,
        status: 'succeeded'
    }));
    const events = Array.from({ length: 240 }, (_, index) => ({
        id: index + 1,
        event: 'bridge-operation-steps',
        details: { stepCount: 96, steps: nativeSteps }
    }));

    const sanitized = sanitizeWindowsColorDiagnosticValue({
        events,
        operationTrace: { stepCount: nativeSteps.length, steps: nativeSteps }
    });

    assert.equal(sanitized.events.length, 240);
    assert.equal(sanitized.events.at(-1).id, 240);
    assert.equal(sanitized.events[0].details.steps.length, 96);
    assert.equal(sanitized.events[0].details.steps.at(-1).targetIndex, 95);
    assert.equal(sanitized.operationTrace.steps.length, 96);
    assert.equal(sanitized.operationTrace.steps.at(-1).targetIndex, 95);
});

test('elimina rutas, URL, tokens y claves sensibles del diagnóstico exportable', () => {
    const value = sanitizeWindowsColorDiagnosticValue({
        operation: 'accent.apply',
        filePath: 'C:\\Music\\private.mp3',
        baseUrl: 'http://127.0.0.1:9000',
        token: 'A'.repeat(43),
        error: 'No se pudo aplicar en C:\\Secret\\profile',
        color: '#123456'
    });
    assert.equal(Object.hasOwn(value, 'filePath'), false);
    assert.equal(Object.hasOwn(value, 'baseUrl'), false);
    assert.equal(Object.hasOwn(value, 'token'), false);
    assert.equal(value.error.includes('C:\\Secret'), false);
    assert.equal(value.color, '#123456');
});
