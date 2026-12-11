import { useEffect, useRef, useState } from 'react';
import { getFooSdk } from '../services/fooSdk.js';
import {
    formatCueFrames,
    inspectPlaylistChapterSource
} from '../features/chapters/chapterDetection.js';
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

function ChapterSource({ source }) {
    return (
        <section className="chapter-inspector-source">
            <header>
                <div>
                    <strong>{source.label}</strong>
                    <span>{getSourceStatus(source)}</span>
                </div>
                <span className="chapter-inspector-readonly">Solo lectura</span>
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
                    Más de un CUE referencia este archivo. No se elegirá uno automáticamente.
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
                        <strong id="ChapterInspectorTitle">Inspeccionar capítulos</strong>
                        <span>Etapa 5.6 · Detección y lectura · Solo lectura</span>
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
                    <span>Esta vista no escribe ni modifica archivos. La edición se habilitará en las etapas siguientes.</span>
                    <button type="button" onClick={close}>Cerrar</button>
                </footer>
            </div>
        </dialog>
    );
}
