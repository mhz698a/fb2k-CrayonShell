import { useEffect, useMemo, useRef, useState } from 'react';
import { getFooSdk } from '../services/fooSdk.js';
import { transformTagTextSelection } from '../services/tagTextUtilities.js';
import { readWindowsFileMetadata, writeWindowsFileTimestamps } from '../services/windowsFileMetadata.js';
import { TRACK_TAG_FIELDS } from '../services/trackMetadataEditor.js';
import {
    buildBulkMetadataTargets,
    buildBulkMetadataWritePlans,
    deriveBulkTagFieldStates,
    readBulkTrackMetadata,
    writeBulkTrackMetadataPlans
} from '../services/bulkTrackMetadataEditor.js';
import '../styles/bulk-tag-editor.css';

const EMPTY_SELECTION = Object.freeze([]);

const TRANSFORM_OPTIONS = [
    ['', 'Sin transformación'],
    ['cleanUnderscores', 'Limpiar guiones bajos'],
    ['cleanHyphens', 'Limpiar guiones'],
    ['cleanUnderscoresAndHyphens', 'Limpiar guiones bajos y guiones'],
    ['sentenceCase', 'Tipo oración'],
    ['lowerCase', 'Minúsculas'],
    ['upperCase', 'Mayúsculas'],
    ['titleCase', 'Title Case'],
    ['addEta', 'Agregar (η)']
];

const FIELD_STATE_LABELS = {
    common: 'Común',
    mixed: 'Mixto',
    empty: 'Vacío',
    unavailable: 'No disponible'
};

function formatSubsong(value) {
    const subsong = Number(value);
    return Number.isInteger(subsong) && subsong > 0 ? ' · Subsong ' + subsong : '';
}

function getReadableTargetName(target) {
    const path = String(target?.physicalPath || target?.path || '');
    return (path.split(/[\\\\/]/).pop() || path) + formatSubsong(target?.subsong);
}

function getResultLabel(status) {
    const labels = {
        completed: 'Completada',
        'timestamp-failed': 'Etiquetas guardadas; fechas sin restaurar',
        failed: 'Fallida',
        unknown: 'Sin confirmar',
        skipped: 'Omitida',
        unchanged: 'Sin cambios'
    };
    return labels[status] || String(status || 'Desconocido');
}

export default function BulkTagEditorDialog({
    open = false,
    selection = EMPTY_SELECTION,
    playlistGuid = '',
    playlistIndex = -1,
    onClose,
    onValidateSelection,
    onRefreshPlaylistRows,
    embedded = false,
    onBusyChange
}) {
    const dialogRef = useRef(null);
    const generationRef = useRef(0);
    const [targets, setTargets] = useState([]);
    const [readFailures, setReadFailures] = useState([]);
    const [skippedRows, setSkippedRows] = useState([]);
    const [drafts, setDrafts] = useState({});
    const [transforms, setTransforms] = useState({});
    const [loading, setLoading] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [status, setStatus] = useState('');
    const [progress, setProgress] = useState(null);
    const [results, setResults] = useState([]);
    const [fieldContextMenu, setFieldContextMenu] = useState(null);
    const textareaRefs = useRef({});

    const fieldStates = useMemo(() => deriveBulkTagFieldStates(targets), [targets]);
    const writableCount = targets.filter((target) => target.readSuccess).length;
    const selectedRowCount = Array.isArray(selection) ? selection.length : 0;
    const hasDraftChanges = Object.keys(drafts).length > 0 || Object.keys(transforms).length > 0;
    const requiresReview = results.some((entry) => (
        entry.status === 'unknown' || entry.status === 'timestamp-failed'
    ));
    const writePlans = useMemo(
        () => buildBulkMetadataWritePlans(targets, drafts, transforms),
        [targets, drafts, transforms]
    );

    useEffect(() => {
        const dialog = dialogRef.current;
        if (embedded) {
            if (dialog?.open) dialog.close();
            return;
        }
        if (!dialog) return;
        if (open && !dialog.open) dialog.showModal();
        else if (!open && dialog.open) dialog.close();
    }, [open, embedded]);

    useEffect(() => {
        if (!open) {
            generationRef.current += 1;
            setTargets([]);
            setReadFailures([]);
            setSkippedRows([]);
            setDrafts({});
            setTransforms({});
            setLoading(false);
            setBusy(false);
            setError('');
            setStatus('');
            setProgress(null);
            setResults([]);
            return undefined;
        }

        const generation = ++generationRef.current;
        let active = true;
        setTargets([]);
        setReadFailures([]);
        setSkippedRows([]);
        setDrafts({});
        setTransforms({});
        setError('');
        setStatus('');
        setProgress({ phase: 'reading', completed: 0, total: 0 });
        setResults([]);
        setLoading(true);

        (async () => {
            try {
                const snapshot = buildBulkMetadataTargets(selection, playlistGuid, playlistIndex);
                setSkippedRows(snapshot.skipped);
                if (snapshot.targets.length === 0) {
                    throw new Error('La selección no contiene pistas locales con una identidad física válida.');
                }
                const read = await readBulkTrackMetadata(getFooSdk(), snapshot.targets, {
                    onProgress: (value) => {
                        if (active && generationRef.current === generation) setProgress(value);
                    }
                });
                if (!active || generationRef.current !== generation) return;
                setTargets(read);
                setReadFailures(read.filter((entry) => !entry.readSuccess));
                setProgress(null);
                setStatus(
                    'Lectura completada: ' + read.filter((entry) => entry.readSuccess).length
                    + ' pista(s) lógica(s) disponibles.'
                );
            } catch (failure) {
                if (active && generationRef.current === generation) {
                    setError(failure?.message || 'No se pudieron leer las etiquetas seleccionadas.');
                    setProgress(null);
                }
            } finally {
                if (active && generationRef.current === generation) setLoading(false);
            }
        })();

        return () => { active = false; };
    }, [open, selection, playlistGuid, playlistIndex]);

    function closeDialog() {
        if (embedded || loading || busy) return;
        onClose?.();
    }

    function updateDraft(key, value) {
        setDrafts((current) => ({ ...current, [key]: value }));
        setTransforms((current) => {
            if (!Object.hasOwn(current, key)) return current;
            const next = { ...current };
            delete next[key];
            return next;
        });
        setError('');
        setStatus('');
        setResults([]);
    }

    function openFieldContextMenu(event, key) {
        event.preventDefault();
        event.stopPropagation();
        const textarea = event.currentTarget;
        const start = textarea.selectionStart;
        const end = textarea.selectionEnd;
        const menuWidth = 248;
        const menuHeight = 390;
        setFieldContextMenu({
            key,
            start,
            end,
            x: Math.max(8, Math.min(event.clientX, window.innerWidth - menuWidth - 8)),
            y: Math.max(8, Math.min(event.clientY, window.innerHeight - menuHeight - 8))
        });
    }

    function applySelectedTextTransform(operation) {
        if (!fieldContextMenu || fieldContextMenu.end <= fieldContextMenu.start) return;
        const { key, start, end } = fieldContextMenu;
        const state = fieldStates[key] || { text: '' };
        const currentValue = Object.hasOwn(drafts, key) ? drafts[key] : state.text;
        const nextValue = transformTagTextSelection(currentValue, operation, start, end);
        updateDraft(key, nextValue);
        setFieldContextMenu(null);
        const textarea = textareaRefs.current[key];
        if (textarea) {
            const selectedLength = nextValue.length - (currentValue.length - (end - start));
            const transformedLength = Math.max(0, selectedLength);
            textarea.focus();
            textarea.setSelectionRange(start, start + transformedLength);
        }
    }

    function clearFieldFromContextMenu() {
        if (!fieldContextMenu) return;
        updateDraft(fieldContextMenu.key, '');
        setFieldContextMenu(null);
    }

    useEffect(() => {
        if (!fieldContextMenu) return undefined;
        const closeOnPointerDown = (event) => {
            if (!event.target.closest?.('.bulk-tag-editor-context-menu')) {
                setFieldContextMenu(null);
            }
        };
        const closeOnKeyDown = (event) => {
            if (event.key === 'Escape') setFieldContextMenu(null);
        };
        document.addEventListener('pointerdown', closeOnPointerDown);
        document.addEventListener('keydown', closeOnKeyDown);
        return () => {
            document.removeEventListener('pointerdown', closeOnPointerDown);
            document.removeEventListener('keydown', closeOnKeyDown);
        };
    }, [fieldContextMenu]);

    async function applyChanges() {
        if (loading || busy || requiresReview || !hasDraftChanges || writePlans.length === 0) return;
        onBusyChange?.(true);
        setBusy(true);
        setError('');
        setStatus('Comprobando que la selección siga siendo la misma…');
        setProgress({ phase: 'validating', completed: 0, total: writePlans.length });
        setResults([]);

        try {
            const valid = await onValidateSelection?.({
                selection,
                playlistGuid,
                playlistIndex,
                targets
            });
            if (valid !== true) {
                throw new Error(typeof valid === 'string'
                    ? valid
                    : 'La playlist o las pistas seleccionadas cambiaron. Cierra el diálogo y vuelve a seleccionar las pistas.');
            }

            const result = await writeBulkTrackMetadataPlans({
                sdk: getFooSdk(),
                plans: writePlans,
                readTimestamps: readWindowsFileMetadata,
                restoreTimestamps: writeWindowsFileTimestamps,
                onProgress: (value) => setProgress(value)
            });
            setResults(result.results || []);

            const changedResults = (result.results || []).filter((entry) => (
                entry.tagsApplied === true
            ));
            let refreshError = null;
            if (changedResults.length && typeof onRefreshPlaylistRows === 'function') {
                try {
                    await onRefreshPlaylistRows(changedResults, writePlans);
                } catch (failure) {
                    refreshError = failure;
                }
            }

            setStatus(
                'Resultado: ' + result.completed + ' completada(s), '
                + result.timestampFailed + ' con fechas pendientes, '
                + result.failed + ' fallida(s), '
                + result.unknown + ' sin confirmar y '
                + result.skipped + ' omitida(s).'
            );
            if (refreshError) {
                setError('Las etiquetas se escribieron, pero no se actualizaron todas las filas de la playlist: '
                    + (refreshError?.message || String(refreshError)));
            } else if (result.unknown > 0) {
                setError('Una o más escrituras no recibieron confirmación. No vuelvas a aplicar esos cambios hasta revisar las etiquetas del archivo.');
            } else if (result.timestampFailed > 0) {
                setError('Las etiquetas se guardaron, pero falló la restauración de las fechas de Windows en uno o más archivos.');
            }

            if (result.completed > 0 || result.timestampFailed > 0) {
                // Reload the source tags before exposing another apply operation.
                const reread = await readBulkTrackMetadata(getFooSdk(), targets);
                setTargets(reread);
                setReadFailures(reread.filter((entry) => !entry.readSuccess));
                setDrafts({});
                setTransforms({});
            }
        } catch (failure) {
            setError(failure?.message || 'No se pudo completar la edición masiva de etiquetas.');
            setStatus('');
        } finally {
            setBusy(false);
            onBusyChange?.(false);
            setProgress(null);
        }
    }

    const progressPercent = progress && Number(progress.total) > 0
        ? Math.max(0, Math.min(100, Math.round((Number(progress.completed) / Number(progress.total)) * 100)))
        : 0;
    const EditorRoot = embedded ? 'section' : 'dialog';

    return (
        <EditorRoot
            ref={embedded ? undefined : dialogRef}
            className={embedded ? 'bulk-tag-editor-embedded' : 'bulk-tag-editor-dialog'}
            aria-labelledby="BulkTagEditorTitle"
            onCancel={embedded ? undefined : (event) => {
                event.preventDefault();
                closeDialog();
            }}
            onClick={embedded ? undefined : (event) => {
                if (event.target === dialogRef.current) closeDialog();
            }}
        >
            <div className="bulk-tag-editor">
                <header className="bulk-tag-editor-heading">
                    <div>
                        <strong id="BulkTagEditorTitle">Editar etiquetas de selección</strong>
                        <span>{selectedRowCount} fila(s) seleccionada(s) · {targets.length} pista(s) lógica(s) únicas</span>
                    </div>
                    {!embedded && (
                        <button type="button" aria-label="Cerrar" disabled={loading || busy} onClick={closeDialog}>×</button>
                    )}
                </header>

                <div className="bulk-tag-editor-body" aria-busy={loading || busy}>
                    <p className="bulk-tag-editor-intro">
                        Los campos mixtos permanecen sin cambios hasta que introduzcas un valor o uses una transformación.
                        Vaciar un campo elimina esa etiqueta de todas las pistas que se puedan editar.
                    </p>

                    {loading && (
                        <div className="bulk-tag-editor-progress" role="status">
                            Leyendo etiquetas seleccionadas…
                        </div>
                    )}
                    {error && <div className="bulk-tag-editor-error" role="alert">{error}</div>}
                    {status && <div className="bulk-tag-editor-status" role="status">{status}</div>}

                    {skippedRows.length > 0 && (
                        <section className="bulk-tag-editor-notice">
                            <strong>{skippedRows.length} fila(s) omitida(s)</strong>
                            <span>No tenían una ruta física local inequívoca.</span>
                        </section>
                    )}
                    {readFailures.length > 0 && (
                        <section className="bulk-tag-editor-notice is-warning">
                            <strong>{readFailures.length} pista(s) no se pudieron leer</strong>
                            <ul>
                                {readFailures.map((entry) => (
                                    <li key={entry.key || entry.path}>
                                        {getReadableTargetName(entry)}: {entry.readError}
                                    </li>
                                ))}
                            </ul>
                        </section>
                    )}

                    <div className="bulk-tag-editor-fields">
                        {TRACK_TAG_FIELDS.map(([label, key]) => {
                            const state = fieldStates[key] || { state: 'unavailable', text: '' };
                            const hasDraft = Object.hasOwn(drafts, key);
                            const placeholder = state.state === 'mixed'
                                ? 'Valores distintos · introduce un valor común solo si deseas reemplazarlos'
                                : state.state === 'empty'
                                    ? 'Etiqueta vacía en todas las pistas'
                                    : state.state === 'unavailable'
                                        ? 'No hay datos disponibles'
                                        : 'Valor común';
                            const value = hasDraft ? drafts[key] : state.text;
                            return (
                                <section className="bulk-tag-editor-field" key={key}>
                                    <div className="bulk-tag-editor-field-heading">
                                        <label htmlFor={'bulk-tag-' + key.toLowerCase().replace(/[^a-z0-9]+/g, '-')}>{label}</label>
                                        <span className={'bulk-tag-editor-state is-' + state.state}>
                                            {FIELD_STATE_LABELS[state.state] || 'No disponible'}
                                        </span>
                                    </div>
                                    <textarea
                                        ref={(element) => { textareaRefs.current[key] = element; }}
                                        id={'bulk-tag-' + key.toLowerCase().replace(/[^a-z0-9]+/g, '-')}
                                        rows={key === 'COMMENT' ? 3 : 2}
                                        value={value}
                                        placeholder={placeholder}
                                        disabled={loading || busy || writableCount === 0}
                                        onChange={(event) => updateDraft(key, event.currentTarget.value)}
                                        onContextMenu={(event) => openFieldContextMenu(event, key)}
                                    />
                                    {hasDraft && (
                                        <div className="bulk-tag-editor-field-actions">
                                            <button
                                                type="button"
                                                disabled={loading || busy}
                                                onClick={() => {
                                                    setDrafts((current) => {
                                                        const next = { ...current };
                                                        delete next[key];
                                                        return next;
                                                    });
                                                    setError('');
                                                    setStatus('');
                                                }}
                                            >
                                                Descartar cambio
                                            </button>
                                        </div>
                                    )}
                                </section>
                            );
                        })}
                    </div>

                    {fieldContextMenu && (
                        <div
                            className="bulk-tag-editor-context-menu"
                            role="menu"
                            aria-label="Formato de texto del campo"
                            style={{ left: fieldContextMenu.x, top: fieldContextMenu.y }}
                            onContextMenu={(event) => event.preventDefault()}
                        >
                            <div className="bulk-tag-editor-context-heading">Formato de texto seleccionado</div>
                            {TRANSFORM_OPTIONS
                                .filter(([operation]) => operation && (operation !== 'addEta' || fieldContextMenu.key === 'TITLE'))
                                .map(([operation, label]) => (
                                    <button
                                        key={operation}
                                        type="button"
                                        role="menuitem"
                                        disabled={loading || busy || writableCount === 0
                                            || fieldContextMenu.end <= fieldContextMenu.start}
                                        title={fieldContextMenu.end <= fieldContextMenu.start
                                            ? 'Selecciona primero el texto que deseas transformar.'
                                            : 'Aplicar únicamente al texto seleccionado.'}
                                        onMouseDown={(event) => event.preventDefault()}
                                        onClick={() => applySelectedTextTransform(operation)}
                                    >
                                        {label}
                                    </button>
                                ))}
                            <div className="bulk-tag-editor-context-divider" />
                            <button
                                type="button"
                                role="menuitem"
                                className="is-destructive"
                                disabled={loading || busy || writableCount === 0}
                                onMouseDown={(event) => event.preventDefault()}
                                onClick={clearFieldFromContextMenu}
                            >
                                Vaciar campo en todas las canciones
                            </button>
                        </div>
                    )}

                    {results.length > 0 && (
                        <section className="bulk-tag-editor-results">
                            <strong>Resultado por pista/subsong</strong>
                            <ul>
                                {results.map((entry) => (
                                    <li key={entry.key}>
                                        <span>{getReadableTargetName(entry)}</span>
                                        <b className={'is-' + entry.status}>{getResultLabel(entry.status)}</b>
                                        {entry.error && <small>{entry.error}</small>}
                                        {entry.timestampError && <small>Fechas de Windows: {entry.timestampError}</small>}
                                    </li>
                                ))}
                            </ul>
                        </section>
                    )}

                    {busy && (
                        <section className="bulk-tag-editor-progress" role="status" aria-live="polite">
                            <div>
                                <strong>{progress?.phase === 'writing'
                                    ? 'Escribiendo etiquetas…'
                                    : 'Validando y preparando…'}</strong>
                                <span>{progressPercent}%</span>
                            </div>
                            <progress max="100" value={progressPercent} />
                            {progress?.currentPath && <code>{progress.currentPath}</code>}
                        </section>
                    )}
                </div>

                <footer className="bulk-tag-editor-footer">
                    <span>{writePlans.length} pista(s) lógica(s) con cambios detectados.</span>
                    <div>
                        {!embedded && (
                            <button type="button" disabled={loading || busy} onClick={closeDialog}>Cerrar</button>
                        )}
                        <button
                            type="button"
                            className="is-primary"
                            disabled={loading || busy || requiresReview || !hasDraftChanges || writePlans.length === 0}
                            onClick={() => void applyChanges()}
                        >
                            {busy ? 'Aplicando…' : 'Aplicar cambios'}
                        </button>
                    </div>
                </footer>
            </div>
        </EditorRoot>
    );
}
