import { useEffect, useMemo, useRef, useState } from 'react';
import { getFooSdk } from '../services/fooSdk.js';
import {
    inspectPlaylistChapterSource
} from '../features/chapters/chapterDetection.js';
import {
    applyCueDocumentEdits,
    encodeCueDocumentText,
    formatCueFrames
} from '../features/chapters/cueDocument.js';
import { saveCueDocumentTransaction } from '../features/chapters/cuePersistence.js';
import {
    readWindowsBridgeFlacCuesheet,
    saveWindowsBridgeFlacCuesheet
} from '../services/windowsFileMetadata.js';
import { buildEmbeddedCueSheet } from '../features/chapters/cueEmbedding.js';
import ConfirmationDialog from './ConfirmationDialog.jsx';
import CueSubsongMetadataEditor from './CueSubsongMetadataEditor.jsx';
import {
    createCueDraft,
    createCueEditPayload,
    firstAvailableCueIndex,
    nextCueTrackNumber
} from '../features/chapters/cueEditorModel.js';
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
        'subsong-mismatch': 'Conflicto subsong/capítulos',
        'no-chapter-frames': 'ID3v2 válido · sin capítulos',
        'no-id3v2-tag': 'Sin etiqueta ID3v2',
        'unsupported-version': 'Versión ID3v2 no compatible',
        'unsupported-unsynchronisation': 'Unsynchronisation no compatible',
        'tag-too-large': 'Etiqueta ID3v2 supera el límite',
        'malformed-tag': 'Etiqueta ID3v2 malformada',
        'bridge-unavailable': 'Bridge no disponible',
        'reader-pending': 'Lector pendiente',
        'malformed-cuesheet': 'CUESHEET no válido',
        'no-cuesheet': 'El FLAC no contiene CUESHEET',
        'structure-omitted': 'Estructura no disponible',
        'read-error': 'Error de lectura',
        unrecognized: 'Formato no reconocido',
        'api-unavailable': 'API no disponible'
    };
    return labels[source.status] || source.status || 'Estado desconocido';
}

function formatSampleCount(value) {
    if (value === null || value === undefined || value === '') return '—';
    const text = String(value);
    return text.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

function getChapterTime(chapter, field) {
    if (chapter.timeBase === 'cd-frames') {
        return field === 'start'
            ? (chapter.startTime || (chapter.startFrames === null ? '—' : formatCueFrames(chapter.startFrames)))
            : (chapter.endTime || (chapter.endFrames === null ? '—' : formatCueFrames(chapter.endFrames)));
    }
    return formatSeconds(field === 'start' ? chapter.startSeconds : chapter.endSeconds);
}


function ChapterTable({
    source,
    activeSubsongTrackId,
    onEditSubsongTags,
    selectedCueTrackIds,
    onToggleEmbedTrack
}) {
    if (!Array.isArray(source.chapters) || source.chapters.length === 0) return null;
    const isCue = source.kind === 'external-cue';
    const isFlac = source.kind === 'flac-embedded-cuesheet';
    const isExternalCue = source.kind === 'external-cue';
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
                        {isFlac
                            ? <th>Offset de pista (muestras)</th>
                            : <th>Inicio</th>}
                        {!isFlac && <th>Fin</th>}
                        {isCue && <th>INDEX 00</th>}
                        {isCue && <th>Otros índices</th>}
                        {isCue && <th>PREGAP</th>}
                        {isCue && <th>POSTGAP</th>}
                        {isCue && <th>Tipo</th>}
                        {isFlac && <th>ISRC</th>}
                        {isFlac && <th>Tipo</th>}
                        {isFlac && <th>Preénfasis</th>}
                        {isFlac && <th>Índices (muestras)</th>}
                        {isExternalCue && <th>Embeber</th>}
                        {isExternalCue && <th>Tags</th>}
                        {isMp3 && <th>Offset inicial</th>}
                        {isMp3 && <th>Offset final</th>}
                        {!isCue && !isFlac && !isMp3 && <th>Edición / Subsong</th>}
                        {!isCue && !isFlac && !isMp3 && <th>Idioma</th>}
                    </tr>
                </thead>
                <tbody>
                    {source.chapters.map((chapter) => (
                        <tr key={chapter.id}>
                            <td>{isCue || isFlac ? chapter.trackNumber : chapter.order + 1}</td>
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
                            {isFlac
                                ? <td><code>{formatSampleCount(chapter.trackOffsetSamples)}</code></td>
                                : <td>{getChapterTime(chapter, 'start')}</td>}
                            {!isFlac && <td>{getChapterTime(chapter, 'end')}</td>}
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
                            {isFlac && <td>{chapter.isrc || '—'}</td>}
                            {isFlac && <td>{chapter.nonAudio ? 'No audio' : 'Audio'}</td>}
                            {isFlac && <td>{chapter.preEmphasis ? 'Sí' : 'No'}</td>}
                            {isFlac && <td>
                                {chapter.indexesSamples?.map((index) => (
                                    <span key={index.number} className="chapter-inspector-index-sample">
                                        {index.number}: {formatSampleCount(index.offsetSamples)}
                                    </span>
                                )) || '—'}
                                {(!chapter.indexesSamples || chapter.indexesSamples.length === 0) && '—'}
                            </td>}
                            {isExternalCue && <td>
                                {chapter.canEmbedCuesheet && source.ambiguous !== true ? (
                                    <input
                                        type="checkbox"
                                        aria-label={'Seleccionar TRACK ' + chapter.trackNumber + ' para embeber'}
                                        checked={selectedCueTrackIds?.has(chapter.cueTrackId) === true}
                                        onChange={(event) => onToggleEmbedTrack?.(chapter, event.target.checked)}
                                    />
                                ) : (
                                    <span className="chapter-cue-tag-unavailable">—</span>
                                )}
                            </td>}
                            {isExternalCue && <td>
                                {chapter.canEditSubsongTags && source.ambiguous !== true ? (
                                    <button
                                        type="button"
                                        className="chapter-cue-tag-edit-button"
                                        onClick={() => onEditSubsongTags?.(chapter)}
                                    >
                                        {activeSubsongTrackId === chapter.id ? 'Cerrar' : 'Editar tags'}
                                    </button>
                                ) : (
                                    <span className="chapter-cue-tag-unavailable" title="Solo se editan tags cuando el TRACK referencia exactamente el archivo físico seleccionado y sus fechas pueden preservarse.">
                                        No disponible
                                    </span>
                                )}
                            </td>}
                            {isMp3 && <td>{chapter.startOffsetBytes == null
                                ? '—' : chapter.startOffsetBytes.toLocaleString('es-MX')}</td>}
                            {isMp3 && <td>{chapter.endOffsetBytes == null
                                ? '—' : chapter.endOffsetBytes.toLocaleString('es-MX')}</td>}
                            {!isCue && !isFlac && !isMp3 && <td>
                                {chapter.edition === null || chapter.edition === undefined
                                    ? '—'
                                    : chapter.edition + 1}
                                {' / '}
                                {chapter.subsong === null || chapter.subsong === undefined
                                    ? '—'
                                    : chapter.subsong}
                            </td>}
                            {!isCue && !isFlac && !isMp3 && <td>{chapter.language || '—'}</td>}
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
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

function CueEditor({ source, onClose, onSaved }) {
    const document = source.cueDocument;
    const isFlacCuesheet = source.kind === 'flac-embedded-cuesheet';
    const editableTracks = isFlacCuesheet
        ? document.tracks.filter((track) => !['170', '255'].includes(String(track.trackNumber)))
        : document.tracks;
    const [draft, setDraft] = useState(() => createCueDraft(document));
    const [confirmWindows1252, setConfirmWindows1252] = useState(false);
    const [saving, setSaving] = useState(false);
    const [saveError, setSaveError] = useState('');
    const [savedMessage, setSavedMessage] = useState('');
    const newTrackSequence = useRef(0);

    useEffect(() => {
        setDraft(createCueDraft(document));
        setConfirmWindows1252(false);
        setSaveError('');
        setSavedMessage('');
    }, [document]);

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

    const saveCue = async () => {
        if (!hasChanges || !proposal || proposal.error || saving || savedMessage) return;
        setSaving(true);
        setSaveError('');

        try {
            const updatedBytes = encodeCueDocumentText(proposal.text, {
                encoding: document.encoding,
                bom: document.bom,
                confirmWindows1252
            });
            const result = isFlacCuesheet
                ? await saveWindowsBridgeFlacCuesheet(
                    source.playlistIndex,
                    source.playlistItemIndex,
                    proposal.text
                )
                : await saveCueDocumentTransaction({
                    sdk: getFooSdk(),
                    cuePath: source.path,
                    originalBytes: source.originalBytes,
                    updatedBytes
                });
            setSavedMessage(isFlacCuesheet
                ? 'CUESHEET FLAC guardado y verificado. Trabajo: ' + result.jobId
                : 'Guardado y verificado. Respaldo conservado en: ' + result.backupPath);
            try {
                await onSaved?.(result);
            } catch (refreshError) {
                setSaveError(
                    (isFlacCuesheet
                        ? 'El CUESHEET FLAC ya se guardó y verificó, '
                        : 'El archivo ya se guardó y verificó, ')
                    + 'pero no se pudo actualizar la vista: '
                    + (refreshError?.message || String(refreshError))
                );
            }
        } catch (error) {
            const backupNote = error?.backupPath
                ? ' Respaldo conservado en: ' + error.backupPath
                : '';
            const recoveryNote = error?.recoveryFileRetained
                ? ' El rollback no pudo confirmarse. El Bridge conservó un archivo de recuperación; no vuelvas a enviar la edición hasta revisar el estado del archivo.'
                : '';
            const jobNote = error?.jobId ? ' Trabajo: ' + error.jobId : '';
            const recoveryPathNote = error?.recoveryFilePath
                ? ' Archivo de recuperación conservado: ' + error.recoveryFilePath
                : '';
            const uncertainNote = error?.mutationOutcomeUnknown
                ? ' Resultado de envío incierto: revisa el archivo y el Bridge antes de volver a intentar.'
                : '';
            setSaveError(
                (error?.message || String(error))
                + backupNote + recoveryNote + recoveryPathNote + jobNote + uncertainNote
            );
        } finally {
            setSaving(false);
        }
    };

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
            const number = firstAvailableCueIndex(track.indexes);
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

    const addChapter = () => {
        const sequence = ++newTrackSequence.current;
        setDraft((current) => {
            const trackNumber = nextCueTrackNumber(document, current.newTracks);
            const fileReference = document.fileReferences.at(-1);
            if (!trackNumber || !fileReference) return current;
            return {
                ...current,
                newTracks: [...current.newTracks, {
                    id: 'new-cue-track-' + sequence,
                    trackNumber,
                    trackType: 'AUDIO',
                    fileId: fileReference.id,
                    title: '',
                    performer: '',
                    songwriter: '',
                    isrc: '',
                    indexes: [{ number: '01', time: '' }]
                }]
            };
        });
    };

    const updateNewTrack = (trackId, field, value) => {
        setDraft((current) => ({
            ...current,
            newTracks: current.newTracks.map((track) =>
                track.id === trackId ? { ...track, [field]: value } : track
            )
        }));
    };

    const updateNewTrackIndex = (trackId, indexPosition, patch) => {
        setDraft((current) => ({
            ...current,
            newTracks: current.newTracks.map((track) => track.id !== trackId
                ? track
                : {
                    ...track,
                    indexes: track.indexes.map((entry, index) =>
                        index === indexPosition ? { ...entry, ...patch } : entry
                    )
                })
        }));
    };

    const removeNewTrack = (trackId) => {
        setDraft((current) => ({
            ...current,
            newTracks: current.newTracks.filter((track) => track.id !== trackId)
        }));
    };

    const hasChanges = Boolean(proposal && !proposal.error && proposal.text !== document.text);
    const validation = proposal?.document?.validation || document.validation;

    return (
        <section className="chapter-cue-editor">
            <header className="chapter-cue-editor-header">
                <div>
                    <strong>{isFlacCuesheet ? 'Editor de CUESHEET FLAC · Borrador' : 'Editor de CUE · Borrador'}</strong>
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
                        permite generar y guardar la propuesta conservando esa codificación.
                    </span>
                </label>
            )}

            <section className="chapter-cue-editor-section">
                <h4>Datos de la hoja</h4>
                <div className="chapter-cue-fields-grid">
                    {!isFlacCuesheet && (
                        <>
                            <CueField label="TITLE" value={draft.sheet.title}
                                onChange={(value) => updateSheet('title', value)} />
                            <CueField label="PERFORMER" value={draft.sheet.performer}
                                onChange={(value) => updateSheet('performer', value)} />
                        </>
                    )}
                    <CueField label="CATALOG · MCN" value={draft.sheet.catalog}
                        onChange={(value) => updateSheet('catalog', value)} />
                </div>
                {isFlacCuesheet && (
                    <p className="chapter-inspector-note">
                        El bloque FLAC no almacena TITLE, PERFORMER ni SONGWRITER. Estos campos no se ofrecen para evitar cambios que metaflac no pueda conservar.
                    </p>
                )}
            </section>

            <div className="chapter-cue-track-list">
                {!isFlacCuesheet && (
                    <div className="chapter-cue-subsection-heading chapter-cue-new-track-heading">
                        <strong>Capítulos / TRACK</strong>
                        <button
                            type="button"
                            className="chapter-cue-secondary-button"
                            onClick={addChapter}
                            disabled={!document.fileReferences.length
                                || !nextCueTrackNumber(document, draft.newTracks)}
                        >
                            Añadir capítulo
                        </button>
                    </div>
                )}
                {editableTracks.map((track, trackPosition) => {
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
                                {!isFlacCuesheet && (
                                    <>
                                        <CueField label="TITLE" value={trackDraft.title}
                                            onChange={(value) => updateTrack(track.id, 'title', value)} />
                                        <CueField label="PERFORMER" value={trackDraft.performer}
                                            onChange={(value) => updateTrack(track.id, 'performer', value)} />
                                        <CueField label="SONGWRITER" value={trackDraft.songwriter}
                                            onChange={(value) => updateTrack(track.id, 'songwriter', value)} />
                                    </>
                                )}
                                <CueField label="ISRC" value={trackDraft.isrc}
                                    onChange={(value) => updateTrack(track.id, 'isrc', value)} />
                                {isFlacCuesheet ? (
                                    <label className="chapter-cue-confirmation">
                                        <input
                                            type="checkbox"
                                            checked={String(trackDraft.flags || '').split(/[ ,]+/).includes('PRE')}
                                            onChange={(event) => {
                                                const flags = String(trackDraft.flags || '')
                                                    .split(/[ ,]+/)
                                                    .filter(Boolean)
                                                    .filter((flag) => flag !== 'PRE');
                                                if (event.target.checked) flags.push('PRE');
                                                updateTrack(track.id, 'flags', flags.join(' '));
                                            }}
                                        />
                                        <span>Preénfasis (PRE)</span>
                                    </label>
                                ) : (
                                    <CueField label="FLAGS" value={trackDraft.flags}
                                        onChange={(value) => updateTrack(track.id, 'flags', value)} />
                                )}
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

                            {!isFlacCuesheet && (
                                <div className="chapter-cue-fields-grid chapter-cue-gap-fields">
                                    <CueField label="PREGAP · MM:SS:FF" value={trackDraft.pregap}
                                        placeholder="Vacío"
                                        onChange={(value) => updateTrack(track.id, 'pregap', value)} />
                                    <CueField label="POSTGAP · MM:SS:FF" value={trackDraft.postgap}
                                        placeholder="Vacío"
                                        onChange={(value) => updateTrack(track.id, 'postgap', value)} />
                                </div>
                            )}
                        </section>
                    );
                })}
                {!isFlacCuesheet && draft.newTracks.map((track) => (
                    <section className="chapter-cue-editor-track chapter-cue-new-track" key={track.id}>
                        <header>
                            <div>
                                <strong>Nuevo capítulo · TRACK {track.trackNumber}</strong>
                                <span>Se añade después de los capítulos existentes del último archivo FILE.</span>
                            </div>
                            <button
                                type="button"
                                className="chapter-cue-remove-button"
                                onClick={() => removeNewTrack(track.id)}
                            >
                                Quitar capítulo
                            </button>
                        </header>
                        <div className="chapter-cue-fields-grid">
                            <label className="chapter-cue-field">
                                <span>Archivo FILE · último bloque</span>
                                <input
                                    type="text"
                                    value={document.fileReferences.find((reference) => reference.id === track.fileId)?.fileName || ''}
                                    readOnly
                                />
                            </label>
                            <CueField label="Número TRACK" value={track.trackNumber}
                                onChange={(value) => updateNewTrack(track.id, 'trackNumber', value)} />
                            <CueField label="Tipo" value={track.trackType}
                                onChange={(value) => updateNewTrack(track.id, 'trackType', value)} />
                            <CueField label="TITLE" value={track.title}
                                onChange={(value) => updateNewTrack(track.id, 'title', value)} />
                            <CueField label="PERFORMER" value={track.performer}
                                onChange={(value) => updateNewTrack(track.id, 'performer', value)} />
                            <CueField label="SONGWRITER" value={track.songwriter}
                                onChange={(value) => updateNewTrack(track.id, 'songwriter', value)} />
                            <CueField label="ISRC" value={track.isrc}
                                onChange={(value) => updateNewTrack(track.id, 'isrc', value)} />
                        </div>
                        <div className="chapter-cue-indexes">
                            <div className="chapter-cue-subsection-heading">
                                <strong>Inicio del capítulo</strong>
                            </div>
                            {track.indexes.map((entry, indexPosition) => (
                                <div className="chapter-cue-index-row" key={entry.number}>
                                    <span>INDEX {entry.number}</span>
                                    <CueField
                                        label="Tiempo MM:SS:FF"
                                        value={entry.time}
                                        placeholder="MM:SS:FF"
                                        onChange={(value) => updateNewTrackIndex(
                                            track.id,
                                            indexPosition,
                                            { time: value }
                                        )}
                                    />
                                </div>
                            ))}
                            <p className="chapter-inspector-note">
                                INDEX 01 establece el inicio exacto del capítulo. Debe ser posterior o igual
                                al inicio de la pista anterior del mismo archivo.
                            </p>
                        </div>
                    </section>
                ))}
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

            <details className="chapter-cue-comparison">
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

            {saveError && <p className="chapter-inspector-error">{saveError}</p>}
            {savedMessage && <p className="chapter-inspector-note">{savedMessage}</p>}

            <footer className="chapter-cue-editor-footer">
                <span>
                    {isFlacCuesheet
                        ? 'La importación se realiza sobre una copia temporal. El Bridge comprueba el audio, STREAMINFO, metadata (incluida SEEKTABLE), las tres fechas de Windows y el resultado antes de sustituir el original.'
                        : 'El original se compara antes de escribir. Se conserva un respaldo verificado y el reemplazo usa escritura binaria atómica del SDK.'}
                </span>
                <button
                    type="button"
                    onClick={saveCue}
                    disabled={!hasChanges || Boolean(proposal?.error) || saving || Boolean(savedMessage)
                        || (isFlacCuesheet
                            ? !Number.isSafeInteger(source.playlistIndex)
                                || !Number.isSafeInteger(source.playlistItemIndex)
                                || source.nativeCuesheet?.isCd !== true
                            : !(source.originalBytes instanceof Uint8Array))}
                >
                    {saving ? 'Guardando…' : savedMessage ? 'Guardado' : 'Guardar CUE'}
                </button>
            </footer>
        </section>
    );
}

function ChapterSource({ source, onCueSaved }) {
    const [cueEditorOpen, setCueEditorOpen] = useState(false);
    const [activeSubsongTrackId, setActiveSubsongTrackId] = useState(null);
    const [selectedCueTrackIds, setSelectedCueTrackIds] = useState([]);
    const [embedBusy, setEmbedBusy] = useState(false);
    const [embedError, setEmbedError] = useState('');
    const [embedStatus, setEmbedStatus] = useState('');
    const [embedConfirmation, setEmbedConfirmation] = useState(null);
    const [preparedEmbed, setPreparedEmbed] = useState(null);
    const isEditableCue = source.kind === 'external-cue'
        && Boolean(source.cueDocument)
        && source.ambiguous !== true;
    const isEditableFlac = source.kind === 'flac-embedded-cuesheet'
        && Boolean(source.cueDocument)
        && source.nativeCuesheet?.isCd === true
        && source.confirmed === true;
    const isEmbeddableExternalCue = source.kind === 'external-cue'
        && Boolean(source.cueDocument)
        && source.ambiguous !== true
        && /\.flac$/i.test(String(source.mediaPath || ''))
        && Number.isSafeInteger(source.playlistIndex)
        && Number.isSafeInteger(source.playlistItemIndex)
        && source.chapters?.some((chapter) => chapter.canEmbedCuesheet === true);

    const selectedCueTrackSet = useMemo(
        () => new Set(selectedCueTrackIds),
        [selectedCueTrackIds]
    );

    useEffect(() => {
        setSelectedCueTrackIds([]);
        setEmbedError('');
        setEmbedStatus('');
        setPreparedEmbed(null);
        setEmbedConfirmation(null);
    }, [source.id, source.cueDocument]);

    const toggleEmbedTrack = (chapter, checked) => {
        setEmbedError('');
        setEmbedStatus('');
        if (!chapter?.canEmbedCuesheet || !chapter.cueTrackId) return;
        if (checked) {
            const currentTracks = source.chapters.filter(
                (entry) => selectedCueTrackIds.includes(entry.cueTrackId)
            );
            if (currentTracks.some((entry) => entry.cueFileId !== chapter.cueFileId)) {
                setEmbedError('Selecciona pistas de un solo bloque FILE. No se pueden mezclar archivos fuente en un mismo CUESHEET FLAC.');
                return;
            }
            setSelectedCueTrackIds((current) => current.includes(chapter.cueTrackId)
                ? current
                : [...current, chapter.cueTrackId]);
        } else {
            setSelectedCueTrackIds((current) => current.filter((id) => id !== chapter.cueTrackId));
        }
    };

    const prepareCueEmbedding = async () => {
        if (!isEmbeddableExternalCue || selectedCueTrackIds.length === 0 || embedBusy) return;
        setEmbedBusy(true);
        setEmbedError('');
        setEmbedStatus('');
        try {
            const fileName = String(source.mediaPath || '').split(/[\\/]/).pop();
            const flacInfo = await readWindowsBridgeFlacCuesheet(
                source.playlistIndex,
                source.playlistItemIndex
            );
            const proposal = buildEmbeddedCueSheet(
                source.cueDocument,
                selectedCueTrackIds,
                fileName,
                flacInfo
            );
            const replacement = flacInfo.status === 'cuesheet';
            const limitationText = proposal.limitations.join(' ');
            setPreparedEmbed({ ...proposal, replacement, flacInfo });
            setEmbedConfirmation({
                title: replacement ? 'Reemplazar CUESHEET FLAC' : 'Crear CUESHEET FLAC',
                message: (replacement
                    ? 'El CUESHEET embebido actual se reemplazará.'
                    : 'Se creará el primer CUESHEET embebido en este FLAC.')
                    + ' Se incluirán únicamente las pistas seleccionadas y se renumerarán de forma consecutiva.',
                details: proposal.selectedTrackNumbers.join(', ')
                    + ' · archivo fuente: ' + proposal.selectedFileReference
                    + ' · destino: ' + fileName
                    + ' · ' + proposal.outputTrackCount + ' pista(s). '
                    + limitationText,
                confirmLabel: replacement ? 'Reemplazar CUESHEET' : 'Embeber CUESHEET',
                cancelLabel: 'Cancelar'
            });
        } catch (failure) {
            setEmbedError(failure?.message || String(failure));
        } finally {
            setEmbedBusy(false);
        }
    };

    const confirmCueEmbedding = async () => {
        if (!preparedEmbed || embedBusy) return;
        setEmbedBusy(true);
        setEmbedError('');
        setEmbedConfirmation((current) => current ? { ...current, busy: true } : current);
        try {
            const result = await saveWindowsBridgeFlacCuesheet(
                source.playlistIndex,
                source.playlistItemIndex,
                preparedEmbed.text
            );
            setEmbedConfirmation(null);
            setPreparedEmbed(null);
            setSelectedCueTrackIds([]);
            setEmbedStatus(
                (preparedEmbed.replacement
                    ? 'CUESHEET FLAC reemplazado y verificado. '
                    : 'CUESHEET FLAC creado y verificado. ')
                + 'Trabajo: ' + result.jobId
                + '. El audio original no se recortó ni se reescribió.'
            );
            try {
                await onCueSaved?.(result);
            } catch (refreshFailure) {
                setEmbedError(
                    'El CUESHEET se guardó y verificó, pero no se pudo actualizar la vista: '
                    + (refreshFailure?.message || String(refreshFailure))
                );
            }
        } catch (failure) {
            const recovery = failure?.recoveryFileRetained
                ? ' El Bridge conservó un archivo de recuperación. '
                    + (failure.recoveryFilePath || '')
                    + ' No vuelvas a enviar la operación hasta revisar el archivo.'
                : '';
            const uncertain = failure?.mutationOutcomeUnknown
                ? ' El resultado del envío es incierto; no repitas la operación hasta consultar el Bridge.'
                : '';
            setEmbedError(
                (failure?.message || String(failure))
                + recovery + uncertain
            );
            setEmbedConfirmation(null);
        } finally {
            setEmbedBusy(false);
        }
    };

    return (
        <section className="chapter-inspector-source">
            <header>
                <div>
                    <strong>{source.label}</strong>
                    <span>{getSourceStatus(source)}</span>
                </div>
                <span className={isEditableCue || isEditableFlac ? 'chapter-inspector-editable' : 'chapter-inspector-readonly'}>
                    {isEditableCue || isEditableFlac ? 'Edición disponible' : 'Solo lectura'}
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

                {source.nativeCuesheet && (
                    <div>
                        <span>CUESHEET nativo</span>
                        <strong>
                            {source.nativeCuesheet.isCd ? 'CD-DA' : 'No CD-DA'}
                            {' · ' + source.nativeCuesheet.sampleRate.toLocaleString('es-MX') + ' Hz'}
                            {' · ' + formatSampleCount(source.nativeCuesheet.totalSamples) + ' muestras'}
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

            {(isEditableCue || isEditableFlac) && (
                <div className="chapter-cue-editor-toggle">
                    <button type="button" onClick={() => setCueEditorOpen((value) => !value)}>
                        {cueEditorOpen
                            ? 'Ocultar editor'
                            : isEditableFlac ? 'Editar CUESHEET FLAC' : 'Editar CUE'}
                    </button>
                    <span>{isEditableFlac
                        ? 'Escritura CD-DA transaccional; los offsets no CD-DA permanecen en solo lectura.'
                        : 'El guardado crea un respaldo y verifica el contenido escrito.'}</span>
                </div>
            )}
            {cueEditorOpen && (isEditableCue || isEditableFlac) && (
                <CueEditor
                    source={source}
                    onClose={() => setCueEditorOpen(false)}
                    onSaved={onCueSaved}
                />
            )}

            {isEmbeddableExternalCue && (
                <section className="chapter-cue-embed-panel">
                    <div className="chapter-cue-embed-heading">
                        <strong>Embeber pistas seleccionadas en FLAC</strong>
                        <span>
                            Selecciona una o varias pistas del mismo bloque FILE. El CUESHEET nuevo
                            contendrá solo sus marcadores y conservará la duración completa del FLAC.
                        </span>
                    </div>
                    <div className="chapter-cue-embed-actions">
                        <button
                            type="button"
                            className="chapter-cue-secondary-button"
                            disabled={embedBusy || selectedCueTrackIds.length === 0}
                            onClick={prepareCueEmbedding}
                        >
                            {embedBusy ? 'Preparando…' : 'Embeber seleccionadas'}
                            {' · ' + selectedCueTrackIds.length}
                        </button>
                        <button
                            type="button"
                            className="chapter-cue-secondary-button"
                            disabled={embedBusy || selectedCueTrackIds.length === 0}
                            onClick={() => {
                                setSelectedCueTrackIds([]);
                                setEmbedError('');
                                setEmbedStatus('');
                            }}
                        >
                            Limpiar selección
                        </button>
                    </div>
                    <p className="chapter-inspector-note">
                        No se corta ni se reescribe el audio. Si se omiten pistas intermedias,
                        su audio queda dentro del intervalo de la pista seleccionada anterior.
                        TITLE, PERFORMER, SONGWRITER, PREGAP, POSTGAP y DCP no se almacenan
                        en el bloque CUESHEET nativo. El primer marcador empieza en 00:00:00;
                        si la pista seleccionada comienza después, el tramo anterior se trata como pregap.
                    </p>
                    {embedError && <p className="chapter-inspector-error" role="alert">{embedError}</p>}
                    {embedStatus && <p className="chapter-inspector-note" role="status">{embedStatus}</p>}
                </section>
            )}

            <ChapterTable
                source={source}
                activeSubsongTrackId={activeSubsongTrackId}
                selectedCueTrackIds={selectedCueTrackSet}
                onToggleEmbedTrack={toggleEmbedTrack}
                onEditSubsongTags={(chapter) => {
                    setActiveSubsongTrackId((current) => current === chapter.id ? null : chapter.id);
                }}
            />
            {activeSubsongTrackId && source.kind === 'external-cue' && source.ambiguous !== true && (() => {
                const chapter = source.chapters?.find((entry) => entry.id === activeSubsongTrackId);
                if (!chapter?.canEditSubsongTags) return null;
                return (
                    <CueSubsongMetadataEditor
                        key={source.id + '|' + chapter.id + '|' + source.mediaPath}
                        source={source}
                        chapter={chapter}
                        onClose={() => setActiveSubsongTrackId(null)}
                    />
                );
            })()}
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
            <ConfirmationDialog
                request={embedConfirmation}
                onCancel={() => {
                    if (!embedBusy) {
                        setEmbedConfirmation(null);
                        setPreparedEmbed(null);
                    }
                }}
                onConfirm={confirmCueEmbedding}
            />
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
    const [cueSaveNotice, setCueSaveNotice] = useState('');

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
            setCueSaveNotice('');
            return undefined;
        }

        const requestId = ++requestIdRef.current;
        setInspection(null);
        setError('');
        setCueSaveNotice('');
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

    const handleCueSaved = async (saveResult) => {
        const requestId = requestIdRef.current;
        const isFlacCuesheet = saveResult?.operation === 'edit-flac-cuesheet';
        const successMessage = isFlacCuesheet
            ? 'CUESHEET FLAC guardado, reimportado y verificado. Trabajo: ' + saveResult.jobId
            : 'CUE guardado y verificado. Respaldo conservado en: ' + saveResult.backupPath;
        try {
            const refreshed = await inspectPlaylistChapterSource(item, { getSdk: getFooSdk });
            if (requestIdRef.current !== requestId) return;
            setInspection(refreshed);
            setCueSaveNotice(successMessage);
        } catch (refreshError) {
            if (requestIdRef.current !== requestId) return;
            setCueSaveNotice(
                successMessage
                + ' No se pudo actualizar la vista: '
                + (refreshError?.message || String(refreshError))
            );
        }
    };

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
                        <strong id="ChapterInspectorTitle">Inspeccionar capítulos</strong>
                        <span>Edición estructural por formato · Etapas 5.7 y 5.8</span>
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
                    {cueSaveNotice && <p className="chapter-inspector-note">{cueSaveNotice}</p>}

                    {!loading && !error && inspection?.status === 'no-structure-found' && (
                        <p className="chapter-inspector-state">
                            No se detectó un CUE externo ni un contenedor compatible con capítulos para este archivo.
                        </p>
                    )}

                    {!loading && inspection?.sources?.length > 0 && (
                        <>
                            {inspection.sources.map((source) => (
                                <ChapterSource
                                    key={source.id}
                                    source={source}
                                    onCueSaved={handleCueSaved}
                                />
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
                    <span>Las estructuras se muestran sin modificar los archivos. La escritura se habilita únicamente cuando existe una transacción verificada para el formato.</span>
                    <button type="button" onClick={close}>Cerrar</button>
                </footer>
            </div>
        </dialog>
    );
}
