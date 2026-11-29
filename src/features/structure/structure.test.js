import assert from 'node:assert/strict';
import test from 'node:test';
import {
    normalizeStructureInfrastructure,
    extractStructureYearFromPath,
    resolveStructureFolderMarker,
    resolveStructureFolderMarkersFromPath,
    resolveStructurePath,
    resolveStructureYear,
    STRUCTURE_FOLDER_MARKERS
} from './structureInfrastructure.js';
import {
    createStructureService,
    getStructureSourcePaths,
    normalizeStructureRepositoryPath
} from './structureService.js';
import {
    createStructureDiagnosticsProvider,
    STRUCTURE_DIAGNOSTIC_ID
} from './structureDiagnostics.js';

const infrastructureFixture = [
    {
        super_id: 1,
        superdomain: 'origines_de_natalia',
        domains: [
            { id: 0, domain: 'paragénesis_de_amelia', range: '1999-2003', role: 'protodominio' },
            { id: 1, domain: 'genesis_de_natalia', range: '2004-2008', role: 'deuterodomain_alejandra_maya' },
            { id: 2, domain: 'hermandad_de_renata', range: '2009-2011', role: 'exodomain_aurora_maya' }
        ],
        connections: []
    },
    {
        super_id: 2,
        superdomain: 'recognitio_de_rachel',
        domains: [
            { id: 3, domain: 'hermandad_de_paulina', range: '2012-2014' },
            { id: 4, domain: 'hermandad_de_rachel', range: '2015-2018' },
            { id: 5, domain: 'manifiesto_astroturquesa', range: '2019-2022' }
        ],
        connections: []
    },
    {
        super_id: 3,
        superdomain: 'redimere_de_dorothy',
        domains: [
            { id: 6, domain: 'manifiesto_sobrescritor', range: '2023-2025' },
            { id: 7, domain: 'manifiesto_de_dorothy', range: '2026-2028' },
            { id: 8, domain: 'anadema_de_dolores', range: '2029-2032' }
        ],
        connections: []
    }
];

const root = 'E:\\_Internal\\AnuarySignature-Structure';
const paths = getStructureSourcePaths(root);


function createSdk(overrides = {}) {
    const documents = {
        [paths.infrastructure]: JSON.stringify(infrastructureFixture),
        ...overrides
    };
    return {
        file: {
            async read(path) {
                if (!(path in documents)) {
                    return { success: false, code: 'NOT_FOUND', error: 'Not found' };
                }
                return { success: true, content: documents[path], size: documents[path].length };
            }
        }
    };
}

test('normaliza infraestructura y resuelve intervalos inclusivos desde la fuente canónica', () => {
    const normalized = normalizeStructureInfrastructure(infrastructureFixture);
    assert.equal(normalized.superdomains.length, 3);
    assert.equal(resolveStructureYear(normalized, 1999).domain, 'paragénesis_de_amelia');
    assert.equal(resolveStructureYear(normalized, '2003').domain, 'paragénesis_de_amelia');
    assert.equal(resolveStructureYear(normalized, 2004).domain, 'genesis_de_natalia');
    assert.equal(resolveStructureYear(normalized, 2012).superdomain, 'recognitio_de_rachel');
    assert.equal(resolveStructureYear(normalized, 2026).domain, 'manifiesto_de_dorothy');
    assert.equal(resolveStructureYear(normalized, 2032).domain, 'anadema_de_dolores');
    assert.equal(resolveStructureYear(normalized, 2033), null);
});

test('rechaza intervalos ausentes, invertidos o superpuestos', () => {
    assert.throws(() => normalizeStructureInfrastructure([
        { super_id: 1, superdomain: 'one', domains: [{ id: 1, domain: 'bad', range: '2030-2029' }] }
    ]), /no es válido/);

    assert.throws(() => normalizeStructureInfrastructure([
        { super_id: 1, superdomain: 'one', domains: [
            { id: 1, domain: 'first', range: '2000-2005' },
            { id: 2, domain: 'second', range: '2005-2010' }
        ] }
    ]), /se superponen/);
});

test('conserva los dieciocho sufijos de clasificación del titlebar heredado', () => {
    assert.equal(STRUCTURE_FOLDER_MARKERS.length, 18);
    assert.deepEqual(resolveStructureFolderMarker('Album_b.rt'), {
        suffix: '_b.rt',
        type: 'base.registrytheme'
    });
    assert.deepEqual(resolveStructureFolderMarker('Albumd.r'), {
        suffix: 'd.r',
        type: 'domainbase.registry'
    });
    assert.equal(resolveStructureFolderMarker('Album ordinary'), null);
});

test('detecta los marcadores CUI heredados en los segmentos de carpeta de una pista', () => {
    const markers = resolveStructureFolderMarkersFromPath(
        'E:\\_Internal\\2026\\superdomain_s.rt\\domain_d.rt\\base_b.rt\\Album\\track.flac'
    );

    assert.deepEqual(markers.map(({ suffix, type, folderName }) => ({ suffix, type, folderName })), [
        { suffix: '_s.rt', type: 'superdomainbase.registrytheme', folderName: 'superdomain_s.rt' },
        { suffix: '_d.rt', type: 'domainbase.registrytheme', folderName: 'domain_d.rt' },
        { suffix: '_b.rt', type: 'base.registrytheme', folderName: 'base_b.rt' }
    ]);
    assert.deepEqual(
        resolveStructureFolderMarkersFromPath('E:/Music/song.flac'),
        []
    );
});

test('extrae el año relativo a la raíz configurada de Yearbook Explorer', () => {
    assert.equal(
        extractStructureYearFromPath('E:\\_Internal\\2024\\Album\\song.flac', 'E:\\_Internal'),
        2024
    );
    assert.equal(
        extractStructureYearFromPath('e:/_internal/2024/Album/song.flac', 'E:\\_Internal'),
        2024
    );
    assert.equal(
        extractStructureYearFromPath('E:\\_Internal-old\\2024\\song.flac', 'E:\\_Internal'),
        null
    );
    assert.equal(
        extractStructureYearFromPath('E:\\_Internal\\Unknown\\song.flac', 'E:\\_Internal'),
        null
    );
    assert.equal(
        extractStructureYearFromPath('E:\\_Internal\\2024\\song.flac', ''),
        null
    );
});

test('resuelve dominio y superdominio a partir de una ruta de Yearbook', () => {
    const normalized = normalizeStructureInfrastructure(infrastructureFixture);
    const result = resolveStructurePath(
        normalized,
        'E:\\_Internal\\2026\\Album\\song.flac',
        'E:\\_Internal'
    );

    assert.equal(result.year, 2026);
    assert.equal(result.domain, 'manifiesto_de_dorothy');
    assert.equal(result.superdomain, 'redimere_de_dorothy');
    assert.equal(resolveStructurePath(normalized, 'E:\\Music\\song.flac', 'E:\\_Internal'), null);
});

test('normaliza la ruta de Structure y apunta únicamente a infrastructure.json', () => {
    assert.equal(
        normalizeStructureRepositoryPath('  C:/Data/Structure/  '),
        'C:\\Data\\Structure'
    );
    assert.equal(
        normalizeStructureRepositoryPath('E:\\'),
        'E:\\'
    );
    assert.deepEqual(paths, {
        infrastructure: root + '\\__structure__\\infrastructure.json'
    });
    const profileRoot = String.raw`%profile%\AppData\Local\AnuarySignature\Structure`;
    assert.equal(
        normalizeStructureRepositoryPath(' %profile%/AppData/Local/AnuarySignature/Structure/ '),
        profileRoot
    );
    assert.deepEqual(getStructureSourcePaths(profileRoot), {
        infrastructure: profileRoot + String.raw`\__structure__\infrastructure.json`
    });
    assert.throws(() => getStructureSourcePaths('%APPDATA%\\AnuarySignature\\Structure'), /absoluta/);
    assert.throws(() => getStructureSourcePaths('relative\\Structure'), /absoluta/);
});

test('carga snapshot y resuelve desde datos actuales sin depender de GitHub', async () => {
    const service = createStructureService({
        getRepositoryPath: () => root,
        getSdk: () => createSdk(),
        now: () => new Date('2026-11-28T12:00:00.000Z')
    });

    const result = await service.load();
    assert.equal(result.success, true);
    assert.equal(result.stale, false);
    assert.equal(result.snapshot.sourcePath, paths.infrastructure);
    assert.equal(resolveStructureYear(result.snapshot.infrastructure, 2027).domain, 'manifiesto_de_dorothy');
    assert.equal(service.getStatus().loaded, true);
});

test('mantiene el último snapshot válido ante una ruta inaccesible o un JSON inválido', async () => {
    let sdk = createSdk();
    const service = createStructureService({
        getRepositoryPath: () => root,
        getSdk: () => sdk
    });

    const first = await service.load();
    assert.equal(first.success, true);

    sdk = createSdk({
        [paths.infrastructure]: '{ invalid'
    });
    const failed = await service.load();
    assert.equal(failed.success, false);
    assert.equal(failed.stale, true);
    assert.equal(failed.snapshot, first.snapshot);
    assert.match(failed.error, /JSON válido/);

    sdk = {
        file: {
            async read() {
                return { success: false, code: 'PERMISSION_DENIED', error: 'Access denied' };
            }
        }
    };
    const denied = await service.load();
    assert.equal(denied.success, false);
    assert.equal(denied.stale, true);
    assert.match(denied.error, /Access denied/);
});

test('conserva la ruta que intentó leer aunque el primer acceso sea denegado', async () => {
    const service = createStructureService({
        getRepositoryPath: () => root,
        getSdk: () => ({
            file: {
                async read() {
                    return {
                        success: false,
                        code: 'PERMISSION_DENIED',
                        error: 'Access denied: system drive path not in whitelist'
                    };
                }
            }
        })
    });

    const result = await service.load();
    const status = service.getStatus();

    assert.equal(result.success, false);
    assert.equal(result.code, 'PERMISSION_DENIED');
    assert.equal(status.repositoryPath, root);
    assert.equal(status.sourcePath, paths.infrastructure);
    assert.equal(status.errorCode, 'PERMISSION_DENIED');
});

test('no intenta leer ni evaluar foo_ui_cui_titlebar.txt', async () => {
    const requestedPaths = [];
    const service = createStructureService({
        getRepositoryPath: () => root,
        getSdk: () => ({
            file: {
                async read(path) {
                    requestedPaths.push(path);
                    if (path !== paths.infrastructure) {
                        return { success: false, code: 'PERMISSION_DENIED', error: 'Not allowed' };
                    }
                    return {
                        success: true,
                        content: JSON.stringify(infrastructureFixture)
                    };
                }
            }
        })
    });

    const result = await service.load();
    assert.equal(result.success, true);
    assert.deepEqual(requestedPaths, [paths.infrastructure]);
    assert.equal(Object.hasOwn(result.snapshot, 'titlebarDefinition'), false);
});

test('Structure diagnostics report stale data without discarding the last valid snapshot', async () => {
    const diagnostics = createStructureDiagnosticsProvider({
        async load() {
            return { success: false, stale: true, error: 'Access denied' };
        },
        getSnapshot() {
            return {
                repositoryPath: root,
                sourcePath: paths.infrastructure,
                loadedAt: '2026-11-28T12:00:00.000Z',
                infrastructure: {
                    superdomains: [
                        { domains: [{}, {}, {}] },
                        { domains: [{}, {}] }
                    ]
                }
            };
        },
        getStatus() {
            return {
                loaded: true,
                stale: true,
                lastAttemptAt: '2026-11-28T12:01:00.000Z',
                error: 'Access denied'
            };
        }
    });

    const snapshot = await diagnostics.readDiagnostics();
    assert.equal(diagnostics.id, STRUCTURE_DIAGNOSTIC_ID);
    assert.equal(snapshot.status, 'stale');
    assert.equal(snapshot.loaded, true);
    assert.equal(snapshot.superdomainCount, 2);
    assert.equal(snapshot.domainCount, 5);
    assert.equal(snapshot.error, 'Access denied');
});


test('Structure diagnostics show the attempted path and access hint on initial denial', async () => {
    const diagnostics = createStructureDiagnosticsProvider({
        async load() {
            return {
                success: false,
                stale: false,
                code: 'PERMISSION_DENIED',
                error: 'No se pudo leer infrastructure.json: file.read: path security denied for path: Access denied: system drive path not in whitelist'
            };
        },
        getSnapshot() {
            return null;
        },
        getStatus() {
            return {
                loaded: false,
                stale: false,
                repositoryPath: root,
                sourcePath: paths.infrastructure,
                lastAttemptAt: '2026-11-29T05:47:11.838Z',
                errorCode: 'PERMISSION_DENIED',
                error: 'No se pudo leer infrastructure.json: file.read: path security denied for path: Access denied: system drive path not in whitelist'
            };
        }
    });

    const snapshot = await diagnostics.readDiagnostics();
    assert.equal(snapshot.status, 'unavailable');
    assert.equal(snapshot.loaded, false);
    assert.equal(snapshot.repositoryPath, root);
    assert.equal(snapshot.sourcePath, paths.infrastructure);
    assert.equal(snapshot.errorCode, 'PERMISSION_DENIED');
    assert.match(snapshot.accessHint, /%profile%/);
    assert.doesNotMatch(snapshot.accessHint, /Mueve el checkout/);
});
test('Structure diagnostics explican que %profile% apunta al perfil de foobar2000', async () => {
    const profileRoot = String.raw`%profile%\\AppData\\Local\\AnuarySignature\\Structure`;
    const diagnostics = createStructureDiagnosticsProvider({
        async load() {
            return { success: false, stale: false, code: 'NOT_FOUND', error: 'No se pudo leer infrastructure.json: Not found' };
        },
        getSnapshot() { return null; },
        getStatus() {
            return {
                loaded: false, stale: false, repositoryPath: profileRoot,
                sourcePath: profileRoot + String.raw`\\__structure__\\infrastructure.json`,
                errorCode: 'NOT_FOUND', error: 'Not found'
            };
        }
    });
    const snapshot = await diagnostics.readDiagnostics();
    assert.match(snapshot.accessHint, /perfil de foobar2000/);
    assert.match(snapshot.accessHint, /no a C:\\\\Users/);
});
