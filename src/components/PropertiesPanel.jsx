import { useEffect, useState } from 'react';
import { getFooSdk } from '../services/fooSdk.js';
import { TRACK_PROPERTY_GROUPS } from '../services/trackProperties.js';
import {
    formatFileSize,
    formatWindowsTimestamp
} from '../services/windowsFileMetadataFormat.js';

function displayValue(value) {
    if (value === null || value === undefined) return '';
    const text = String(value).trim();
    return text && text !== '?' ? text : '';
}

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
    fileMetadataError
}) {
    const values = properties?.formats || {};
    const path = properties?.path || selectedItem?.absolutePath || selectedItem?.path || '';
    const [artworkType, setArtworkType] = useState('front');
    const [artwork, setArtwork] = useState(null);
    const [artworkLoading, setArtworkLoading] = useState(false);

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
