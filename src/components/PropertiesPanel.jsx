import { useEffect, useRef, useState } from 'react';
import { getFooSdk } from '../services/fooSdk.js';
import { TRACK_PROPERTY_GROUPS } from '../services/trackProperties.js';
import {
    TRACK_TAG_FIELDS,
    buildTrackTagWritePayload,
    normalizeTrackTagMetadata,
    normalizeTrackTagValues,
    writeTrackMetadataWithPreservedDates
} from '../services/trackMetadataEditor.js';
import {
    readWindowsFileMetadata,
    writeWindowsFileTimestamps
} from '../services/windowsFileMetadata.js';
import {
    formatFileSize,
    formatWindowsTimestamp
} from '../services/windowsFileMetadataFormat.js';

function displayValue(value) {
    if (value === null || value === undefined) return '';
    const text = String(value).trim();
    return text && text !== '?' ? text : '';
}

const TAG_FIELDS = TRACK_TAG_FIELDS;

function PropertySection({ title, fields, values }) {
    const rows = fields
        .map(([label, key]) => [label, displayValue(values?.[key])])
        .filter(([, value]) => value);

    if (rows.length === 0) return null;

    return (
        <section className="properties-section">
            <h3>{title}</h3>
            <dl>
                {rows.map(([label, value]) => (
                    <div className="properties-row" key={label}>
                        <dt>{label}</dt>
                        <dd title={value}>{value}</dd>
                    </div>
                ))}
            </dl>
        </section>
    );
}

export default function PropertiesPanel({
    selectedItem,
    properties,
    loading,
    error,
    fileMetadata,
    fileMetadataLoading,
    fileMetadataError,
    playlistIndex
}) {
    const values = properties?.formats || {};
    const path = properties?.path || selectedItem?.absolutePath || selectedItem?.path || '';
    const metadataPath = properties?.handle || selectedItem?.handle || path;
    const itemIndex = Number.isInteger(selectedItem?.index) ? selectedItem.index : -1;
    const tagSelectionKey = String(selectedItem?.handle || path) + '|' + String(metadataPath);
    const tagSelectionRef = useRef(tagSelectionKey);
    tagSelectionRef.current = tagSelectionKey;
    const [artworkType, setArtworkType] = useState('front');
    const [artwork, setArtwork] = useState(null);
    const [artworkLoading, setArtworkLoading] = useState(false);
    const [tagMetadata, setTagMetadata] = useState({});
    const [tagDrafts, setTagDrafts] = useState({});
    const [tagMetadataLoading, setTagMetadataLoading] = useState(false);
    const [tagSaving, setTagSaving] = useState(false);
    const [tagMetadataError, setTagMetadataError] = useState('');
    const [tagMetadataStatus, setTagMetadataStatus] = useState('');

    useEffect(() => {
        let active = true;
        if (!selectedItem || !path) {
            setArtwork(null);
            setArtworkLoading(false);
            return () => { active = false; };
        }
        setArtwork(null);
        setArtworkLoading(true);
        Promise.resolve()
            .then(() => getFooSdk().artwork.getForTrack(path, artworkType))
            .then((result) => {
                if (!active) return;
                if (!result || result.success === false) {
                    throw new Error(result?.error || 'No se pudo consultar el artwork.');
                }
                setArtwork({
                    available: Boolean(result.available && result.dataUrl),
                    dataUrl: result.dataUrl || ''
                });
            })
            .catch((failure) => {
                if (active) setArtwork({ available: false, error: failure?.message || String(failure) });
            })
            .finally(() => {
                if (active) setArtworkLoading(false);
            });
        return () => { active = false; };
    }, [selectedItem?.handle, path, artworkType]);
    useEffect(() => {
        let active = true;
        const requestKey = tagSelectionKey;
        if (!selectedItem || !metadataPath) {
            setTagMetadata({});
            setTagDrafts({});
            setTagMetadataLoading(false);
            setTagSaving(false);
            setTagMetadataError('');
            setTagMetadataStatus('');
            return () => { active = false; };
        }

        setTagMetadata({});
        setTagDrafts({});
        setTagMetadataLoading(true);
        setTagSaving(false);
        setTagMetadataError('');
        setTagMetadataStatus('');

        Promise.resolve()
            .then(() => getFooSdk().metadata.read(metadataPath))
            .then((result) => {
                if (!active || tagSelectionRef.current !== requestKey) return;
                if (!result || result.success === false) {
                    throw new Error(result?.error || 'No se pudieron leer las etiquetas.');
                }
                const normalized = normalizeTrackTagMetadata(result.tags);
                setTagMetadata(normalized);
                setTagDrafts(normalized);
            })
            .catch((failure) => {
                if (active && tagSelectionRef.current === requestKey) {
                    setTagMetadataError(failure?.message || String(failure));
                }
            })
            .finally(() => {
                if (active && tagSelectionRef.current === requestKey) {
                    setTagMetadataLoading(false);
                }
            });

        return () => { active = false; };
    }, [selectedItem?.handle, metadataPath, tagSelectionKey]);

    const tagUpdates = buildTrackTagWritePayload(tagDrafts, tagMetadata);
    const hasTagChanges = Object.keys(tagUpdates).length > 0;

    function restoreTagDrafts() {
        setTagDrafts(Object.fromEntries(
            TAG_FIELDS.map(([, key]) => [key, (tagMetadata[key] || []).slice()])
        ));
        setTagMetadataError('');
        setTagMetadataStatus('');
    }

    async function reloadTagsAfterWrite(requestKey, fallbackUpdates = {}) {
        let nextTags;
        try {
            const result = await getFooSdk().metadata.readRaw(metadataPath);
            if (!result || result.success === false) {
                throw new Error(result?.error || 'No se pudieron volver a leer las etiquetas.');
            }
            nextTags = normalizeTrackTagMetadata(result.tags);
        } catch {
            nextTags = Object.fromEntries(TAG_FIELDS.map(([, key]) => {
                if (Object.hasOwn(fallbackUpdates, key)) {
                    const value = fallbackUpdates[key];
                    return [key, value === null ? [] : normalizeTrackTagValues(value)];
                }
                return [key, (tagMetadata[key] || []).slice()];
            }));
        }

        if (tagSelectionRef.current !== requestKey) return;
        setTagMetadata(nextTags);
        setTagDrafts(nextTags);
    }

    async function applyTagChanges() {
        if (!hasTagChanges || tagSaving || tagMetadataLoading) return;
        if (!Number.isInteger(playlistIndex) || playlistIndex < 0 || itemIndex < 0) {
            setTagMetadataError('No se puede identificar la fila de playlist para preservar las fechas de Windows.');
            return;
        }

        const requestKey = tagSelectionKey;
        const updates = tagUpdates;
        setTagSaving(true);
        setTagMetadataError('');
        setTagMetadataStatus('Guardando etiquetas y preservando las fechas de Windows…');

        try {
            const result = await writeTrackMetadataWithPreservedDates({
                sdk: getFooSdk(),
                path: metadataPath,
                tags: updates,
                playlistIndex,
                itemIndex,
                subsong: selectedItem?.subsong ?? properties?.subsong ?? 0,
                readTimestamps: readWindowsFileMetadata,
                restoreTimestamps: writeWindowsFileTimestamps
            });

            if (tagSelectionRef.current !== requestKey) return;
            if (result.tagsApplied) {
                await reloadTagsAfterWrite(requestKey, updates);
            }
            setTagMetadataStatus(result.unchanged
                ? 'No había cambios que guardar.'
                : 'Etiquetas guardadas. Fechas de Windows restauradas y verificadas.');
        } catch (failure) {
            if (failure?.tagsApplied) {
                await reloadTagsAfterWrite(requestKey, updates);
                if (tagSelectionRef.current === requestKey) {
                    setTagMetadataError(
                        'Las etiquetas sí se guardaron, pero la restauración de fechas de Windows falló: '
                        + (failure?.message || String(failure))
                    );
                    setTagMetadataStatus('');
                }
            } else if (tagSelectionRef.current === requestKey) {
                setTagMetadataError(failure?.message || 'No se pudieron guardar las etiquetas.');
                setTagMetadataStatus('');
            }
        } finally {
            if (tagSelectionRef.current === requestKey) setTagSaving(false);
        }
    }

    const title = displayValue(values.title)
        || displayValue(selectedItem?.title)
        || (path ? path.split(/[\\/]/).pop() : 'Pista seleccionada');

    return (
        <aside className="properties-panel" aria-label="Propiedades de la pista">
            <header className="properties-panel-heading">
                <div>
                    <strong>PROPIEDADES</strong>
                    <span>{selectedItem ? 'Pista seleccionada' : 'Sin selección'}</span>
                </div>
            </header>

            {!selectedItem && (
                <div className="properties-empty">
                    Selecciona una pista de la playlist para consultar sus propiedades
                </div>
            )}

            {selectedItem && (
                <div className="properties-panel-content">
                    <section className="properties-artwork-section" aria-label="Carátula de la canción">
                        <div className="properties-artwork-toolbar">
                            <strong>Artwork</strong>
                            <select value={artworkType}
                                onChange={(event) => setArtworkType(event.currentTarget.value)}
                                aria-label="Tipo de carátula">
                                <option value="front">Front Cover</option>
                                <option value="back">Back Cover</option>
                                <option value="disc">Disc</option>
                                <option value="icon">Icon</option>
                                <option value="artist">Artist</option>
                            </select>
                        </div>
                        <div className="properties-artwork-preview" aria-live="polite">
                            {artworkLoading ? <span>Leyendo artwork…</span>
                                : artwork?.available ? <img src={artwork.dataUrl} alt={artworkType + ' artwork'} />
                                    : <span>{artwork?.error || 'No hay artwork disponible para este tipo.'}</span>}
                        </div>
                    </section>
                    <div className="properties-track-heading">
                        <strong title={title}>{title}</strong>
                        <span>{displayValue(values.artist) || displayValue(selectedItem.artist) || 'Artista desconocido'}</span>
                    </div>

                    {loading && <div className="properties-loading">Leyendo propiedades…</div>}
                    {error && <div className="properties-error" role="status">{error}</div>}

                    {TRACK_PROPERTY_GROUPS.map((group) => (
                        <PropertySection
                            key={group.id}
                            title={group.title}
                            fields={group.fields}
                            values={values}
                        />
                    ))}

                    <section className="properties-section properties-tags-section">
                        <div className="properties-tags-heading">
                            <div>
                                <h3>Etiquetas</h3>
                                <span>Una línea por valor. Comas y punto y coma se conservan literalmente.</span>
                            </div>
                        </div>
                        {tagMetadataLoading && <div className="properties-loading">Leyendo etiquetas…</div>}
                        {tagSaving && <div className="properties-loading" role="status">{tagMetadataStatus}</div>}
                        {tagMetadataError && <div className="properties-error" role="alert">{tagMetadataError}</div>}
                        {!tagSaving && tagMetadataStatus && (
                            <div className="properties-tags-status" role="status">{tagMetadataStatus}</div>
                        )}
                        <div className="properties-tags-grid">
                            {TAG_FIELDS.map(([label, key]) => {
                                const draftValue = tagDrafts[key] ?? [];
                                const value = Array.isArray(draftValue) ? draftValue.join('\n') : String(draftValue);
                                return (
                                    <label className="properties-tag-field" key={key}>
                                        <span>{label}</span>
                                        <textarea
                                            rows={value.includes('\n') ? 3 : 1}
                                            value={value}
                                            disabled={tagMetadataLoading || tagSaving}
                                            onChange={(event) => setTagDrafts((current) => ({
                                                ...current,
                                                [key]: event.currentTarget.value
                                            }))}
                                            aria-label={label}
                                        />
                                    </label>
                                );
                            })}
                        </div>
                        <div className="properties-tag-actions">
                            <button
                                type="button"
                                className="spectrum-primary-button"
                                disabled={!hasTagChanges || tagSaving || tagMetadataLoading}
                                onClick={() => void applyTagChanges()}
                            >
                                {tagSaving ? 'Guardando…' : 'Aplicar'}
                            </button>
                            <button
                                type="button"
                                disabled={tagSaving || tagMetadataLoading || !hasTagChanges}
                                onClick={restoreTagDrafts}
                            >
                                Restaurar
                            </button>
                        </div>
                    </section>

                    <section className="properties-section">
                        <h3>Archivo</h3>
                        <dl>
                            {[
                                ['Tamaño', formatFileSize(fileMetadata?.fileSizeBytes)],
                                ['Ubicación', path],
                                ['Extensión', displayValue(values.extension)],
                                ['Identificador de pista', displayValue(properties?.handle)]
                            ].filter(([, value]) => value).map(([label, value]) => (
                                <div className="properties-row properties-row-stacked" key={label}>
                                    <dt>{label}</dt>
                                    <dd title={value}>{value}</dd>
                                </div>
                            ))}
                        </dl>
                    </section>

                    <section className="properties-section">
                        <h3>Fechas de Windows</h3>
                        {fileMetadataLoading && (
                            <div className="properties-loading">Leyendo fechas y tamaño del archivo…</div>
                        )}
                        {fileMetadataError && (
                            <div className="properties-error" role="status">{fileMetadataError}</div>
                        )}
                        <dl>
                            {[
                                ['Creación (ctime)', 'creationTime'],
                                ['Último acceso (atime)', 'lastAccessTime'],
                                ['Última modificación (mtime)', 'lastWriteTime'],
                                ['Cambio NTFS', 'changeTime']
                            ].map(([label, key]) => {
                                const timestamp = fileMetadata?.timestamps?.[key];
                                const formatted = formatWindowsTimestamp(timestamp);
                                return (
                                    <div className="properties-row" key={key}>
                                        <dt>{label}</dt>
                                        <dd title={formatted}>{formatted}</dd>
                                    </div>
                                );
                            })}
                        </dl>
                        <p className="properties-pending-note">
                            ctime muestra ChangeTime de Windows/NTFS, no la fecha de creación.
                            Es de solo lectura. mtime corresponde a LastWriteTime.
                        </p>
                    </section>
                </div>
            )}
        </aside>
    );
}
