import { useEffect, useRef, useState } from 'react';
import BulkTagEditorDialog from './BulkTagEditorDialog.jsx';
import AppErrorBoundary from './AppErrorBoundary.jsx';
import FileOperationErrorDialog from './FileOperationErrorDialog.jsx';
import { buildFileOperationTraceback } from '../features/fileOperations/fileOperationError.js';
import { getFooSdk } from '../services/fooSdk.js';
import { getArtworkForTrack } from '../services/artwork.js';
import { transformTagTextSelection, appendIdToTagTitle, formatCalendarDateForTag } from '../services/tagTextUtilities.js';
import { fetchNewgroundsAudioMetadata, buildNewgroundsAudioUrl, extractNewgroundsIdFromText, normalizeNewgroundsId } from '../services/newgroundsMetadata.js';
import { runWithPreservedWindowsTimestamps } from '../services/fileMetadataPreservation.js';
import { copyArtworkDataUrlToClipboard } from '../services/artworkClipboard.js';
import { stripSubsongSuffix, toNativeWindowsPath } from '../features/fileOperations/fileName.js';
import { TRACK_PROPERTY_GROUPS } from '../services/trackProperties.js';
import {
    TRACK_TAG_FIELDS,
    buildTrackMetadataReadPath,
    buildTrackTagWritePayload,
    readTrackTagMetadataForDisplay,
    readTrackTagMetadata,
    normalizeTrackTagValues,
    parseTrackTagEditorValue,
    verifyTrackTagWritePayload,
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
const CHAPTER_READ_ONLY_TAG_KEYS = new Set(['TITLE', 'TRACKNUMBER', 'TOTALTRACKS', 'COMPOSER']);

function createPropertiesTagErrorDialog({
    title = 'Error al procesar etiquetas',
    operation = 'Etiquetas',
    error,
    context = {}
} = {}) {
    const normalized = error instanceof Error
        ? error
        : new Error(String(error?.message || error?.error || error || 'Error no identificado.'));

    if (error?.code && !normalized.code) normalized.code = String(error.code);
    const diagnosticContext = {
        ...context,
        response: error?.response || undefined,
        completion: error?.completion || undefined,
        details: error?.details || undefined
    };
    normalized.details = {
        ...(normalized.details && typeof normalized.details === 'object' ? normalized.details : {}),
        ...diagnosticContext
    };

    return {
        title,
        operation,
        message: normalized.message || 'La operación de etiquetas no se pudo completar.',
        traceback: buildFileOperationTraceback({
            operation,
            error: normalized,
            context: diagnosticContext,
            url: globalThis.location?.href || ''
        })
    };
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
    fileMetadataError,
    playlistGuid = '',
    playlistIndex,
    selectedItems = [],
    bulkEditorBusy = false,
    onBulkEditorBusyChange,
    onValidateBulkSelection,
    onRefreshBulkPlaylistRows,
    onRefreshPlaylistItem
}) {
    const selectionItems = Array.isArray(selectedItems) ? selectedItems : [];
    const isMultiSelection = selectionItems.length > 1;
    const showBulkEditor = isMultiSelection || bulkEditorBusy;
    const bulkSelectionRef = useRef(selectionItems);
    if (isMultiSelection && !bulkEditorBusy) {
        bulkSelectionRef.current = selectionItems;
    }
    const activeBulkSelection = bulkEditorBusy ? bulkSelectionRef.current : selectionItems;
    const values = properties?.formats || {};
    const metadataHandle = properties?.handle || selectedItem?.handle || '';
    const reportedAbsolutePath = properties?.absolutePath || selectedItem?.absolutePath || '';
    const nativePath = toNativeWindowsPath(reportedAbsolutePath) || reportedAbsolutePath;
    const handleSubsongMatch = String(metadataHandle).match(/\|subsong:(\d+)$/i);
    const handleSubsong = handleSubsongMatch ? Number(handleSubsongMatch[1]) : null;
    const reportedSubsong = selectedItem?.subsong ?? properties?.subsong ?? properties?.formats?.subsong;
    const tagSubsong = handleSubsong > 0 ? handleSubsong : reportedSubsong;
    const fallbackPathSource = properties?.path || selectedItem?.path || '';
    const fallbackPhysicalPath = metadataHandle
        ? toNativeWindowsPath(stripSubsongSuffix(metadataHandle))
        : toNativeWindowsPath(fallbackPathSource);
    const path = nativePath
        || fallbackPhysicalPath
        || fallbackPathSource;
    // Metadata APIs consume filesystem paths, not the SDK's track handle.
    // Keep the handle solely for event/playlist-row identity.
    const tagReadPath = buildTrackMetadataReadPath(path || metadataHandle, tagSubsong);
    const tagHostReadPath = buildTrackMetadataReadPath(metadataHandle || path, tagSubsong);
    const itemIndex = Number.isInteger(selectedItem?.index) ? selectedItem.index : -1;
    const tagSelectionKey = String(metadataHandle || path)
        + '|subsong:' + String(tagSubsong ?? 'path');
    const tagSelectionRef = useRef(tagSelectionKey);
    tagSelectionRef.current = tagSelectionKey;
    const [artworkType, setArtworkType] = useState('front');
    const [artwork, setArtwork] = useState(null);
    const [artworkLoading, setArtworkLoading] = useState(false);
    const [artworkPreviewError, setArtworkPreviewError] = useState('');
    const [tagMetadata, setTagMetadata] = useState({});
    const [tagDrafts, setTagDrafts] = useState({});
    const [tagFileHasChapters, setTagFileHasChapters] = useState(false);
    const [tagMetadataLoading, setTagMetadataLoading] = useState(false);
    const [tagSaving, setTagSaving] = useState(false);
    const [tagMetadataError, setTagMetadataError] = useState('');
    const [tagMetadataStatus, setTagMetadataStatus] = useState('');
    const [tagErrorDialog, setTagErrorDialog] = useState(null);
    const [tagUtilityMenu, setTagUtilityMenu] = useState(null);
    const [newgroundsBusy, setNewgroundsBusy] = useState(false);
    const [artworkTarget, setArtworkTarget] = useState('embedded');
    const [artworkSaving, setArtworkSaving] = useState(false);
    const [artworkError, setArtworkError] = useState('');
    const [artworkStatus, setArtworkStatus] = useState('');
    const artworkInputRef = useRef(null);
    const tagUtilityMenuRef = useRef(null);

    useEffect(() => {
        let active = true;
        if (!selectedItem || !path || showBulkEditor) {
            setArtwork(null);
            setArtworkPreviewError('');
            setArtworkLoading(false);
            setArtworkSaving(false);
            setArtworkError('');
            setArtworkStatus('');
            setTagUtilityMenu(null);
            return () => { active = false; };
        }
        setArtwork(null);
        setArtworkPreviewError('');
        setArtworkError('');
        setArtworkStatus('');
        setArtworkLoading(true);
        Promise.resolve()
            .then(() => getArtworkForTrack(path, artworkType))
            .then((result) => {
                if (!active) return;
                setArtwork(result);
            })
            .catch((failure) => {
                if (active) setArtwork({ available: false, error: failure?.message || String(failure) });
            })
            .finally(() => {
                if (active) setArtworkLoading(false);
            });
        return () => { active = false; };
    }, [selectedItem?.handle, path, artworkType, showBulkEditor]);
    useEffect(() => {
        let active = true;
        const requestKey = tagSelectionKey;
        if (!selectedItem || !tagHostReadPath || showBulkEditor) {
            setTagMetadata({});
            setTagDrafts({});
            setTagFileHasChapters(false);
            setTagMetadataLoading(false);
            setTagSaving(false);
            setTagMetadataError('');
            setTagMetadataStatus('');
            setTagErrorDialog(null);
            return () => { active = false; };
        }

        setTagMetadata({});
        setTagDrafts({});
        setTagFileHasChapters(false);
        setTagMetadataLoading(true);
        setTagSaving(false);
        setTagMetadataError('');
        setTagMetadataStatus('');
        setTagErrorDialog(null);

        const readContext = {
            path: tagHostReadPath,
            writePath: tagReadPath,
            physicalPath: path,
            handle: selectedItem?.handle || '',
            subsong: tagSubsong ?? null,
            playlistGuid,
            playlistIndex,
            itemIndex
        };

        Promise.resolve()
            .then(async () => {
                if (!tagReadPath) {
                    const failure = new Error('No se pudo resolver una ruta válida para leer las etiquetas.');
                    failure.code = 'METADATA_TRACK_PATH_MISSING';
                    throw failure;
                }

                const sdk = getFooSdk();
                const isMp4 = /\.mp4$/i.test(stripSubsongSuffix(path));
                let fileHasChapters = false;
                if (isMp4 && typeof sdk?.media?.getContainerInfo === 'function') {
                    try {
                        const container = await sdk.media.getContainerInfo(stripSubsongSuffix(path));
                        fileHasChapters = container?.success !== false
                            && container?.recognized === true
                            && Array.isArray(container.chapters)
                            && container.chapters.length > 0;
                    } catch {
                        // Chapter detection is advisory; a failed inspection must not lock the title field.
                    }
                }
                if (active && tagSelectionRef.current === requestKey) {
                    setTagFileHasChapters(fileHasChapters);
                }

                const result = await readTrackTagMetadataForDisplay(sdk, tagHostReadPath);
                let tags = result.tags;
                if (fileHasChapters && typeof sdk?.metadata?.readRaw === 'function') {
                    try {
                        const globalMetadata = await readTrackTagMetadata(
                            sdk,
                            stripSubsongSuffix(path)
                        );
                        if (globalMetadata.tags.ARTIST?.length) {
                            tags = { ...tags, ARTIST: globalMetadata.tags.ARTIST };
                        }
                    } catch {
                        // Keep the decoder-resolved artist when the physical global tag is unavailable.
                    }
                }

                return { ...result, tags, fileHasChapters };
            })
            .then((result) => {
                if (!active || tagSelectionRef.current !== requestKey) return;
                setTagFileHasChapters(result.fileHasChapters === true);
                setTagMetadata(result.tags);
                setTagDrafts(result.tags);

                const recognizedFieldCount = Object.values(result.tags || {})
                    .reduce((count, values) => count + (Array.isArray(values) ? values.length : 0), 0);
                const rawTagNames = result.rawTagNames || Object.keys(result.rawTags || {});
                const cachedTagNames = result.cachedTagNames || [];
                if (recognizedFieldCount === 0) {
                    const hasUnrecognizedFields = rawTagNames.length > 0 || cachedTagNames.length > 0;
                    setTagMetadataStatus(hasUnrecognizedFields
                        ? 'El archivo devolvió campos de metadata, pero ninguno corresponde a los campos editables reconocidos. Puedes añadir los campos desde este editor.'
                        : 'No se encontraron etiquetas para este archivo. Los campos están vacíos y puedes añadir etiquetas desde este editor.');
                } else if (result.displayFallback) {
                    setTagMetadataStatus(
                        'Los valores se recuperaron mediante la lectura de respaldo del host. La verificación de escritura seguirá usando lectura directa del archivo.'
                    );
                }

                if (result.rawReadError) {
                    const failure = new Error(
                        'La lectura directa del archivo falló; se muestran los datos disponibles desde la caché. '
                        + (result.rawReadError.message || String(result.rawReadError)),
                        { cause: result.rawReadError }
                    );
                    failure.code = result.rawReadError.code || 'METADATA_RAW_READ_FAILED';
                    setTagMetadataStatus(failure.message);
                    setTagErrorDialog(createPropertiesTagErrorDialog({
                        title: 'Falló la lectura directa de etiquetas',
                        operation: 'metadata.readRaw',
                        error: failure,
                        context: {
                            ...readContext,
                            source: result.source,
                            rawTagNames,
                            cachedTagNames
                        }
                    }));
                }
            })
            .catch((failure) => {
                if (active && tagSelectionRef.current === requestKey) {
                    setTagMetadataError(failure?.message || String(failure));
                    setTagErrorDialog(createPropertiesTagErrorDialog({
                        title: 'No se pudieron leer las etiquetas',
                        operation: 'Lectura de etiquetas',
                        error: failure,
                        context: readContext
                    }));
                }
            })
            .finally(() => {
                if (active && tagSelectionRef.current === requestKey) {
                    setTagMetadataLoading(false);
                }
            });

        return () => { active = false; };
    }, [selectedItem?.handle, metadataHandle, path, tagHostReadPath, tagSelectionKey, showBulkEditor, playlistGuid, playlistIndex, itemIndex]);

    useEffect(() => {
        setTagUtilityMenu(null);
    }, [tagSelectionKey]);

    useEffect(() => {
        if (!tagUtilityMenu) return undefined;
        const closeOnOutside = (event) => {
            if (!tagUtilityMenuRef.current?.contains(event.target)) {
                setTagUtilityMenu(null);
            }
        };
        const closeOnEscape = (event) => {
            if (event.key === 'Escape') setTagUtilityMenu(null);
        };
        document.addEventListener('pointerdown', closeOnOutside);
        document.addEventListener('keydown', closeOnEscape);
        return () => {
            document.removeEventListener('pointerdown', closeOnOutside);
            document.removeEventListener('keydown', closeOnEscape);
        };
    }, [tagUtilityMenu]);

    function getTagDraftText(key) {
        const value = tagDrafts[key] ?? [];
        return Array.isArray(value) ? value.join('\n') : String(value);
    }

    function getTagDraftValues(key) {
        const value = tagDrafts[key] ?? [];
        if (Array.isArray(value)) return value.slice();
        if (key === 'COMMENT') return String(value).trim() ? [String(value)] : [];
        return parseTrackTagEditorValue(value);
    }

    function getTagInputId(key) {
        return 'properties-tag-' + String(key).toLowerCase().replace(/[^a-z0-9]+/g, '-');
    }

    function openTagUtilityMenu(event, key) {
        event.preventDefault();
        event.stopPropagation();
        const input = event.currentTarget;
        const fieldText = typeof input?.value === 'string' ? input.value : getTagDraftText(key);
        const selectionStart = Number.isInteger(input?.selectionStart) ? input.selectionStart : 0;
        const selectionEnd = Number.isInteger(input?.selectionEnd) ? input.selectionEnd : 0;
        const selectedText = selectionStart < selectionEnd
            ? fieldText.slice(selectionStart, selectionEnd)
            : '';
        const left = Math.max(8, Math.min(event.clientX, window.innerWidth - 290));
        const top = Math.max(8, Math.min(event.clientY + 4, window.innerHeight - 440));

        setTagUtilityMenu({
            key,
            fieldText,
            selectedText,
            selectionStart,
            selectionEnd,
            left,
            top
        });
    }

    function replaceUtilitySourceSelection(menu) {
        if (!menu || menu.selectionStart >= menu.selectionEnd) return null;
        return menu.fieldText.slice(0, menu.selectionStart)
            + menu.fieldText.slice(menu.selectionEnd);
    }

    function applyTagTextTransform(operation) {
        if (!tagUtilityMenu) return;
        const { key, fieldText } = tagUtilityMenu;
        setTagDrafts((current) => ({
            ...current,
            [key]: transformTagTextSelection(fieldText, operation, tagUtilityMenu.selectionStart, tagUtilityMenu.selectionEnd)
        }));
        setTagMetadataError('');
        setTagMetadataStatus('');
        setTagUtilityMenu(null);
    }

    function sendSelectedTextToTag(targetKey, separator = ' ', removeSource = false) {
        const menu = tagUtilityMenu;
        const selected = String(menu?.selectedText || '').trim();
        if (!menu || !selected || (tagFileHasChapters && CHAPTER_READ_ONLY_TAG_KEYS.has(targetKey))) return;
        const sourceAfter = removeSource ? replaceUtilitySourceSelection(menu) : null;

        setTagDrafts((current) => {
            const next = { ...current };
            if (removeSource && sourceAfter !== null) next[menu.key] = sourceAfter;

            if (targetKey === 'ARTIST') {
                const existing = menu.key === 'ARTIST' && sourceAfter !== null
                    ? parseTrackTagEditorValue(sourceAfter)
                    : (Array.isArray(current.ARTIST)
                        ? current.ARTIST.slice()
                        : parseTrackTagEditorValue(current.ARTIST ?? []));
                next.ARTIST = [...existing.filter((value) => String(value).trim()), selected];
                return next;
            }

            const currentValue = targetKey === 'TITLE'
                ? (Array.isArray(current.TITLE) ? current.TITLE[0] || '' : current.TITLE || '')
                : (Array.isArray(current[targetKey])
                    ? current[targetKey].join('\n')
                    : String(current[targetKey] ?? ''));
            next[targetKey] = String(currentValue).trimEnd()
                ? String(currentValue).trimEnd() + separator + selected
                : selected;
            return next;
        });

        setTagMetadataError('');
        setTagMetadataStatus('');
        setTagUtilityMenu(null);
    }

    function sendCurrentTextToDate() {
        if (!tagUtilityMenu) return;
        const text = tagUtilityMenu.selectedText || tagUtilityMenu.fieldText;
        setTagDrafts((current) => ({ ...current, DATE: text }));
        setTagMetadataError('');
        setTagMetadataStatus('');
        setTagUtilityMenu(null);
    }

    function sendSelectedTextAsNewgroundsId() {
        const menu = tagUtilityMenu;
        const id = normalizeNewgroundsId(menu?.selectedText || menu?.fieldText);
        if (!menu || !id || (tagFileHasChapters && CHAPTER_READ_ONLY_TAG_KEYS.has('TITLE'))) return;
        const sourceAfter = replaceUtilitySourceSelection(menu);
        setTagDrafts((current) => {
            const next = { ...current };
            if (sourceAfter !== null) next[menu.key] = sourceAfter;
            const titleValues = Array.isArray(current.TITLE)
                ? current.TITLE
                : parseTrackTagEditorValue(current.TITLE ?? []);
            const currentTitle = titleValues[0] || '';
            next.TITLE = appendIdToTagTitle(currentTitle, id);
            return next;
        });
        setTagMetadataError('');
        setTagMetadataStatus('');
        setTagUtilityMenu(null);
    }

    function resolveTagNewgroundsId(menu) {
        if (!menu) return '';
        // Artist has no independent ID: take it from the current Title draft.
        const value = menu.key === 'ARTIST'
            ? getTagDraftText('TITLE')
            : String(menu.selectedText || menu.fieldText || '');
        return extractNewgroundsIdFromText(value);
    }

    async function openNewgroundsFromUtility() {
        const id = resolveTagNewgroundsId(tagUtilityMenu);
        if (!id) return;
        setTagUtilityMenu(null);
        try {
            const result = await getFooSdk().shell.openExternal(buildNewgroundsAudioUrl(id));
            if (!result || result.success === false) {
                throw new Error(result?.error || 'No se pudo abrir Newgrounds.');
            }
            setTagMetadataError('');
        } catch (failure) {
            setTagMetadataError('Newgrounds: ' + (failure?.message || String(failure)));
            setTagMetadataStatus('');
        }
    }

    async function lookupNewgroundsForCurrentField() {
        const menu = tagUtilityMenu;
        const id = resolveTagNewgroundsId(menu);
        const fieldKey = menu?.key;
        if (!id || !['TITLE', 'ARTIST'].includes(fieldKey) || newgroundsBusy) return;
        const requestKey = tagSelectionKey;
        setTagUtilityMenu(null);
        setNewgroundsBusy(true);
        setTagMetadataError('');
        setTagMetadataStatus('Consultando Newgrounds…');
        try {
            const metadata = await fetchNewgroundsAudioMetadata(getFooSdk(), id);
            if (tagSelectionRef.current !== requestKey) return;
            const value = fieldKey === 'TITLE'
                ? appendIdToTagTitle(metadata.title, id)
                : metadata.artist;
            setTagDrafts((current) => ({
                ...current,
                [fieldKey]: [value]
            }));
            setTagMetadataStatus(
                fieldKey === 'TITLE'
                    ? 'Título de Newgrounds cargado en Title con su ID. Pulsa Aplicar para guardarlo.'
                    : 'Artista de Newgrounds cargado en Artist. Pulsa Aplicar para guardarlo.'
            );
        } catch (failure) {
            if (tagSelectionRef.current === requestKey) {
                setTagMetadataError(failure?.message || 'No se pudieron obtener los metadatos de Newgrounds.');
                setTagMetadataStatus('');
            }
        } finally {
            if (tagSelectionRef.current === requestKey) setNewgroundsBusy(false);
        }
    }

    async function refreshArtworkForCurrentTrack(requestKey) {
        const result = await getArtworkForTrack(path, artworkType);
        if (tagSelectionRef.current !== requestKey) return;
        setArtworkPreviewError('');
        setArtwork(result);
    }

    async function writeArtworkBytes(bytes, sourceLabel = 'imagen') {
        if (!bytes || !bytes.length || artworkSaving) return;
        if (!selectedItem || !path) return;
        if (!Number.isInteger(playlistIndex) || playlistIndex < 0 || itemIndex < 0) {
            setArtworkError('No se puede identificar la fila de playlist para preservar las fechas de Windows.');
            return;
        }

        const requestKey = tagSelectionKey;
        setArtworkSaving(true);
        setArtworkError('');
        setArtworkStatus('Guardando artwork desde ' + sourceLabel + '…');

        try {
            const target = artworkTarget === 'both'
                ? ['embedded', 'file']
                : [artworkTarget];
            const sdk = getFooSdk();
            const operation = () => sdk.metadata.embedArtworkBytes(
                path,
                bytes,
                { type: artworkType, target }
            );

            let result;
            if (target.includes('embedded')) {
                const wrapped = await runWithPreservedWindowsTimestamps({
                    playlistIndex,
                    itemIndex,
                    readTimestamps: readWindowsFileMetadata,
                    restoreTimestamps: writeWindowsFileTimestamps,
                    operation,
                    shouldRestore: (value) => value?.results
                        ? value.results.embedded?.success === true
                        : value?.success === true
                });
                result = wrapped.result;
            } else {
                result = await operation();
                if (!result || result.success === false) {
                    throw new Error(result?.error || 'foobar2000 no pudo guardar la imagen externa.');
                }
            }

            if (tagSelectionRef.current !== requestKey) return;
            await refreshArtworkForCurrentTrack(requestKey);

            const destinations = result?.results;
            if (destinations) {
                const embeddedOk = destinations.embedded?.success === true;
                const fileOk = destinations.file?.success === true;
                setArtworkStatus(
                    embeddedOk && fileOk
                        ? 'Artwork guardado en el archivo y como imagen externa.'
                        : embeddedOk
                            ? 'Artwork incrustado. No se pudo guardar la copia externa.'
                            : fileOk
                                ? 'Imagen externa guardada. El formato no permitió incrustarla.'
                                : 'No se pudo guardar el artwork.'
                );
            } else if (artworkTarget === 'file') {
                setArtworkStatus('Imagen externa guardada en la carpeta de la pista.');
            } else {
                setArtworkStatus('Artwork incrustado. Fechas de Windows restauradas y verificadas.');
            }
        } catch (failure) {
            if (tagSelectionRef.current === requestKey) {
                setArtworkError(failure?.message || 'No se pudo guardar el artwork.');
                setArtworkStatus('');
            }
        } finally {
            if (tagSelectionRef.current === requestKey) setArtworkSaving(false);
        }
    }

    async function applyArtworkFile(event) {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = '';
        if (!file) return;
        if (file.type && !file.type.toLowerCase().startsWith('image/')) {
            setArtworkError('El archivo seleccionado no es una imagen.');
            setArtworkStatus('');
            return;
        }
        try {
            const bytes = new Uint8Array(await file.arrayBuffer());
            await writeArtworkBytes(bytes, file.name || 'archivo');
        } catch (failure) {
            setArtworkError(failure?.message || 'No se pudo leer el archivo de imagen.');
            setArtworkStatus('');
        }
    }

    async function copyArtworkToClipboard() {
        if (!artwork?.available || !artwork.dataUrl || artworkSaving) return;

        try {
            await copyArtworkDataUrlToClipboard(artwork.dataUrl);
            setArtworkError('');
            setArtworkStatus('Imagen copiada al portapapeles.');
        } catch (failure) {
            setArtworkError(
                'No se pudo copiar la imagen al portapapeles. '
                + (failure?.message || String(failure))
            );
            setArtworkStatus('');
        }
    }

    async function pasteArtworkFromClipboard() {
        if (artworkSaving || !selectedItem) return;
        if (!navigator.clipboard?.read) {
            setArtworkError('Este WebView2 no permite leer imágenes del portapapeles.');
            setArtworkStatus('');
            return;
        }

        try {
            const items = await navigator.clipboard.read();
            let selectedImage = null;
            let selectedType = '';

            for (const item of items) {
                const imageType = item.types.find((type) => type.toLowerCase().startsWith('image/'));
                if (!imageType) continue;
                selectedImage = item;
                selectedType = imageType;
                break;
            }

            if (!selectedImage || !selectedType) {
                throw new Error('El portapapeles no contiene una imagen.');
            }

            const blob = await selectedImage.getType(selectedType);
            const bytes = new Uint8Array(await blob.arrayBuffer());
            await writeArtworkBytes(bytes, 'portapapeles');
        } catch (failure) {
            setArtworkError(
                'No se pudo pegar la imagen del portapapeles. '
                + (failure?.message || String(failure))
            );
            setArtworkStatus('');
        }
    }

    async function removeEmbeddedArtwork() {
        if (!selectedItem || !path || artworkSaving) return;
        if (!Number.isInteger(playlistIndex) || playlistIndex < 0 || itemIndex < 0) {
            setArtworkError('No se puede identificar la fila de playlist para preservar las fechas de Windows.');
            return;
        }

        const requestKey = tagSelectionKey;
        setArtworkSaving(true);
        setArtworkError('');
        setArtworkStatus('Eliminando artwork incrustado…');
        try {
            const wrapped = await runWithPreservedWindowsTimestamps({
                playlistIndex,
                itemIndex,
                readTimestamps: readWindowsFileMetadata,
                restoreTimestamps: writeWindowsFileTimestamps,
                operation: () => getFooSdk().metadata.removeEmbeddedArt(
                    path,
                    { type: artworkType }
                ),
                shouldRestore: (result) => Array.isArray(result?.removedTypes)
                    && result.removedTypes.length > 0
            });
            if (tagSelectionRef.current !== requestKey) return;
            await refreshArtworkForCurrentTrack(requestKey);
            const removed = Array.isArray(wrapped.result?.removedTypes)
                ? wrapped.result.removedTypes
                : [];
            setArtworkStatus(removed.length
                ? 'Artwork incrustado eliminado. Fechas de Windows restauradas y verificadas.'
                : 'No había artwork incrustado de este tipo para eliminar.');
        } catch (failure) {
            if (tagSelectionRef.current === requestKey) {
                setArtworkError(failure?.message || 'No se pudo eliminar el artwork incrustado.');
                setArtworkStatus('');
            }
        } finally {
            if (tagSelectionRef.current === requestKey) setArtworkSaving(false);
        }
    }

    function exportArtwork() {
        if (!artwork?.available || !artwork.dataUrl) return;
        const extension = String(artwork.mimeType || artwork.dataUrl.slice(5).split(/[;,]/)[0] || '')
            .toLowerCase()
            .includes('png') ? 'png' : 'jpg';
        const anchor = document.createElement('a');
        anchor.href = artwork.dataUrl;
        anchor.download = 'artwork-' + artworkType + '.' + extension;
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
    }

    const tagUpdates = buildTrackTagWritePayload(tagDrafts, tagMetadata, {
        readOnlyKeys: tagFileHasChapters ? [...CHAPTER_READ_ONLY_TAG_KEYS] : []
    });
    const hasTagChanges = Object.keys(tagUpdates).length > 0;

    function restoreTagDrafts() {
        setTagDrafts(Object.fromEntries(
            TAG_FIELDS.map(([, key]) => [key, (tagMetadata[key] || []).slice()])
        ));
        setTagMetadataError('');
        setTagMetadataStatus('');
    }

    async function reloadTagsAfterWrite(requestKey, expectedUpdates = {}) {
        const sdk = getFooSdk();
        // metadata.readRaw bypasses the decoder/metadb view and verifies the
        // values physically stored in the file. metadata.read remains the
        // presentation source because it can include decoder/CUE metadata.
        const verification = await readTrackTagMetadata(sdk, tagReadPath);
        if (tagSelectionRef.current !== requestKey) return { stale: true };

        let displayTags = tagMetadata;
        let displayTagNames = [];
        try {
            const displayResult = await readTrackTagMetadataForDisplay(sdk, tagHostReadPath);
            if (tagSelectionRef.current !== requestKey) return { stale: true };
            displayTags = displayResult.tags || tagMetadata;
            displayTagNames = displayResult.rawTagNames || [];
        } catch {
            // A display-reader failure must not invalidate a successful
            // physical readback of the fields that were just written.
        }

        const verificationTags = verification.rawTags;
        const rawTagNames = Object.keys(verificationTags || {});
        const verificationSource = 'metadata.readRaw';
        const mismatches = verifyTrackTagWritePayload(verificationTags, expectedUpdates);
        if (mismatches.length > 0) {
            return {
                stale: false,
                verified: false,
                mismatches,
                source: verification.source || 'file',
                verificationSource,
                rawTagNames,
                displayTagNames
            };
        }

        // Keep host-resolved values for untouched fields, but take every
        // modified field from the verified physical file readback.
        const verifiedDrafts = {
            ...(displayTags || {}),
            ...Object.fromEntries(
                Object.keys(expectedUpdates).map((key) => [key, verification.tags[key] || []])
            )
        };
        setTagMetadata(verifiedDrafts);
        setTagDrafts(verifiedDrafts);
        return {
            stale: false,
            verified: true,
            mismatches: [],
            source: verification.source || 'file',
            verificationSource,
            rawTagNames,
            displayTagNames
        };
    }

    async function refreshPlaylistRowAfterTagWrite() {
        if (typeof onRefreshPlaylistItem !== 'function') return null;
        try {
            const refreshed = await onRefreshPlaylistItem({
                index: itemIndex,
                handle: metadataHandle || ''
            });
            if (refreshed !== true) {
                throw new Error('No se pudo localizar la fila original de la playlist.');
            }
            return null;
        } catch (failure) {
            return failure;
        }
    }

    async function applyTagChanges() {
        if (!hasTagChanges || tagSaving || tagMetadataLoading) return;

        const requestKey = tagSelectionKey;
        const updates = tagUpdates;
        const operationContext = {
            path: tagReadPath,
            physicalPath: path,
            handle: metadataHandle || '',
            subsong: tagSubsong ?? null,
            playlistGuid,
            playlistIndex,
            itemIndex,
            requestedFields: Object.keys(updates)
        };

        const reportTagError = (failure, title, operation, context = operationContext) => {
            setTagMetadataError(failure?.message || 'No se pudo completar la operación de etiquetas.');
            setTagMetadataStatus('');
            setTagErrorDialog(createPropertiesTagErrorDialog({
                title,
                operation,
                error: failure,
                context
            }));
        };

        if (!Number.isInteger(playlistIndex) || playlistIndex < 0 || itemIndex < 0) {
            const failure = new Error(
                'No se puede identificar la fila de playlist para preservar las fechas de Windows.'
            );
            failure.code = 'TIMESTAMP_COORDINATES_UNAVAILABLE';
            reportTagError(failure, 'No se pudo identificar la pista', 'Validación de destino');
            return;
        }
        if (!tagReadPath) {
            const failure = new Error('No se pudo resolver la ruta física/subsong de la pista.');
            failure.code = 'METADATA_TRACK_PATH_MISSING';
            reportTagError(failure, 'No se pudo identificar el archivo', 'Validación de destino');
            return;
        }

        setTagSaving(true);
        setTagMetadataError('');
        setTagMetadataStatus('Guardando etiquetas y preservando las fechas de Windows…');
        setTagErrorDialog(null);

        try {
            const result = await writeTrackMetadataWithPreservedDates({
                sdk: getFooSdk(),
                path: tagReadPath,
                tags: updates,
                playlistIndex,
                itemIndex,
                subsong: tagSubsong,
                readTimestamps: readWindowsFileMetadata,
                restoreTimestamps: writeWindowsFileTimestamps
            });

            if (tagSelectionRef.current !== requestKey) return;
            operationContext.metadbChanged = result.metadbChanged === true;
            if (!result.tagsApplied) {
                const failure = new Error(
                    result.unchanged
                        ? 'El SDK respondió “No tags to update” aunque el editor tenía campos modificados.'
                        : 'El SDK no confirmó que la escritura de etiquetas se hubiera enviado.'
                );
                failure.code = result.unchanged
                    ? 'METADATA_WRITE_NOOP'
                    : 'METADATA_WRITE_NOT_DISPATCHED';
                failure.details = {
                    unchanged: result.unchanged,
                    requestedFields: Object.keys(updates),
                    note: result.note || '',
                    path: tagReadPath,
                    subsong: tagSubsong ?? null
                };
                throw failure;
            }

            let readback = null;
            let readbackFailure = null;
            try {
                readback = await reloadTagsAfterWrite(requestKey, updates);
            } catch (failure) {
                readbackFailure = failure;
            }
            if (tagSelectionRef.current !== requestKey) return;

            const playlistRefreshFailure = await refreshPlaylistRowAfterTagWrite();
            if (tagSelectionRef.current !== requestKey) return;

            const mismatchFailure = readback && !readback.verified
                ? Object.assign(
                    new Error('La lectura de verificación no coincide con los campos enviados.'),
                    {
                        code: 'METADATA_READBACK_MISMATCH',
                        details: {
                            mismatches: readback.mismatches,
                            source: readback.source,
                            verificationSource: readback.verificationSource,
                            rawTagNames: readback.rawTagNames,
                            displayTagNames: readback.displayTagNames
                        }
                    }
                )
                : null;
            const verificationFailure = readbackFailure || mismatchFailure;

            if (verificationFailure || playlistRefreshFailure) {
                const primaryFailure = verificationFailure || playlistRefreshFailure;
                if (verificationFailure && playlistRefreshFailure) {
                    primaryFailure.cause = primaryFailure.cause || playlistRefreshFailure;
                    primaryFailure.details = {
                        ...(primaryFailure.details || {}),
                        playlistRefreshError: playlistRefreshFailure.message || String(playlistRefreshFailure)
                    };
                }
                const message = verificationFailure
                    ? verificationFailure.message || String(verificationFailure)
                    : 'Las etiquetas se verificaron, pero no se pudo actualizar la fila de la playlist: '
                        + (playlistRefreshFailure?.message || String(playlistRefreshFailure));
                reportTagError(
                    primaryFailure,
                    'Las etiquetas se escribieron, pero falló la verificación',
                    'Escritura y lectura de verificación',
                    {
                        ...operationContext,
                        tagsApplied: true,
                        timestampsRestored: true,
                        readbackVerified: readback?.verified === true,
                        verificationSource: readback?.verificationSource || '',
                        mismatches: readback?.mismatches || [],
                        rawTagNames: readback?.rawTagNames || [],
                        displayTagNames: readback?.displayTagNames || [],
                        playlistRefreshError: playlistRefreshFailure?.message || ''
                    }
                );
                return;
            }

            setTagMetadataStatus(result.metadbChanged === true
                ? 'Etiquetas verificadas. Se actualizó la playlist y se restauraron las fechas de Windows.'
                : 'Etiquetas verificadas y fechas de Windows restauradas. foobar2000 no notificó metadb:changed; las líneas de la playlist podrían conservar valores anteriores.'
            );
        } catch (failure) {
            if (tagSelectionRef.current !== requestKey) return;

            if (failure?.tagsApplied === true) {
                operationContext.metadbChanged = failure?.metadbChanged === true;
                let readback = null;
                let readbackFailure = null;
                try {
                    readback = await reloadTagsAfterWrite(requestKey, updates);
                } catch (verificationFailure) {
                    readbackFailure = verificationFailure;
                }
                const playlistRefreshFailure = await refreshPlaylistRowAfterTagWrite();
                if (tagSelectionRef.current !== requestKey) return;

                const diagnosticFailure = new Error(
                    'Las etiquetas sí se escribieron, pero falló la restauración/verificación de las fechas de Windows. '
                    + (failure?.message || String(failure)),
                    { cause: failure }
                );
                diagnosticFailure.code = failure?.code || 'TIMESTAMP_RESTORE_FAILED';
                diagnosticFailure.details = {
                    ...operationContext,
                    tagsApplied: true,
                    timestampsRestored: false,
                    readbackVerified: readback?.verified === true,
                    readbackError: readbackFailure?.message || '',
                    mismatches: readback?.mismatches || [],
                    playlistRefreshError: playlistRefreshFailure?.message || ''
                };
                if (readbackFailure) diagnosticFailure.cause = readbackFailure;

                reportTagError(
                    diagnosticFailure,
                    'Las etiquetas se escribieron, pero falló la restauración de fechas',
                    'Restauración de fechas de Windows',
                    diagnosticFailure.details
                );
            } else {
                reportTagError(
                    failure,
                    'No se pudieron aplicar las etiquetas',
                    'Escritura de etiquetas'
                );
            }
        } finally {
            if (tagSelectionRef.current === requestKey) setTagSaving(false);
        }
    }

    const title = displayValue(values.title)
        || displayValue(selectedItem?.title)
        || (path ? path.split(/[\\/]/).pop() : 'Pista seleccionada');

    return (
        <aside className="properties-panel" aria-label={showBulkEditor ? "Propiedades de la selección" : "Propiedades de la pista"}>
            <header className="properties-panel-heading">
                <div>
                    <strong>PROPIEDADES</strong>
                    <span>{showBulkEditor
                        ? activeBulkSelection.length + ' canciones seleccionadas'
                        : selectedItem ? 'Pista seleccionada' : 'Sin selección'}</span>
                </div>
            </header>

            {!selectedItem && !showBulkEditor && (
                <div className="properties-empty">
                    Selecciona una pista de la playlist para consultar sus propiedades
                </div>
            )}

            {showBulkEditor && (
                <div className="properties-panel-content properties-panel-content-bulk">
                    <BulkTagEditorDialog
                        open
                        embedded
                        selection={activeBulkSelection}
                        playlistGuid={playlistGuid}
                        playlistIndex={playlistIndex}
                        onValidateSelection={onValidateBulkSelection}
                        onRefreshPlaylistRows={onRefreshBulkPlaylistRows}
                        onBusyChange={onBulkEditorBusyChange}
                    />
                </div>
            )}

            {selectedItem && !showBulkEditor && (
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
                            <AppErrorBoundary
                                captureGlobalErrors={false}
                                fallbackTitle="Vista de artwork no disponible"
                                fallbackMessage="La imagen produjo un error. El resto del panel de propiedades sigue disponible."
                            >
                                {artworkLoading ? <span>Leyendo artwork…</span>
                                    : artwork?.available ? (
                                        <img
                                            src={artwork.dataUrl}
                                            alt={artworkType + ' artwork'}
                                            onError={() => {
                                                const message = 'El navegador no pudo decodificar esta imagen. El resto del panel sigue disponible.';
                                                setArtworkPreviewError(message);
                                                setArtwork({ available: false, error: message });
                                            }}
                                        />
                                    ) : <span>{artworkPreviewError || artwork?.error || 'No hay artwork disponible para este tipo.'}</span>}
                            </AppErrorBoundary>
                        </div>
                        <div className="properties-artwork-editor">
                            <label>
                                <span>Destino</span>
                                <select value={artworkTarget} onChange={(event) => setArtworkTarget(event.currentTarget.value)} disabled={artworkSaving}>
                                    <option value="embedded">Incrustar en archivo</option>
                                    <option value="file">Guardar imagen externa</option>
                                    <option value="both">Ambos</option>
                                </select>
                            </label>
                            <div className="properties-artwork-actions">
                                <input
                                    ref={artworkInputRef}
                                    type="file"
                                    accept="image/png,image/jpeg,image/webp,image/bmp,image/gif"
                                    hidden
                                    onChange={(event) => void applyArtworkFile(event)}
                                />
                                <button type="button" disabled={artworkSaving || !selectedItem} onClick={() => artworkInputRef.current?.click()}>
                                    {artworkSaving ? 'Procesando…' : 'Importar imagen'}
                                </button>
                                <button type="button" disabled={artworkSaving || !artwork?.available} onClick={() => void copyArtworkToClipboard()}>
                                    Copiar imagen
                                </button>
                                <button type="button" disabled={artworkSaving || !selectedItem} onClick={() => void pasteArtworkFromClipboard()}>
                                    Pegar imagen
                                </button>
                                <button type="button" disabled={artworkSaving || !artwork?.available} onClick={removeEmbeddedArtwork}>
                                    Quitar incrustado
                                </button>
                                <button type="button" disabled={artworkSaving || !artwork?.available} onClick={exportArtwork}>
                                    Exportar imagen
                                </button>
                            </div>
                            {artworkSaving && <div className="properties-loading" role="status">{artworkStatus}</div>}
                            {artworkError && <div className="properties-error" role="alert">{artworkError}</div>}
                            {!artworkSaving && artworkStatus && <div className="properties-tags-status" role="status">{artworkStatus}</div>}
                            <p>Eliminación aplica solo a la imagen incrustada; no borra imágenes externas de la carpeta.</p>
                        </div>
                    </section>
                    <div className="properties-track-heading">
                        <strong title={title}>{title}</strong>
                        <span>{(tagFileHasChapters
                            ? displayValue(tagMetadata.ARTIST) || displayValue(values.artist) || displayValue(selectedItem.artist)
                            : displayValue(values.artist) || displayValue(selectedItem.artist)) || 'Artista desconocido'}</span>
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
                                const isChapterReadOnly = tagFileHasChapters && CHAPTER_READ_ONLY_TAG_KEYS.has(key);
                                return (
                                    <div className="properties-tag-field" key={key}>
                                        <div className="properties-tag-label-row">
                                            <label htmlFor={getTagInputId(key)}>{label}</label>
                                        </div>
                                        <textarea
                                            id={getTagInputId(key)}
                                            rows={key === 'COMMENT' || value.includes('\n') ? 3 : 1}
                                            value={value}
                                            disabled={tagMetadataLoading || tagSaving || isChapterReadOnly}
                                            onChange={(event) => {
                                                const nextValue = event.currentTarget.value;
                                                setTagDrafts((current) => ({
                                                    ...current,
                                                    [key]: nextValue
                                                }));
                                            }}
                                            onContextMenu={(event) => openTagUtilityMenu(event, key)}
                                            aria-label={label}
                                            title={isChapterReadOnly
                                                ? 'Este campo está bloqueado en videos MP4 con capítulos/subsongs porque su escritura no se puede verificar de forma fiable.'
                                                : label}
                                        />
                                    </div>
                                );
                            })}
                        </div>
                        {tagUtilityMenu && (
                            <div
                                ref={tagUtilityMenuRef}
                                className="properties-tag-utility-menu"
                                role="menu"
                                aria-label="Utilidades de texto"
                                style={{ left: tagUtilityMenu.left + 'px', top: tagUtilityMenu.top + 'px' }}
                            >
                                <strong>Utilidades de Texto</strong>
                                <button type="button" role="menuitem" onClick={() => applyTagTextTransform('cleanUnderscores')}>Limpiar "_" </button>
                                <button type="button" role="menuitem" onClick={() => applyTagTextTransform('cleanHyphens')}>Limpiar "-"</button>
                                <button type="button" role="menuitem" onClick={() => applyTagTextTransform('cleanUnderscoresAndHyphens')}>Limpiar "_" y "-"</button>
                                <div className="properties-tag-utility-separator" />
                                <button type="button" role="menuitem" onClick={() => applyTagTextTransform('sentenceCase')}>Tipo oración "Ab cd"</button>
                                <button type="button" role="menuitem" onClick={() => applyTagTextTransform('lowerCase')}>Minúsculas "ab cd"</button>
                                <button type="button" role="menuitem" onClick={() => applyTagTextTransform('upperCase')}>Mayúsculas "AB CD"</button>
                                <button type="button" role="menuitem" onClick={() => applyTagTextTransform('titleCase')}>Title Case "Ab Cd"</button>
                                <div className="properties-tag-utility-separator" />
                                <button type="button" role="menuitem" onClick={() => applyTagTextTransform('addEta')}>Agregar "(η)" al final</button>
                                <div className="properties-tag-utility-separator" />
                                <button type="button" role="menuitem" disabled={!tagUtilityMenu.selectedText.trim()} onClick={() => sendSelectedTextToTag('TITLE')}>Enviar selección a Title</button>
                                <button type="button" role="menuitem" disabled={!tagUtilityMenu.selectedText.trim()} onClick={() => sendSelectedTextToTag('ARTIST', '\n', true)}>Enviar selección a Artist</button>
                                <button type="button" role="menuitem" disabled={!tagUtilityMenu.selectedText.trim()} onClick={() => sendSelectedTextToTag('ALBUM')}>Enviar selección a Album</button>
                                <button type="button" role="menuitem" disabled={!tagUtilityMenu.fieldText.trim()} onClick={sendCurrentTextToDate}>Enviar texto a Year/Date</button>
                                <button type="button" role="menuitem" disabled={!normalizeNewgroundsId(tagUtilityMenu.selectedText)} onClick={sendSelectedTextAsNewgroundsId}>Enviar selección a Title como (ID:)</button>
                                {tagUtilityMenu.key === 'DATE' && (
                                    <label className="properties-tag-utility-date">
                                        <span>Colocar fecha</span>
                                        <input
                                            type="date"
                                            onChange={(event) => {
                                                const value = formatCalendarDateForTag(event.currentTarget.value);
                                                if (value) setTagDrafts((current) => ({ ...current, DATE: value }));
                                                setTagUtilityMenu(null);
                                            }}
                                        />
                                    </label>
                                )}
                                <div className="properties-tag-utility-separator" />
                                <button type="button" role="menuitem" disabled={!resolveTagNewgroundsId(tagUtilityMenu)} onClick={() => void openNewgroundsFromUtility()}>Ver en Newgrounds</button>
                                {['TITLE', 'ARTIST'].includes(tagUtilityMenu.key) && (
                                    <button
                                        type="button"
                                        role="menuitem"
                                        disabled={newgroundsBusy || !resolveTagNewgroundsId(tagUtilityMenu)}
                                        onClick={() => void lookupNewgroundsForCurrentField()}
                                    >
                                        {newgroundsBusy
                                            ? 'Consultando…'
                                            : tagUtilityMenu.key === 'TITLE'
                                                ? 'Obtener título de Newgrounds'
                                                : 'Obtener artista de Newgrounds'}
                                    </button>
                                )}
                            </div>
                        )}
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
            <FileOperationErrorDialog
                error={tagErrorDialog}
                onClose={() => setTagErrorDialog(null)}
            />
        </aside>
    );
}
