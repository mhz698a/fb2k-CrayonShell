import { useEffect, useMemo, useState } from 'react';
import { getFooSdk } from '../services/fooSdk.js';
import {
    readWindowsFileMetadata,
    writeWindowsFileTimestamps
} from '../services/windowsFileMetadata.js';
import { TRACK_TAG_FIELDS } from '../services/trackMetadataEditor.js';
import {
    buildCueSubsongTagUpdates,
    createCueSubsongMetadataTarget,
    readCueSubsongMetadata,
    writeCueSubsongMetadata
} from '../features/chapters/cueSubsongMetadata.js';

function toDraft(tags) {
    return Object.fromEntries(TRACK_TAG_FIELDS.map(([, key]) => [
        key,
        Array.isArray(tags?.[key]) ? tags[key].join('\n') : ''
    ]));
}

function getFailureMessage(error) {
    if (error?.tagsApplied === true && error?.timestampsRestored === false) {
        return 'Las etiquetas sí se guardaron, pero el Bridge no pudo restaurar y verificar las tres fechas originales de Windows. No se marcará esta edición como completada. '
            + (error?.message || '');
    }
    if (error?.code === 'TIMESTAMP_SNAPSHOT_UNAVAILABLE') {
        return 'No se modificó ninguna etiqueta porque no fue posible capturar las tres fechas originales del archivo. '
            + (error?.message || '');
    }
    if (error?.code === 'METADATA_WRITE_TIMEOUT') {
        return 'No llegó la confirmación final de foobar2000. El resultado de la escritura es incierto; no vuelvas a aplicarla hasta revisar el subsong. '
            + (error?.message || '');
    }
    return error?.message || String(error);
}

export default function CueSubsongMetadataEditor({
    source,
    chapter,
    onClose
}) {
    const target = useMemo(() => {
        try {
            return createCueSubsongMetadataTarget({
                mediaPath: source.mediaPath,
                trackNumber: chapter.trackNumber,
                playlistIndex: source.playlistIndex,
                playlistItemIndex: source.playlistItemIndex
            });
        } catch (error) {
            return { error };
        }
    }, [
        source.mediaPath,
        source.playlistIndex,
        source.playlistItemIndex,
        chapter.trackNumber
    ]);

    const [original, setOriginal] = useState(null);
    const [draft, setDraft] = useState({});
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');
    const [status, setStatus] = useState('');

    useEffect(() => {
        let active = true;
        setOriginal(null);
        setDraft({});
        setError('');
        setStatus('');
        setLoading(true);

        if (target.error) {
            setError(target.error.message || String(target.error));
            setLoading(false);
            return () => { active = false; };
        }

        readCueSubsongMetadata(getFooSdk(), target)
            .then((tags) => {
                if (!active) return;
                setOriginal(tags);
                setDraft(toDraft(tags));
            })
            .catch((failure) => {
                if (!active) return;
                setError(failure?.message || 'No se pudieron leer las etiquetas de este subsong.');
            })
            .finally(() => {
                if (active) setLoading(false);
            });

        return () => { active = false; };
    }, [target]);

    const updates = useMemo(() => {
        if (!original) return {};
        try {
            return buildCueSubsongTagUpdates(draft, original);
        } catch {
            return {};
        }
    }, [draft, original]);

    const hasChanges = Object.keys(updates).length > 0;

    const updateField = (key, value) => {
        setDraft((current) => ({ ...current, [key]: value }));
        setError('');
        setStatus('');
    };

    const save = async () => {
        if (!target || target.error || !original || !hasChanges || loading || saving) return;
        setSaving(true);
        setError('');
        setStatus('');

        const sdk = getFooSdk();
        try {
            const result = await writeCueSubsongMetadata({
                sdk,
                target,
                tags: updates,
                readTimestamps: readWindowsFileMetadata,
                restoreTimestamps: writeWindowsFileTimestamps,
                timeoutMs: 60_000
            });

            if (result.timestampsRestored !== true && result.timestampsUnchanged !== true) {
                const failure = new Error('La restauración y verificación de fechas no terminó correctamente.');
                failure.tagsApplied = result.tagsApplied === true;
                failure.timestampsRestored = false;
                throw failure;
            }

            setStatus(result.unchanged
                ? 'No había cambios efectivos. Las fechas del archivo permanecieron intactas.'
                : 'Etiquetas guardadas. CreationTime, LastAccessTime y LastWriteTime fueron restauradas y verificadas por el Bridge.');

            try {
                const refreshed = await readCueSubsongMetadata(sdk, target);
                setOriginal(refreshed);
                setDraft(toDraft(refreshed));
            } catch (refreshFailure) {
                setError(
                    'La escritura y la verificación de fechas finalizaron, pero no se pudieron releer las etiquetas: '
                    + (refreshFailure?.message || String(refreshFailure))
                );
            }
        } catch (failure) {
            setError(getFailureMessage(failure));
        } finally {
            setSaving(false);
        }
    };

    return (
        <section className="chapter-cue-tags-editor" aria-busy={loading || saving}>
            <header className="chapter-cue-tags-editor-header">
                <div>
                    <strong>Tags del subsong · TRACK {chapter.trackNumber}</strong>
                    <span>{target.error ? 'Destino no disponible' : target.path}</span>
                </div>
                <button
                    type="button"
                    className="chapter-cue-secondary-button"
                    disabled={saving}
                    onClick={onClose}
                >
                    Cerrar
                </button>
            </header>

            <p className="chapter-cue-tags-editor-note">
                Se leen las etiquetas que foobar2000 resuelve para el subsong del CUE externo y se escriben sobre ese mismo subsong.
                Antes de escribir se capturan CreationTime, LastAccessTime y LastWriteTime; después
                de metadata:writeComplete, el Bridge las restaura y verifica. Si no se pueden leer
                las fechas originales, la escritura se bloquea.
            </p>

            {loading && <p className="chapter-inspector-state">Leyendo las etiquetas del subsong resueltas por foobar2000…</p>}
            {error && <p className="chapter-inspector-error" role="alert">{error}</p>}
            {status && <p className="chapter-inspector-note" role="status">{status}</p>}

            {!loading && original && (
                <div className="chapter-cue-tags-editor-fields">
                    {TRACK_TAG_FIELDS.map(([label, key]) => (
                        <label className="chapter-cue-tags-editor-field" key={key}>
                            <span>{label}</span>
                            <textarea
                                rows={key === 'COMMENT' ? 4 : 2}
                                value={draft[key] ?? ''}
                                disabled={saving}
                                onChange={(event) => updateField(key, event.target.value)}
                                spellCheck="false"
                            />
                            <small>Una línea por valor. Comas y punto y coma se conservan literalmente.</small>
                        </label>
                    ))}
                </div>
            )}

            <footer className="chapter-cue-tags-editor-footer">
                <span>
                    La operación espera la confirmación final de foobar2000 y no informa éxito
                    hasta verificar las tres fechas del archivo físico.
                </span>
                <button
                    type="button"
                    onClick={save}
                    disabled={loading || saving || !original || !hasChanges || Boolean(target.error)}
                >
                    {saving ? 'Guardando y restaurando fechas…' : 'Guardar tags del subsong'}
                </button>
            </footer>
        </section>
    );
}
