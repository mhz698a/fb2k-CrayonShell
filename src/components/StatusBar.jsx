import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { getDspAutoPresetState, subscribeDspAutoPresetState } from '../features/dspAutoPreset/dspAutoActivationController.js';
import { getThemeAutoPresetState, subscribeThemeAutoPresetState } from '../features/themeAutoPreset/themeAutoPresetController.js';
import { themeService } from '../features/theme/index.js';
import { formatTrackDuration, getSelectedTrackStats } from '../utils/playlistStatus.js';
import { extractPlaylistYear } from '../services/playlistFormats.js';
import { createStructureService } from '../features/structure/structureService.js';
import { resolveStructureYear } from '../features/structure/structureInfrastructure.js';
import { clampStatusBarContextMenuPosition } from './statusBarUtils.js';

const STATUS_VISIBILITY_KEY = 'crayonshell.statusbar.visibility.v1';
const STATUS_ITEMS = [
    { id: 'message', label: 'Mensaje operativo' },
    { id: 'playbackState', label: 'Estado de reproducción' },
    { id: 'selectionCount', label: 'Cantidad de elementos seleccionados' },
    { id: 'selectionDuration', label: 'Duración total seleccionada' },
    { id: 'playlistTrackCount', label: 'Cantidad de pistas de la playlist' },
    { id: 'playlistCount', label: 'Cantidad de playlists' },
    { id: 'playlistName', label: 'Playlist actual' },
    { id: 'superdomain', label: 'Superdominio de reproducción' },
    { id: 'domain', label: 'Dominio de reproducción' },
    { id: 'playerConnection', label: 'Conexión con foobar2000' },
    { id: 'dspPreset', label: 'DSP Preset activo' },
    { id: 'themePreset', label: 'Tema activo y origen automático' }
];
const DEFAULT_VISIBILITY = Object.freeze(Object.fromEntries(STATUS_ITEMS.map((item) => [item.id, true])));
const DSP_SOURCE_LABELS = { default: 'predeterminado', folder: 'carpeta', track: 'canción', external: 'externo' };
const THEME_SOURCE_LABELS = { default: 'predeterminado', folder: 'carpeta', track: 'canción', disabled: 'reglas desactivadas', external: 'externo' };

function readStatusVisibility() {
    try {
        const stored = JSON.parse(window.localStorage.getItem(STATUS_VISIBILITY_KEY) || 'null');
        if (!stored || typeof stored !== 'object' || Array.isArray(stored)) return { ...DEFAULT_VISIBILITY };
        return Object.fromEntries(STATUS_ITEMS.map((item) => [item.id, stored[item.id] !== false]));
    } catch { return { ...DEFAULT_VISIBILITY }; }
}
function getDspStatusPresentation(state) {
    const presetName = state.targetPreset || state.activePreset || '';
    switch (state.status) {
        case 'queued': return { label: 'DSP · En cola' + (presetName ? ': ' + presetName : ''), title: 'Esperando para aplicar el DSP Preset' + (presetName ? ': ' + presetName : ''), variant: 'is-queued' };
        case 'applying': return { label: 'DSP · Aplicando' + (presetName ? ': ' + presetName : ''), title: 'Aplicando DSP Preset' + (presetName ? ': ' + presetName : ''), variant: 'is-applying' };
        case 'verifying': return { label: 'DSP · Verificando' + (presetName ? ': ' + presetName : ''), title: 'Verificando el DSP Preset' + (presetName ? ': ' + presetName : ''), variant: 'is-verifying' };
        case 'error': return { label: 'DSP · Error', title: state.error || 'No se pudo aplicar el DSP Preset.', variant: 'is-error' };
        case 'unavailable': return {
            label: 'DSP · No disponible',
            title: state.error || 'El puente nativo de foobar2000 no está disponible.',
            variant: 'is-idle'
        };
        case 'unmanaged': return {
            label: 'DSP · ' + (state.activePreset || 'Sin preset') + ' · sin regla',
            title: state.activePreset
                ? 'No hay una regla ni un DSP Preset predeterminado configurado; se conserva el preset activo: ' + state.activePreset
                : 'No hay una regla coincidente ni un DSP Preset predeterminado.',
            variant: 'is-idle'
        };
        case 'external': return {
            label: 'DSP · ' + (state.activePreset || 'Sin preset') + ' · externo',
            title: state.activePreset
                ? 'Cambio DSP externo detectado: ' + state.activePreset
                : 'Se detectó un cambio DSP externo; no hay un preset activo.',
            variant: 'is-external'
        };
        case 'active': {
            const name = state.activePreset || state.targetPreset || 'Activo';
            const source = DSP_SOURCE_LABELS[state.activationSource];
            return { label: 'DSP · ' + name + (source ? ' · ' + source : ''), title: 'DSP Preset activo: ' + name + (source ? ' (origen: ' + source + ')' : ''), variant: 'is-active' };
        }
        default: return { label: 'DSP · ' + (state.activePreset || 'Sin preset'), title: state.activePreset ? 'DSP Preset activo: ' + state.activePreset : 'No hay un DSP Preset activo.', variant: 'is-idle' };
    }
}
function getThemeStatusPresentation(state, themeSnapshot) {
    const themeName = state.activeThemeName
        || themeSnapshot?.activeTheme?.name
        || 'Default';
    if (state.status === 'error') {
        return {
            label: 'Tema · Error',
            title: state.error || 'No se pudo aplicar el tema automático.',
            variant: 'is-error'
        };
    }
    if (state.status === 'unavailable') {
        return {
            label: 'Tema · No disponible',
            title: state.error || 'El puente nativo no está disponible.',
            variant: 'is-idle'
        };
    }
    if (state.status === 'external') {
        return {
            label: 'Tema · ' + themeName + ' · externo',
            title: 'Tema cambiado fuera de Theme Auto-Presets: ' + themeName,
            variant: 'is-external'
        };
    }
    const source = THEME_SOURCE_LABELS[state.activationSource];
    return {
        label: 'Tema · ' + themeName + (source ? ' · ' + source : ''),
        title: 'Tema activo: ' + themeName + (source ? ' (origen: ' + source + ')' : ''),
        variant: state.status === 'active' ? 'is-active' : 'is-idle'
    };
}
function getPlaybackStatePresentation(state) {
    switch (state) {
        case 'playing': return { icon: 'fa-play', label: 'Reproduciendo' };
        case 'paused': return { icon: 'fa-pause', label: 'Pausado' };
        case 'opening': return { icon: 'fa-spinner fa-spin', label: 'Abriendo' };
        default: return { icon: 'fa-stop', label: 'Detenido' };
    }
}
function getPlayerStatusPresentation(controller = {}) {
    const labels = { disconnected: 'Desconectado', connecting: 'Conectando', ready: 'Conectado', degraded: 'Conexión parcial', unavailable: 'No disponible' };
    const connection = controller.connectionState || 'disconnected';
    const label = labels[connection] || 'Estado desconocido';
    return {
        label: 'Player · ' + label,
        title: controller.lastError || ('Conexión de reproducción: ' + label),
        variant: connection === 'ready' ? 'is-ready' : connection === 'connecting' ? 'is-connecting' : connection === 'degraded' ? 'is-degraded' : connection === 'unavailable' ? 'is-error' : 'is-disconnected'
    };
}
const FaIcon = ({ name }) => <i className={'fa ' + name} aria-hidden="true" />;

export default function StatusBar({ message, playbackController, internalBasePath = '', playlists = [], activePlaylist = null, items = [], selectedIndices = [] }) {
    const [dspState, setDspState] = useState(() => getDspAutoPresetState());
    const [themeState, setThemeState] = useState(() => getThemeAutoPresetState());
    const [themeSnapshot, setThemeSnapshot] = useState(() => themeService.getSnapshot());
    const [structureSnapshot, setStructureSnapshot] = useState(null);
    const [visibility, setVisibility] = useState(readStatusVisibility);
    const [contextMenu, setContextMenu] = useState(null);
    const menuRef = useRef(null);
    const structureService = useMemo(() => createStructureService(), []);
    const playbackIsActive = playbackController?.playbackState === 'playing'
        || playbackController?.playbackState === 'paused';
    const playbackYear = useMemo(
        () => playbackIsActive
            ? extractPlaylistYear(playbackController?.currentTrackPath, internalBasePath)
            : '',
        [playbackIsActive, playbackController?.currentTrackPath, internalBasePath]
    );

    useEffect(() => {
        const unsubscribe = subscribeDspAutoPresetState(setDspState);
        setDspState(getDspAutoPresetState());
        return unsubscribe;
    }, []);
    useEffect(() => {
        const unsubscribe = subscribeThemeAutoPresetState(setThemeState);
        setThemeState(getThemeAutoPresetState());
        return unsubscribe;
    }, []);
    useEffect(() => themeService.subscribe(setThemeSnapshot), []);
    useEffect(() => {
        if (!playbackYear) {
            setStructureSnapshot(null);
            return undefined;
        }

        let active = true;
        setStructureSnapshot(null);
        void structureService.load().then((result) => {
            if (active) setStructureSnapshot(result.snapshot || null);
        }).catch((error) => {
            if (!active) return;
            console.warn('[StatusBar] No se pudo cargar infrastructure.json.', error);
            setStructureSnapshot(null);
        });

        return () => {
            active = false;
        };
    }, [playbackYear, internalBasePath, structureService]);
    useEffect(() => {
        try { window.localStorage.setItem(STATUS_VISIBILITY_KEY, JSON.stringify(visibility)); } catch {}
    }, [visibility]);
    useLayoutEffect(() => {
        if (!contextMenu) return undefined;

        const updatePosition = () => {
            const menu = menuRef.current;
            if (!menu) return;
            const bounds = menu.getBoundingClientRect();
            const position = clampStatusBarContextMenuPosition({
                anchorX: contextMenu.anchorX,
                anchorY: contextMenu.anchorY,
                menuWidth: bounds.width,
                menuHeight: bounds.height,
                viewportWidth: window.innerWidth,
                viewportHeight: window.innerHeight
            });
            setContextMenu((current) => {
                if (!current
                    || (current.left === position.left && current.top === position.top)) {
                    return current;
                }
                return { ...current, ...position };
            });
        };

        updatePosition();
        window.addEventListener('resize', updatePosition);
        return () => window.removeEventListener('resize', updatePosition);
    }, [contextMenu?.anchorX, contextMenu?.anchorY]);

    useEffect(() => {
        if (!contextMenu) return undefined;
        const closeOutside = (event) => { if (!menuRef.current?.contains(event.target)) setContextMenu(null); };
        const closeEscape = (event) => { if (event.key === 'Escape') setContextMenu(null); };
        document.addEventListener('pointerdown', closeOutside);
        document.addEventListener('keydown', closeEscape);
        return () => {
            document.removeEventListener('pointerdown', closeOutside);
            document.removeEventListener('keydown', closeEscape);
        };
    }, [contextMenu]);

    const selectedStats = useMemo(() => getSelectedTrackStats(items, selectedIndices), [items, selectedIndices]);
    const structureResolution = useMemo(
        () => resolveStructureYear(structureSnapshot?.infrastructure, playbackYear),
        [structureSnapshot, playbackYear]
    );
    const structureSource = structureSnapshot?.sourcePath || 'infrastructure.json';
    const structureYearTitle = structureResolution
        ? `Año de reproducción ${playbackYear} · Intervalo ${structureResolution.range} · ${structureSource}`
        : `No hay un dominio configurado para el año ${playbackYear} en ${structureSource}`;
    const dsp = getDspStatusPresentation(dspState);
    const theme = getThemeStatusPresentation(themeState, themeSnapshot);
    const player = getPlayerStatusPresentation(playbackController);
    const playback = getPlaybackStatePresentation(playbackController?.playbackState);
    const openMenu = (event) => {
        event.preventDefault();
        const bounds = event.currentTarget?.getBoundingClientRect?.();
        const isPointerContextMenu = event.type === 'contextmenu';
        const pointerX = isPointerContextMenu && Number.isFinite(event.clientX)
            ? event.clientX
            : Math.max(8, Number(bounds?.left) || 8);
        const pointerY = isPointerContextMenu && Number.isFinite(event.clientY)
            ? event.clientY
            : Math.max(8, Number(bounds?.top) || 8);
        setContextMenu({
            anchorX: pointerX,
            anchorY: pointerY,
            left: pointerX,
            top: pointerY
        });
    };
    const toggle = (id) => setVisibility((current) => ({ ...current, [id]: current[id] === false }));

    return (
        <footer id="StatusBar" className="status-bar" aria-label="Status Bar" tabIndex={0}
            onContextMenu={openMenu}
            onKeyDown={(event) => {
                if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) openMenu(event);
            }}>
            {visibility.message && <span className="statusbar-item statusbar-message" title={message}>
                <FaIcon name="fa-info-circle" /><span>{message || 'Listo'}</span>
            </span>}
            {visibility.playbackState && <span className="statusbar-item statusbar-playback-state" title={playback.label} aria-label={playback.label}>
                <FaIcon name={playback.icon} />
            </span>}
            {visibility.selectionCount && <span className="statusbar-item" title="Elementos seleccionados">
                <FaIcon name="fa-check-square-o" /><span>{selectedStats.count} seleccionados</span>
            </span>}
            {visibility.selectionDuration && <span className="statusbar-item" title="Duración total seleccionada">
                <FaIcon name="fa-clock-o" /><span>{formatTrackDuration(selectedStats.durationSeconds)}</span>
            </span>}
            {visibility.playlistTrackCount && <span className="statusbar-item" title="Elementos de la playlist actual">
                <FaIcon name="fa-list-ol" /><span>{items.length} pistas</span>
            </span>}
            {visibility.playlistCount && <span className="statusbar-item" title="Playlists disponibles">
                <FaIcon name="fa-files-o" /><span>{playlists.length} playlists</span>
            </span>}
            {visibility.playlistName && <span className="statusbar-item statusbar-playlist-name" title={activePlaylist?.name || 'Sin playlist activa'}>
                <FaIcon name="fa-music" /><span>{activePlaylist?.name || 'Sin playlist activa'}</span>
            </span>}
            {visibility.superdomain && playbackYear && structureSnapshot && <span className="statusbar-item statusbar-structure"
                title={structureYearTitle}>
                <FaIcon name="fa-sitemap" /><span>Superdominio · {structureResolution?.superdomain || 'Sin correspondencia'}</span>
            </span>}
            {visibility.domain && playbackYear && structureSnapshot && <span className="statusbar-item statusbar-structure"
                title={structureYearTitle}>
                <FaIcon name="fa-folder" /><span>Dominio · {structureResolution?.domain || 'Sin correspondencia'}</span>
            </span>}
            {visibility.playerConnection && <span className={'statusbar-item statusbar-player-connection ' + player.variant} title={player.title}>
                <FaIcon name="fa-plug" /><span>{player.label}</span>
            </span>}
            {visibility.dspPreset && <span className={'statusbar-item statusbar-dsp ' + dsp.variant} title={dsp.title}>
                <FaIcon name="fa-sliders" /><span>{dsp.label}</span>
            </span>}
            {visibility.themePreset && <span className={'statusbar-item statusbar-theme ' + theme.variant} title={theme.title}>
                <FaIcon name="fa-paint-brush" /><span>{theme.label}</span>
            </span>}
            {contextMenu && createPortal(
                <div ref={menuRef} className="statusbar-context-menu" role="menu"
                    aria-label="Mostrar u ocultar estados de la Status Bar"
                    style={{ left: contextMenu.left + 'px', top: contextMenu.top + 'px' }}>
                    <div className="statusbar-context-menu-heading">Estados visibles</div>
                    {STATUS_ITEMS.map((item) => <button key={item.id} type="button" role="menuitemcheckbox"
                        aria-checked={visibility[item.id] !== false} className="statusbar-context-menu-item"
                        onClick={() => toggle(item.id)}>
                        <FaIcon name={visibility[item.id] !== false ? 'fa-check-square-o' : 'fa-square-o'} />
                        <span>{item.label}</span>
                    </button>)}
                </div>,
                document.body
            )}
        </footer>
    );
}
