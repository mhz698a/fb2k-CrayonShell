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

            return Object.freeze({
                status: result.success
                    ? 'available'
                    : result.stale
                        ? 'stale'
                        : 'unavailable',
                loaded: Boolean(snapshot),
                stale: result.stale,
                repositoryPath: snapshot?.repositoryPath || null,
                sourcePath: snapshot?.sourcePath || null,
                loadedAt: snapshot?.loadedAt || null,
                superdomainCount: superdomains.length,
                domainCount,
                lastAttemptAt: status.lastAttemptAt,
                error: result.error || status.error || null
            });
        }
    });
}
