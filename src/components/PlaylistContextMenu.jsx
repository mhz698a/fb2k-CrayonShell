import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
function Action({ label, icon, disabled = false, title = '', onSelect }) {
    return <button type="button" role="menuitem" className="playlist-context-menu-item" disabled={disabled} title={title} onClick={onSelect}>
        {icon && <i className={'fa fa-' + icon} aria-hidden="true" />}<span>{label}</span></button>;
}
function Submenu({ label, icon, children }) {
    return <details className="playlist-context-submenu"><summary>
        {icon && <i className={'fa fa-' + icon} aria-hidden="true" />}<span>{label}</span>
        <i className="fa fa-angle-right playlist-context-submenu-arrow" aria-hidden="true" />
    </summary><div className="playlist-context-submenu-items">{children}</div></details>;
}
export default function PlaylistContextMenu({ item, position, newgroundsId = '', onClose, onPlay, onOpenFolder, onCopy, onCopyArtwork, onCut, onPaste, onRename, onSetTheme, onSetBackground, onNewgroundsCopyId, onNewgroundsOpen, onGoogleSearch, onProperties }) {
    const menuRef = useRef(null);
    useEffect(() => {
        if (!item) return undefined;
        const dismiss = (event) => { if (!menuRef.current?.contains(event.target)) onClose?.(); };
        const escape = (event) => { if (event.key === 'Escape') { event.preventDefault(); onClose?.(); } };
        document.addEventListener('pointerdown', dismiss); document.addEventListener('keydown', escape);
        menuRef.current?.querySelector('[role="menuitem"]:not(:disabled)')?.focus();
        return () => { document.removeEventListener('pointerdown', dismiss); document.removeEventListener('keydown', escape); };
    }, [item, onClose]);
    if (!item || !position || typeof document === 'undefined') return null;
    const run = (fn) => { onClose?.(); void fn?.(item); }, runWith = (fn, value) => { onClose?.(); void fn?.(item, value); };
    return createPortal(<div ref={menuRef} className="playlist-context-menu" role="menu" aria-label="Acciones de la canción"
        style={{ left: position.left + 'px', top: position.top + 'px' }} onContextMenu={(event) => event.preventDefault()}>
        <Action label="Play" icon="play" onSelect={() => run(onPlay)} />
        <Action label="Open Containing Folder" icon="folder-open" onSelect={() => run(onOpenFolder)} />
        <div className="playlist-context-menu-separator" />
        <Submenu label="Copy" icon="copy">
            <Action label="Filename" onSelect={() => runWith(onCopy, 'filename')} />
            <Action label="Title + Artist" onSelect={() => runWith(onCopy, 'title-artist')} />
            <Action label="Path" onSelect={() => runWith(onCopy, 'path')} />
        </Submenu>
        <Submenu label="Copy Artwork" icon="picture-o">
            <Action label="Front Cover (Main)" onSelect={() => runWith(onCopyArtwork, 'front')} />
            <Action label="Back Cover" onSelect={() => runWith(onCopyArtwork, 'back')} />
            <Action label="Disc" onSelect={() => runWith(onCopyArtwork, 'disc')} />
            <Action label="Icon" onSelect={() => runWith(onCopyArtwork, 'icon')} />
            <Action label="Artist" onSelect={() => runWith(onCopyArtwork, 'artist')} />
        </Submenu>
        <div className="playlist-context-menu-separator" />
        <Action label="Cut" icon="scissors" disabled title="Disponible en la Etapa 2" onSelect={() => run(onCut)} />
        <Action label="Paste" icon="clipboard" disabled title="Disponible en la Etapa 2" onSelect={() => run(onPaste)} />
        <div className="playlist-context-menu-separator" />
        <Action label="Set Theme" icon="paint-brush" onSelect={() => run(onSetTheme)} />
        <Action label="Set Background" icon="image" onSelect={() => run(onSetBackground)} />
        <Action label="Rename File" icon="pencil" disabled title="Disponible en la Etapa 2" onSelect={() => run(onRename)} />
        {newgroundsId && <Submenu label="Newgrounds" icon="external-link">
            <Action label="Copy ID" onSelect={() => run(onNewgroundsCopyId)} />
            <Action label="Open Original Webpage" onSelect={() => run(onNewgroundsOpen)} />
        </Submenu>}
        <Submenu label="Google Search" icon="search">
            <Action label="By Filename" onSelect={() => runWith(onGoogleSearch, 'filename')} />
            <Action label="By Filename + Lyrics" onSelect={() => runWith(onGoogleSearch, 'filename-lyrics')} />
            <Action label="By Filename + Release Date" onSelect={() => runWith(onGoogleSearch, 'filename-release')} />
            <Action label="By Title + Artist" onSelect={() => runWith(onGoogleSearch, 'title-artist')} />
            <Action label="By Title + Artist + Lyrics" onSelect={() => runWith(onGoogleSearch, 'title-artist-lyrics')} />
            <Action label="By Title + Artist + Release Date" onSelect={() => runWith(onGoogleSearch, 'title-artist-release')} />
        </Submenu>
        <div className="playlist-context-menu-separator" />
        <Action label="Properties" icon="info-circle" onSelect={() => run(onProperties)} />
    </div>, document.body);
}
