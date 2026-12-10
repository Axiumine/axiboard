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
// cards leaf) too, and createTilePane, paintTilePaneHeader and disposeTilePane
// make, paint and end its panes. A pane's content is React (TilePane.tsx).
//
// This was the classic script tile-view.js. installTileView() registers its listeners; its names
// (tileState, tileStore, showing and focusing a pane, the keys...) are page globals only in the tests'
// worlds (testing/page-names/views/tiles/tile-view.ts).
//
// What it used as page globals it imports (R23): the layout model, the app's
// state and elements (app/shell/state.ts), the shell's functions, the terminal
// manager's, the menus, the sessions tab, split, the session window host and the
// file panel. showSession and openSession are the shell's chains (a session
// window wraps them); the command palette and the prompt improver are
// views/commands/page-calls.ts, sessionTitle, projectForSession,
// rememberProjectSession and saveProjectsUi the project helpers' (R23g), and the
// session in front of the file panel its currentPanel.
// The functions this module also publishes call each other through `own`, at
// call time, as the classic script's callers found them through the page: tests
// replace tileViewOnScreen, tileViewBlocked, releaseTilePane, refreshTileView,
// tileStore, and session-window.js and the dock call the published ones.
//
// A pane's body is a <TerminalSlot> (TilePane.tsx) holding the session's
// existing terminal through TerminalRegistry (never a new or cloned xterm):
// fillTilePane has it take the terminal (claimTilePaneTerminal) where the
// classic script moved it, and never out of an Overview card (ov-mode);
// disposeTilePane has it give the terminal back to #terminals. The pane's own
// ResizeObserver fits it, as before (the slot does not).
import type { MouseEvent } from 'react';
import { createTileStore, graftTile, placeTile, pruneTiles, removeTile, setTileRatio, splitTile, tileIds, tileIsCards, tileIsSplit, tileNeighbor } from './tile-layout-model';
import type { TileLayout, TileNode, TileRect, TileStore } from './tile-layout-model';
import { rekeyLaunchSpec, splitKindItems, splitSession } from '../split/session-split';
import type { SplitKind, SplitMenuItem, SplitSourceSession } from '../split/session-split';
import { clearNotifications } from '../../app/shell/activity';
import { setActiveSession } from '../../app/shell/core';
import { openSession, showTerminalHeader } from '../../app/shell/open-session';
import { confirmAndStopSession } from '../../app/shell/running';
import { app, el, ideLostSessions, openSessions, projectWindow, sessionBusyState, sessionMap, sessionWindow } from '../../app/shell/state';
import { isAtBottom, fitAndScroll, platformIsMac, safeFit, showSession } from '../../terminal/terminal-manager';
import { ICONS } from '../../ui/icons';
import { cleanDisplayName } from '../../ui/utils';
import { showContextMenu } from '../../ui/context-menu';
import {
  closeCommandPalette, commandPaletteOpenAt, openCommandPalette, openPromptImprover, sessionCanImprove, sessionHasCommandCatalog,
} from '../commands/page-calls';
import { projectHelpers } from '../projects/helpers-island';
import { sessionMenuItems } from '../projects/menus-items';
import { refreshProjectDrawers } from '../projects/drawers-render';
import { isSessionOverviewOpen } from '../overview/overview';
import { popOutSession, showSessionWindow } from '../session-window/host';
import { refreshSessionsBar, sessionsTabUnavailable, startSessionDrag } from '../sessions-tab/sessions-tab';
import { currentPanel, getFilePanelState, toggleProjectBrowser } from '../files/file-panel';
import { activeTaskView } from '../task-runner/task-runner';
import { pageGpu } from '../../terminal/terminal-gpu';
import { activeElementInPage, queryAllInPage, queryInPage } from '../sidebar/owner-document';
import { registerKeys } from '../../app/keymap/keymap';
import { TILE_EDGE, TILE_GAP, mountTileTree, tileHasLeaf } from './tile-tree';
import type { TileMount } from './tile-tree';
import { claimTilePaneTerminal, mountTilePane, releaseTilePaneTerminal, renderTilePane, unmountTilePane } from './TilePane';
import type { TilePaneIcons } from './TilePane';

/** A session row, as the app shell keeps it (the fields the panes read). */
interface TileSession extends SplitSourceSession {
  name?: string;
  aiTitle?: string;
  summary?: string;
}

/** An openSessions entry (the fields the panes read). */
interface TileEntry {
  element: HTMLElement;
  terminal: { focus(): void; scrollToBottom(): void };
  session?: TileSession;
  shadow?: unknown;
  closed?: boolean;
}

/** What a pane's header and presses do (createTilePane). */
export interface TilePaneActions {
  split(id: string): unknown;
  splitMenu?(id: string): SplitMenuItem[] | null | undefined;
  maximize(id: string): unknown;
  remove(id: string): unknown;
  menu(id: string): SplitMenuItem[];
  focus(id: string, options: { focusTerminal?: boolean }): unknown;
  focused(id: string): boolean;
  files?: boolean;
}

/** A `.tile-pane` div, with the observer that fits its terminal. */
export type TilePaneElement = HTMLDivElement & { tileResize?: ResizeObserver };

/** What was on screen before an exit (onProcessExited reads it before the shell's ipc.ts deals with the event). */
interface TileSeen { onScreen: boolean; focused: boolean; keys?: boolean }

/** The layout the Session tab shows (tileState, one for the page). */
export interface TileState {
  scope: string;
  mount: TileMount | null;
  layoutId: string | null;
  tree: TileNode | null;
  focusedId: string | null;
  zoomedId: string | null;
  panes: Map<string, TilePaneElement>;
  rekeys: Map<string, string>;
  dotsTimer: ReturnType<typeof setInterval> | 0;
  headerSplit: HTMLButtonElement | null;
  headerPopOut: HTMLButtonElement | null;
  headerMore: HTMLButtonElement | null;
}

/** The project helpers (views/projects/helpers-island.ts) as the panes call them, typed with this module's sessions; a page without one has none of it. */
interface PaneHelpers {
  sessionTitle?(session: TileSession): string;
  projectForSession?(session: TileSession): { project: unknown } | null;
  rememberProjectSession?(project: unknown, id: string): void;
  saveProjectsUi?(): void;
}
const helpers = (): PaneHelpers => projectHelpers() as unknown as PaneHelpers;

// The app's open terminals and sessions (app/shell/state.ts), with the fields the panes read.
const tileOpen = (): Map<string, TileEntry> => openSessions as unknown as Map<string, TileEntry>;
const iconSet = (): Record<string, ((size?: number) => string) | undefined> => ICONS as unknown as Record<string, ((size?: number) => string) | undefined>;
const tileSessions = (): Map<string, TileSession> => sessionMap() as unknown as Map<string, TileSession>;

// showSession and openSession run their chains (their owners' hooks: a session window and the overview wrap them).
const showSessionNow = (id: string): void => { showSession(id); };
const openSessionNow = (session: TileSession): unknown => openSession(session as unknown as Parameters<typeof openSession>[0]);

/**
 * This module's own functions: every call between them goes through `own`
 * (below), at call time, so a function a test replaced is the one that runs.
 */
interface TilePage {
  tileStore: typeof tileStore;
  tileCurrentId: typeof tileCurrentId;
  mountTileTree: typeof mountTileTree;
  tileHasLeaf: typeof tileHasLeaf;
  tileViewBlocked: typeof tileViewBlocked;
  tileViewOnScreen: typeof tileViewOnScreen;
  tileSessionOf: typeof tileSessionOf;
  tileSessionName: typeof tileSessionName;
  runTileAction: typeof runTileAction;
  tileSplitKindItems: typeof tileSplitKindItems;
  tilePaneMenuItems: typeof tilePaneMenuItems;
  tilePaneFor: typeof tilePaneFor;
  createTilePane: typeof createTilePane;
  disposeTilePane: typeof disposeTilePane;
  fillTilePane: typeof fillTilePane;
  paintTilePane: typeof paintTilePane;
  tilePaneStatus: typeof tilePaneStatus;
  tilePaneButtons: typeof tilePaneButtons;
  popOutTilePane: typeof popOutTilePane;
  paintTilePaneState: typeof paintTilePaneState;
  paintTilePanes: typeof paintTilePanes;
  paintTilePaneHeader: typeof paintTilePaneHeader;
  resumeTilePane: typeof resumeTilePane;
  releaseTilePane: typeof releaseTilePane;
  unmountTileView: typeof unmountTileView;
  tileLayoutFor: typeof tileLayoutFor;
  drawTileLayout: typeof drawTileLayout;
  saveTileRatio: typeof saveTileRatio;
  refreshTileView: typeof refreshTileView;
  focusTilePane: typeof focusTilePane;
  toggleTileZoom: typeof toggleTileZoom;
  tileSiblingIds: typeof tileSiblingIds;
  tileFocusAfter: typeof tileFocusAfter;
  tileKeysInLayout: typeof tileKeysInLayout;
  keepTileKeysAway: typeof keepTileKeysAway;
  takeOutOfSplit: typeof takeOutOfSplit;
  removeFromSplit: typeof removeFromSplit;
  newTileLayoutId: typeof newTileLayoutId;
  tileTargetRect: typeof tileTargetRect;
  tileRectOf: typeof tileRectOf;
  isTileFocusKey: typeof isTileFocusKey;
  moveTileFocus: typeof moveTileFocus;
  onTileKeydown: typeof onTileKeydown;
  installTileHeaderButtons: typeof installTileHeaderButtons;
  tileHeaderSession: typeof tileHeaderSession;
  refreshTileHeaderButtons: typeof refreshTileHeaderButtons;
  tileHeaderSessionAway: typeof tileHeaderSessionAway;
  popOutFromHeader: typeof popOutFromHeader;
  rekeyTile: typeof rekeyTile;
  onTileProcessExited: typeof onTileProcessExited;
}

export const TILE_DOTS_MS = 2000; // the panes' dots and names follow the sessions at this pace

export const tileSvg = (size: number, paths: string): string => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${paths}</svg>`;
export const TILE_ICONS: Record<'split' | 'splitRight' | 'splitDown' | 'maximize' | 'remove' | 'more', (size?: number) => string> = {
  split: (s = 12) => tileSvg(s, '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M12 4v16"/><path d="M12 12h9"/>'),
  splitRight: (s = 12) => tileSvg(s, '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M12 4v16"/>'),
  splitDown: (s = 12) => tileSvg(s, '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 12h18"/>'),
  maximize: (s = 12) => tileSvg(s, '<path d="M15 3h6v6"/><path d="M9 21H3v-6"/><path d="M21 3l-7 7"/><path d="M3 21l7-7"/>'),
  remove: (s = 12) => tileSvg(s, '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>'),
  more: (s = 12) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg>`,
};

/**
 * What a window with the tile view has of it: the Session tab's layout state (a window that scopes its layouts to
 * itself, session-window.ts), the layout store and graftTile (the main window's side of the session windows,
 * host.ts). A page without the tile view has none of them (the session window goldens' pages).
 */
export function tileViewState(): { tileState: TileState; tileStore: typeof tileStore; graftTile: typeof graftTile } {
  return { tileState, tileStore, graftTile };
}

export const tileState: TileState = {
  scope: 'main', // the store's scope this window's Session tab shows (a session's window: 'window:<id>')
  mount: null, // mountTileTree's handle for the layout in #terminals
  layoutId: null,
  tree: null, // the tree drawn
  focusedId: null,
  zoomedId: null, // the pane that fills the layout (Maximize)
  panes: new Map(), // session id -> its .tile-pane
  rekeys: new Map(), // an id that was re-keyed -> its new id, for launches that end after it
  dotsTimer: 0,
  headerSplit: null,
  headerPopOut: null,
  headerMore: null,
};

// The page variable tileStoreInstance (tileViewPageVariables gives the tests' page names an accessor bound to this one).
let tileStoreInstance: TileStore | null = null;
export function tileStore(): TileStore {
  if (!tileStoreInstance) tileStoreInstance = createTileStore(localStorage);
  return tileStoreInstance;
}

export const isTileId = (id: unknown): id is string => typeof id === 'string' && id !== '';

/** The id a session has now: a launch that ends after its re-key still finds it. */
export function tileCurrentId(id: string): string {
  for (let hops = 0; hops < 8 && tileState.rekeys.has(id); hops++) id = tileState.rekeys.get(id) as string;
  return id;
}

// ---- The Session tab's panes ----

export function tileViewBlocked(): boolean {
  // A project window never shows the Session tab's layout (a real window-mode check).
  return !!projectWindow()
    || app.gridViewActive
    || !!isSessionOverviewOpen();
}

/** The layout is what the terminal area shows. */
export function tileViewOnScreen(): boolean {
  const root = tileState.mount?.root;
  return !!root?.isConnected && !own.tileViewBlocked() && el('terminalArea').style.display !== 'none'
    && !!root?.querySelector('.terminal-container.visible');
}

export function tileSessionOf(id: string): TileSession | null {
  return tileSessions().get(id) || tileOpen().get(id)?.session || null;
}

export function tileSessionName(session: TileSession): string {
  if (typeof helpers().sessionTitle === 'function') return helpers().sessionTitle!(session);
  return cleanDisplayName(session.name || session.aiTitle || session.summary) || session.sessionId;
}

export function tileButton(className: string, title: string, icon: string, onClick: (button: HTMLButtonElement) => void): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = `tile-btn ${className}`;
  button.title = title;
  button.setAttribute('aria-label', title);
  button.innerHTML = icon;
  button.addEventListener('click', e => { e.stopPropagation(); onClick(button); });
  return button;
}

export function runTileAction(label: string, action: () => unknown): void {
  Promise.resolve().then(action).catch(err => console.warn(`[tiles] ${label} failed:`, err));
}

/** A Split button's menu: what the split of session `id` starts (session-split.ts), each calling start(kind). */
export function tileSplitKindItems(id: string, start: (kind: SplitKind) => unknown): SplitMenuItem[] {
  const session = own.tileSessionOf(id);
  if (!session) return [];
  return splitKindItems(session, kind => own.runTileAction('Split', () => start(kind)));
}

/** A pane's menu (⋯ and right click on its header): Maximize, Remove from split, then the session's own. */
export function tilePaneMenuItems(id: string): SplitMenuItem[] {
  const session = own.tileSessionOf(id);
  return [
    { label: 'Maximize', icon: TILE_ICONS.maximize(13), onClick: () => own.toggleTileZoom(id) },
    { label: 'Remove from split', icon: TILE_ICONS.remove(13), onClick: () => own.removeFromSplit(id) },
    { sep: true },
    ...(session ? sessionMenuItems(session as never) as SplitMenuItem[] : []),
  ];
}

/** The pane of session `id`, made once: renderLeaf of the Session tab's layout. */
export function tilePaneFor(id: string): TilePaneElement {
  const existing = tileState.panes.get(id);
  if (existing) return existing;
  const pane = own.createTilePane(id, {
    split: paneId => own.runTileAction('Split', () => splitSession(paneId, { scope: tileState.scope })),
    splitMenu: paneId => own.tileSplitKindItems(paneId, kind => splitSession(paneId, { scope: tileState.scope, kind })),
    maximize: paneId => own.toggleTileZoom(paneId),
    remove: paneId => own.removeFromSplit(paneId),
    menu: paneId => own.tilePaneMenuItems(paneId),
    focus: (paneId, options) => own.focusTilePane(paneId, options),
    focused: paneId => tileState.focusedId === paneId,
    files: true,
  });
  // A pane's header drags its session to another place in the split (sessions-tab.js).
  const header = pane.querySelector('.tile-pane-header') as HTMLElement;
  header.draggable = !sessionsTabUnavailable();
  header.addEventListener('dragstart', e => {
    startSessionDrag(e, pane.dataset.sessionId);
  });
  tileState.panes.set(id, pane);
  return pane;
}

/**
 * A pane for session `id`: its header over a body that takes the session's
 * terminal container and fits it once per frame, whatever resized it. The
 * header is the session's own, as #terminal-header is for a session shown
 * alone: dot, name, id, its state in words and IDE Emulation, then buttons that
 * are always there: Commands and Improve prompt (in a project's Sessions tab
 * they are in the tab's bar instead, sessions-tab.js), Browse files (with
 * actions.files), Open in new window, Split, Maximize, Remove from split, Stop
 * and ⋯ last. Which of them show follows the session (paintTilePaneState).
 *
 * `actions` says what the header and the presses do: split, maximize and
 * remove (id), menu (id: the items of ⋯ and of the right click), focus (id, {
 * focusTerminal }: true when it did) and focused (id: whether it has the focus
 * already). Each gets the pane's id as it is then (a re-keyed pane keeps its
 * element). The Session tab's panes, and the Session Overview's docked ones
 * (session-overview-dock.js).
 *
 * The pane div and its listeners (a press, the focus moving into it, the
 * resize observer) are made here; its content, the header and the body, is
 * React (TilePane.tsx), mounted into the div before this returns.
 */
export function createTilePane(id: string, actions: TilePaneActions): TilePaneElement {
  const pane = document.createElement('div') as TilePaneElement;
  pane.className = 'tile-pane';
  pane.dataset.sessionId = id;
  const paneId = (): string => pane.dataset.sessionId as string;
  const header = (): HTMLElement => pane.querySelector('.tile-pane-header') as HTMLElement;
  const icon = (name: string, size: number): string => (typeof iconSet()[name] === 'function' ? (iconSet()[name] as (size?: number) => string)(size) : '');
  // A button that works on the session takes it into focus first, as a click in the pane does.
  const onSession = (run: (sid: string, button: HTMLButtonElement) => void) => (button: HTMLButtonElement): void => {
    actions.focus(paneId(), { focusTerminal: false });
    if (actions.focused(paneId())) run(paneId(), button);
  };

  // A press in a pane gives it the focus; on the header the terminal keeps the keys.
  // A header that drags its session (the Session tab's) cannot stop the press:
  // that would stop the drag too. Its terminal takes the keys on the click instead.
  pane.addEventListener('mousedown', e => {
    const target = e.target as Element;
    if (e.button !== 0 || target.closest('button')) return;
    const onHeader = !!target.closest('.tile-pane-header');
    const dragging = onHeader && header().draggable;
    if (onHeader && !dragging) e.preventDefault();
    actions.focus(paneId(), { focusTerminal: onHeader && !dragging });
  }, true);
  // Typing into a pane's terminal (Tab, a click xterm took first) makes it the one in focus.
  pane.addEventListener('focusin', e => {
    if ((e.target as Element).classList?.contains('xterm-helper-textarea') && !actions.focused(paneId())) {
      actions.focus(paneId(), { focusTerminal: false });
    }
  });

  const icons: TilePaneIcons = {
    commands: icon('commands', 13),
    improve: icon('sparkle', 13),
    files: icon('folderSearch', 13),
    window: icon('popOut', 12),
    split: TILE_ICONS.split(12),
    max: TILE_ICONS.maximize(12),
    remove: TILE_ICONS.remove(12),
    stop: '<svg width="10" height="10" viewBox="0 0 12 12" fill="currentColor"><rect x="2" y="2" width="8" height="8" rx="1"/></svg>',
    more: TILE_ICONS.more(12),
  };
  mountTilePane(pane, {
    icons,
    filesHidden: !actions.files,
    handlers: {
      commands: onSession((sid, button) => {
        if (commandPaletteOpenAt(button)) closeCommandPalette();
        else openCommandPalette({ anchor: button });
      }),
      improve: onSession((sid, button) => {
        openPromptImprover({ anchor: button });
      }),
      files: onSession(() => {
        toggleProjectBrowser();
        own.paintTilePaneState(pane, paneId(), (pane.querySelector('.tile-btn-max') as HTMLElement).classList.contains('active'));
      }),
      window: () => own.popOutTilePane(paneId()),
      split: button => {
        // What the split starts (session-split.ts splitKindItems), or straight away without that menu.
        const items = typeof actions.splitMenu === 'function' ? actions.splitMenu(paneId()) : null;
        if (items?.length) showContextMenu(items, { anchor: button });
        else actions.split(paneId());
      },
      max: () => actions.maximize(paneId()),
      remove: () => actions.remove(paneId()),
      stop: () => {
        own.runTileAction('Stop', () => confirmAndStopSession(paneId()));
      },
      more: button => showContextMenu(actions.menu(paneId()), { anchor: button }),
      resume: button => own.resumeTilePane(paneId(), button),
      headerClick: (e: MouseEvent<HTMLElement>) => {
        if (!e.currentTarget.draggable || e.button !== 0 || (e.target as Element).closest('button')) return;
        actions.focus(paneId(), { focusTerminal: true });
      },
      headerDoubleClick: (e: MouseEvent<HTMLElement>) => {
        if (!(e.target as Element).closest('button')) actions.maximize(paneId());
      },
      headerContextMenu: (e: MouseEvent<HTMLElement>) => {
        e.preventDefault();
        showContextMenu(actions.menu(paneId()), { x: e.clientX, y: e.clientY });
      },
    },
  });

  // One fit per frame for the pane's terminal, whatever resized it.
  const body = pane.querySelector('.tile-pane-body') as HTMLElement;
  let frame = 0;
  pane.tileResize = new ResizeObserver(records => {
    const box = records[records.length - 1]?.contentRect;
    if (!box || box.width <= 0 || box.height <= 0 || frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      const entry = tileOpen().get(paneId());
      if (!entry?.element?.isConnected || entry.element.parentNode !== body) return;
      try {
        const atBottom = isAtBottom(entry.terminal as unknown as Parameters<typeof isAtBottom>[0]);
        safeFit(entry as unknown as Parameters<typeof safeFit>[0]);
        if (atBottom) entry.terminal.scrollToBottom();
      } catch {}
    });
  });
  pane.tileResize.observe(body);
  return pane;
}

/**
 * The end of a pane createTilePane made: its observer stops, its terminal (if
 * still in it) goes back to #terminals as it is (still running, still .visible
 * and fitted again if it was), and the pane leaves the page.
 */
export function disposeTilePane(pane: TilePaneElement): void {
  pane.tileResize?.disconnect();
  const container = pane.querySelector('.tile-pane-body > .terminal-container') as HTMLElement | null;
  if (container) {
    container.classList.remove('tile-mode');
    releaseTilePaneTerminal(pane, el('terminalsEl'));
    const entry = tileOpen().get(pane.dataset.sessionId as string);
    if (entry && entry.element === container && container.classList.contains('visible')) fitAndScroll(entry as unknown as Parameters<typeof fitAndScroll>[0]);
  }
  pane.remove();
  // The terminal is out of the body by now: only React's own header and body go.
  unmountTilePane(pane);
}

/** A pane takes its session's terminal (back), or says it is stopped with Resume. */
export function fillTilePane(id: string): boolean {
  const pane = tileState.panes.get(id);
  if (!pane) return false;
  const session = own.tileSessionOf(id);
  const entry = tileOpen().get(id);
  const body = pane.querySelector('.tile-pane-body') as HTMLElement;
  // The name, and the stopped state ("state · Resume") when a terminal that left leaves the pane to it.
  renderTilePane(pane, { name: session ? own.tileSessionName(session) : id, stopped: !entry });
  let moved = false;
  if (entry) {
    const container = entry.element;
    if (container.parentNode !== body && !container.classList.contains('ov-mode')) {
      claimTilePaneTerminal(pane, id);
      moved = true;
    }
    container.classList.add('tile-mode');
  }
  pane.classList.toggle('tile-pane-closed', !entry);
  own.paintTilePane(id);
  return moved;
}

export function paintTilePane(id: string): void {
  const pane = tileState.panes.get(id);
  if (pane) own.paintTilePaneState(pane, id, tileState.zoomedId === id);
}

/**
 * What a pane's header says of session `id`: running, busy (mid-turn), whether
 * it lost its IDE server (it kept running while the app was closed: "Running ·
 * IDE off", as #terminal-header says), whether IDE Emulation is on, and the
 * state in words.
 */
export function tilePaneStatus(id: string): { running: boolean; busy: boolean; ideLost: boolean; ide: boolean; label: string } {
  const running = app.activePtyIds.has(id);
  const busy = running && sessionBusyState.get(id) === true;
  const ideLost = running && ideLostSessions.has(id);
  const ide = !!getFilePanelState().get(id)?.mcpActive;
  return { running, busy, ideLost, ide, label: running ? (ideLost ? 'Running · IDE off' : 'Running') : 'Stopped' };
}

/**
 * Which of a pane's buttons the session has: Commands and Improve prompt as
 * #terminal-header shows them (a live terminal, a CLI that has them), Open in
 * new window and Split unless it is archived (and not in a session's own
 * window), Stop while it runs, and whether its window is open already ("Show
 * window").
 */
export function tilePaneButtons(
  id: string,
  session: TileSession | null | undefined,
  status: { running: boolean },
): { commands: boolean; improve: boolean; window: boolean; windowOpen: boolean; split: boolean; stop: boolean } {
  const live = tileOpen().has(id);
  const archived = !!session?.archived;
  // In a session window the pane has no Open in new window (a real window-mode check).
  const inWindow = !!sessionWindow();
  return {
    commands: live && !!session && sessionHasCommandCatalog(session),
    improve: live && !!session && sessionCanImprove(session),
    window: !!session && !archived && !inWindow,
    windowOpen: live && !!tileOpen().get(id)?.shadow,
    split: !!session && !archived,
    stop: status.running,
  };
}

/** A pane's Open in new window: Show window for a session in a window of its own already, as the menus say. */
export function popOutTilePane(id: string): void {
  if (tileOpen().get(id)?.shadow) showSessionWindow(id);
  else popOutSession(id);
}

/** A pane's dot (busy, running, stopped), its state, id, IDE Emulation, the buttons it has, and its Maximize's state (`zoomed`). */
export function paintTilePaneState(pane: TilePaneElement, id: string, zoomed: boolean): void {
  const status = own.tilePaneStatus(id);
  const session = own.tileSessionOf(id);
  const shown = own.tilePaneButtons(id, session, status);
  // Browse files shows the panel of the session in focus: pressed while that is this one with its files open.
  const filesOpen = currentPanel.sessionId === id
    && !!getFilePanelState().get(id)?.explorerVisible;
  renderTilePane(pane, {
    painted: {
      dot: status.busy ? 'busy' : status.running ? 'running' : 'stopped',
      running: status.running,
      label: status.label,
      statusTitle: status.ideLost
        ? 'This session kept running while Axiboard was closed. Its diffs now show in the terminal; stop and resume it to bring Axiboard\'s diff view back.'
        : '',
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
}

export function paintTilePanes(): void {
  for (const [id, pane] of tileState.panes) own.paintTilePaneHeader(pane, id, tileState.zoomedId === id);
}

/** A pane's header as its session is now: its name (once the session is known), then paintTilePaneState. */
export function paintTilePaneHeader(pane: TilePaneElement, id: string, zoomed: boolean): void {
  const session = own.tileSessionOf(id);
  if (session) renderTilePane(pane, { name: own.tileSessionName(session) });
  own.paintTilePaneState(pane, id, zoomed);
}

export function resumeTilePane(id: string, button?: HTMLButtonElement | null): void {
  const session = own.tileSessionOf(id);
  if (!session) return;
  if (button) button.disabled = true;
  // openSession ends with showSession, which brings the layout back with this pane in focus.
  Promise.resolve()
    .then(() => openSessionNow(session))
    .catch(err => console.warn(`[tiles] Could not resume the session ${id}:`, err))
    .finally(() => { if (button) button.disabled = false; });
}

/** A pane of the Session tab leaves; its terminal keeps running (disposeTilePane). */
export function releaseTilePane(id: string): void {
  const pane = tileState.panes.get(id);
  if (!pane) return;
  tileState.panes.delete(id);
  own.disposeTilePane(pane);
}

export function unmountTileView(): void {
  for (const id of [...tileState.panes.keys()]) own.releaseTilePane(id);
  tileState.mount?.destroy();
  tileState.mount = null;
  tileState.layoutId = null;
  tileState.tree = null;
  tileState.focusedId = null;
  tileState.zoomedId = null;
  clearInterval(tileState.dotsTimer || undefined);
  tileState.dotsTimer = 0;
}

/** Archived or unknown sessions leave a layout when it mounts; it may not survive that. */
export function tileLayoutFor(id: unknown): TileLayout | null {
  if (!isTileId(id)) return null;
  const store = own.tileStore();
  const layout = store.layoutOf(id, tileState.scope);
  if (!layout) return null;
  const known = (sid: string): boolean => {
    const session = own.tileSessionOf(sid);
    return !!session && !session.archived;
  };
  const tree = pruneTiles(layout.tree, known);
  if (tileIds(tree).length === tileIds(layout.tree).length) return layout;
  store.set(layout.id, tree, tileState.scope);
  return store.layoutOf(id, tileState.scope);
}

/** Draws a layout in #terminals (made the first time, updated after), `focusId` in focus. */
export function drawTileLayout(layout: TileLayout, focusId: string): boolean {
  const ids = tileIds(layout.tree);
  if (tileState.zoomedId && !ids.includes(tileState.zoomedId)) tileState.zoomedId = null;
  for (const id of [...tileState.panes.keys()]) if (!ids.includes(id)) own.releaseTilePane(id);
  const options = { focusedId: focusId, zoomedId: tileState.zoomedId };
  if (tileState.mount?.root.isConnected) {
    tileState.mount.update(layout.tree, options);
  } else {
    tileState.mount?.destroy();
    tileState.mount = own.mountTileTree(el('terminalsEl'), layout.tree, {
      ...options,
      renderLeaf: id => own.tilePaneFor(id),
      onRatio: (path, ratio) => own.saveTileRatio(path, ratio),
    });
  }
  tileState.layoutId = layout.id;
  tileState.tree = layout.tree;
  tileState.focusedId = focusId;
  let moved = false;
  for (const id of ids) moved = own.fillTilePane(id) || moved;
  if (!tileState.dotsTimer) tileState.dotsTimer = setInterval(() => own.paintTilePanes(), TILE_DOTS_MS);
  return moved;
}

export function saveTileRatio(path: string[], ratio: number): void {
  const store = own.tileStore();
  const layout = store.all().find(l => l.id === tileState.layoutId);
  if (!layout) return;
  const tree = setTileRatio(layout.tree, path, ratio);
  store.set(layout.id, tree, layout.scope);
  tileState.tree = tree;
}

/** Draws the layout on screen again from the store (a pane left, a session stopped). */
export function refreshTileView(): void {
  if (!tileState.mount || own.tileViewBlocked()) return;
  const layout = own.tileStore().all().find(l => l.id === tileState.layoutId);
  if (!layout) { own.unmountTileView(); own.refreshTileHeaderButtons(); return; }
  const ids = tileIds(layout.tree);
  const focus = ids.includes(tileState.focusedId as string) ? tileState.focusedId : ids.find(id => tileOpen().has(id)) || ids[0];
  own.drawTileLayout(layout, focus as string);
  own.refreshTileHeaderButtons();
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
  if (layout) gpu()?.touch(id);
  own.refreshTileHeaderButtons();
}

/** The page's WebGL budget (terminal-gpu.ts), read now. */
function gpu(): { touch(id: string): void } | undefined {
  return pageGpu();
}

/**
 * The pane of `id` takes the focus without showSession: #terminal-header, the
 * file panel (setActiveSession switches it), the sidebar's row and the
 * project's remembered session follow it; the project page is not drawn again.
 * A pane with no live terminal cannot take it. True when it did.
 */
export function focusTilePane(id: string, { focusTerminal = true }: { focusTerminal?: boolean } = {}): boolean {
  id = own.tileCurrentId(id);
  const entry = tileOpen().get(id);
  if (!entry || !tileState.panes.has(id) || own.tileViewBlocked()) return false;
  if (app.activeSessionId !== id) {
    // The layout stays on screen: the .visible terminal is the one in focus.
    const shown = [...tileState.panes.values()]
      .map(pane => pane.querySelector('.tile-pane-body > .terminal-container.visible')).find(Boolean);
    if (shown) {
      shown.classList.remove('visible');
      entry.element.classList.add('visible');
    }
    setActiveSession(id);
    clearNotifications(id);
    queryAllInPage('.session-item.active').forEach(el => el.classList.remove('active'));
    queryInPage(`.session-item[data-session-id="${CSS.escape(id)}"]`)?.classList.add('active');
    const session = own.tileSessionOf(id) || (entry.session as TileSession);
    showTerminalHeader(session);
    const info = typeof helpers().projectForSession === 'function' ? helpers().projectForSession!(session) : null;
    if (info && typeof helpers().rememberProjectSession === 'function') {
      helpers().rememberProjectSession!(info.project, id);
      if (typeof helpers().saveProjectsUi === 'function') helpers().saveProjectsUi!();
    }
    refreshProjectDrawers();
  }
  tileState.focusedId = id;
  tileState.mount?.update(tileState.tree, { focusedId: id, zoomedId: tileState.zoomedId });
  gpu()?.touch(id);
  own.refreshTileHeaderButtons();
  // Browse files is pressed for the pane in focus only.
  own.paintTilePanes();
  if (focusTerminal) entry.terminal.focus();
  return true;
}

/** Maximize: the pane fills the layout (tmux's zoom), again to put it back. */
export function toggleTileZoom(id: string): boolean {
  id = own.tileCurrentId(id);
  if (!tileState.mount || !tileState.panes.has(id) || own.tileViewBlocked()) return false;
  tileState.zoomedId = tileState.zoomedId === id ? null : id;
  tileState.mount.update(tileState.tree, { focusedId: tileState.focusedId, zoomedId: tileState.zoomedId });
  for (const paneId of tileState.panes.keys()) own.paintTilePane(paneId);
  if (tileState.zoomedId) own.focusTilePane(id);
  return true;
}

/** The ids of the subtree beside session `id` (the one that takes its place when it leaves). */
export function tileSiblingIds(node: TileNode | null | undefined, id: string): string[] {
  if (!tileIsSplit(node)) return [];
  if (!tileIsSplit(node.a) && !tileIsCards(node.a) && node.a.session === id) return tileIds(node.b);
  if (!tileIsSplit(node.b) && !tileIsCards(node.b) && node.b.session === id) return tileIds(node.a);
  return [...own.tileSiblingIds(node.a, id), ...own.tileSiblingIds(node.b, id)];
}

/** The live pane that takes the focus when `id` leaves or stops: beside it first. */
export function tileFocusAfter(tree: TileNode | null | undefined, id: string): string | null {
  const live = (sid: string): boolean => sid !== id && tileOpen().has(sid);
  return own.tileSiblingIds(tree, id).find(live) || tileIds(tree).find(live) || null;
}

/**
 * Where the keys are: in the layout, or nowhere (the page's body). Only then
 * may a change the user did not make in it (a pane that ended on its own) move
 * them to a pane: typing in the file panel, a search field or a dialog goes on
 * there.
 */
export function tileKeysInLayout(): boolean {
  const active = activeElementInPage();
  return !active || active === document.body || !!tileState.mount?.root?.contains(active);
}

/** A pane was shown in front, which focuses its terminal: the keys go back where they were, outside the layout. */
export function keepTileKeysAway(away: Element | null): void {
  if (away && away.isConnected !== false && activeElementInPage() !== away) (away as HTMLElement).focus({ preventScroll: true });
}

/**
 * Takes session `id` out of its layout; the session keeps running. A layout
 * left with one session goes, and that session shows alone. `seen` is what was
 * on screen before (an exit is handled once the terminal is already gone),
 * and whether the keys were in the layout (`keys`, tileKeysInLayout).
 */
export function takeOutOfSplit(id: string, { onScreen, focused, keys = true }: TileSeen): boolean {
  id = own.tileCurrentId(id);
  const store = own.tileStore();
  const layout = store.layoutOf(id, tileState.scope);
  if (!layout) return false;
  const next = focused ? own.tileFocusAfter(layout.tree, id) : null;
  store.set(layout.id, removeTile(layout.tree, id), tileState.scope);
  if (tileState.layoutId !== layout.id || own.tileViewBlocked()) return true;
  if (tileState.zoomedId === id) tileState.zoomedId = null;
  own.releaseTilePane(id);
  // The pane beside it takes the focus; with none live, the session itself stays in sight, alone.
  const away = keys ? null : activeElementInPage();
  if (onScreen && next) {
    showSessionNow(next);
    own.keepTileKeysAway(away);
    return true;
  }
  own.refreshTileView();
  if (onScreen && keys && app.activeSessionId) tileOpen().get(app.activeSessionId)?.terminal.focus();
  return true;
}

/** "Remove from split": the session leaves the layout and keeps running. */
export function removeFromSplit(id: string): boolean {
  return own.takeOutOfSplit(id, { onScreen: own.tileViewOnScreen(), focused: tileState.focusedId === own.tileCurrentId(id) });
}

export function newTileLayoutId(): string {
  return 'layout-' + (typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36));
}

/** The rect a split of `id` halves: its pane's, or its terminal's when it is shown alone. */
export function tileTargetRect(id: string): TileRect | undefined {
  return own.tileRectOf(tileState.panes.get(id) || tileOpen().get(id)?.element);
}

/** An element's rect on screen, as the model takes it; undefined while it is not laid out. */
export function tileRectOf(el: Element | null | undefined): TileRect | undefined {
  const box = el?.isConnected ? el.getBoundingClientRect() : null;
  return box && box.width > 0 && box.height > 0 ? { x: box.left, y: box.top, width: box.width, height: box.height } : undefined;
}

/**
 * splitSession's default place: the new session goes beside `targetId` in its
 * layout of `scope` (one is made for a session shown alone), then takes the
 * focus, as any session started from here does.
 */
export function placeTileSplit(
  targetId: string,
  newId: string,
  { direction = 'auto', scope = tileState.scope }: { direction?: string; scope?: string } = {},
): boolean {
  targetId = own.tileCurrentId(targetId);
  newId = own.tileCurrentId(newId);
  if (!isTileId(targetId) || !isTileId(newId) || targetId === newId) return false;
  const store = own.tileStore();
  const layout = store.layoutOf(targetId, scope);
  const tree = splitTile(layout ? layout.tree : { session: targetId }, targetId, newId, { rect: own.tileTargetRect(targetId), direction });
  store.set(layout ? layout.id : own.newTileLayoutId(), tree, scope);
  if (scope !== tileState.scope) return true;
  if (layout && layout.id === tileState.layoutId) tileState.zoomedId = null;
  showSessionNow(newId);
  return true;
}

/**
 * A session dropped on a side of `targetId` (drag and drop, sessions-tab.js):
 * it takes that half of the target's pane, in the target's layout of this
 * window (one is made for a session shown alone). One already in the layout
 * moves there; one in another layout leaves it (the store keeps a session in
 * one layout per scope). Then it takes the focus. True when it was placed.
 */
export function placeTileDrop(targetId: string, id: string, side: string): boolean {
  targetId = own.tileCurrentId(targetId);
  id = own.tileCurrentId(id);
  if (!isTileId(targetId) || !isTileId(id) || targetId === id || own.tileViewBlocked()) return false;
  const store = own.tileStore();
  const layout = store.layoutOf(targetId, tileState.scope);
  const before = layout ? layout.tree : { session: targetId };
  const tree = placeTile(before, targetId, id, side);
  if (!tree || JSON.stringify(tree) === JSON.stringify(before)) return false;
  store.set(layout ? layout.id : own.newTileLayoutId(), tree, tileState.scope);
  tileState.zoomedId = null;
  showSessionNow(id);
  return true;
}

/** Where a drag over the terminals would drop: the pane (or the session shown alone) under the point, and its rect. */
export function tileDropTargetAt(element: Element): { id: string; rect: TileRect | undefined } | null {
  if (own.tileViewBlocked() || !el('terminalsEl').contains(element)) return null;
  const pane = element.closest('.tile-pane') as HTMLElement | null;
  if (pane && tileState.mount?.root.contains(pane) && !pane.hidden) {
    return { id: own.tileCurrentId(pane.dataset.sessionId as string), rect: own.tileRectOf(pane) };
  }
  if (own.tileViewOnScreen() || !app.activeSessionId) return null;
  const entry = tileOpen().get(app.activeSessionId);
  const container = entry?.element;
  if (!container?.classList.contains('visible') || container.parentNode !== el('terminalsEl')) return null;
  return { id: app.activeSessionId, rect: own.tileRectOf(container) };
}

// ---- Keys: Cmd/Ctrl+Alt+Arrows move the focus between panes ----

export const TILE_KEY_DIRECTIONS: Record<string, string> = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' };

export function isTileFocusKey(e: KeyboardEvent): boolean {
  const mod = platformIsMac() ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
  return mod && e.altKey && !e.shiftKey && !!TILE_KEY_DIRECTIONS[e.key];
}

/** The next live pane that way; stopped panes are passed over. */
export function moveTileFocus(dir: string): boolean {
  if (!tileState.tree || !tileState.focusedId) return false;
  if (tileState.zoomedId) own.toggleTileZoom(tileState.zoomedId);
  const whole = { x: 0, y: 0, width: 100, height: 100 };
  let from = tileState.focusedId;
  for (let step = 0; step < tileState.panes.size; step++) {
    const next = tileNeighbor(tileState.tree, whole, from, dir);
    if (!next) return false;
    if (tileOpen().has(next)) return own.focusTilePane(next);
    from = next;
  }
  return false;
}

export function onTileKeydown(e: KeyboardEvent): void {
  if (!own.isTileFocusKey(e) || !own.tileViewOnScreen()) return;
  // Only from the layout itself (or nowhere in particular), not from an editor beside it.
  if (e.target !== document.body && !(tileState.mount as TileMount).root.contains(e.target as Node)) return;
  e.preventDefault();
  e.stopPropagation();
  own.moveTileFocus(TILE_KEY_DIRECTIONS[e.key] as string);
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
    el.innerHTML = icon;
    el.hidden = true;
    el.addEventListener('click', onClick);
    return el;
  };
  tileState.headerSplit = button('terminal-split-btn', 'Split', TILE_ICONS.split(15), e => {
    if (!own.tileHeaderSession()) return;
    const id = app.activeSessionId as string;
    const items = own.tileSplitKindItems(id, kind => splitSession(id, { scope: tileState.scope, kind }));
    if (items.length) showContextMenu(items, { anchor: e.currentTarget as Element });
    else own.runTileAction('Split', () => splitSession(id, { scope: tileState.scope }));
  });
  tileState.headerPopOut = button('terminal-popout-btn', 'Open in new window', (iconSet().popOut as (size?: number) => string)(15), () => own.popOutFromHeader());
  // ⋯ last: the session's menu, with Split, Split right, Split down and the rest.
  tileState.headerMore = button('terminal-more-btn', 'More', TILE_ICONS.more(15), e => {
    const session = own.tileHeaderSession();
    if (session) showContextMenu(sessionMenuItems(session as never), { anchor: e.currentTarget as Element });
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
export function tileHeaderSession(): TileSession | null {
  if (activeTaskView()) return null;
  return app.activeSessionId ? own.tileSessionOf(app.activeSessionId) : null;
}

export function refreshTileHeaderButtons(): void {
  // A project's Sessions tab: Add to split follows what the split holds (sessions-tab.js).
  refreshSessionsBar();
  if (!tileState.headerSplit) return;
  const session = own.tileHeaderSession();
  tileState.headerSplit.hidden = !session || !!session.archived;
  if (tileState.headerMore) tileState.headerMore.hidden = !session;
  const popOut = tileState.headerPopOut as HTMLButtonElement;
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
  if (own.tileHeaderSessionAway()) showSessionWindow(app.activeSessionId as string);
  else popOutSession(app.activeSessionId as string);
}

// ---- Events: re-keys, exits, busy ----

/** Codex's real id, or a fork's: the layouts, the launch spec and the pane follow it. */
export function rekeyTile(oldId: unknown, newId: unknown): void {
  if (!isTileId(oldId) || !isTileId(newId) || oldId === newId) return;
  tileState.rekeys.set(oldId, newId);
  while (tileState.rekeys.size > 50) tileState.rekeys.delete(tileState.rekeys.keys().next().value as string);
  own.tileStore().rekey(oldId, newId);
  rekeyLaunchSpec(oldId, newId);
  const pane = tileState.panes.get(oldId);
  if (pane && !tileState.panes.has(newId)) {
    tileState.panes.delete(oldId);
    tileState.panes.set(newId, pane);
    pane.dataset.sessionId = newId;
  }
  if (tileState.focusedId === oldId) tileState.focusedId = newId;
  if (tileState.zoomedId === oldId) tileState.zoomedId = newId;
  if (tileState.tree && own.tileHasLeaf(tileState.tree, oldId)) own.refreshTileView();
  // The shell (ipc.ts) writes the new id into #terminal-header even when another pane has the focus.
  if (app.activeSessionId !== newId && app.activeSessionId && tileState.panes.has(app.activeSessionId) && own.tileViewOnScreen()) {
    const active = own.tileSessionOf(app.activeSessionId);
    if (active) showTerminalHeader(active);
  }
  own.refreshTileHeaderButtons();
}

/**
 * After the shell (ipc.ts) has handled the exit: a plain terminal, or a session that never
 * started (both gone from sessionMap), leaves its pane and the pane beside it
 * takes the space. A stopped CLI keeps its pane as "Stopped · Resume"; one that
 * died keeps its terminal behind the exit banner. When the pane was the one in
 * focus on screen, the live pane beside it takes the focus; the keys go to it
 * only when they were in the layout, or nowhere (seen.keys).
 */
export function onTileProcessExited(id: unknown, seen: TileSeen): void {
  if (!isTileId(id)) return;
  if (!tileSessions().has(id)) {
    own.takeOutOfSplit(id, seen);
    // Gone for good: out of the layouts of every scope too (a session's window).
    own.tileStore().forget(id);
    return;
  }
  const layout = own.tileStore().layoutOf(id, tileState.scope);
  if (!layout || layout.id !== tileState.layoutId) return;
  own.refreshTileView();
  if (seen.onScreen && seen.focused && !tileOpen().has(id)) {
    const next = own.tileFocusAfter(layout.tree, id);
    if (!next) return;
    const away = seen.keys === false ? activeElementInPage() : null;
    showSessionNow(next);
    own.keepTileKeysAway(away);
  }
}

/**
 * Whether this is a project window (the page's own PROJECT_WINDOW: the query
 * has projectWindow=<id>), a real window-mode check. project-window.js loads after
 * the islands bundle, so its constant may not be there yet when this is installed:
 * the same question is then put to the page's address, as project-window.js does.
 */
function inProjectWindow(): boolean {
  if (projectWindow()) return true;
  try { return !!new URLSearchParams(location.search).get('projectWindow'); } catch { return false; }
}

const own: TilePage = {
  tileStore, tileCurrentId, mountTileTree, tileHasLeaf, tileViewBlocked, tileViewOnScreen, tileSessionOf,
  tileSessionName, runTileAction, tileSplitKindItems, tilePaneMenuItems, tilePaneFor, createTilePane,
  disposeTilePane, fillTilePane, paintTilePane, tilePaneStatus, tilePaneButtons, popOutTilePane, paintTilePaneState,
  paintTilePanes, paintTilePaneHeader, resumeTilePane, releaseTilePane, unmountTileView, tileLayoutFor,
  drawTileLayout, saveTileRatio, refreshTileView, focusTilePane, toggleTileZoom, tileSiblingIds, tileFocusAfter,
  tileKeysInLayout, keepTileKeysAway, takeOutOfSplit, removeFromSplit, newTileLayoutId, tileTargetRect, tileRectOf,
  isTileFocusKey, moveTileFocus, onTileKeydown, installTileHeaderButtons, tileHeaderSession,
  refreshTileHeaderButtons, tileHeaderSessionAway, popOutFromHeader, rekeyTile, onTileProcessExited,
};

/** The functions the calls between them go through: a test's world replaces one by assigning its name (testing/page-names). */
export const tileViewCalls = own;

/** The module's variable, read and set by whoever resets it (the page variable tileStoreInstance of a test's world). */
export const tileViewPageVariables = {
  tileStoreInstance: { get: (): TileStore | null => tileStoreInstance, set: (next: TileStore | null): void => { tileStoreInstance = next; } },
};

/** What tile-view.js did when it loaded: its window.api and key listeners. */
export function installTileView(): void {
  if (typeof window === 'undefined' || !window.api || inProjectWindow()) return;
  // Registered before the shell's own listeners (ipc.ts): what was on screen is read now,
  // and the layout changes once the shell has dealt with the event.
  const later = (fn: () => void): void => { setTimeout(fn, 0); };
  window.api.onSessionDetected((tempId, realId) => later(() => own.rekeyTile(tempId, realId)));
  window.api.onSessionForked((oldId, newId) => later(() => own.rekeyTile(oldId, newId)));
  window.api.onProcessExited(sessionId => {
    const seen = { onScreen: own.tileViewOnScreen(), focused: tileState.focusedId === sessionId, keys: own.tileKeysInLayout() };
    later(() => own.onTileProcessExited(sessionId, seen));
  });
  window.api.onCliBusyState(sessionId => {
    if (tileState.panes.has(sessionId as string)) later(() => own.paintTilePane(sessionId as string));
  });
  // Added before the sidebar bridge exists, so it never heard the sidebar's window: kept that way.
  registerKeys({ id: 'tile-view', target: 'window', phase: 'capture', windows: 'this', handler: e => own.onTileKeydown(e) });
  document.addEventListener('DOMContentLoaded', () => own.installTileHeaderButtons(), { once: true });
}
