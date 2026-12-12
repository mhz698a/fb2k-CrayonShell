import test from 'node:test';
import assert from 'node:assert/strict';
import {
    DEFAULT_EXTERNAL_TOOLS_CONFIG,
    EXTERNAL_TOOLS_STORAGE_KEY,
    loadExternalToolsConfig,
    normalizeExternalToolsConfig,
    saveExternalToolsConfig
} from '../src/features/activitybar/config/externalTools.js';

function createMemoryStorage(initial = {}) {
    const values = new Map(Object.entries(initial));
    return {
        getItem: (key) => values.has(key) ? values.get(key) : null,
        setItem: (key, value) => values.set(key, value)
    };
}

test('Los valores predeterminados conservan Python y las rutas de herramientas externas', () => {
    assert.equal(DEFAULT_EXTERNAL_TOOLS_CONFIG.pythonExecutable, 'pythonw.exe');
    assert.equal(DEFAULT_EXTERNAL_TOOLS_CONFIG.internalBasePath, 'E:\\_Internal');
    assert.equal(DEFAULT_EXTERNAL_TOOLS_CONFIG.recycleBinPath, 'E:\\_Exclude\\l_reallydeleted');
    assert.equal(DEFAULT_EXTERNAL_TOOLS_CONFIG.metaflacExecutable, '');
    assert.equal(DEFAULT_EXTERNAL_TOOLS_CONFIG.mkvextractExecutable, '');
    assert.equal(DEFAULT_EXTERNAL_TOOLS_CONFIG.mkvpropeditExecutable, '');
    assert.equal(DEFAULT_EXTERNAL_TOOLS_CONFIG.mp4boxExecutable, '');
    assert.equal(DEFAULT_EXTERNAL_TOOLS_CONFIG.metaflacVerifiedPath, '');
    assert.equal(DEFAULT_EXTERNAL_TOOLS_CONFIG.mkvextractVerifiedPath, '');
    assert.equal(DEFAULT_EXTERNAL_TOOLS_CONFIG.mkvpropeditVerifiedPath, '');
    assert.equal(DEFAULT_EXTERNAL_TOOLS_CONFIG.mp4boxVerifiedPath, '');
    assert.equal(DEFAULT_EXTERNAL_TOOLS_CONFIG.frameEtudeScript, '');
    assert.equal(Object.hasOwn(DEFAULT_EXTERNAL_TOOLS_CONFIG, 'structureRepositoryPath'), false);
});

test('La normalización recorta espacios e ignora el antiguo campo de ruta Structure', () => {
    const config = normalizeExternalToolsConfig({
        pythonExecutable: '  python.exe  ',
        frameEtudeScript: ' C:\\Tools\\FrameEtude\\frame_etude.pyw ',
        metaflacExecutable: ' C:\\Tools\\FLAC\\metaflac.exe ',
        mkvextractExecutable: ' C:\\Tools\\MKVToolNix\\mkvextract.exe ',
        structureRepositoryPath: ' C:\\Legacy\\Structure '
    });
    assert.equal(config.pythonExecutable, 'python.exe');
    assert.equal(config.frameEtudeScript, 'C:\\Tools\\FrameEtude\\frame_etude.pyw');
    assert.equal(config.metaflacExecutable, 'C:\\Tools\\FLAC\\metaflac.exe');
    assert.equal(config.mkvextractExecutable, 'C:\\Tools\\MKVToolNix\\mkvextract.exe');
    assert.equal(config.internalBasePath, DEFAULT_EXTERNAL_TOOLS_CONFIG.internalBasePath);
    assert.equal(config.recycleBinPath, DEFAULT_EXTERNAL_TOOLS_CONFIG.recycleBinPath);
    assert.equal(Object.hasOwn(config, 'structureRepositoryPath'), false);
});

test('Guarda y carga la configuración externa bajo una clave versionada', () => {
    const storage = createMemoryStorage();
    const saved = saveExternalToolsConfig({
        ...DEFAULT_EXTERNAL_TOOLS_CONFIG,
        catchEtudeScript: 'C:\\Tools\\CatchEtude\\catchetude.pyw',
        mp4boxExecutable: 'C:\\Tools\\GPAC\\MP4Box.exe',
        mp4boxVerifiedPath: 'C:\\Tools\\GPAC\\MP4Box.exe',
        structureRepositoryPath: 'D:\\Repos\\AnuarySignature\\Structure'
    }, storage);
    const loaded = loadExternalToolsConfig(storage);
    assert.equal(storage.getItem(EXTERNAL_TOOLS_STORAGE_KEY) !== null, true);
    assert.deepEqual(loaded, saved);
    assert.equal(loaded.catchEtudeScript, 'C:\\Tools\\CatchEtude\\catchetude.pyw');
    assert.equal(loaded.mp4boxExecutable, 'C:\\Tools\\GPAC\\MP4Box.exe');
    assert.equal(loaded.mp4boxVerifiedPath, 'C:\\Tools\\GPAC\\MP4Box.exe');
    assert.equal(Object.hasOwn(loaded, 'structureRepositoryPath'), false);
});

test('Las configuraciones anteriores descartan el campo de infraestructura retirado', () => {
    const storage = createMemoryStorage({
        [EXTERNAL_TOOLS_STORAGE_KEY]: JSON.stringify({
            pythonExecutable: 'pythonw.exe',
            internalBasePath: 'E:\\_Internal',
            structureRepositoryPath: 'D:\\Legacy\\Structure'
        })
    });
    assert.equal(Object.hasOwn(loadExternalToolsConfig(storage), 'structureRepositoryPath'), false);
});

test('Las configuraciones anteriores descartan la ruta del ejecutable NumHand retirado', () => {
    const storage = createMemoryStorage({
        [EXTERNAL_TOOLS_STORAGE_KEY]: JSON.stringify({
            pythonExecutable: 'pythonw.exe',
            numHandScript: 'C:\\Tools\\NumHand\\main.py',
            catchEtudeScript: 'C:\\Tools\\CatchEtude\\catchetude.pyw'
        })
    });
    const loaded = loadExternalToolsConfig(storage);

    assert.equal(Object.hasOwn(loaded, 'numHandScript'), false);
    assert.equal(loaded.catchEtudeScript, 'C:\\Tools\\CatchEtude\\catchetude.pyw');
});

test('Ignora JSON inválido y vuelve a los valores predeterminados', () => {
    const storage = createMemoryStorage({
        [EXTERNAL_TOOLS_STORAGE_KEY]: '{ invalid'
    });
    assert.deepEqual(loadExternalToolsConfig(storage), { ...DEFAULT_EXTERNAL_TOOLS_CONFIG });
});
