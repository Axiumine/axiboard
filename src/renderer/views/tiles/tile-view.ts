// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// --- Split panes in the Session tab, like tmux ---
// A session the Session tab shows can share it with others: a layout of panes
// (tile-layout-model.ts), kept in tileLayouts.v1 (createTileStore). Showing any
// session of a layout shows the whole layout, with that pane in focus.
//
// The layout is a .tile-root inside #terminals, so the file panel stays at the
// right and follows the pane in focus. Each pane is a .tile-pane with the
// session's own header (createTilePane: name, id, state, IDE Emulation and the
// session's buttons, ⋯ last) and its terminal container, moved into it with the
// class tile-mode. While a layout is on screen #terminal-header is hidden
// (tiles.css): it would span every pane. A session shown alone keeps it, with
// Split, Open in new window and ⋯ added to it here. The root is on screen while
// a terminal in it is .visible, so every path that hides the terminals today
// hides the layout too.
//
// Reached through one-line hooks guarded with typeof: showSession
// (terminal-manager.ts) calls syncTileLayout in its single view, launchNewSession
// (app/shell/open-session.ts) remembers launch options (session-split.ts), and sessionMenuItems
// (views/projects/menus-items.ts) adds the split items. A click in a pane gives it the focus
// without showSession, so the project page is not drawn again for each click.
//
// While the Session Overview is open its cards hold the terminals: nothing here
// moves them then, and the next showSession takes them back into their panes.
//
// mountTileTree (tile-tree.ts) draws any tree, the overview's dock (with its
// cards leaf) too, and createTilePane (tile-pane-make.ts), paintTilePaneHeader and
// disposeTilePane (tile-pane-life.ts) make, paint and end its panes. A pane's
// content is React (TilePane.tsx). The layout on screen is tile-layout-view.ts's,
// splitting and the keys tile-split.ts's, focus, re-keys and exits tile-events.ts's.
//
// This was the classic script tile-view.js. installTileView() registers its listeners; its names
// (tileState, tileStore, showing and focusing a pane, the keys...) are page globals only in the tests'
// worlds (testing/page-names/views/tiles/tile-view.ts).
//
// What it used as page globals it imports (R23). Only this module imports the app's
// functions: its parts get them through `shell` (tile-own.ts), so none of them imports
// a module that imports the tile view. The functions this module publishes call each
// other through `own`, at call time, as the classic script's callers found them
// through the page: tests replace tileViewOnScreen, tileViewBlocked, releaseTilePane,
// refreshTileView, tileStore, and session-window.js and the dock call the published ones.
import { paintSessionAgent } from '../agent-profiles/session-agent';
import { maybe } from '../../../common/maybe';
import { present } from '../../../common/present';
import { graftTile, type TileStore } from './tile-layout-model';
import { createTileStore, watchTileStore } from './tile-layout-store';
import { rekeyLaunchSpec } from '../split/launch-specs';
import type { SplitKind, SplitMenuItem, SplitSourceSession } from '../split/session-split';
import { clearNotifications } from '../../app/shell/activity';
import { setActiveSession } from '../../app/shell/core';
import { openSession, showTerminalHeader } from '../../app/shell/open-session';
import { confirmAndStopSession } from '../../app/shell/running';
import { app, el, projectWindow, sessionWindow } from '../../app/shell/state';
import { isAtBottom, fitAndScroll, platformIsMac, safeFit, showSession } from '../../terminal/terminal-manager';
import { elementOf } from '../../ui/event-target';
import type { MenuItem } from '../../ui/menu-model';
import { ICONS } from '../../ui/icons';
import { cleanDisplayName } from '../../ui/utils';
import { showContextMenu } from '../../ui/context-menu';
import { closeCommandPalette, commandPaletteOpenAt, openCommandPalette, openPromptImprover, sessionCanImprove, sessionHasCommandCatalog } from '../commands/page-calls';
import { projectHelpers } from '../projects/helpers-island';
import { sessionMenuItems } from '../projects/menus-items';
import { refreshProjectDrawers } from '../projects/drawers-render';
import { isSessionOverviewOpen } from '../overview/overview';
import { currentPanel, getFilePanelState, toggleProjectBrowser } from '../files/file-panel';
import { activeTaskView } from '../task-runner/task-runner';
import { pageGpu } from '../../terminal/terminal-gpu';
import { activeElementInPage } from '../sidebar/owner-document';
import { registerKeys } from '../../app/keymap/keymap';
import { mountTileTree, tileHasLeaf } from './tile-tree';
import { renderTilePane } from './TilePane';
import { own, neighbours, bindTileCalls, bindTileShell, type PaneHelpers, type TilePage, type TileShell } from './tile-own';
import { TILE_DOTS_MS as DOTS_MS, TILE_ICONS as ICON_SET, TILE_KEY_DIRECTIONS as KEY_DIRECTIONS, inProjectWindow, isTileId as isPaneId, tileCurrentId, tileOpen, tileSessions, tileState as state, tileSvg as svg } from './tile-state';
import type { TilePaneElement, TileState } from './tile-state';
import { createTilePane } from './tile-pane-make';
import { disposeTilePane, fillTilePane, paintTilePane, paintTilePaneHeader, paintTilePanes, releaseTilePane, resumeTilePane, tilePaneStatus } from './tile-pane-life';
import { drawTileLayout, refreshTileView, saveTileRatio, tileLayoutFor, toggleTileZoom, unmountTileView } from './tile-layout-view';
import { moveTileFocus, onTileKeydown, removeFromSplit, takeOutOfSplit, tileFocusAfter, tileKeysInLayout, tileRectOf, tileSiblingIds, tileTargetRect } from './tile-split';
import { focusTilePane, onTileProcessExited, rekeyTile } from './tile-events';

// This module's exports are declarations and `export ... from` lists: the tests' shims read them in the source
// (testing/module-shims.js).
export const TILE_DOTS_MS = DOTS_MS;
export const TILE_ICONS = ICON_SET;
export const TILE_KEY_DIRECTIONS = KEY_DIRECTIONS;
export const isTileId = isPaneId;
export const tileState: TileState = state;
export const tileSvg = svg;
export { tileCurrentId } from './tile-state';
export type { TilePaneActions, TilePaneElement } from './tile-state';
export { createTilePane } from './tile-pane-make';
export { disposeTilePane, fillTilePane, paintTilePane, paintTilePaneHeader, paintTilePanes, releaseTilePane, resumeTilePane, tilePaneStatus } from './tile-pane-life';
export { drawTileLayout, refreshTileView, saveTileRatio, tileLayoutFor, toggleTileZoom, unmountTileView } from './tile-layout-view';
export { moveTileFocus, onTileKeydown, placeTileDrop, placeTileSplit, removeFromSplit, takeOutOfSplit, tileDropTargetAt, tileFocusAfter, tileKeysInLayout, tileRectOf, tileSiblingIds, tileTargetRect } from './tile-split';
export { focusTilePane, onTileProcessExited, rekeyTile } from './tile-events';

const helpers = (): PaneHelpers => projectHelpers();

bindTileShell({
  showSession: (id) => {
    showSession(id);
  },
  openSession: (session) => openSession(session),
  overviewOpen: () => isSessionOverviewOpen(),
  setActiveSession: (...args) => setActiveSession(...args),
  clearNotifications: (...args) => clearNotifications(...args),
  showTerminalHeader: (...args) => showTerminalHeader(...args),
  helpers,
  refreshProjectDrawers: () => {
    refreshProjectDrawers();
  },
  rekeyLaunchSpec: (...args) => rekeyLaunchSpec(...args),
  filePanelState: () => getFilePanelState(),
  fitKeepingBottom: (entry) => {
    const atBottom = isAtBottom(entry.terminal);
    safeFit(entry);
    if (atBottom) entry.terminal.scrollToBottom();
  },
  fitAndScroll: (entry) => {
    fitAndScroll(entry);
  },
  toggleCommands: (button) => {
    if (commandPaletteOpenAt(button)) closeCommandPalette();
    else openCommandPalette({ anchor: button });
  },
  improvePrompt: (button) => {
    openPromptImprover({ anchor: button });
  },
  browseFiles: () => {
    toggleProjectBrowser();
  },
  stopSession: (id) => confirmAndStopSession(id),
} satisfies TileShell);

/**
 * What a window with the tile view has of it: the Session tab's layout state (a window that scopes its layouts to
 * itself, session-window.ts), the layout store and graftTile (the main window's side of the session windows,
 * host.ts). A page without the tile view has none of them (the session window goldens' pages).
 */
export function tileViewState(): { tileState: TileState; tileStore: typeof tileStore; graftTile: typeof graftTile } {
  return { tileState, tileStore, graftTile };
}

// The page variable tileStoreInstance (tileViewPageVariables gives the tests' page names an accessor bound to this one).
let tileStoreInstance: TileStore | null = null;
export function tileStore(): TileStore {
  if (!tileStoreInstance) tileStoreInstance = watchTileStore(createTileStore(localStorage), () => refreshProjectDrawers());
  return tileStoreInstance;
}

// ---- The Session tab's panes ----

export function tileViewBlocked(): boolean {
  // A project window never shows the Session tab's layout (a real window-mode check).
  return !!projectWindow() || app.gridViewActive || isSessionOverviewOpen();
}

/** The layout is what the terminal area shows. */
export function tileViewOnScreen(): boolean {
  const root = tileState.mount?.root;
  return !!root?.isConnected && !own.tileViewBlocked() && el('terminalArea').style.display !== 'none' && !!root.querySelector('.terminal-container.visible');
}

export function tileSessionOf(id: string): SplitSourceSession | null {
  return tileSessions().get(id) || tileOpen().get(id)?.session || null;
}

export function tileSessionName(session: SplitSourceSession): string {
  const titles = helpers();
  if (typeof titles.sessionTitle === 'function') return titles.sessionTitle(session);
  return cleanDisplayName(session.name || session.aiTitle || session.summary) || session.sessionId;
}

export function tileButton(className: string, title: string, icon: string, onClick: (button: HTMLButtonElement) => void): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = `tile-btn ${className}`;
  button.title = title;
  button.setAttribute('aria-label', title);
  // eslint-disable-next-line no-unsanitized/property -- an icon is the app's own SVG, written in the code: the app draws its buttons in TilePane.tsx, and only tests call this
  button.innerHTML = icon;
  button.addEventListener('click', (e) => {
    e.stopPropagation();
    onClick(button);
  });
  return button;
}

export function runTileAction(label: string, action: () => unknown): void {
  Promise.resolve()
    .then(action)
    .catch((err: unknown) => console.warn(`[tiles] ${label} failed:`, err));
}

/** A Split button's menu: what the split of session `id` starts (session-split.ts), each calling start(kind). */
export function tileSplitKindItems(id: string, start: (kind: SplitKind) => unknown): SplitMenuItem[] {
  const session = own.tileSessionOf(id);
  if (!session) return [];
  return neighbours.split.splitKindItems(session, (kind) => own.runTileAction('Split', () => start(kind)));
}

/** A pane's menu (⋯ and right click on its header): Maximize, Remove from split, then the session's own. */
export function tilePaneMenuItems(id: string): MenuItem[] {
  const session = own.tileSessionOf(id);
  return [{ label: 'Maximize', icon: TILE_ICONS.maximize(13), onClick: () => own.toggleTileZoom(id) }, { label: 'Remove from split', icon: TILE_ICONS.remove(13), onClick: () => own.removeFromSplit(id) }, { sep: true }, ...(session ? sessionMenuItems(session) : [])];
}

/** The pane of session `id`, made once: renderLeaf of the Session tab's layout. */
export function tilePaneFor(id: string): TilePaneElement {
  const existing = tileState.panes.get(id);
  if (existing) return existing;
  const pane = own.createTilePane(id, {
    split: (paneId) => own.runTileAction('Split', () => neighbours.split.splitSession(paneId, { scope: tileState.scope })),
    splitMenu: (paneId) => own.tileSplitKindItems(paneId, (kind) => neighbours.split.splitSession(paneId, { scope: tileState.scope, kind })),
    maximize: (paneId) => own.toggleTileZoom(paneId),
    remove: (paneId) => own.removeFromSplit(paneId),
    menu: (paneId) => own.tilePaneMenuItems(paneId),
    focus: (paneId, options) => own.focusTilePane(paneId, options),
    focused: (paneId) => tileState.focusedId === paneId,
    files: true,
  });
  // A pane's header drags its session to another place in the split (sessions-tab.js).
  const header = present(pane.querySelector<HTMLElement>('.tile-pane-header'), 'pane header');
  header.draggable = !neighbours.sessionsTab.sessionsTabUnavailable();
  header.addEventListener('dragstart', (e) => {
    neighbours.sessionsTab.startSessionDrag(e, pane.dataset.sessionId);
  });
  tileState.panes.set(id, pane);
  return pane;
}

/**
 * Which of a pane's buttons the session has: Commands and Improve prompt as
 * #terminal-header shows them (a live terminal, a CLI that has them), Open in
 * new window and Split unless it is archived (and not in a session's own
 * window), Stop while it runs, and whether its window is open already ("Show
 * window").
 */
export function tilePaneButtons(id: string, session: SplitSourceSession | null | undefined, status: { running: boolean }): { commands: boolean; improve: boolean; window: boolean; windowOpen: boolean; split: boolean; stop: boolean } {
  const live = tileOpen().has(id);
  // The session, when its terminal is open here.
  const inTerminal = live ? session : null;
  const kept = !!session && !session.archived;
  // In a session window the pane has no Open in new window (a real window-mode check).
  const inWindow = !!sessionWindow();
  return {
    commands: !!inTerminal && sessionHasCommandCatalog(inTerminal),
    improve: !!inTerminal && sessionCanImprove(inTerminal),
    window: kept && !inWindow,
    windowOpen: live && !!tileOpen().get(id)?.shadow,
    split: kept,
    stop: status.running,
  };
}

/** A pane's Open in new window: Show window for a session in a window of its own already, as the menus say. */
export function popOutTilePane(id: string): void {
  if (tileOpen().get(id)?.shadow) void neighbours.windows.showSessionWindow(id);
  else neighbours.windows.popOutSession(id);
}

/** A pane's dot: busy while mid-turn, else running or stopped. */
function dotOf(status: ReturnType<typeof tilePaneStatus>): 'busy' | 'running' | 'stopped' {
  if (status.busy) return 'busy';
  return status.running ? 'running' : 'stopped';
}

/** A pane's dot (busy, running, stopped), its state, id, IDE Emulation, the buttons it has, and its Maximize's state (`zoomed`). */
export function paintTilePaneState(pane: TilePaneElement, id: string, zoomed: boolean): void {
  const status = own.tilePaneStatus(id);
  const session = own.tileSessionOf(id);
  const shown = own.tilePaneButtons(id, session, status);
  // Browse files shows the panel of the session in focus: pressed while that is this one with its files open.
  const filesOpen = currentPanel.sessionId === id && !!getFilePanelState().get(id)?.explorerVisible;
  renderTilePane(pane, {
    painted: {
      dot: dotOf(status),
      running: status.running,
      label: status.label,
      statusTitle: status.ideLost ? "This session kept running while Axiboard was closed. Its diffs now show in the terminal; stop and resume it to bring Axiboard's diff view back." : '',
      id,
      ide: status.ide,
      commands: shown.commands,
      improve: shown.improve,
      window: shown.window,
      split: shown.split,
      stop: shown.stop,
      windowOpen: shown.windowOpen,
      filesOpen,
      zoomed,
    },
  });
  const name = pane.querySelector('.tile-pane-name');
  if (name?.parentElement) paintSessionAgent(name.parentElement, name, session);
}

/**
 * showSession's hook, in its single view, once the session's terminal is
 * .visible: shows the session's layout with its pane in focus, or the session
 * alone (the layout that was there goes, its terminals back to #terminals).
 */
export function syncTileLayout(id: string): void {
  if (own.tileViewBlocked()) return;
  id = own.tileCurrentId(id);
  const layout = own.tileLayoutFor(id);
  const entry = tileOpen().get(id);
  let moved = false;
  if (layout) {
    moved = own.drawTileLayout(layout, id);
  } else if (tileState.mount) {
    moved = tileState.panes.has(id);
    own.unmountTileView();
  }
  // Moving the terminal into its pane, or out of it, took the keys away from it.
  if (entry && moved && !entry.element.contains(activeElementInPage())) entry.terminal.focus();
  if (layout) pageGpu()?.touch(id);
  own.refreshTileHeaderButtons();
}

// ---- Keys: Cmd/Ctrl+Alt+Arrows move the focus between panes ----

const focusable = (element: Element): element is HTMLElement => 'focus' in element;

/** A pane was shown in front, which focuses its terminal: the keys go back where they were, outside the layout. */
export function keepTileKeysAway(away: Element | null): void {
  if (away && maybe(away.isConnected) !== false && activeElementInPage() !== away && focusable(away)) away.focus({ preventScroll: true });
}

export function newTileLayoutId(): string {
  return 'layout-' + (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : Date.now().toString(36));
}

export function isTileFocusKey(e: KeyboardEvent): boolean {
  const mod = platformIsMac() ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
  return mod && e.altKey && !e.shiftKey && !!TILE_KEY_DIRECTIONS[e.key];
}

// ---- #terminal-header: Split and Open in new window ----

export function installTileHeaderButtons(): void {
  const controls = document.getElementById('terminal-header-controls');
  if (!controls || tileState.headerSplit) return;
  const button = (id: string, title: string, icon: string, onClick: (e: Event) => void): HTMLButtonElement => {
    const el = document.createElement('button');
    el.id = id;
    el.type = 'button';
    el.title = title;
    el.setAttribute('aria-label', title);
    // eslint-disable-next-line no-unsanitized/property -- the icons given below are the app's own SVG (TILE_ICONS, ICONS)
    el.innerHTML = icon;
    el.hidden = true;
    el.addEventListener('click', onClick);
    return el;
  };
  tileState.headerSplit = button('terminal-split-btn', 'Split', TILE_ICONS.split(15), (e) => {
    if (!own.tileHeaderSession()) return;
    const id = String(app.activeSessionId);
    const items = own.tileSplitKindItems(id, (kind) => neighbours.split.splitSession(id, { scope: tileState.scope, kind }));
    if (items.length) showContextMenu(items, { anchor: elementOf(e.currentTarget) });
    else own.runTileAction('Split', () => neighbours.split.splitSession(id, { scope: tileState.scope }));
  });
  tileState.headerPopOut = button('terminal-popout-btn', 'Open in new window', ICONS.popOut(15), () => own.popOutFromHeader());
  // ⋯ last: the session's menu, with Split, Split right, Split down and the rest.
  tileState.headerMore = button('terminal-more-btn', 'More', TILE_ICONS.more(15), (e) => {
    const session = own.tileHeaderSession();
    if (session) showContextMenu(sessionMenuItems(session), { anchor: elementOf(e.currentTarget) });
  });
  const stop = document.getElementById('terminal-stop-btn');
  controls.insertBefore(tileState.headerSplit, stop || null);
  controls.insertBefore(tileState.headerPopOut, stop || null);
  controls.insertBefore(tileState.headerMore, stop ? stop.nextSibling : null);
  // A task log uses the same header: the buttons follow what it shows.
  const id = document.getElementById('terminal-header-id');
  if (id) new MutationObserver(() => own.refreshTileHeaderButtons()).observe(id, { childList: true, characterData: true, subtree: true });
  own.refreshTileHeaderButtons();
}

/** The session #terminal-header stands for, or null (a task log, nothing). */
export function tileHeaderSession(): SplitSourceSession | null {
  if (activeTaskView()) return null;
  return app.activeSessionId ? own.tileSessionOf(app.activeSessionId) : null;
}

export function refreshTileHeaderButtons(): void {
  // A project's Sessions tab: Add to split follows what the split holds (sessions-tab.js).
  neighbours.sessionsTab.refreshSessionsBar();
  if (!tileState.headerSplit) return;
  const session = own.tileHeaderSession();
  tileState.headerSplit.hidden = !session || !!session.archived;
  if (tileState.headerMore) tileState.headerMore.hidden = !session;
  const popOut = present(tileState.headerPopOut, 'Open in new window button');
  // A session window shows its sessions in a window already (session-window.js).
  popOut.hidden = !session || !!session.archived || !!sessionWindow();
  const label = own.tileHeaderSessionAway() ? 'Show window' : 'Open in new window';
  popOut.title = label;
  popOut.setAttribute('aria-label', label);
}

/** The session in #terminal-header is in a window of its own: here is its shadow (session-window-host.js). */
export function tileHeaderSessionAway(): boolean {
  return !!app.activeSessionId && !!tileOpen().get(app.activeSessionId)?.shadow;
}

/** #terminal-header's Open in new window, or Show window for a session in a window of its own already, as the menus say. */
export function popOutFromHeader(): void {
  if (!own.tileHeaderSession()) return;
  if (own.tileHeaderSessionAway()) void neighbours.windows.showSessionWindow(String(app.activeSessionId));
  else neighbours.windows.popOutSession(String(app.activeSessionId));
}

// ---- Events: re-keys, exits, busy ----

bindTileCalls({
  tileStore,
  tileCurrentId,
  mountTileTree,
  tileHasLeaf,
  tileViewBlocked,
  tileViewOnScreen,
  tileSessionOf,
  tileSessionName,
  runTileAction,
  tileSplitKindItems,
  tilePaneMenuItems,
  tilePaneFor,
  createTilePane,
  disposeTilePane,
  fillTilePane,
  paintTilePane,
  tilePaneStatus,
  tilePaneButtons,
  popOutTilePane,
  paintTilePaneState,
  paintTilePanes,
  paintTilePaneHeader,
  resumeTilePane,
  releaseTilePane,
  unmountTileView,
  tileLayoutFor,
  drawTileLayout,
  saveTileRatio,
  refreshTileView,
  focusTilePane,
  toggleTileZoom,
  tileSiblingIds,
  tileFocusAfter,
  tileKeysInLayout,
  keepTileKeysAway,
  takeOutOfSplit,
  removeFromSplit,
  newTileLayoutId,
  tileTargetRect,
  tileRectOf,
  isTileFocusKey,
  moveTileFocus,
  onTileKeydown,
  installTileHeaderButtons,
  tileHeaderSession,
  refreshTileHeaderButtons,
  tileHeaderSessionAway,
  popOutFromHeader,
  rekeyTile,
  onTileProcessExited,
} satisfies TilePage);

/** The functions the calls between them go through: a test's world replaces one by assigning its name (testing/page-names). */
export const tileViewCalls = own;

/** The module's variable, read and set by whoever resets it (the page variable tileStoreInstance of a test's world). */
export const tileViewPageVariables = {
  tileStoreInstance: {
    get: (): TileStore | null => tileStoreInstance,
    set: (next: TileStore | null): void => {
      tileStoreInstance = next;
    },
  },
};

/** What tile-view.js did when it loaded: its window.api and key listeners. */
export function installTileView(): void {
  if (typeof window === 'undefined' || !maybe(window.api) || inProjectWindow()) return;
  // Registered before the shell's own listeners (ipc.ts): what was on screen is read now,
  // and the layout changes once the shell has dealt with the event.
  const later = (fn: () => void): void => {
    setTimeout(fn, 0);
  };
  window.api.onSessionDetected((tempId, realId) => later(() => own.rekeyTile(tempId, realId)));
  window.api.onSessionForked((oldId, newId) => later(() => own.rekeyTile(oldId, newId)));
  window.api.onProcessExited((sessionId) => {
    const seen = { onScreen: own.tileViewOnScreen(), focused: tileState.focusedId === sessionId, keys: own.tileKeysInLayout() };
    later(() => own.onTileProcessExited(sessionId, seen));
  });
  window.api.onCliBusyState((sessionId) => {
    if (typeof sessionId === 'string' && tileState.panes.has(sessionId)) later(() => own.paintTilePane(sessionId));
  });
  // Added before the sidebar bridge exists, so it never heard the sidebar's window: kept that way.
  registerKeys({ id: 'tile-view', target: 'window', phase: 'capture', windows: 'this', handler: (e) => own.onTileKeydown(e) });
  document.addEventListener('DOMContentLoaded', () => own.installTileHeaderButtons(), { once: true });
}
