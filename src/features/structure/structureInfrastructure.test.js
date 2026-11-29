import assert from 'node:assert/strict';
import test from 'node:test';
import {
    normalizeStructureInfrastructure,
    resolveStructureFolderCaption,
    resolveStructureYear
} from './structureInfrastructure.js';

function get2026Resolution() {
    const infrastructure = normalizeStructureInfrastructure([
        {
            super_id: 3,
            superdomain: 'redimere_de_dorothy',
            domains: [
                {
                    id: 30,
                    domain: 'manifiesto_de_dorothy',
                    range: '2026-2028'
                }
            ]
        }
    ]);
    return resolveStructureYear(infrastructure, 2026);
}

test('sustituye los marcadores base sin alterar el prefijo de la carpeta', () => {
    const resolution = get2026Resolution();

    assert.equal(resolveStructureFolderCaption('23_b.rt', resolution), '[23_registrytheme]');
    assert.equal(resolveStructureFolderCaption('23_b.r', resolution), '[23_registry]');
    assert.equal(resolveStructureFolderCaption('23_b.t', resolution), '[23_theme]');
});

test('sustituye los marcadores de dominio usando la resolución del año', () => {
    const resolution = get2026Resolution();

    assert.equal(
        resolveStructureFolderCaption('23_d.rt', resolution),
        '[23_manifiesto_de_dorothy.registrytheme]'
    );
    assert.equal(
        resolveStructureFolderCaption('23_d.r', resolution),
        '[23_manifiesto_de_dorothy.registry]'
    );
    assert.equal(
        resolveStructureFolderCaption('23_d.t', resolution),
        '[23_manifiesto_de_dorothy.theme]'
    );
});

test('sustituye los marcadores de superdominio usando la resolución del año', () => {
    const resolution = get2026Resolution();

    assert.equal(
        resolveStructureFolderCaption('23_s.rt', resolution),
        '[23_redimere_de_dorothy.registrytheme]'
    );
    assert.equal(
        resolveStructureFolderCaption('23_s.r', resolution),
        '[23_redimere_de_dorothy.registry]'
    );
    assert.equal(
        resolveStructureFolderCaption('23_s.t', resolution),
        '[23_redimere_de_dorothy.theme]'
    );
});

test('admite las variantes heredadas sin guion bajo', () => {
    const resolution = get2026Resolution();

    assert.equal(resolveStructureFolderCaption('23b.rt', resolution), '[23registrytheme]');
    assert.equal(
        resolveStructureFolderCaption('23d.rt', resolution),
        '[23manifiesto_de_dorothy.registrytheme]'
    );
    assert.equal(
        resolveStructureFolderCaption('23s.rt', resolution),
        '[23redimere_de_dorothy.registrytheme]'
    );
    assert.equal(resolveStructureFolderCaption('23b.r', resolution), '[23registry]');
    assert.equal(
        resolveStructureFolderCaption('23d.r', resolution),
        '[23manifiesto_de_dorothy.registry]'
    );
    assert.equal(
        resolveStructureFolderCaption('23s.r', resolution),
        '[23redimere_de_dorothy.registry]'
    );
    assert.equal(resolveStructureFolderCaption('23b.t', resolution), '[23theme]');
    assert.equal(
        resolveStructureFolderCaption('23d.t', resolution),
        '[23manifiesto_de_dorothy.theme]'
    );
    assert.equal(
        resolveStructureFolderCaption('23s.t', resolution),
        '[23redimere_de_dorothy.theme]'
    );
});

test('conserva el prefijo tal como está, sin recalcularlo a partir del año', () => {
    const resolution = get2026Resolution();

    assert.equal(
        resolveStructureFolderCaption('00_d.rt', resolution),
        '[00_manifiesto_de_dorothy.registrytheme]'
    );
});

test('mantiene los marcadores de dominio y superdominio como fallback si no hay resolución', () => {
    assert.equal(
        resolveStructureFolderCaption('23_d.rt'),
        '[23_domainbase.registrytheme]'
    );
    assert.equal(
        resolveStructureFolderCaption('23_s.r'),
        '[23_superdomainbase.registry]'
    );
    assert.equal(resolveStructureFolderCaption('23_b.t'), '[23_theme]');
});

test('no genera clasificación para nombres sin marcador', () => {
    assert.equal(resolveStructureFolderCaption('23_album'), null);
    assert.equal(resolveStructureFolderCaption(''), null);
});
