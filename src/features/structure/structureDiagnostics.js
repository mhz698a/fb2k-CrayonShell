export const STRUCTURE_DIAGNOSTIC_ID = 'structure.source';

export function createStructureDiagnosticsProvider(structureService) {
    if (!structureService
        || typeof structureService.load !== 'function'
        || typeof structureService.getSnapshot !== 'function'
        || typeof structureService.getStatus !== 'function') {
        throw new TypeError('Se requiere un StructureService válido para registrar sus diagnósticos.');
    }

    return Object.freeze({
        id: STRUCTURE_DIAGNOSTIC_ID,
        label: 'AnuarySignature-Structure',
        description: 'Estado de lectura de infrastructure.json y resolución de dominios.',
        category: 'integrations',
        order: 20,
        async readDiagnostics() {
            const result = await structureService.load();
            const snapshot = structureService.getSnapshot();
            const status = structureService.getStatus();
            const superdomains = snapshot?.infrastructure?.superdomains || [];
            const domainCount = superdomains.reduce(
                (total, superdomain) => total + superdomain.domains.length,
                0
            );
            const error = result.error || status.error || null;
            const errorCode = result.code || status.errorCode || null;
            const accessHint = /system drive path not in whitelist/i.test(error || '')
                ? 'El Bridge rechazó el acceso a una ruta del disco del sistema. Usa una variable expandible admitida por foo_ui_webview2, por ejemplo %profile%\\AppData\\Local\\AnuarySignature\\Structure, y comprueba que el host permita leer la ruta resultante.'
                : errorCode === 'PERMISSION_DENIED'
                    ? 'El Bridge de foo_ui_webview2 rechazó la lectura. Comprueba que la ruta configurada sea expandible por el host y que su política permita acceder al archivo.'
                    : null;

            return Object.freeze({
                status: result.success
                    ? 'available'
                    : result.stale
                        ? 'stale'
                        : 'unavailable',
                loaded: Boolean(snapshot),
                stale: result.stale,
                repositoryPath: status.repositoryPath || snapshot?.repositoryPath || null,
                sourcePath: status.sourcePath || snapshot?.sourcePath || null,
                loadedAt: snapshot?.loadedAt || null,
                superdomainCount: superdomains.length,
                domainCount,
                lastAttemptAt: status.lastAttemptAt,
                errorCode,
                accessHint,
                error
            });
        }
    });
}
