import { useEffect, useRef, useState } from 'react';
import { DEFAULT_EXTERNAL_TOOLS_CONFIG } from '../../features/activitybar/config/externalTools.js';
import {
    cancelWindowsBridgeMediaToolJob,
    getWindowsBridgeMediaToolJob,
    listWindowsBridgeMediaTools,
    verifyWindowsBridgeMediaTool
} from '../../services/windowsFileMetadata.js';

const FIELDS = [
    {
        key: 'pythonExecutable',
        label: 'Intérprete Python',
        description: 'Ejecutable usado para iniciar las herramientas. Puede ser pythonw.exe si está en PATH.',
        placeholder: 'pythonw.exe'
    },
    {
        key: 'frameEtudeScript',
        label: 'FrameEtude',
        description: 'Script principal de FrameEtude.',
        placeholder: 'Ruta completa a frame_etude.pyw'
    },
    {
        key: 'catchEtudeScript',
        label: 'CatchEtude',
        description: 'Script principal de CatchEtude.',
        placeholder: 'Ruta completa a catchetude.pyw'
    },
    {
        key: 'anuarySignatureScript',
        label: 'AnuarySignature',
        description: 'Script principal de AnuarySignature.',
        placeholder: 'Ruta completa a app.py'
    },
    {
        key: 'numHandScript',
        label: 'NumHand',
        description: 'Script que recibe la ruta del archivo seleccionado.',
        placeholder: 'Ruta completa a main.py'
    },
    {
        key: 'smbYearScript',
        label: 'Diálogo SMB Share',
        description: 'El script recibe una ruta dentro de la carpeta objetivo; el diálogo comparte los primeros cuatro componentes de esa ruta (por ejemplo, \\\\2026\\\\23. music).',
        placeholder: 'Ruta completa al diálogo SMB Share'
    },
    {
        key: 'galleryAnuaryScript',
        label: 'GalleryAnuary',
        description: 'Script que recibe la ruta de la carpeta .album elegida en Yearbook Explorer.',
        placeholder: 'Ruta completa a app.py'
    },
    {
        key: 'internalBasePath',
        label: 'Raíz de Yearbook Explorer',
        description: 'Carpeta que contiene las carpetas organizadas por año.',
        placeholder: 'E:\\\\_Internal'
    },
    {
        key: 'recycleBinPath',
        label: 'Carpeta de reciclaje heredada',
        description: 'Ruta que abre la opción Open Recycle Bin del menú NumHand.',
        placeholder: 'E:\\\\_Exclude\\\\l_reallydeleted'
    }
];

const MEDIA_TOOL_FIELDS = [
    {
        id: 'metaflac',
        key: 'metaflacExecutable',
        verifiedPathKey: 'metaflacVerifiedPath',
        label: 'metaflac — CUESHEET FLAC',
        placeholder: 'C:\\\\Tools\\\\FLAC\\\\metaflac.exe'
    },
    {
        id: 'mkvextract',
        key: 'mkvextractExecutable',
        verifiedPathKey: 'mkvextractVerifiedPath',
        label: 'mkvextract — Matroska',
        placeholder: 'C:\\\\Tools\\\\MKVToolNix\\\\mkvextract.exe'
    },
    {
        id: 'mkvpropedit',
        key: 'mkvpropeditExecutable',
        verifiedPathKey: 'mkvpropeditVerifiedPath',
        label: 'mkvpropedit — Matroska',
        placeholder: 'C:\\\\Tools\\\\MKVToolNix\\\\mkvpropedit.exe'
    },
    {
        id: 'mp4box',
        key: 'mp4boxExecutable',
        verifiedPathKey: 'mp4boxVerifiedPath',
        label: 'MP4Box — MP4/MOV',
        placeholder: 'C:\\\\Tools\\\\GPAC\\\\MP4Box.exe'
    }
];

function delay(milliseconds) {
    return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function describeToolVerification(state) {
    if (!state) return 'Pendiente de verificación.';
    if (state.status === 'checking') return 'Comprobando ejecutable...';
    if (state.status === 'queued') return 'En cola de verificación...';
    if (state.status === 'cancelling') return 'Cancelando mientras sigue en cola...';
    if (state.status === 'cancelled') return 'Verificación cancelada antes de iniciar el proceso.';
    if (state.status === 'running') return 'Verificando versión y arquitectura...';
    if (state.status === 'succeeded') {
        const version = state.result?.version || 'versión detectada';
        const architecture = state.result?.architecture || 'arquitectura detectada';
        return 'Verificada: ' + version + ' (' + architecture + ').';
    }
    if (state.status === 'failed' || state.status === 'superseded') {
        const code = state.result?.errorCode || state.errorCode || state.status;
        const detail = state.result?.diagnostic || state.message;
        return 'No verificada: ' + code + (detail ? ' — ' + detail : '');
    }
    if (state.status === 'timeout') return 'No se recibió un resultado dentro del plazo de espera.';
    return state.message || 'Estado de verificación no disponible.';
}

export default function ExternalToolsDialog({ open, config, onClose, onSave }) {
    const dialogRef = useRef(null);
    const [draft, setDraft] = useState({ ...DEFAULT_EXTERNAL_TOOLS_CONFIG });
    const draftRef = useRef({ ...DEFAULT_EXTERNAL_TOOLS_CONFIG });
    const [message, setMessage] = useState('');
    const [toolVerification, setToolVerification] = useState({});
    const [verifyingTool, setVerifyingTool] = useState(null);
    draftRef.current = draft;

    useEffect(() => {
        const dialog = dialogRef.current;
        if (!dialog) return;
        if (open) {
            const nextDraft = { ...DEFAULT_EXTERNAL_TOOLS_CONFIG, ...config };
            draftRef.current = nextDraft;
            setDraft(nextDraft);
            setMessage('');
            if (!dialog.open) {
                setToolVerification({});
                dialog.showModal();
            }
        } else if (dialog.open) {
            dialog.close();
        }
    }, [open, config]);

    useEffect(() => {
        if (!open) return undefined;

        const controller = new AbortController();
        listWindowsBridgeMediaTools(controller.signal)
            .then((tools) => {
                setToolVerification((current) => {
                    const next = { ...current };
                    tools.forEach((tool) => {
                        const field = MEDIA_TOOL_FIELDS.find((entry) => entry.id === tool.id);
                        const existing = next[tool.id];
                        if (existing && (existing.status !== 'pending' || existing.message)) return;

                        const configuredPath = String(draftRef.current[field.key] || '').trim();
                        const verifiedPath = String(draftRef.current[field.verifiedPathKey] || '').trim();
                        const pathMatches = tool.verified
                            && configuredPath
                            && configuredPath === verifiedPath;

                        next[tool.id] = pathMatches
                            ? {
                                status: 'succeeded',
                                result: {
                                    version: tool.version,
                                    architecture: tool.architecture
                                }
                            }
                            : {
                                status: 'pending',
                                ...(tool.verified ? {
                                    message: 'No hay constancia local de que la ruta configurada coincida con la verificación; verifica de nuevo.'
                                } : {})
                            };
                    });
                    return next;
                });
            })
            .catch((error) => {
                if (error?.name === 'AbortError') return;
                // Keep the per-tool status neutral; the explicit Verify action
                // surfaces connection failures without blocking path editing.
            });

        return () => controller.abort();
    }, [open]);

    function updateField(key, value) {
        const field = MEDIA_TOOL_FIELDS.find((entry) => entry.key === key);
        const nextDraft = {
            ...draftRef.current,
            [key]: value,
            ...(field ? { [field.verifiedPathKey]: '' } : {})
        };
        draftRef.current = nextDraft;
        setDraft(nextDraft);

        if (field) {
            setToolVerification((current) => ({
                ...current,
                [field.id]: {
                    status: 'pending',
                    message: 'La ruta cambió; vuelve a verificar este ejecutable.'
                }
            }));
        }
    }

    async function handleVerifyTool(field) {
        if (verifyingTool) return;

        const executablePath = String(draft[field.key] || '').trim();
        if (!executablePath) {
            setToolVerification((current) => ({
                ...current,
                [field.id]: { status: 'failed', message: 'Configura primero la ruta del ejecutable.' }
            }));
            return;
        }

        setVerifyingTool(field.id);
        const verificationDraft = {
            ...draftRef.current,
            [field.verifiedPathKey]: ''
        };
        draftRef.current = verificationDraft;
        setDraft(verificationDraft);
        setToolVerification((current) => ({
            ...current,
            [field.id]: { status: 'checking' }
        }));

        try {
            // Persist the configured path and invalidate any previous verification.
            onSave(verificationDraft);

            const queued = await verifyWindowsBridgeMediaTool(
                field.id,
                executablePath
            );
            setToolVerification((current) => ({
                ...current,
                [field.id]: { status: 'queued', jobId: queued.jobId }
            }));

            let completed = false;
            for (let attempt = 0; attempt < 48; attempt += 1) {
                await delay(250);
                const snapshot = await getWindowsBridgeMediaToolJob(queued.jobId);
                const state = {
                    status: snapshot.status,
                    jobId: queued.jobId,
                    phase: snapshot.phase,
                    result: snapshot.result || null
                };
                const currentPath = String(draftRef.current[field.key] || '').trim();
                const pathChanged = currentPath !== executablePath;
                setToolVerification((current) => {
                    const previous = current[field.id];
                    if (pathChanged || previous?.message === 'La ruta cambió; vuelve a verificar este ejecutable.') {
                        return {
                            ...current,
                            [field.id]: {
                                status: 'pending',
                                message: 'La ruta cambió; vuelve a verificar este ejecutable.'
                            }
                        };
                    }
                    return { ...current, [field.id]: state };
                });

                if (snapshot.status === 'succeeded' && !pathChanged) {
                    const verifiedDraft = {
                        ...draftRef.current,
                        [field.verifiedPathKey]: executablePath
                    };
                    draftRef.current = verifiedDraft;
                    setDraft(verifiedDraft);
                    onSave(verifiedDraft);
                }

                if (!['queued', 'running'].includes(snapshot.status)) {
                    completed = true;
                    break;
                }
            }

            if (!completed) {
                setToolVerification((current) => ({
                    ...current,
                    [field.id]: {
                        status: 'timeout',
                        jobId: queued.jobId,
                        message: 'El trabajo sigue consultable en el Bridge; no se marcó como verificado.'
                    }
                }));
            }
        } catch (error) {
            setToolVerification((current) => ({
                ...current,
                [field.id]: {
                    status: 'failed',
                    errorCode: error?.code || 'VERIFICATION_FAILED',
                    message: error?.message || 'No se pudo verificar el ejecutable.'
                }
            }));
        } finally {
            setVerifyingTool(null);
        }
    }

    async function handleCancelVerification(field) {
        const current = toolVerification[field.id];
        if (!current?.jobId || current.status !== 'queued') return;

        setToolVerification((previous) => ({
            ...previous,
            [field.id]: { ...previous[field.id], status: 'cancelling' }
        }));

        try {
            await cancelWindowsBridgeMediaToolJob(current.jobId);
            setToolVerification((previous) => ({
                ...previous,
                [field.id]: {
                    status: 'cancelled',
                    jobId: current.jobId
                }
            }));
        } catch (error) {
            const isRunning = error?.code === 'PROCESS_JOB_ALREADY_RUNNING';
            setToolVerification((previous) => ({
                ...previous,
                [field.id]: {
                    ...previous[field.id],
                    status: isRunning ? 'running' : 'failed',
                    errorCode: error?.code || 'CANCEL_FAILED',
                    message: isRunning
                        ? 'El proceso ya comenzó; el Bridge no permite interrumpirlo.'
                        : error?.message || 'No se pudo cancelar la verificación.'
                }
            }));
        }
    }

    function handleSubmit(event) {
        event.preventDefault();
        try {
            onSave(draft);
            setMessage('Configuración guardada.');
            onClose();
        } catch (error) {
            setMessage(error?.message || 'No se pudo guardar la configuración.');
        }
    }

    return (
        <dialog
            ref={dialogRef}
            className="activitybar-manager-dialog external-tools-dialog"
            aria-labelledby="ExternalToolsTitle"
            onCancel={(event) => {
                event.preventDefault();
                onClose();
            }}
            onClose={onClose}
        >
            <form className="activitybar-manager external-tools-form" onSubmit={handleSubmit}>
                <header className="activitybar-manager-heading">
                    <div>
                        <strong id="ExternalToolsTitle">Configurar herramientas externas</strong>
                        <span>Define los ejecutables y scripts que ActivityBar puede iniciar.</span>
                    </div>
                    <button
                        className="activitybar-manager-close"
                        type="button"
                        aria-label="Cerrar configuración"
                        onClick={onClose}
                    >
                        ×
                    </button>
                </header>

                <section className="activitybar-manager-section external-tools-fields">
                    {FIELDS.map((field) => (
                        <label className="external-tools-field" key={field.key}>
                            <span>{field.label}</span>
                            <input
                                type="text"
                                value={draft[field.key] || ''}
                                placeholder={field.placeholder}
                                onChange={(event) => updateField(field.key, event.target.value)}
                                spellCheck={false}
                                autoComplete="off"
                            />
                            <small>{field.description}</small>
                        </label>
                    ))}
                </section>

                <section className="activitybar-manager-section external-tools-media-tools">
                    <div className="activitybar-manager-section-heading">
                        <strong>Herramientas de capítulos y contenedores</strong>
                        <span>La verificación comprueba el ejecutable, su versión y su arquitectura. No ejecuta cambios sobre archivos multimedia.</span>
                    </div>
                    {MEDIA_TOOL_FIELDS.map((field) => {
                        const state = toolVerification[field.id];
                        const isVerifying = verifyingTool === field.id;
                        return (
                            <div className="external-tools-media-tool" key={field.id}>
                                <label className="external-tools-field">
                                    <span>{field.label}</span>
                                    <input
                                        type="text"
                                        value={draft[field.key] || ''}
                                        placeholder={field.placeholder}
                                        onChange={(event) => updateField(field.key, event.target.value)}
                                        spellCheck={false}
                                        autoComplete="off"
                                    />
                                </label>
                                <div className="external-tools-media-tool-actions">
                                    <button
                                        className="activitybar-manager-primary"
                                        type="button"
                                        disabled={Boolean(verifyingTool)}
                                        onClick={() => handleVerifyTool(field)}
                                    >
                                        {isVerifying ? 'Verificando...' : 'Guardar y verificar'}
                                    </button>
                                    {state?.status === 'queued' && (
                                        <button
                                            type="button"
                                            disabled={Boolean(verifyingTool) && !isVerifying}
                                            onClick={() => handleCancelVerification(field)}
                                        >
                                            Cancelar
                                        </button>
                                    )}
                                    <span
                                        className={'external-tools-verification-status'
                                            + (state?.status === 'succeeded' ? ' is-success' : '')
                                            + (state?.status === 'failed' || state?.status === 'timeout'
                                                ? ' is-error'
                                                : '')}
                                        role="status"
                                        aria-live="polite"
                                    >
                                        {describeToolVerification(state)}
                                    </span>
                                </div>
                            </div>
                        );
                    })}
                </section>

                {message && (
                    <p className="activitybar-manager-import-message" role="status">{message}</p>
                )}

                <footer className="activitybar-manager-footer">
                    <span>Las rutas se guardan en la configuración local de esta plantilla.</span>
                    <div>
                        <button type="button" onClick={onClose}>Cancelar</button>
                        <button className="activitybar-manager-primary" type="submit">Guardar</button>
                    </div>
                </footer>
            </form>
        </dialog>
    );
}
