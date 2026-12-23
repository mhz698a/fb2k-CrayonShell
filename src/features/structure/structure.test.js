import assert from 'node:assert/strict';
import test from 'node:test';
import {
    normalizeStructureInfrastructure,
    resolveStructureFolderCaption,
    resolveStructureFolderMarker,
    resolveStructureFolderMarkersFromPath,
    resolveStructureFolderCaptionFromPath,
    resolveStructureYear,
    getStructureClassificationOptions,
    STRUCTURE_CLASSIFICATION_FORBIDDEN_VALUE,
    STRUCTURE_FOLDER_MARKERS
} from './structureInfrastructure.js';
import {
    createStructureService,
    getStructureSourcePaths,
    VERBOSE_FOLDER_MAP_FILES,
    getVerboseFolderMapPaths,
    normalizeVerboseFolderMap,
    createVerboseFolderMapsService
} from './structureService.js';
import {
    createStructureDiagnosticsProvider,
    STRUCTURE_DIAGNOSTIC_ID
} from './structureDiagnostics.js';

const infrastructureFixture = [
    {
        super_id: 1,
        superdomain: 'fixture_superdomain_alpha',
        domains: [
            { id: 0, domain: 'fixture_domain_1999_2003', range: '1999-2003', role: 'protodominio' },
            { id: 1, domain: 'fixture_domain_2004_2008', range: '2004-2008', role: 'deuterodomain_alejandra_maya' },
            { id: 2, domain: 'fixture_domain_2009_2011', range: '2009-2011', role: 'exodomain_aurora_maya' }
        ],
        connections: []
    },
    {
        super_id: 2,
        superdomain: 'fixture_superdomain_beta',
        domains: [
            { id: 3, domain: 'fixture_domain_2012_2014', range: '2012-2014' },
            { id: 4, domain: 'fixture_domain_2015_2018', range: '2015-2018' },
            { id: 5, domain: 'fixture_domain_2019_2022', range: '2019-2022' }
        ],
        connections: []
    },
    {
        super_id: 3,
        superdomain: 'fixture_superdomain_gamma',
        domains: [
            { id: 6, domain: 'fixture_domain_2023_2025', range: '2023-2025' },
            { id: 7, domain: 'fixture_domain_2026_2028', range: '2026-2028' },
            { id: 8, domain: 'fixture_domain_2029_2032', range: '2029-2032' }
        ],
        connections: []
    }
];

const paths = getStructureSourcePaths();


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
    assert.equal(resolveStructureYear(normalized, 1999).domain, 'fixture_domain_1999_2003');
    assert.equal(resolveStructureYear(normalized, '2003').domain, 'fixture_domain_1999_2003');
    assert.equal(resolveStructureYear(normalized, 2004).domain, 'fixture_domain_2004_2008');
    assert.equal(resolveStructureYear(normalized, 2012).superdomain, 'fixture_superdomain_beta');
    assert.equal(resolveStructureYear(normalized, 2026).domain, 'fixture_domain_2026_2028');
    assert.equal(resolveStructureYear(normalized, 2032).domain, 'fixture_domain_2029_2032');
    assert.equal(resolveStructureYear(normalized, 2033), null);
});

test('conserva clasificaciones de infraestructura dinámicas y representa null como forbidden-non-existent', () => {
    const infrastructure = normalizeStructureInfrastructure([
        {
            super_id: 50,
            superdomain: 'classified_superdomain',
            domains: [
                {
                    id: 50,
                    domain: 'classified_domain_2020',
                    range: '2020-2021',
                    role: 'root_role',
                    interdomain: null,
                    hyperdomian: 'hyperdomain_value',
                    custom_classification: 'custom_value'
                },
                {
                    id: 51,
                    domain: 'classified_domain_2022',
                    range: '2022-2023',
                    role: null,
                    holodomain: null,
                    custom_classification: 'second_custom_value'
                }
            ]
        }
    ]);

    const firstDomain = resolveStructureYear(infrastructure, 2020);
    const secondDomain = resolveStructureYear(infrastructure, 2022);

    assert.equal(firstDomain.classifications.interdomain, STRUCTURE_CLASSIFICATION_FORBIDDEN_VALUE);
    assert.equal(firstDomain.classifications.hyperdomian, 'hyperdomain_value');
    assert.equal(firstDomain.classifications.custom_classification, 'custom_value');
    assert.equal(secondDomain.classifications.role, STRUCTURE_CLASSIFICATION_FORBIDDEN_VALUE);
    assert.equal(secondDomain.classifications.holodomain, STRUCTURE_CLASSIFICATION_FORBIDDEN_VALUE);
    assert.deepEqual(
        getStructureClassificationOptions(infrastructure).map((option) => option.value).sort(),
        ['custom_classification', 'holodomain', 'hyperdomian', 'interdomain', 'role']
    );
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
    const baseMarker = resolveStructureFolderMarker('Album_b.rt');
    assert.equal(baseMarker.suffix, '_b.rt');
    assert.equal(baseMarker.type, 'base.registrytheme');
    const domainMarker = resolveStructureFolderMarker('Albumd.r');
    assert.equal(domainMarker.suffix, 'd.r');
    assert.equal(domainMarker.type, 'domainbase.registry');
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

test('resuelve identificadores Verbose desde los mapas JSON y busca en carpetas ascendentes', () => {
    const maps = {
        architecture: {
            'in.r': 'interdomain.registry',
            'hp.r': 'hyperdomain.registry',
            'hl.r': 'holodomain.registry'
        },
        business: {
            'in.r': 'thread.registry'
        }
    };

    assert.equal(
        resolveStructureFolderCaptionFromPath(
            'E:\\Music\\23. in.r\\Album\\track.flac',
            null,
            maps
        ),
        '[23. interdomain.registry]'
    );
    assert.equal(
        resolveStructureFolderCaptionFromPath(
            'E:\\Music\\23. in.r.mix\\track.flac',
            null,
            maps,
            'business'
        ),
        '[23. thread.registry.mix]'
    );
    assert.equal(
        resolveStructureFolderCaptionFromPath(
            'E:\\Music\\23. hp.r\\track.flac',
            null,
            maps
        ),
        '[23. hyperdomain.registry]'
    );
    assert.equal(
        resolveStructureFolderCaptionFromPath(
            'E:\\Music\\23. hl.r\\track.flac',
            null,
            maps
        ),
        '[23. holodomain.registry]'
    );
});

test('usa la copia local de infrastructure.json dentro del perfil de foobar2000', () => {
    assert.equal(
        paths.infrastructure,
        '%profile%\\CrayonShell\\data\\infrastructure.json'
    );
    assert.deepEqual(getStructureSourcePaths(), paths);
});
test('carga snapshot y resuelve desde datos actuales sin depender de GitHub', async () => {
    const service = createStructureService({
        getSourcePath: () => paths.infrastructure,
        getSdk: () => createSdk(),
        now: () => new Date('2026-11-28T12:00:00.000Z')
    });

    const result = await service.load();
    assert.equal(result.success, true);
    assert.equal(result.stale, false);
    assert.equal(result.snapshot.sourcePath, paths.infrastructure);
    assert.equal(resolveStructureYear(result.snapshot.infrastructure, 2027).domain, 'fixture_domain_2026_2028');
    assert.equal(service.getStatus().loaded, true);
});

test('mantiene el último snapshot válido ante una ruta inaccesible o un JSON inválido', async () => {
    let sdk = createSdk();
    const service = createStructureService({
        getSourcePath: () => paths.infrastructure,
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
        getSourcePath: () => paths.infrastructure,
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
    assert.equal(status.sourcePath, paths.infrastructure);
    assert.equal(status.errorCode, 'PERMISSION_DENIED');
});

test('no intenta leer ni evaluar foo_ui_cui_titlebar.txt', async () => {
    const requestedPaths = [];
    const service = createStructureService({
        getSourcePath: () => paths.infrastructure,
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
    assert.equal(snapshot.sourcePath, paths.infrastructure);
    assert.equal(snapshot.errorCode, 'PERMISSION_DENIED');
    assert.match(snapshot.accessHint, /%profile%/);
    assert.doesNotMatch(snapshot.accessHint, /Mueve el checkout/);
});
test('Structure diagnostics indican cómo regenerar la copia local cuando falta el archivo', async () => {
    const diagnostics = createStructureDiagnosticsProvider({
        async load() {
            return { success: false, stale: false, code: 'NOT_FOUND', error: 'No se pudo leer infrastructure.json: Not found' };
        },
        getSnapshot() { return null; },
        getStatus() {
            return {
                loaded: false, stale: false,
                sourcePath: paths.infrastructure,
                errorCode: 'NOT_FOUND', error: 'Not found'
            };
        }
    });
    const snapshot = await diagnostics.readDiagnostics();
    assert.equal(snapshot.status, 'unavailable');
    assert.equal(snapshot.sourcePath, paths.infrastructure);
    assert.match(snapshot.accessHint, /Actualizar infraestructura para CrayonShell/);
});


test('deriva los dos mapas Verbose desde el mismo directorio de infrastructure.json', () => {
    assert.deepEqual(
        getVerboseFolderMapPaths(paths.infrastructure),
        {
            architecture: '%profile%\\CrayonShell\\data\\verbose_architecture.json',
            business: '%profile%\\CrayonShell\\data\\verbose_business.json'
        }
    );
    assert.deepEqual(VERBOSE_FOLDER_MAP_FILES, {
        architecture: 'verbose_architecture.json',
        business: 'verbose_business.json'
    });
    assert.throws(() => getVerboseFolderMapPaths('infrastructure.json'), /debe incluir su directorio/);
});

test('normaliza el mapa descriptivo y rechaza entradas vacías o etiquetas duplicadas', () => {
    assert.deepEqual(
        { ...normalizeVerboseFolderMap({ 's.r': 'superdomainbase.registry' }) },
        { 's.r': 'superdomainbase.registry' }
    );
    assert.throws(() => normalizeVerboseFolderMap([]), /objeto JSON/);
    assert.throws(() => normalizeVerboseFolderMap({ 's.r': ' ' }), /vacíos/);
    assert.throws(() => normalizeVerboseFolderMap({ 's.r': 'same', 'd.r': 'same' }), /duplicadas/);
});

test('carga ambos mapas desde la carpeta de infraestructura y conserva el mapa disponible si el otro falta', async () => {
    const mapPaths = getVerboseFolderMapPaths(paths.infrastructure);
    const documents = {
        [mapPaths.architecture]: JSON.stringify({ 's.r': 'superdomainbase.registry' }),
        [mapPaths.business]: JSON.stringify({ 's.r': 'library.registry' })
    };
    const readPaths = [];
    const service = createVerboseFolderMapsService({
        getInfrastructurePath: () => paths.infrastructure,
        getSdk: () => ({
            file: {
                async read(path) {
                    readPaths.push(path);
                    if (!(path in documents)) return { success: false, code: 'NOT_FOUND', error: 'Missing map' };
                    return { success: true, content: documents[path] };
                }
            }
        })
    });

    const result = await service.load();
    assert.equal(result.success, true);
    assert.deepEqual(readPaths.sort(), [mapPaths.architecture, mapPaths.business].sort());
    assert.equal(result.snapshot.maps.architecture['s.r'], 'superdomainbase.registry');
    assert.equal(result.snapshot.maps.business['s.r'], 'library.registry');

    delete documents[mapPaths.business];
    const partial = await service.load();
    assert.equal(partial.success, true);
    assert.equal(partial.snapshot.maps.architecture['s.r'], 'superdomainbase.registry');
    assert.equal(partial.snapshot.maps.business, null);
    assert.match(partial.errors.business, /Missing map/);
});

test('no declara Verbose disponible cuando ambos mapas faltan o están inválidos', async () => {
    const service = createVerboseFolderMapsService({
        getInfrastructurePath: () => paths.infrastructure,
        getSdk: () => ({
            file: {
                async read() {
                    return { success: false, code: 'NOT_FOUND', error: 'Missing map' };
                }
            }
        })
    });
    const result = await service.load();
    assert.equal(result.success, false);
    assert.match(result.error, /No se pudo cargar ningún mapa Verbose/);
});


test('usa denominaciones anuales en Architecture y conserva el descriptor genérico si están vacías', () => {
    const infrastructure = normalizeStructureInfrastructure([
        {
            super_id: 1,
            superdomain: 'fixture_superdomain',
            domains: [
                {
                    id: 1,
                    domain: 'fixture_domain_2023_2028',
                    range: '2023-2028',
                    interdomain: 'próthesis_manifiesto',
                    hyperdomian: 'manifiesto_dorothy_rachel',
                    holodomain: 'dorothea_nataliae'
                },
                {
                    id: 2,
                    domain: 'fixture_domain_2029_2032',
                    range: '2029-2032',
                    interdomain: '',
                    hyperdomian: null,
                    holodomain: ' '
                }
            ]
        }
    ]);
    const maps = {
        architecture: {
            'in.r': 'interdomain.registry',
            'hp.r': 'hyperdomain.registry',
            'hl.rt': 'holodomain.registrytheme'
        },
        business: {
            'in.r': 'thread.registry'
        }
    };
    const annual = resolveStructureYear(infrastructure, 2026);
    const emptyAnnual = resolveStructureYear(infrastructure, 2030);

    assert.equal(
        resolveStructureFolderCaptionFromPath(
            'E:\\Music\\23. in.r.bk1_return_normally\\track.flac',
            annual,
            maps
        ),
        '[23. próthesis_manifiesto.registry.bk1_return_normally]'
    );
    assert.equal(
        resolveStructureFolderCaptionFromPath(
            'E:\\Music\\23. hp.r\\track.flac',
            annual,
            maps
        ),
        '[23. manifiesto_dorothy_rachel.registry]'
    );
    assert.equal(
        resolveStructureFolderCaptionFromPath(
            'E:\\Music\\23. hl.rt\\track.flac',
            annual,
            maps
        ),
        '[23. dorothea_nataliae.registrytheme]'
    );
    assert.equal(
        resolveStructureFolderCaptionFromPath(
            'E:\\Music\\23. in.r.bk1_return_normally\\track.flac',
            emptyAnnual,
            maps
        ),
        '[23. interdomain.registry.bk1_return_normally]'
    );
    assert.equal(
        resolveStructureFolderCaptionFromPath(
            'E:\\Music\\23. hp.r\\track.flac',
            emptyAnnual,
            maps
        ),
        '[23. hyperdomain.registry]'
    );
    assert.equal(
        resolveStructureFolderCaptionFromPath(
            'E:\\Music\\23. in.r\\track.flac',
            annual,
            maps,
            'business'
        ),
        '[23. thread.registry]'
    );
});

test('prioriza los resolvers anuales superdomain, domain y base frente a sus etiquetas Verbose genéricas', () => {
    const infrastructure = normalizeStructureInfrastructure([
        {
            super_id: 80,
            superdomain: 'annual_superdomain',
            domains: [
                {
                    id: 80,
                    domain: 'annual_domain',
                    range: '2024-2025'
                }
            ]
        }
    ]);
    const resolution = resolveStructureYear(infrastructure, 2024);
    const maps = {
        architecture: {
            's.r': 'superdomainbase.registry',
            'd.r': 'domainbase.registry',
            'b.r': 'base.registry'
        },
        business: {
            's.r': 'thread.registry'
        }
    };

    assert.equal(
        resolveStructureFolderCaptionFromPath(
            'E:\\Music\\2024\\23. s.r\\track.flac',
            resolution,
            maps
        ),
        '[23. annual_superdomain.registry]'
    );
    assert.equal(
        resolveStructureFolderCaptionFromPath(
            'E:\\Music\\2024\\23. d.r\\track.flac',
            resolution,
            maps
        ),
        '[23. annual_domain.registry]'
    );
    assert.equal(
        resolveStructureFolderCaptionFromPath(
            'E:\\Music\\2024\\23. b.r\\track.flac',
            resolution,
            maps
        ),
        '[23. registry]'
    );

    // An explicitly selected Business label still takes precedence.
    assert.equal(
        resolveStructureFolderCaptionFromPath(
            'E:\\Music\\2024\\23. s.r\\track.flac',
            resolution,
            maps,
            'business'
        ),
        '[23. thread.registry]'
    );
});

test('el resolver superdomain no depende de que exista también un domain', () => {
    assert.equal(
        resolveStructureFolderCaption(
            '23. s.r',
            { superdomain: 'annual_superdomain' }
        ),
        '[23. annual_superdomain.registry]'
    );
});
