import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { getFooSdk } from '../services/fooSdk.js';
import {
    buildMainMenuTree,
    getMenuCommandInvocation,
    getMenuNodeLabel,
    isMenuCommandExecutable
} from '../utils/foobarMenu.js';

const ROOT_MENU_WIDTH = 252;
const SUBMENU_WIDTH = 248;

function getRootMenuPosition(button) {
    const rect = button.getBoundingClientRect();
    const viewportWidth = window.innerWidth || document.documentElement.clientWidth;

    return {
        left: Math.max(8, Math.min(rect.left, viewportWidth - ROOT_MENU_WIDTH - 8)),
        top: rect.bottom
    };
}

function getSubmenuPosition(button, childCount = null) {
    const rect = button.getBoundingClientRect();
    const viewportWidth = window.innerWidth || document.documentElement.clientWidth;
    const viewportHeight = window.innerHeight || document.documentElement.clientHeight;
    const menuWidth = Math.min(SUBMENU_WIDTH, viewportWidth - 16);
    const menuMaxHeight = Math.min(viewportHeight * 0.72, viewportHeight - 16);
    const estimatedHeight = Number.isFinite(childCount)
        ? Math.min(menuMaxHeight, Math.max(36, childCount * 31 + 12))
        : menuMaxHeight;
    const opensRight = rect.right + menuWidth <= viewportWidth - 8;

    return {
        left: Math.max(8, opensRight ? rect.right - 3 : rect.left - menuWidth + 3),
        top: Math.max(8, Math.min(rect.top, viewportHeight - estimatedHeight - 8))
    };
}

function MenuEntries({
    nodes = [],
    pathPrefix,
    openSubmenus,
    submenuPositions,
    onOpenSubmenu,
    onRunCommand,
    onMenuKeyDown,
    executing
}) {
    return nodes.map((node, index) => {
        if (!node || node.hidden === true) return null;
        const path = pathPrefix + '/' + index;

        if (node.type === 'separator') {
            return <div key={path} className="foobar-menubar-separator" role="separator" />;
        }

        const label = getMenuNodeLabel(node);
        const children = Array.isArray(node.children)
            ? node.children.filter((child) => child && child.hidden !== true)
            : [];
        const hasSubmenu = node.type === 'submenu' && children.length > 0;

        if (hasSubmenu) {
            const expanded = openSubmenus.includes(path);
            const position = submenuPositions[path];

            return (
                <div key={path} className="foobar-menubar-entry">
                    <button type="button"
                        className={'foobar-menubar-item foobar-menubar-submenu-button'
                            + (expanded ? ' is-submenu-open' : '')}
                        role="menuitem" aria-haspopup="menu" aria-expanded={expanded}
                        data-menu-path={path}
                        disabled={executing || node.enabled === false || node.available === false}
                        onMouseEnter={(event) => onOpenSubmenu(path, event.currentTarget, children.length)}
                        onClick={(event) => onOpenSubmenu(path, event.currentTarget, children.length)}>
                        <span className="foobar-menubar-check" />
                        <span className="foobar-menubar-label">{label}</span>
                        <i className="fa fa-angle-right foobar-menubar-submenu-arrow" aria-hidden="true" />
                    </button>
                    {expanded && position && createPortal(
                        <div className="foobar-menubar-flyout"
                            role="menu"
                            aria-label={label}
                            data-foobar-menu-popup="true"
                            data-foobar-menu-path={path}
                            style={{ left: position.left, top: position.top }}
                            onKeyDown={onMenuKeyDown}>
                            <MenuEntries
                                nodes={children}
                                pathPrefix={path}
                                openSubmenus={openSubmenus}
                                submenuPositions={submenuPositions}
                                onOpenSubmenu={onOpenSubmenu}
                                onRunCommand={onRunCommand}
                                onMenuKeyDown={onMenuKeyDown}
                                executing={executing}
                            />
                        </div>,
                        document.body
                    )}
                </div>
            );
        }

        const executable = isMenuCommandExecutable(node);
        const checked = node.checked === true || node.radioChecked === true;
        return (
            <button key={path} type="button"
                role="menuitem"
                className="foobar-menubar-item"
                disabled={!executable || executing}
                title={!executable ? (node.unaddressableReason || 'Comando no disponible') : label}
                onClick={() => onRunCommand(node)}>
                <span className="foobar-menubar-check">
                    {checked && <i className="fa fa-check" aria-hidden="true" />}
                </span>
                <span className="foobar-menubar-label">{label}</span>
                <span className="foobar-menubar-submenu-arrow" />
            </button>
        );
    });
}

/**
 * Context menus use the exact same menu entry renderer, classes, flyout portals
 * and keyboard navigation as the foobar2000 menu bar. Only the root anchor differs.
 */
export function FoobarMenuPopup({
    nodes = [],
    position,
    ariaLabel = 'Menú contextual',
    onRunCommand,
    onClose
}) {
    const rootMenuRef = useRef(null);
    const hasFocusedRef = useRef(false);
    const [resolvedPosition, setResolvedPosition] = useState(null);
    const [openSubmenus, setOpenSubmenus] = useState([]);
    const [submenuPositions, setSubmenuPositions] = useState({});

    const closeMenus = useCallback(() => {
        setOpenSubmenus([]);
        setSubmenuPositions({});
        onClose?.();
    }, [onClose]);

    useLayoutEffect(() => {
        if (!position || !rootMenuRef.current) {
            setResolvedPosition(null);
            return;
        }
        const bounds = rootMenuRef.current.getBoundingClientRect();
        const viewportWidth = window.innerWidth || document.documentElement.clientWidth;
        const viewportHeight = window.innerHeight || document.documentElement.clientHeight;
        setResolvedPosition({
            left: Math.max(8, Math.min(position.left, viewportWidth - bounds.width - 8)),
            top: Math.max(8, Math.min(position.top, viewportHeight - bounds.height - 8))
        });
    }, [position, nodes]);

    useEffect(() => {
        if (!resolvedPosition || hasFocusedRef.current) return;
        rootMenuRef.current?.querySelector('[role="menuitem"]:not(:disabled)')?.focus();
        hasFocusedRef.current = true;
    }, [resolvedPosition]);

    useEffect(() => {
        if (!position) return undefined;
        const handlePointerDown = (event) => {
            if (event.target?.closest?.('[data-foobar-menu-popup="true"]')) return;
            closeMenus();
        };
        const handleKeyDown = (event) => {
            if (event.key === 'Escape') {
                event.preventDefault();
                closeMenus();
            }
        };
        document.addEventListener('pointerdown', handlePointerDown);
        document.addEventListener('keydown', handleKeyDown);
        return () => {
            document.removeEventListener('pointerdown', handlePointerDown);
            document.removeEventListener('keydown', handleKeyDown);
        };
    }, [position, closeMenus]);

    const openSubmenu = useCallback((path, button, childCount) => {
        if (!button) return;
        const nextPosition = getSubmenuPosition(button, childCount);
        setOpenSubmenus((current) => [
            ...current.filter((candidate) => path.startsWith(candidate + '/')),
            path
        ]);
        setSubmenuPositions((current) => {
            const next = {};
            Object.entries(current).forEach(([candidate, value]) => {
                if (path.startsWith(candidate + '/')) next[candidate] = value;
            });
            next[path] = nextPosition;
            return next;
        });
    }, []);

    const handleMenuKeyDown = useCallback((event) => {
        const menu = event.currentTarget;
        const enabledItems = Array.from(menu.querySelectorAll('[role="menuitem"]:not(:disabled)'));
        const currentIndex = enabledItems.indexOf(document.activeElement);

        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            if (!enabledItems.length) return;
            event.preventDefault();
            const direction = event.key === 'ArrowDown' ? 1 : -1;
            const nextIndex = currentIndex < 0
                ? (direction > 0 ? 0 : enabledItems.length - 1)
                : (currentIndex + direction + enabledItems.length) % enabledItems.length;
            enabledItems[nextIndex].focus();
        } else if (event.key === 'Home' || event.key === 'End') {
            if (!enabledItems.length) return;
            event.preventDefault();
            enabledItems[event.key === 'Home' ? 0 : enabledItems.length - 1].focus();
        } else if (event.key === 'ArrowRight') {
            const submenuButton = event.target.closest?.('[data-menu-path][aria-haspopup="menu"]');
            if (submenuButton && submenuButton.getAttribute('aria-expanded') !== 'true') {
                event.preventDefault();
                const path = submenuButton.getAttribute('data-menu-path');
                openSubmenu(path, submenuButton);
                window.requestAnimationFrame(() => {
                    document.querySelector(
                        '[data-foobar-menu-path="' + path + '"] [role="menuitem"]:not(:disabled)'
                    )?.focus();
                });
            }
        } else if (event.key === 'ArrowLeft') {
            if (openSubmenus.length > 0) {
                event.preventDefault();
                const closingPath = openSubmenus[openSubmenus.length - 1];
                setOpenSubmenus((current) => current.filter((path) => path !== closingPath));
                setSubmenuPositions((current) => {
                    const next = { ...current };
                    delete next[closingPath];
                    return next;
                });
                document.querySelector('[data-menu-path="' + closingPath + '"]')?.focus();
            } else {
                closeMenus();
            }
        }
    }, [closeMenus, openSubmenu, openSubmenus]);

    const runCommand = useCallback((node) => {
        closeMenus();
        onRunCommand?.(node);
    }, [closeMenus, onRunCommand]);

    if (!position || typeof document === 'undefined') return null;

    return createPortal(
        <div
            ref={rootMenuRef}
            className="foobar-menubar-dropdown"
            role="menu"
            aria-label={ariaLabel}
            data-foobar-menu-popup="true"
            style={{
                left: resolvedPosition?.left ?? position.left,
                top: resolvedPosition?.top ?? position.top,
                visibility: resolvedPosition ? 'visible' : 'hidden'
            }}
            onKeyDown={handleMenuKeyDown}
        >
            <MenuEntries
                nodes={nodes}
                pathPrefix="contextual-popup"
                openSubmenus={openSubmenus}
                submenuPositions={submenuPositions}
                onOpenSubmenu={openSubmenu}
                onRunCommand={runCommand}
                onMenuKeyDown={handleMenuKeyDown}
                executing={false}
            />
        </div>,
        document.body
    );
}

export function FoobarMenuActions({
    contentView = 'playlist',
    propertiesVisible = false,
    onToggleProperties,
    onExecuteAction,
    onOpenSpotlight,
    onOpenRecycleBin
}) {
    return (
        <div className="foobar-menubar-actions" role="toolbar" aria-label="Acciones de CrayonShell">
            <button id="PlaylistSpotlight" type="button"
                className="foobar-menubar-action"
                aria-label="Buscar en la playlist actual (Ctrl+P)"
                title="Buscar en la playlist actual (Ctrl+P)"
                onClick={onOpenSpotlight}>
                <i className="fa fa-search" aria-hidden="true" />
            </button>
            <button id="MediaViewToggle" type="button"
                className="foobar-menubar-action"
                aria-label={contentView === 'playlist' ? 'Mostrar visor de video' : 'Mostrar playlist'}
                aria-pressed={contentView === 'video'}
                title={contentView === 'playlist' ? 'Mostrar visor de video' : 'Mostrar playlist'}
                onClick={() => onExecuteAction?.('ui.toggleContentView')}>
                <i className={'fa ' + (contentView === 'playlist' ? 'fa-film' : 'fa-list')} aria-hidden="true" />
            </button>
            <button id="PlaylistRefresh" type="button"
                className="foobar-menubar-action"
                aria-label="Actualizar playlist"
                title="Actualizar playlist"
                onClick={() => onExecuteAction?.('playlist.refresh')}>
                <i className="fa fa-refresh" aria-hidden="true" />
            </button>
            {contentView === 'playlist' && (
                <button id="PropertiesToggle" type="button"
                    className={'foobar-menubar-action' + (propertiesVisible ? ' is-active' : '')}
                    aria-label={propertiesVisible ? 'Ocultar propiedades' : 'Mostrar propiedades'}
                    aria-pressed={propertiesVisible}
                    title={propertiesVisible ? 'Ocultar propiedades' : 'Mostrar propiedades'}
                    onClick={onToggleProperties}>
                    <i className="fa fa-info-circle" aria-hidden="true" />
                </button>
            )}
            <button id="MediaDiagnostics" type="button"
                className="foobar-menubar-action"
                aria-label="Abrir diagnóstico multimedia"
                title="Abrir diagnóstico multimedia"
                onClick={() => onExecuteAction?.('diagnostics.open')}>
                <i className="fa fa-stethoscope" aria-hidden="true" />
            </button>
            <button id="OpenRecycleBin" type="button"
                className="foobar-menubar-action"
                aria-label="Open Recycle Bin"
                title="Open Recycle Bin"
                onClick={onOpenRecycleBin}>
                <i className="fa fa-trash-o" aria-hidden="true" />
            </button>
        </div>
    );
}

export default function FoobarMenuBar({
    isDemoMode = false,
    contentView = 'playlist',
    propertiesVisible = false,
    presentationMode = 'traditional',
    showActions = true,
    contextualMenuInTitlebar = false,
    hostModeResolved = false,
    onRegisterTitlebarMenuTrigger,
    onToggleProperties,
    onExecuteAction,
    onOpenSpotlight
}) {
    const menuBarRef = useRef(null);
    const rootMenuRef = useRef(null);
    const compactMenuButtonRef = useRef(null);
    const sdkRef = useRef(null);
    const loadRevisionRef = useRef(0);
    const executingRef = useRef(false);
    const [items, setItems] = useState([]);
    const [activeRoot, setActiveRoot] = useState(null);
    const [compactMenuOpen, setCompactMenuOpen] = useState(false);
    const [rootMenuPosition, setRootMenuPosition] = useState(null);
    const [openSubmenus, setOpenSubmenus] = useState([]);
    const [submenuPositions, setSubmenuPositions] = useState({});
    const [loading, setLoading] = useState(!isDemoMode);
    const [executing, setExecuting] = useState(false);
    const [error, setError] = useState('');
    const compactMenuOpenRef = useRef(compactMenuOpen);
    const loadingRef = useRef(loading);
    const menuItemCountRef = useRef(items.length);
    compactMenuOpenRef.current = compactMenuOpen;
    loadingRef.current = loading;
    menuItemCountRef.current = items.length;

    const closeMenus = useCallback(() => {
        setActiveRoot(null);
        setCompactMenuOpen(false);
        setRootMenuPosition(null);
        setOpenSubmenus([]);
        setSubmenuPositions({});
    }, []);

    const toggleCompactMenu = useCallback((button) => {
        if (executingRef.current || loadingRef.current || menuItemCountRef.current === 0) return;
        const anchor = button || compactMenuButtonRef.current;
        if (!anchor) return;
        compactMenuButtonRef.current = anchor;

        if (compactMenuOpenRef.current) {
            closeMenus();
            return;
        }

        setActiveRoot(null);
        setOpenSubmenus([]);
        setSubmenuPositions({});
        setRootMenuPosition(getRootMenuPosition(anchor));
        setCompactMenuOpen(true);
    }, [closeMenus]);

    const loadMainMenu = useCallback(async () => {
        if (isDemoMode) {
            setLoading(false);
            return;
        }

        const revision = ++loadRevisionRef.current;
        setLoading(true);
        try {
            const sdk = getFooSdk();
            if (typeof sdk.menu?.getMainMenu !== 'function') {
                throw new Error('El SDK no expone fb.menu.getMainMenu().');
            }

            sdkRef.current = sdk;
            const response = await sdk.menu.getMainMenu(undefined, { withAvailability: true });
            if (response?.success === false) {
                throw new Error(response.error || response.message || 'No se pudo leer el menú principal.');
            }

            if (revision !== loadRevisionRef.current) return;
            setItems(buildMainMenuTree(response?.items, response?.fallback === 'flat-mainmenu-commands'));
            setError('');
        } catch (cause) {
            if (revision !== loadRevisionRef.current) return;
            setError(cause?.message || 'No se pudo cargar el menú principal de foobar2000.');
            setItems([]);
        } finally {
            if (revision === loadRevisionRef.current) setLoading(false);
        }
    }, [isDemoMode]);

    useEffect(() => {
        void loadMainMenu();
        return () => {
            loadRevisionRef.current += 1;
        };
    }, [loadMainMenu]);

    useEffect(() => {
        const shouldRegister = contextualMenuInTitlebar
            && presentationMode === 'contextual'
            && !isDemoMode
            && !loading
            && items.length > 0;
        onRegisterTitlebarMenuTrigger?.(shouldRegister ? toggleCompactMenu : null);
        return () => onRegisterTitlebarMenuTrigger?.(null);
    }, [contextualMenuInTitlebar, isDemoMode, items.length, loading,
        onRegisterTitlebarMenuTrigger, presentationMode, toggleCompactMenu]);

    useEffect(() => {
        if (activeRoot !== null || compactMenuOpen) {
            rootMenuRef.current?.querySelector('[role="menuitem"]:not(:disabled)')?.focus();
        }
    }, [activeRoot, compactMenuOpen]);

    useEffect(() => {
        const handlePointerDown = (event) => {
            if (menuBarRef.current?.contains(event.target)) return;
            if (event.target?.closest?.('[data-foobar-menu-popup="true"]')) return;
            if (event.target?.closest?.('[data-foobar-menu-trigger="true"]')) return;
            closeMenus();
        };
        const handleKeyDown = (event) => {
            if (event.key === 'Escape' && (activeRoot !== null || compactMenuOpen)) {
                event.preventDefault();
                closeMenus();
                compactMenuButtonRef.current?.focus();
            }
        };

        document.addEventListener('pointerdown', handlePointerDown);
        document.addEventListener('keydown', handleKeyDown);
        return () => {
            document.removeEventListener('pointerdown', handlePointerDown);
            document.removeEventListener('keydown', handleKeyDown);
        };
    }, [activeRoot, compactMenuOpen, closeMenus]);

    const openSubmenu = useCallback((path, button, childCount) => {
        if (!button) return;
        const position = getSubmenuPosition(button, childCount);
        setOpenSubmenus((current) => [
            ...current.filter((candidate) => path.startsWith(candidate + '/')),
            path
        ]);
        setSubmenuPositions((current) => {
            const next = {};
            Object.entries(current).forEach(([candidate, value]) => {
                if (path.startsWith(candidate + '/')) next[candidate] = value;
            });
            next[path] = position;
            return next;
        });
    }, []);

    const handleMenuKeyDown = useCallback((event) => {
        const menu = event.currentTarget;
        const enabledItems = Array.from(menu.querySelectorAll('[role="menuitem"]:not(:disabled)'));
        const currentIndex = enabledItems.indexOf(document.activeElement);

        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            if (enabledItems.length === 0) return;
            event.preventDefault();
            const direction = event.key === 'ArrowDown' ? 1 : -1;
            const nextIndex = currentIndex < 0
                ? (direction > 0 ? 0 : enabledItems.length - 1)
                : (currentIndex + direction + enabledItems.length) % enabledItems.length;
            enabledItems[nextIndex].focus();
        } else if (event.key === 'Home' || event.key === 'End') {
            if (enabledItems.length === 0) return;
            event.preventDefault();
            enabledItems[event.key === 'Home' ? 0 : enabledItems.length - 1].focus();
        } else if (event.key === 'ArrowRight') {
            const submenuButton = event.target.closest?.('[data-menu-path][aria-haspopup="menu"]');
            if (submenuButton && submenuButton.getAttribute('aria-expanded') !== 'true') {
                event.preventDefault();
                const path = submenuButton.getAttribute('data-menu-path');
                openSubmenu(path, submenuButton);
                window.requestAnimationFrame(() => {
                    document.querySelector(
                        '[data-foobar-menu-path="' + path + '"] [role="menuitem"]:not(:disabled)'
                    )?.focus();
                });
            }
        } else if (event.key === 'ArrowLeft') {
            if (openSubmenus.length > 0) {
                event.preventDefault();
                const closingPath = openSubmenus[openSubmenus.length - 1];
                setOpenSubmenus((current) => current.filter((path) => path !== closingPath));
                setSubmenuPositions((current) => {
                    const next = { ...current };
                    delete next[closingPath];
                    return next;
                });
                document.querySelector('[data-menu-path="' + closingPath + '"]')?.focus();
            } else {
                closeMenus();
            }
        }
    }, [closeMenus, openSubmenu, openSubmenus]);

    const runCommand = useCallback(async (node) => {
        if (executingRef.current) return;
        const invocation = getMenuCommandInvocation(node);
        if (!invocation) return;

        executingRef.current = true;
        setExecuting(true);
        setError('');
        closeMenus();

        try {
            const sdk = sdkRef.current || getFooSdk();
            if (typeof sdk.menu?.runMainMenuCommand !== 'function') {
                throw new Error('El SDK no expone fb.menu.runMainMenuCommand().');
            }

            const response = await sdk.menu.runMainMenuCommand(
                invocation.address,
                invocation.options
            );
            if (response?.success === false) {
                throw new Error(
                    response.error
                    || response.message
                    || response.code
                    || 'El comando de foobar2000 no se ejecutó.'
                );
            }
            await loadMainMenu();
        } catch (cause) {
            setError(cause?.message || 'No se pudo ejecutar el comando de foobar2000.');
        } finally {
            executingRef.current = false;
            setExecuting(false);
        }
    }, [closeMenus, loadMainMenu]);

    const handleRootMouseEnter = useCallback((rootId, node, button) => {
        const children = Array.isArray(node.children) ? node.children : [];
        if (activeRoot === null || activeRoot === rootId || node.type !== 'submenu' || children.length === 0) {
            return;
        }
        setActiveRoot(rootId);
        setRootMenuPosition(getRootMenuPosition(button));
        setOpenSubmenus([]);
        setSubmenuPositions({});
    }, [activeRoot]);

    const handleRootClick = useCallback((node, rootId, button) => {
        if (executingRef.current) return;
        const children = Array.isArray(node.children) ? node.children : [];
        const hasSubmenu = node.type === 'submenu' && children.length > 0;

        if (!hasSubmenu) {
            void runCommand(node);
            return;
        }

        if (activeRoot === rootId) {
            closeMenus();
            return;
        }

        setActiveRoot(rootId);
        setRootMenuPosition(getRootMenuPosition(button));
        setOpenSubmenus([]);
        setSubmenuPositions({});
    }, [activeRoot, closeMenus, runCommand]);

    const activeNode = activeRoot === null ? null : items[Number(activeRoot)];
    const activeChildren = Array.isArray(activeNode?.children) ? activeNode.children : [];

    return (
        <nav ref={menuBarRef}
            className={'foobar-menubar'
                + (contextualMenuInTitlebar && presentationMode === 'contextual' && !isDemoMode
                && !loading && items.length > 0
                    ? ' is-titlebar-contextual'
                    : '')}
            aria-label="Menú principal de foobar2000">
            {isDemoMode ? (
                <span className="foobar-menubar-note">Menú principal disponible en foobar2000</span>
            ) : (
                <>
                    <div className={'foobar-menubar-items'
                        + (presentationMode === 'contextual' ? ' is-contextual' : '')}>
                        {presentationMode === 'contextual' ? (
                            contextualMenuInTitlebar || !hostModeResolved ? null : (
                                <button ref={compactMenuButtonRef} type="button"
                                    className={'foobar-menubar-context-trigger' + (compactMenuOpen ? ' is-open' : '')}
                                    aria-haspopup="menu"
                                    aria-expanded={compactMenuOpen}
                                    aria-label="Abrir menú principal de foobar2000"
                                    data-foobar-menu-trigger="true"
                                    disabled={executing || loading || items.length === 0}
                                    onClick={(event) => toggleCompactMenu(event.currentTarget)}>
                                    <i className="fa fa-bars" aria-hidden="true" />
                                    <span>Menú</span>
                                    <i className="fa fa-angle-down" aria-hidden="true" />
                                </button>
                            )
                        ) : items.map((node, index) => {
                            if (!node || node.hidden === true || node.type === 'separator') return null;
                            const rootId = String(index);
                            const hasSubmenu = node.type === 'submenu'
                                && Array.isArray(node.children)
                                && node.children.some((child) => child && child.hidden !== true);
                            const executable = isMenuCommandExecutable(node);
                            const label = getMenuNodeLabel(node);
                            const opened = activeRoot === rootId;
                            const disabled = executing || (hasSubmenu
                                ? node.enabled === false || node.available === false
                                : !executable);

                            return (
                                <button key={rootId} type="button"
                                    className={'foobar-menubar-root-button' + (opened ? ' is-open' : '')}
                                    aria-haspopup={hasSubmenu ? 'menu' : undefined}
                                    aria-expanded={hasSubmenu ? opened : undefined}
                                    disabled={disabled}
                                    title={hasSubmenu ? 'Abrir menú ' + label : label}
                                    onMouseEnter={(event) => handleRootMouseEnter(rootId, node, event.currentTarget)}
                                    onClick={(event) => handleRootClick(node, rootId, event.currentTarget)}>
                                    {label}
                                </button>
                            );
                        })}
                    </div>
                    <div className="foobar-menubar-feedback" aria-live="polite">
                        {loading ? 'Cargando menús…' : error ? 'Menú no disponible' : ''}
                    </div>
                    {showActions && <FoobarMenuActions
                        contentView={contentView}
                        propertiesVisible={propertiesVisible}
                        onToggleProperties={onToggleProperties}
                        onExecuteAction={onExecuteAction}
                        onOpenSpotlight={onOpenSpotlight}
                    />}
                    {error && <span className="sr-only" role="status">{error}</span>}
                    {compactMenuOpen && rootMenuPosition && createPortal(
                        <div ref={rootMenuRef}
                            className="foobar-menubar-dropdown foobar-menubar-context-dropdown"
                            role="menu"
                            aria-label="Menú principal de foobar2000"
                            data-foobar-menu-popup="true"
                            style={{ left: rootMenuPosition.left, top: rootMenuPosition.top }}
                            onKeyDown={handleMenuKeyDown}>
                            <MenuEntries
                                nodes={items}
                                pathPrefix="contextual-root"
                                openSubmenus={openSubmenus}
                                submenuPositions={submenuPositions}
                                onOpenSubmenu={openSubmenu}
                                onRunCommand={runCommand}
                                onMenuKeyDown={handleMenuKeyDown}
                                executing={executing}
                            />
                        </div>,
                        document.body
                    )}
                    {activeNode && rootMenuPosition && createPortal(
                        <div ref={rootMenuRef}
                            className="foobar-menubar-dropdown"
                            role="menu"
                            aria-label={getMenuNodeLabel(activeNode)}
                            data-foobar-menu-popup="true"
                            style={{ left: rootMenuPosition.left, top: rootMenuPosition.top }}
                            onKeyDown={handleMenuKeyDown}>
                            <MenuEntries
                                nodes={activeChildren}
                                pathPrefix={'root-' + activeRoot}
                                openSubmenus={openSubmenus}
                                submenuPositions={submenuPositions}
                                onOpenSubmenu={openSubmenu}
                                onRunCommand={runCommand}
                                onMenuKeyDown={handleMenuKeyDown}
                                executing={executing}
                            />
                        </div>,
                        document.body
                    )}
                </>
            )}
            {isDemoMode && showActions && (
                <div className="foobar-menubar-actions" role="toolbar" aria-label="Acciones de CrayonShell">
                    <button id="PlaylistSpotlight" type="button"
                        className="foobar-menubar-action"
                        aria-label="Buscar en la playlist actual (Ctrl+P)"
                        title="Buscar en la playlist actual (Ctrl+P)"
                        onClick={onOpenSpotlight}>
                        <i className="fa fa-search" aria-hidden="true" />
                    </button>
                </div>
            )}
        </nav>
    );
}
