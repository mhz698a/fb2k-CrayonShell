import { useEffect, useMemo, useRef, useState } from 'react';
import { getFooSdk } from '../services/fooSdk.js';
import {
    inspectPlaylistChapterSource
} from '../features/chapters/chapterDetection.js';
import {
    applyCueDocumentEdits,
    formatCueFrames,
    parseCueTimeToFrames
} from '../features/chapters/cueDocument.js';
import '../styles/chapter-inspector-dialog.css';

function formatSeconds(value) {
    const seconds = Number(value);
    if (!Number.isFinite(seconds) || seconds < 0) return '—';
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    const remainder = seconds % 60;
    const clock = String(hours).padStart(2, '0')
        + ':' + String(minutes).padStart(2, '0')
        + ':' + remainder.toFixed(3).padStart(6, '0');
    return clock;
}

function getSourceStatus(source) {
    const labels = {
        chapters: 'Capítulos detectados',
        empty: 'Sin capítulos',
        'no-chapter-frames': 'ID3v2 válido · sin capítulos',
        'no-id3v2-tag': 'Sin etiqueta ID3v2',
        'unsupported-version': 'Versión ID3v2 no compatible',
        'unsupported-unsynchronisation': 'Unsynchronisation no compatible',
        'tag-too-large': 'Etiqueta ID3v2 supera el límite',
        'malformed-tag': 'Etiqueta ID3v2 malformada',
        'bridge-unavailable': 'Bridge no disponible',
        'reader-pending': 'Lector pendiente',
        'structure-omitted': 'Estructura no disponible',
        'read-error': 'Error de lectura',
        unrecognized: 'Formato no reconocido',
        'api-unavailable': 'API no disponible'
    };
    return labels[source.status] || source.status || 'Estado desconocido';
}

function getChapterTime(chapter, field) {
    if (chapter.timeBase === 'cd-frames') {
        return field === 'start'
            ? (chapter.startTime || (chapter.startFrames === null ? '—' : formatCueFrames(chapter.startFrames)))
            : (chapter.endTime || (chapter.endFrames === null ? '—' : formatCueFrames(chapter.endFrames)));
    }
    return formatSeconds(field === 'start' ? chapter.startSeconds : chapter.endSeconds);
}

function ChapterTable({ source }) {
    if (!Array.isArray(source.chapters) || source.chapters.length === 0) return null;
    const isCue = source.kind === 'external-cue';
    const isMp3 = source.kind === 'mp3-id3v2';

    return (
        <div className="chapter-inspector-table-wrap">
            <table className="chapter-inspector-table">
                <thead>
                    <tr>
                        <th>#</th>
                        <th>Título</th>
                        {isCue && <th>Archivo</th>}
                        {isMp3 && <th>Elemento CHAP</th>}
                        <th>Inicio</th>
                        <th>Fin</th>
                        {isCue && <th>INDEX 00</th>}
                        {isCue && <th>Otros índices</th>}
                        {isCue && <th>PREGAP</th>}
                        {isCue && <th>POSTGAP</th>}
                        {isCue && <th>Tipo</th>}
                        {isMp3 && <th>Offset inicial</th>}
                        {isMp3 && <th>Offset final</th>}
                        {!isCue && !isMp3 && <th>Edición / Subsong</th>}
                        {!isCue && !isMp3 && <th>Idioma</th>}
                    </tr>
                </thead>
                <tbody>
                    {source.chapters.map((chapter) => (
                        <tr key={chapter.id}>
                            <td>{isCue ? chapter.trackNumber : chapter.order + 1}</td>
                            <td>
                                {chapter.title || '(sin título)'}
                                {isMp3 && chapter.description && (
                                    <small className="chapter-inspector-chapter-description">
                                        {chapter.description}
                                    </small>
                                )}
                            </td>
                            {isCue && <td>{chapter.fileReference || '—'}</td>}
                            {isMp3 && <td><code>{chapter.elementId || '—'}</code></td>}
                            <td>{getChapterTime(chapter, 'start')}</td>
                            <td>{getChapterTime(chapter, 'end')}</td>
                            {isCue && <td>{chapter.index00?.time || '—'}</td>}
                            {isCue && <td>
                                {chapter.indexes
                                    .filter((entry) => entry.number !== '00' && entry.number !== '01')
                                    .map((entry) => entry.number + ': ' + entry.time)
                                    .join(', ') || '—'}
                            </td>}
                            {isCue && <td>{formatCueFrames(chapter.pregapFrames)}</td>}
                            {isCue && <td>{formatCueFrames(chapter.postgapFrames)}</td>}
                            {isCue && <td>{chapter.trackType || '—'}</td>}
                            {isMp3 && <td>{chapter.startOffsetBytes == null
                                ? '—' : chapter.startOffsetBytes.toLocaleString('es-MX')}</td>}
                            {isMp3 && <td>{chapter.endOffsetBytes == null
                                ? '—' : chapter.endOffsetBytes.toLocaleString('es-MX')}</td>}
                            {!isCue && !isMp3 && <td>
                                {chapter.edition === null || chapter.edition === undefined
                                    ? '—'
                                    : chapter.edition + 1}
                                {' / '}
                                {chapter.subsong === null || chapter.subsong === undefined
                                    ? '—'
                                    : chapter.subsong}
                            </td>}
                            {!isCue && !isMp3 && <td>{chapter.language || '—'}</td>}
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
}

function createCueDraft(document) {
    return {
        sheet: {
            title: document.sheet.title || '',
            performer: document.sheet.performer || '',
            catalog: document.sheet.catalog || ''
        },
        tracks: Object.fromEntries(document.tracks.map((track) => [
            track.id,
            {
                trackNumber: track.trackNumber || '',
                trackType: track.trackType || 'AUDIO',
                title: track.title || '',
                performer: track.performer || '',
                songwriter: track.songwriter || '',
                isrc: track.isrc || '',
                flags: track.flags || '',
                indexes: track.indexes.map((entry) => ({
                    number: entry.number,
                    time: formatCueFrames(entry.frames)
                })),
                pregap: track.pregapFrames === null
                    ? '' : formatCueFrames(track.pregapFrames),
                postgap: track.postgapFrames === null
                    ? '' : formatCueFrames(track.postgapFrames)
            }
        ]))
    };
}

function firstAvailableIndex(indexes) {
    const used = new Set(indexes.map((entry) => entry.number));
    for (let number = 0; number <= 99; number += 1) {
        const candidate = String(number).padStart(2, '0');
        if (!used.has(candidate)) return candidate;
    }
    return '';
}

function createCueEditPayload(document, draft) {
    const tracks = {};
    document.tracks.forEach((track) => {
        const trackDraft = draft.tracks[track.id];
        if (!trackDraft) {
            throw new Error('No se encontró el borrador de la pista ' + track.trackNumber + '.');
        }

        const seenIndexes = new Set();
        const indexes = {};
        track.indexes.forEach((entry) => {
            indexes[entry.number] = null;
        });
        trackDraft.indexes.forEach((entry) => {
            const number = String(entry.number || '').trim();
            if (!/^\d{2}$/.test(number) || Number(number) > 99) {
                throw new Error('Cada índice debe tener un número entre 00 y 99.');
            }
            if (seenIndexes.has(number)) {
                throw new Error('La pista ' + track.trackNumber + ' repite INDEX ' + number + '.');
            }
            seenIndexes.add(number);
            const frames = parseCueTimeToFrames(entry.time);
            if (frames === null) {
                throw new Error('El tiempo de INDEX ' + number + ' debe usar MM:SS:FF y frames de 00 a 74.');
            }
            indexes[number] = frames;
        });

        const parseOptionalGap = (value, label) => {
            if (String(value || '').trim() === '') return null;
            const frames = parseCueTimeToFrames(value);
            if (frames === null) {
                throw new Error(label + ' debe usar MM:SS:FF y frames de 00 a 74.');
            }
            return frames;
        };

        tracks[track.id] = {
            trackNumber: trackDraft.trackNumber,
            trackType: trackDraft.trackType,
            title: trackDraft.title,
            performer: trackDraft.performer,
            songwriter: trackDraft.songwriter,
            isrc: trackDraft.isrc,
            flags: trackDraft.flags,
            indexes,
            pregapFrames: parseOptionalGap(trackDraft.pregap, 'PREGAP'),
            postgapFrames: parseOptionalGap(trackDraft.postgap, 'POSTGAP')
        };
    });

    return {
        sheet: {
            title: draft.sheet.title,
            performer: draft.sheet.performer,
            catalog: draft.sheet.catalog
        },
        tracks
    };
}

function CueField({ label, value, onChange, placeholder = '', className = '' }) {
    return (
        <label className={'chapter-cue-field ' + className}>
            <span>{label}</span>
            <input
                type="text"
                value={value ?? ''}
                placeholder={placeholder}
                onChange={(event) => onChange(event.target.value)}
            />
        </label>
    );
}

function CueEditor({ source, onClose }) {
    const document = source.cueDocument;
    const [draft, setDraft] = useState(() => createCueDraft(document));
    const [confirmWindows1252, setConfirmWindows1252] = useState(false);
    const [comparisonOpen, setComparisonOpen] = useState(false);

    const proposal = useMemo(() => {
        try {
            const edits = createCueEditPayload(document, draft);
            return applyCueDocumentEdits(document, {
                ...edits,
                confirmWindows1252
            });
        } catch (error) {
            return {
                error: error?.message || String(error),
                code: error?.code || 'CUE_DRAFT_INVALID'
            };
        }
    }, [document, draft, confirmWindows1252]);

    const updateSheet = (field, value) => {
        setDraft((current) => ({
            ...current,
            sheet: { ...current.sheet, [field]: value }
        }));
    };

    const updateTrack = (trackId, field, value) => {
        setDraft((current) => ({
            ...current,
            tracks: {
                ...current.tracks,
                [trackId]: { ...current.tracks[trackId], [field]: value }
            }
        }));
    };

    const updateIndex = (trackId, indexPosition, patch) => {
        setDraft((current) => {
            const track = current.tracks[trackId];
            return {
                ...current,
                tracks: {
                    ...current.tracks,
                    [trackId]: {
                        ...track,
                        indexes: track.indexes.map((entry, index) =>
                            index === indexPosition ? { ...entry, ...patch } : entry
                        )
                    }
                }
            };
        });
    };

    const addIndex = (trackId) => {
        setDraft((current) => {
            const track = current.tracks[trackId];
            const number = firstAvailableIndex(track.indexes);
            if (!number) return current;
            return {
                ...current,
                tracks: {
                    ...current.tracks,
                    [trackId]: {
                        ...track,
                        indexes: [...track.indexes, { number, time: '00:00:00' }]
                    }
                }
            };
        });
    };

    const removeIndex = (trackId, indexPosition) => {
        setDraft((current) => {
            const track = current.tracks[trackId];
            return {
                ...current,
                tracks: {
                    ...current.tracks,
                    [trackId]: {
                        ...track,
                        indexes: track.indexes.filter((entry, index) => index !== indexPosition)
                    }
                }
            };
        });
    };

    const hasChanges = Boolean(proposal && !proposal.error && proposal.text !== document.text);
    const validation = proposal?.document?.validation || document.validation;

    return (
        <section className="chapter-cue-editor">
            <header className="chapter-cue-editor-header">
                <div>
                    <strong>Editor de CUE · Borrador</strong>
                    <span>El archivo original permanece intacto mientras editas.</span>
                </div>
                <button type="button" className="chapter-cue-secondary-button" onClick={onClose}>
                    Cerrar editor
                </button>
            </header>

            {document.requiresEncodingConfirmation && (
                <label className="chapter-cue-confirmation">
                    <input
                        type="checkbox"
                        checked={confirmWindows1252}
                        onChange={(event) => setConfirmWindows1252(event.target.checked)}
                    />
                    <span>
                        Confirmo que el CUE sin BOM se interpreta como Windows-1252. Esta confirmación
                        solo habilita la vista previa; no guarda el archivo.
                    </span>
                </label>
            )}

            <section className="chapter-cue-editor-section">
                <h4>Datos de la hoja</h4>
                <div className="chapter-cue-fields-grid">
                    <CueField label="TITLE" value={draft.sheet.title}
                        onChange={(value) => updateSheet('title', value)} />
                    <CueField label="PERFORMER" value={draft.sheet.performer}
                        onChange={(value) => updateSheet('performer', value)} />
                    <CueField label="CATALOG" value={draft.sheet.catalog}
                        onChange={(value) => updateSheet('catalog', value)} />
                </div>
            </section>

            <div className="chapter-cue-track-list">
                {document.tracks.map((track, trackPosition) => {
                    const trackDraft = draft.tracks[track.id];
                    if (!trackDraft) return null;
                    return (
                        <section className="chapter-cue-editor-track" key={track.id}>
                            <header>
                                <div>
                                    <strong>
                                        TRACK {track.trackNumber || String(trackPosition + 1).padStart(2, '0')}
                                    </strong>
                                    <span>{track.fileReference || 'Sin referencia FILE'}</span>
                                </div>
                                <span>{trackDraft.indexes.length} índices</span>
                            </header>

                            <div className="chapter-cue-fields-grid">
                                <CueField label="Número TRACK" value={trackDraft.trackNumber}
                                    onChange={(value) => updateTrack(track.id, 'trackNumber', value)} />
                                <CueField label="Tipo" value={trackDraft.trackType}
                                    onChange={(value) => updateTrack(track.id, 'trackType', value)} />
                                <CueField label="TITLE" value={trackDraft.title}
                                    onChange={(value) => updateTrack(track.id, 'title', value)} />
                                <CueField label="PERFORMER" value={trackDraft.performer}
                                    onChange={(value) => updateTrack(track.id, 'performer', value)} />
                                <CueField label="SONGWRITER" value={trackDraft.songwriter}
                                    onChange={(value) => updateTrack(track.id, 'songwriter', value)} />
                                <CueField label="ISRC" value={trackDraft.isrc}
                                    onChange={(value) => updateTrack(track.id, 'isrc', value)} />
                                <CueField label="FLAGS" value={trackDraft.flags}
                                    onChange={(value) => updateTrack(track.id, 'flags', value)} />
                            </div>

                            <div className="chapter-cue-indexes">
                                <div className="chapter-cue-subsection-heading">
                                    <strong>Índices</strong>
                                    <button type="button" className="chapter-cue-secondary-button"
                                        onClick={() => addIndex(track.id)}
                                        disabled={trackDraft.indexes.length >= 100}>
                                        Añadir INDEX
                                    </button>
                                </div>
                                {trackDraft.indexes.length === 0 && (
                                    <p className="chapter-inspector-state">Esta pista no tiene índices.</p>
                                )}
                                {trackDraft.indexes.map((entry, indexPosition) => (
                                    <div className="chapter-cue-index-row" key={entry.number + '-' + indexPosition}>
                                        <span>INDEX</span>
                                        <CueField label="Número" value={entry.number}
                                            onChange={(value) => updateIndex(track.id, indexPosition, { number: value })} />
                                        <CueField label="Tiempo MM:SS:FF" value={entry.time}
                                            placeholder="00:00:00"
                                            onChange={(value) => updateIndex(track.id, indexPosition, { time: value })} />
                                        <button type="button" className="chapter-cue-remove-button"
                                            onClick={() => removeIndex(track.id, indexPosition)}>
                                            Quitar
                                        </button>
                                    </div>
                                ))}
                            </div>

                            <div className="chapter-cue-fields-grid chapter-cue-gap-fields">
                                <CueField label="PREGAP · MM:SS:FF" value={trackDraft.pregap}
                                    placeholder="Vacío"
                                    onChange={(value) => updateTrack(track.id, 'pregap', value)} />
                                <CueField label="POSTGAP · MM:SS:FF" value={trackDraft.postgap}
                                    placeholder="Vacío"
                                    onChange={(value) => updateTrack(track.id, 'postgap', value)} />
                            </div>
                        </section>
                    );
                })}
            </div>

            <section className="chapter-cue-validation">
                <div>
                    <strong>Validación de la propuesta</strong>
                    <span className={proposal?.error || validation?.errors?.length ? 'is-invalid' : 'is-valid'}>
                        {proposal?.error
                            ? 'Propuesta no válida'
                            : validation?.errors?.length
                                ? 'El documento contiene errores'
                                : hasChanges ? 'Cambios pendientes de guardar' : 'Sin cambios respecto al original'}
                    </span>
                </div>
                {proposal?.error && <p className="chapter-inspector-error">{proposal.error}</p>}
                {validation?.errors?.length > 0 && (
                    <ul className="chapter-cue-validation-list">
                        {validation.errors.map((entry, index) => (
                            <li key={entry.code + '-' + entry.line + '-' + index}>
                                Línea {entry.line}: {entry.message}
                            </li>
                        ))}
                    </ul>
                )}
                {validation?.warnings?.length > 0 && (
                    <ul className="chapter-cue-warning-list">
                        {validation.warnings.map((entry, index) => (
                            <li key={entry.code + '-' + entry.line + '-' + index}>
                                Línea {entry.line}: {entry.message}
                            </li>
                        ))}
                    </ul>
                )}
            </section>

            <details className="chapter-cue-comparison" open={comparisonOpen}
                onToggle={(event) => setComparisonOpen(event.currentTarget.open)}>
                <summary>Comparar original y propuesta</summary>
                <div className="chapter-cue-comparison-grid">
                    <label>
                        <span>Original · sin modificar</span>
                        <textarea readOnly value={document.text} spellCheck="false" />
                    </label>
                    <label>
                        <span>Propuesta generada</span>
                        <textarea
                            readOnly
                            value={proposal && !proposal.error ? proposal.text : ''}
                            spellCheck="false"
                            placeholder="La propuesta aparecerá cuando los cambios sean válidos."
                        />
                    </label>
                </div>
            </details>

            <footer className="chapter-cue-editor-footer">
                <span>Guardar se habilitará en la etapa 5.7.3, después de integrar respaldo, control de cambios externos y verificación de escritura.</span>
                <button type="button" disabled>
                    Guardar CUE · 5.7.3
                </button>
            </footer>
        </section>
    );
}

function ChapterSource({ source }) {
    const [cueEditorOpen, setCueEditorOpen] = useState(false);
    const isEditableCue = source.kind === 'external-cue'
        && Boolean(source.cueDocument)
        && source.ambiguous !== true;

    return (
        <section className="chapter-inspector-source">
            <header>
                <div>
                    <strong>{source.label}</strong>
                    <span>{getSourceStatus(source)}</span>
                </div>
                <span className={isEditableCue ? 'chapter-inspector-editable' : 'chapter-inspector-readonly'}>
                    {isEditableCue ? 'Borrador disponible' : 'Solo lectura'}
                </span>
            </header>

            <div className="chapter-inspector-source-details">
                <div>
                    <span>Origen</span>
                    <code>{source.path || 'No disponible'}</code>
                </div>
                {source.container && <div>
                    <span>Contenedor</span>
                    <strong>{source.container}</strong>
                </div>}
                {source.encoding && <div>
                    <span>Codificación</span>
                    <strong>{source.encoding}{source.bom ? ' · BOM' : ''}</strong>
                </div>}
                {source.kind === 'external-cue' && source.match && (
                    <div>
                        <span>Asociación</span>
                        <strong>{source.match === 'exact' ? 'FILE coincide con la ruta' : 'Coincidencia por nombre de archivo'}</strong>
                    </div>
                )}
                {source.kind === 'container' && (
                    <div>
                        <span>Contenido</span>
                        <strong>
                            {source.trackCount || 0} pistas · {source.attachmentCount || 0} adjuntos
                            {source.durationSeconds == null ? '' : ' · ' + formatSeconds(source.durationSeconds)}
                        </strong>
                    </div>
                )}
                {source.kind === 'mp3-id3v2' && (
                    <div>
                        <span>Etiqueta ID3v2</span>
                        <strong>
                            {source.id3MajorVersion == null
                                ? 'Versión desconocida'
                                : 'ID3v2.' + source.id3MajorVersion}
                            {source.tagSizeBytes == null
                                ? ''
                                : ' · ' + source.tagSizeBytes.toLocaleString('es-MX') + ' bytes'}
                        </strong>
                    </div>
                )}
            </div>

            {source.ambiguous && (
                <p className="chapter-inspector-warning">
                    Más de un CUE referencia este archivo. No se elegirá ni editará uno automáticamente.
                </p>
            )}
            {source.readOnlyReason && (
                <p className="chapter-inspector-note">{source.readOnlyReason}</p>
            )}
            {source.error && (
                <p className="chapter-inspector-error">{source.error}</p>
            )}
            {source.sheetTitle && <p className="chapter-inspector-note">
                Hoja: {source.sheetTitle}
                {source.sheetPerformer ? ' · ' + source.sheetPerformer : ''}
            </p>}

            {isEditableCue && (
                <div className="chapter-cue-editor-toggle">
                    <button type="button" onClick={() => setCueEditorOpen((value) => !value)}>
                        {cueEditorOpen ? 'Ocultar editor CUE' : 'Editar CUE'}
                    </button>
                    <span>Solo genera una propuesta local; todavía no escribe el archivo.</span>
                </div>
            )}
            {cueEditorOpen && isEditableCue && (
                <CueEditor source={source} onClose={() => setCueEditorOpen(false)} />
            )}

            <ChapterTable source={source} />
            {source.kind === 'mp3-id3v2' && source.truncated && (
                <p className="chapter-inspector-warning">
                    El tag contiene más marcos CHAP de los que permite mostrar el límite de seguridad.
                </p>
            )}
            {source.kind === 'mp3-id3v2' && source.tablesOfContents?.length > 0 && (
                <details className="chapter-inspector-references">
                    <summary>Tablas de contenido ID3 (CTOC): {source.tablesOfContents.length}</summary>
                    <div className="chapter-inspector-toc-list">
                        {source.tablesOfContents.map((toc) => (
                            <section key={toc.id}>
                                <strong>{toc.title || toc.elementId || 'Tabla sin título'}</strong>
                                <span>
                                    {toc.topLevel ? 'Nivel principal' : 'Nivel anidado'}
                                    {' · '}
                                    {toc.ordered ? 'Orden explícito' : 'Orden no declarado'}
                                </span>
                                <ol>
                                    {toc.childElementIds.map((elementId) => {
                                        const chapter = source.chapters.find(
                                            (entry) => entry.elementId === elementId
                                        );
                                        const childToc = source.tablesOfContents.find(
                                            (entry) => entry.elementId === elementId
                                        );
                                        return (
                                            <li key={elementId}>
                                                {chapter?.title || childToc?.title || elementId}
                                                <code>{elementId}</code>
                                            </li>
                                        );
                                    })}
                                </ol>
                            </section>
                        ))}
                    </div>
                </details>
            )}
            {source.fileReferences?.length > 0 && (
                <details className="chapter-inspector-references">
                    <summary>Referencias FILE ({source.fileReferences.length})</summary>
                    <ul>
                        {source.fileReferences.map((reference, index) => (
                            <li key={reference.line + '-' + index}>
                                <code>{reference.fileName}</code>
                                <span>{reference.fileType}</span>
                            </li>
                        ))}
                    </ul>
                </details>
            )}
        </section>
    );
}
export default function ChapterInspectorDialog({
    open = false,
    item = null,
    onClose
}) {
    const dialogRef = useRef(null);
    const requestIdRef = useRef(0);
    const [inspection, setInspection] = useState(null);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');

    useEffect(() => {
        const dialog = dialogRef.current;
        if (!dialog) return undefined;

        if (open && !dialog.open) dialog.showModal();
        else if (!open && dialog.open) dialog.close();

        return undefined;
    }, [open]);

    useEffect(() => {
        if (!open || !item) {
            requestIdRef.current += 1;
            setInspection(null);
            setLoading(false);
            setError('');
            return undefined;
        }

        const requestId = ++requestIdRef.current;
        setInspection(null);
        setError('');
        setLoading(true);

        void inspectPlaylistChapterSource(item, { getSdk: getFooSdk })
            .then((result) => {
                if (requestIdRef.current !== requestId) return;
                setInspection(result);
            })
            .catch((inspectionError) => {
                if (requestIdRef.current !== requestId) return;
                setError(inspectionError?.message || String(inspectionError));
            })
            .finally(() => {
                if (requestIdRef.current === requestId) setLoading(false);
            });

        return () => {
            if (requestIdRef.current === requestId) requestIdRef.current += 1;
        };
    }, [open, item]);

    const close = () => onClose?.();

    return (
        <dialog
            ref={dialogRef}
            className="chapter-inspector-dialog"
            aria-labelledby="ChapterInspectorTitle"
            onCancel={(event) => {
                event.preventDefault();
                close();
            }}
            onClick={(event) => {
                if (event.target === event.currentTarget) close();
            }}
        >
            <div className="chapter-inspector-layout">
                <header>
                    <div>
                        <strong id="ChapterInspectorTitle">Inspeccionar y editar CUE</strong>
                        <span>Etapa 5.7.2 · Editor de borrador · Sin escritura</span>
                    </div>
                    <button type="button" aria-label="Cerrar" onClick={close}>×</button>
                </header>

                <div className="chapter-inspector-content">
                    {item && (
                        <div className="chapter-inspector-file">
                            <strong>{item.title || item.fileName || 'Archivo seleccionado'}</strong>
                            <code>{item.absolutePath || item.path || 'Ruta no disponible'}</code>
                            <span>
                                Fila {Number.isInteger(Number(item.index)) ? Number(item.index) + 1 : '—'}
                                {' · Subsong '}
                                {Number.isInteger(Number(item.subsong)) ? Number(item.subsong) : 0}
                            </span>
                        </div>
                    )}

                    {loading && <p className="chapter-inspector-state">Leyendo estructuras del archivo…</p>}
                    {error && <p className="chapter-inspector-error">{error}</p>}

                    {!loading && !error && inspection?.status === 'no-structure-found' && (
                        <p className="chapter-inspector-state">
                            No se detectó un CUE externo ni un contenedor compatible con capítulos para este archivo.
                        </p>
                    )}

                    {!loading && inspection?.sources?.length > 0 && (
                        <>
                            {inspection.sources.map((source) => (
                                <ChapterSource key={source.id} source={source} />
                            ))}
                        </>
                    )}

                    {!loading && inspection?.warnings?.length > 0 && (
                        <section className="chapter-inspector-warning-list">
                            <strong>Advertencias de lectura</strong>
                            <ul>
                                {inspection.warnings.map((warning, index) => (
                                    <li key={index}>{warning}</li>
                                ))}
                            </ul>
                        </section>
                    )}
                </div>

                <footer>
                    <span>Los cambios CUE son borradores locales. El guardado se habilitará en 5.7.3 después de incorporar respaldo y verificación.</span>
                    <button type="button" onClick={close}>Cerrar</button>
                </footer>
            </div>
        </dialog>
    );
}
