import { useEffect, useRef, useState } from 'react';

function FaIcon({ name }) {
    return <i className={'fa fa-' + name} aria-hidden="true" />;
}

export default function ActivityBar({
    buttons = [],
    actionCatalog = [],
    onExecuteAction,
    onOpenSettingsCenter,
    onOpenAppearance,
    onOpenThemeAutoPresetManager,
    onOpenWindowsColorAutoPresetManager,
    onOpenBackgroundAutoPresetManager,
    onOpenBackgroundLibrary,
    onOpenDiagnostics,
    onOpenSettingsBackup,
    onOpenWaveformCacheSettings,
    onOpenDspAutoPresetManager,
    onOpenActivityBarManager
}) {
    const settingsMenuRef = useRef(null);
    const [settingsMenuOpen, setSettingsMenuOpen] = useState(false);
    const actionMap = new Map(actionCatalog.map((action) => [action.id, action]));

    useEffect(() => {
        if (!settingsMenuOpen) return undefined;

        function handlePointerDown(event) {
            if (!settingsMenuRef.current?.contains(event.target)) {
                setSettingsMenuOpen(false);
            }
        }

        function handleKeyDown(event) {
            if (event.key === 'Escape') {
                setSettingsMenuOpen(false);
            }
        }

        document.addEventListener('pointerdown', handlePointerDown);
        document.addEventListener('keydown', handleKeyDown);
        return () => {
            document.removeEventListener('pointerdown', handlePointerDown);
            document.removeEventListener('keydown', handleKeyDown);
        };
    }, [settingsMenuOpen]);

    function runSettingsAction(callback) {
        setSettingsMenuOpen(false);
        callback?.();
    }

    return (
        <nav className="activitybar" aria-label="Barra de actividad">
            <div className="activitybar-actions">
                {buttons.map((button) => {
                    const action = actionMap.get(button.actionId);
                    const available = Boolean(action?.available);
                    const running = Boolean(action?.running);

                    return (
                        <button
                            key={button.id}
                            id={'ActivityBarButton-' + button.id.replace(/[^a-zA-Z0-9_-]/g, '-')}
                            className={
                                'activitybar-button'
                                + (action?.active ? ' is-active' : '')
                                + (running ? ' is-running' : '')
                            }
                            type="button"
                            aria-label={button.label}
                            aria-pressed={Boolean(action?.active)}
                            aria-busy={running}
                            title={running
                                ? button.label + ' (en ejecución)'
                                : available
                                    ? button.label
                                    : (action?.unavailableReason || 'La acción ya no está registrada.')}
                            disabled={!available || running}
                            onClick={() => onExecuteAction(button.actionId)}
                        >
                            <FaIcon name={button.icon}/>
                        </button>
                    );
                })}
            </div>

            <div className="activitybar-bottom">
                <div className="activitybar-bottom-separator" />
                <div className="activitybar-settings-menu-anchor" ref={settingsMenuRef}>
                    <button
                        id="ActivityBarSettings"
                        className={'activitybar-button' + (settingsMenuOpen ? ' is-active' : '')}
                        type="button"
                        aria-label="Configuración y herramientas"
                        aria-haspopup="menu"
                        aria-expanded={settingsMenuOpen}
                        aria-controls="ActivityBarSettingsMenu"
                        title="Configuración y herramientas"
                        onClick={() => setSettingsMenuOpen((current) => !current)}
                    >
                        <FaIcon name="cog"/>
                    </button>

                    {settingsMenuOpen && (
                        <div
                            id="ActivityBarSettingsMenu"
                            className="activitybar-settings-menu"
                            role="menu"
                            aria-label="Configuración y herramientas"
                        >
                            <button
                                type="button"
                                role="menuitem"
                                onClick={() => runSettingsAction(onOpenSettingsCenter)}
                            >
                                <FaIcon name="sliders"/>
                                <span>Configuración <kbd>Ctrl+,</kbd></span>
                            </button>
                            <button
                                type="button"
                                role="menuitem"
                                onClick={() => runSettingsAction(onOpenAppearance)}
                            >
                                <FaIcon name="paint-brush"/>
                                <span>Apariencia</span>
                            </button>
                            <button
                                type="button"
                                role="menuitem"
                                onClick={() => runSettingsAction(onOpenDiagnostics)}
                            >
                                <FaIcon name="stethoscope"/>
                                <span>Diagnósticos</span>
                            </button>
                            <div className="activitybar-settings-menu-separator" />
                            <button
                                type="button"
                                role="menuitem"
                                onClick={() => runSettingsAction(onOpenThemeAutoPresetManager)}
                            >
                                <FaIcon name="magic"/>
                                <span>Theme Auto-Presets</span>
                            </button>
                            <button
                                type="button"
                                role="menuitem"
                                onClick={() => runSettingsAction(onOpenWindowsColorAutoPresetManager)}
                            >
                                <FaIcon name="windows"/>
                                <span>Windows Color Auto-Presets</span>
                            </button>
                            <button
                                type="button"
                                role="menuitem"
                                onClick={() => runSettingsAction(onOpenBackgroundAutoPresetManager)}
                            >
                                <FaIcon name="image"/>
                                <span>Background Auto-Presets</span>
                            </button>
                            <button
                                type="button"
                                role="menuitem"
                                onClick={() => runSettingsAction(onOpenBackgroundLibrary)}
                            >
                                <FaIcon name="picture-o"/>
                                <span>Biblioteca de imágenes de fondo</span>
                            </button>
                            <div className="activitybar-settings-menu-separator" />
                            <button
                                type="button"
                                role="menuitem"
                                onClick={() => runSettingsAction(onOpenSettingsBackup)}
                            >
                                <FaIcon name="archive"/>
                                <span>Respaldar y restaurar</span>
                            </button>
                            <button
                                type="button"
                                role="menuitem"
                                onClick={() => runSettingsAction(onOpenWaveformCacheSettings)}
                            >
                                <FaIcon name="database"/>
                                <span>Caché de waveform</span>
                            </button>
                            <button
                                type="button"
                                role="menuitem"
                                onClick={() => runSettingsAction(onOpenDspAutoPresetManager)}
                            >
                                <FaIcon name="sliders"/>
                                <span>DSP Auto Presets</span>
                            </button>
                            <button
                                type="button"
                                role="menuitem"
                                disabled={!actionMap.get('activitybar.manage')?.available}
                                onClick={() => runSettingsAction(onOpenActivityBarManager)}
                            >
                                <FaIcon name="cogs"/>
                                <span>Administrar ActivityBar</span>
                            </button>
                        </div>
                    )}
                </div>
            </div>
        </nav>
    );
}
