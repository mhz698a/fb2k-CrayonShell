import { useEffect, useMemo, useRef, useState } from 'react';
import {
    buildTraditionalSubfolderName,
    buildVerboseSubfolderName,
    splitNumericFolderPrefix,
    splitVerboseSubfolderName,
    validateSubfolderName
} from '../features/folderOperations/verboseFolderName.js';

function getDirectoryKey(directory) {
    return String(directory?.id || (
        String(directory?.rootId || '') + '::' + String(directory?.pathId || '')
    ));
}

function getDirectoryName(directory) {
    const path = String(directory?.absolutePath || '');
    const pathName = path.split(/[\\/]/).filter(Boolean).pop();
    return pathName || String(directory?.subfolderValue || '');
}

function getDirectoryLabel(directory) {
    return [
        String(directory?.yearLabel || directory?.yearValue || 'Sin año'),
        String(directory?.subfolderLabel || getDirectoryName(directory))
    ].join(' / ') + ' — ' + String(directory?.absolutePath || '');
}

export default function RenameSubfolderDialog({
    open = false,
    directories = [],
    maps = null,
    mapErrors = {},
    mapsLoading = false,
    busy = false,
    error = '',
    onClose,
    onSubmit
}) {
    const dialogRef = useRef(null);
    const candidates = useMemo(() => (
        (Array.isArray(directories) ? directories : [])
            .filter((directory) => directory?.absolutePath && directory?.rootId != null && directory?.pathId != null)
            .slice()
            .sort((left, right) => String(left.absolutePath).localeCompare(
                String(right.absolutePath),
                'es',
                { sensitivity: 'base', numeric: true }
            ))
    ), [directories]);

    const [directoryId, setDirectoryId] = useState('');
    const [mode, setMode] = useState('traditional');
    const [mapType, setMapType] = useState('');
    const [traditionalBody, setTraditionalBody] = useState('');
    const [rawIdentifier, setRawIdentifier] = useState('');
    const [suffix, setSuffix] = useState('');

    const selectedDirectory = useMemo(
        () => candidates.find((directory) => getDirectoryKey(directory) === directoryId) || null,
        [candidates, directoryId]
    );
    const currentName = selectedDirectory ? getDirectoryName(selectedDirectory) : '';
    const currentPrefix = splitNumericFolderPrefix(currentName).prefix;
    const currentMap = maps?.[mapType] || null;
    const availableMapTypes = ['architecture', 'business'].filter((type) => (
        maps?.[type] && Object.keys(maps[type]).length > 0
    ));
    const mapEntries = useMemo(() => (
        currentMap
            ? Object.entries(currentMap).sort((left, right) => (
                String(left[1]).localeCompare(String(right[1]), 'es', { sensitivity: 'base' })
            ))
            : []
    ), [currentMap]);

    useEffect(() => {
        if (!open) return;
        setDirectoryId(candidates.length === 1 ? getDirectoryKey(candidates[0]) : '');
        setMode('traditional');
        setMapType('');
        setTraditionalBody('');
        setRawIdentifier('');
        setSuffix('');
    }, [open, candidates]);

    useEffect(() => {
        if (!selectedDirectory) {
            setTraditionalBody('');
            setRawIdentifier('');
            setSuffix('');
            return;
        }
        const parsed = splitNumericFolderPrefix(currentName);
        setTraditionalBody(parsed.body);
        const verboseParts = splitVerboseSubfolderName(
            currentName,
            currentMap || {}
        );
        setRawIdentifier(verboseParts.recognized ? verboseParts.raw : '');
        setSuffix(verboseParts.suffix);
    }, [selectedDirectory?.id, selectedDirectory?.absolutePath, mapType, currentMap, currentName]);

    useEffect(() => {
        const dialog = dialogRef.current;
        if (!dialog) return;
        if (open && !dialog.open) dialog.showModal();
        else if (!open && dialog.open) dialog.close();
    }, [open]);

    const plan = useMemo(() => {
        if (!selectedDirectory) return { error: 'Selecciona un único directorio físico.' };
        try {
            const newName = mode === 'verbose'
                ? buildVerboseSubfolderName({
                    prefix: currentPrefix,
                    raw: rawIdentifier,
                    suffix
                })
                : buildTraditionalSubfolderName(currentName, traditionalBody);
            return { value: validateSubfolderName(newName) };
        } catch (failure) {
            return { error: failure?.message || String(failure) };
        }
    }, [selectedDirectory, mode, currentPrefix, rawIdentifier, suffix, currentName, traditionalBody]);

    function submit(event) {
        event.preventDefault();
        if (busy || !plan.value || !selectedDirectory) return;
        onSubmit?.({
            directory: selectedDirectory,
            newName: plan.value,
            mode,
            mapType: mode === 'verbose' ? mapType : null
        });
    }

    const canUseVerbose = availableMapTypes.length > 0;
    const isAmbiguous = candidates.length > 1;

    return (
        <dialog
            ref={dialogRef}
            className="rename-subfolder-dialog"
            aria-labelledby="RenameSubfolderDialogTitle"
            onCancel={(event) => {
                event.preventDefault();
                if (!busy) onClose?.();
            }}
            onClick={(event) => {
                if (event.target === dialogRef.current && !busy) onClose?.();
            }}
        >
            <form onSubmit={submit}>
                <header>
                    <div>
                        <strong id="RenameSubfolderDialogTitle">Renombrar Subcarpeta</strong>
                        <span>Se renombrará el directorio completo dentro de su misma carpeta padre.</span>
                    </div>
                    <button type="button" aria-label="Cerrar" onClick={onClose} disabled={busy}>×</button>
                </header>

                <div className="rename-subfolder-dialog-content">
                    {isAmbiguous && (
                        <label className="rename-subfolder-field">
                            <span>Directorio físico</span>
                            <select
                                value={directoryId}
                                onChange={(event) => setDirectoryId(event.currentTarget.value)}
                                disabled={busy}
                                required
                            >
                                <option value="">Selecciona el año y la ruta exacta…</option>
                                {candidates.map((directory) => (
                                    <option key={getDirectoryKey(directory)} value={getDirectoryKey(directory)}>
                                        {getDirectoryLabel(directory)}
                                    </option>
                                ))}
                            </select>
                        </label>
                    )}

                    {selectedDirectory && (
                        <div className="rename-subfolder-path">
                            <span>Ruta de origen</span>
                            <code>{selectedDirectory.absolutePath}</code>
                        </div>
                    )}

                    {mapsLoading && (
                        <p className="rename-subfolder-hint" role="status">
                            Cargando los mapas Verbose desde la carpeta de infrastructure.json…
                        </p>
                    )}

                    <label className="rename-subfolder-field">
                        <span>Método de renombrado</span>
                        <select
                            value={mode}
                            onChange={(event) => setMode(event.currentTarget.value)}
                            disabled={busy}
                        >
                            <option value="traditional">Tradicional</option>
                            <option value="verbose" disabled={!canUseVerbose}>Verbose (mapa descriptivo)</option>
                        </select>
                    </label>

                    {mode === 'traditional' ? (
                        <>
                            {currentPrefix && (
                                <div className="rename-subfolder-path">
                                    <span>Prefijo numérico conservado</span>
                                    <code>{currentPrefix}</code>
                                </div>
                            )}
                            <label className="rename-subfolder-field">
                                <span>Nombre nuevo</span>
                                <input
                                    autoFocus
                                    value={traditionalBody}
                                    onChange={(event) => setTraditionalBody(event.currentTarget.value)}
                                    disabled={busy || !selectedDirectory}
                                    maxLength={255}
                                />
                            </label>
                        </>
                    ) : (
                        <>
                            <label className="rename-subfolder-field">
                                <span>Mapa Verbose</span>
                                <select
                                    value={mapType}
                                    onChange={(event) => setMapType(event.currentTarget.value)}
                                    disabled={busy || !selectedDirectory || !canUseVerbose}
                                >
                                    <option value="">Selecciona el esquema…</option>
                                    {availableMapTypes.map((type) => (
                                        <option key={type} value={type}>
                                            {type === 'architecture' ? 'Architecture' : 'Business'}
                                        </option>
                                    ))}
                                </select>
                            </label>

                            {mapType && (
                                <>
                                    {currentPrefix && (
                                        <div className="rename-subfolder-path">
                                            <span>Prefijo numérico conservado</span>
                                            <code>{currentPrefix}</code>
                                        </div>
                                    )}
                                    <label className="rename-subfolder-field">
                                        <span>Identificador descriptivo</span>
                                        <select
                                            value={rawIdentifier}
                                            onChange={(event) => setRawIdentifier(event.currentTarget.value)}
                                            disabled={busy || !currentMap}
                                            required
                                        >
                                            <option value="">Selecciona una categoría…</option>
                                            {mapEntries.map(([raw, display]) => (
                                                <option key={raw} value={raw}>{display}</option>
                                            ))}
                                        </select>
                                    </label>
                                    <label className="rename-subfolder-field">
                                        <span>Sufijo opcional</span>
                                        <input
                                            value={suffix}
                                            onChange={(event) => setSuffix(event.currentTarget.value)}
                                            disabled={busy || !currentMap}
                                            maxLength={255}
                                        />
                                    </label>
                                    <p className="rename-subfolder-hint">
                                        La etiqueta descriptiva solo se muestra aquí. El nombre físico conserva el identificador abreviado.
                                    </p>
                                </>
                            )}
                            {!canUseVerbose && (
                                <p className="rename-subfolder-error">
                                    {mapsLoading
                                        ? 'Cargando los mapas desde la carpeta de infrastructure.json…'
                                        : 'No hay mapas Verbose disponibles. Tradicional sigue funcionando.'}
                                </p>
                            )}
                            {mapType && mapErrors?.[mapType] && (
                                <p className="rename-subfolder-error">{mapErrors[mapType]}</p>
                            )}
                        </>
                    )}

                    <div className="rename-subfolder-path">
                        <span>Nombre físico resultante</span>
                        <code>{plan.value || '—'}</code>
                    </div>
                    {!busy && plan.error && (
                        <p className="rename-subfolder-error" role="alert">{plan.error}</p>
                    )}
                    {error && <p className="rename-subfolder-error" role="alert">{error}</p>}
                </div>

                <footer>
                    <button type="button" onClick={onClose} disabled={busy}>Cancelar</button>
                    <button type="submit" className="is-primary" disabled={busy || !plan.value}>
                        {busy ? 'Renombrando…' : 'Renombrar'}
                    </button>
                </footer>
            </form>
        </dialog>
    );
}
