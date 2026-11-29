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
            super_id: 37,
            superdomain: 'live_superdomain_from_json',
            domains: [
                {
                    id: 91,
                    domain: 'live_domain_from_json',
                    range: '2026-2028'
                }
            ]
        }
    ]);
    return resolveStructureYear(infrastructure, '2026');
}

test('resuelve el caption con el año entregado por title formatting', () => {
    const resolution = get2026Resolution();

    assert.equal(resolution.year, 2026);
    assert.equal(resolution.domain, 'live_domain_from_json');
    assert.equal(resolution.superdomain, 'live_superdomain_from_json');
    assert.equal(
        resolveStructureFolderCaption('23. _d.rt', resolution),
        '[23. _live_domain_from_json.registrytheme]'
    );
});

test('sustituye los marcadores base sin alterar el prefijo de la carpeta', () => {
    const resolution = get2026Resolution();

    assert.equal(resolveStructureFolderCaption('23. _b.rt', resolution), '[23. _registrytheme]');
    assert.equal(resolveStructureFolderCaption('23. _b.r', resolution), '[23. _registry]');
    assert.equal(resolveStructureFolderCaption('23. _b.t', resolution), '[23. _theme]');
});

test('sustituye los marcadores de dominio usando los nombres del JSON', () => {
    const resolution = get2026Resolution();

    assert.equal(
        resolveStructureFolderCaption('23. _d.rt', resolution),
        '[23. _live_domain_from_json.registrytheme]'
    );
    assert.equal(
        resolveStructureFolderCaption('23. _d.r', resolution),
        '[23. _live_domain_from_json.registry]'
    );
    assert.equal(
        resolveStructureFolderCaption('23. _d.t', resolution),
        '[23. _live_domain_from_json.theme]'
    );
});

test('sustituye los marcadores de superdominio usando los nombres del JSON', () => {
    const resolution = get2026Resolution();

    assert.equal(
        resolveStructureFolderCaption('23. _s.rt', resolution),
        '[23. _live_superdomain_from_json.registrytheme]'
    );
    assert.equal(
        resolveStructureFolderCaption('23. _s.r', resolution),
        '[23. _live_superdomain_from_json.registry]'
    );
    assert.equal(
        resolveStructureFolderCaption('23. _s.t', resolution),
        '[23. _live_superdomain_from_json.theme]'
    );
});

test('admite las variantes heredadas sin guion bajo', () => {
    const resolution = get2026Resolution();

    assert.equal(resolveStructureFolderCaption('23b.rt', resolution), '[23registrytheme]');
    assert.equal(
        resolveStructureFolderCaption('23d.rt', resolution),
        '[23live_domain_from_json.registrytheme]'
    );
    assert.equal(
        resolveStructureFolderCaption('23s.rt', resolution),
        '[23live_superdomain_from_json.registrytheme]'
    );
    assert.equal(resolveStructureFolderCaption('23b.r', resolution), '[23registry]');
    assert.equal(
        resolveStructureFolderCaption('23d.r', resolution),
        '[23live_domain_from_json.registry]'
    );
    assert.equal(
        resolveStructureFolderCaption('23s.r', resolution),
        '[23live_superdomain_from_json.registry]'
    );
    assert.equal(resolveStructureFolderCaption('23b.t', resolution), '[23theme]');
    assert.equal(
        resolveStructureFolderCaption('23d.t', resolution),
        '[23live_domain_from_json.theme]'
    );
    assert.equal(
        resolveStructureFolderCaption('23s.t', resolution),
        '[23live_superdomain_from_json.theme]'
    );
});

test('conserva el prefijo tal como está, sin recalcularlo a partir del año', () => {
    const resolution = get2026Resolution();

    assert.equal(
        resolveStructureFolderCaption('00. _d.rt', resolution),
        '[00. _live_domain_from_json.registrytheme]'
    );
});

test('omite dominio y superdominio si no hay resolución, pero conserva los marcadores base', () => {
    assert.equal(resolveStructureFolderCaption('23. _d.rt'), null);
    assert.equal(resolveStructureFolderCaption('23. _s.r'), null);
    assert.equal(resolveStructureFolderCaption('23. _b.rt'), '[23. _registrytheme]');
});

test('no genera clasificación para nombres sin marcador', () => {
    assert.equal(resolveStructureFolderCaption('23_album'), null);
    assert.equal(resolveStructureFolderCaption(''), null);
});
