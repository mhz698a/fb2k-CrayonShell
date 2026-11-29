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
        description: 'Estado de lectura de la copia local de infrastructure.json publicada por AnuarySignature.',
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
            const accessHint = errorCode === 'NOT_FOUND'
                ? 'No se encontró la copia local. En AnuarySignature ejecuta Ajustes → Actualizar infraestructura para CrayonShell y comprueba que la ruta asignada apunte a la carpeta CrayonShell del perfil de foobar2000.'
                : errorCode === 'PERMISSION_DENIED'
                    ? 'El Bridge de foo_ui_webview2 rechazó la lectura. Comprueba que el perfil de foobar2000 permita leer %profile%\\CrayonShell\\data\\infrastructure.json.'
                    : null;

            return Object.freeze({
                status: result.success
                    ? 'available'
                    : result.stale
                        ? 'stale'
                        : 'unavailable',
                loaded: Boolean(snapshot),
                stale: result.stale,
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
