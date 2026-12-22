// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// --- The Session Overview's dock: sessions beside the cards ---
// A card's Split docks its session beside the cards: the page's body is a tile
// layout (tile-layout-model.ts, drawn by mountTileTree) whose last leaf is the
// cards area, and each docked session is a pane like the Session tab's
// (createTilePane, tile-view.ts). The first one takes half the page, each next
// one half of what is left to the cards. A docked pane's Split starts a new
// session beside it, in the dock (splitSession with a place of its own: the
// Session tab's layouts are never touched), and its Remove from split puts the
// session back among the cards. Closed cards cannot be docked.
//
// The dock is overview.prefs.v1's `dock`, read through parseTileDock: anything
// else is no dock. Each render first takes out of it the sessions that are no
// longer open (a stopped or exited one comes back as a card, as the model
// decides; one resuming for the page stays), then tells the model which are
// docked (excludeIds), so they are no cards. Maximize works on a pane as on a
// card: the pane, or the cards area around a maximized card, fills the body.
// When the page closes, the docked terminals go back to #terminals like the
// cards' do.
//
// This was the classic script session-overview-dock.js (R18a). The Session Overview page reaches it by
// import: mountOverviewDock, unmountOverviewDock, pruneOverviewDock, drawOverviewDock, paintOverviewDock,
// overviewDockPaneOf, overviewDockZoomedId, toggleOverviewDockZoom, the menu items overviewDockMenuItems and
// overviewSplitMenuItems, and the card's Split (dockInOverview); session-window-host.ts uses overviewDock and
// saveOverviewDock. The panes are the Session tab's (createTilePane, React) and the tree is mountTileTree's
// (imperative, over the cards area it is given), so
// the dock itself stays imperative, as it was.
//
// What it used as page globals it imports (R23d): the tile layout model, the
// tile view, session-split.ts, the overview (overview.ts), the overview's model,
// the app's state and the terminal manager. The module's own functions call each
// other through `own`, so one a test replaced is the one called.
import type { TileNode, TileRect } from '../tiles/tile-layout-model';
import { dockBesideCards, parseTileDock, rekeyTileTree, removeTile, setTileRatio, splitTile, TILE_CARDS, tileIds, tileNeighbor } from '../tiles/tile-layout-model';
import type { TilePaneElement } from '../tiles/tile-view';
import {
  createTilePane, disposeTilePane, isTileFocusKey, paintTilePaneHeader, runTileAction, TILE_DOTS_MS, TILE_ICONS,
  TILE_KEY_DIRECTIONS, tileRectOf, tileSplitKindItems,
} from '../tiles/tile-view';
import { claimTilePaneTerminal } from '../tiles/TilePane';
import { mountTileTree } from '../tiles/tile-tree';
import type { TileMount } from '../tiles/tile-tree';
import { splitKindItems, splitSession } from '../split/session-split';
import type { SplitKind, SplitMenuItem, SplitSourceSession } from '../split/session-split';
import { overviewPanel } from './panel';
import { saveOverviewPrefs } from './session-overview-model';
import {
  ensureOverviewPrefs, isSessionOverviewOpen, overviewCardMenuItems, overviewFocus, overviewPrefsKey, overviewProjectScope,
  ovState, refreshSessionOverview, scheduleOverviewRefresh, selectOverviewCard, sessionOverviewUnavailable,
  toggleOverviewMaximize,
} from './overview';
import { app, openSessions, projectWindow, sessionMap, sessionWindow } from '../../app/shell/state';
import { fitAndScroll } from '../../terminal/terminal-manager';
import { ICONS } from '../../ui/icons';
import { listenOnBothWindows } from '../sidebar/owner-document';
import { present } from '../../../common/present';
import { isObject } from '../../../common/unknown-values';
import { elementOf } from '../../ui/event-target';
import type { MenuEntry } from '../../ui/menu-model';

/** openSessions, read when called. */
const dockOpen = () => openSessions;

/** A card's menu as a pane's ⋯ takes it: the same rows, typed without what a split's row never has. */
function paneMenu(items: MenuEntry[]): SplitMenuItem[];
function paneMenu(items: MenuEntry[]): MenuEntry[] {
  return items;
}

/** What the dock keeps while the overview page is open. */
interface OverviewDock {
  mount: TileMount | null; // mountTileTree's handle over .ov-body, while the page is open
  cardsLeaf: HTMLElement | null; // the cards area's leaf: .ov-cards in a box of its own
  tree: TileNode | null; // the tree drawn
  panes: Map<string, TilePaneElement>; // docked session id -> its pane
  zoomedId: string | null; // the docked pane that fills the body (Maximize)
  observer: MutationObserver | null; // a terminal taken out of a pane (destroySession) draws the page again
  timer: ReturnType<typeof setInterval> | 0; // the panes' dots and names follow their sessions
}

/** Stops the dock's key listener (on this window and the sidebar's), while the page is open. */
let stopDockKeys: (() => void) | null = null;

export const ovDock: OverviewDock = {
  mount: null,
  cardsLeaf: null,
  tree: null,
  panes: new Map(),
  zoomedId: null,
  observer: null,
  timer: 0,
};

/**
 * This module's own functions: every call between them goes through `own`
 * (below), at call time, so a function a test replaced is the one that runs.
 */
interface DockPage {
  isOverviewDockId: typeof isOverviewDockId;
  overviewDockValue: typeof overviewDockValue;
  overviewDock: typeof overviewDock;
  isOverviewDocked: typeof isOverviewDocked;
  saveOverviewDock: typeof saveOverviewDock;
  dockInOverview: typeof dockInOverview;
  undockFromOverview: typeof undockFromOverview;
  placeInOverviewDock: typeof placeInOverviewDock;
  splitOverviewDockPane: typeof splitOverviewDockPane;
  paintOverviewDock: typeof paintOverviewDock;
  paintOverviewDockPanes: typeof paintOverviewDockPanes;
  overviewDockLeaf: typeof overviewDockLeaf;
  fillOverviewDockPane: typeof fillOverviewDockPane;
  releaseOverviewDockPane: typeof releaseOverviewDockPane;
  saveOverviewDockRatio: typeof saveOverviewDockRatio;
  overviewDockPaneOf: typeof overviewDockPaneOf;
  toggleOverviewDockZoom: typeof toggleOverviewDockZoom;
  onOverviewDockKeydown: typeof onOverviewDockKeydown;
  rekeyOverviewDock: typeof rekeyOverviewDock;
}

/** The dock's value in the page's prefs: a tree, or { projects: { id: tree } } in a project's Cards. */

export const isOverviewDockId = (id: unknown): id is string => typeof id === 'string' && id !== '';

/**
 * The dock saved for the page in sight: the page's own, or, in a project's
 * Cards (sessions-tab.js), that project's. The project prefs keep one dock per
 * project, as { projects: { id: tree } }: a session docked in one project's
 * Cards is never drawn in another's.
 */
export function overviewDockValue(): unknown {
  const prefs = ensureOverviewPrefs();
  const projectId = overviewProjectScope();
  if (!projectId) return prefs.dock;
  const projects = isObject(prefs.dock) ? prefs.dock.projects : null;
  return isObject(projects) ? projects[projectId] ?? null : null;
}

/** The saved dock as it can be drawn; null when nothing is docked. */
export function overviewDock(): TileNode | null {
  return parseTileDock(own.overviewDockValue());
}

export function isOverviewDocked(id: unknown): boolean {
  return own.isOverviewDockId(id) && tileIds(own.overviewDock()).includes(id);
}

/** Keeps `tree` as the dock, with the page's other choices: none when no session is left in it. */
export function saveOverviewDock(tree: unknown): TileNode | null {
  const prefs = ensureOverviewPrefs();
  const dock = parseTileDock(tree);
  if (JSON.stringify(dock) !== JSON.stringify(own.overviewDockValue() ?? null)) {
    const projectId = overviewProjectScope();
    if (projectId) {
      const saved = isObject(prefs.dock) ? prefs.dock.projects : null;
      const projects: Record<string, unknown> = { ...(isObject(saved) ? saved : {}) };
      if (dock) projects[projectId] = dock;
      else delete projects[projectId];
      prefs.dock = Object.keys(projects).length ? { projects } : null;
    } else {
      prefs.dock = dock;
    }
    saveOverviewPrefs(localStorage, prefs, overviewPrefsKey());
  }
  return dock;
}

// ---- Dock, undock, split ----

/** A card's Split: its session takes half of the cards' area, beside them, and the focus. */
export function dockInOverview(id: unknown): boolean {
  if (!own.isOverviewDockId(id) || !dockOpen().has(id) || own.isOverviewDocked(id)) return false;
  ovDock.zoomedId = null;
  own.saveOverviewDock(dockBesideCards(own.overviewDock() || TILE_CARDS, id, tileRectOf(ovDock.cardsLeaf)));
  refreshSessionOverview();
  selectOverviewCard(id);
  return true;
}

/** Remove from split: the session goes back among the cards (it keeps running), in focus. */
export function undockFromOverview(id: string): boolean {
  const dock = own.overviewDock();
  if (!own.isOverviewDocked(id)) return false;
  if (ovDock.zoomedId === id) ovDock.zoomedId = null;
  own.saveOverviewDock(removeTile(dock, id));
  // Drawn again on the way: its card is not on the page yet.
  overviewFocus(id);
  return true;
}

/** A session split off from the page is a result of its search, as one started there (undocked, it keeps its card). */
function keepSplitResult(newId: unknown): void {
  overviewPanel().keepInOverviewSearch(String(newId));
}

/** Where a docked pane's split puts the new session: beside it, in the dock, in focus. */
export function placeInOverviewDock(targetId: string, direction = 'auto'): (newId: unknown) => void {
  return newId => {
    keepSplitResult(newId);
    const dock = own.overviewDock();
    // The pane it came from left meanwhile: the new session docks beside the cards.
    if (!tileIds(dock).includes(targetId)) { own.dockInOverview(newId); return; }
    if (!own.isOverviewDockId(newId) || tileIds(dock).includes(newId)) return;
    ovDock.zoomedId = null;
    own.saveOverviewDock(splitTile(dock, targetId, newId, { rect: tileRectOf(ovDock.panes.get(targetId)), direction }));
    refreshSessionOverview();
    selectOverviewCard(newId);
  };
}

/** A docked pane's Split, Split right and Split down: a new session beside it. */
export function splitOverviewDockPane(id: string, direction = 'auto', kind: unknown = null): void {
  runTileAction('Split', () => splitSession(id, { direction, scope: 'overview', place: own.placeInOverviewDock(id, direction), kind }));
}

// ---- Menus (overviewCardMenuItems, session-overview.js) ----

/** A docked session's own item: Remove from split. */
export function overviewDockMenuItems(session: SplitSourceSession | null | undefined): SplitMenuItem[] {
  const id = session?.sessionId;
  if (!own.isOverviewDocked(id)) return [];
  return [{ label: 'Remove from split', icon: TILE_ICONS.remove(13), onClick: () => own.undockFromOverview(String(id)) }];
}

/**
 * The page's splits, in place of the Session tab's (splitMenuItems): a card's
 * Split docks it, and its "New split session" starts one (of the kind chosen
 * in its submenu, splitKindItems) docked beside the cards; a docked pane's
 * Split, Split right and Split down start a new session of the kind chosen
 * beside it, in the dock. A closed card has none.
 */
export function overviewSplitMenuItems(session: SplitSourceSession | null | undefined): SplitMenuItem[] {
  const id = session?.sessionId;
  if (!session || !own.isOverviewDockId(id) || session.archived) return [];
  const docked = own.isOverviewDocked(id);
  if (!docked && !dockOpen().has(id)) return [];
  const icon = (name: 'split' | 'splitRight' | 'splitDown'): string => TILE_ICONS[name](14);
  const kinds = (start: (kind: SplitKind) => unknown): SplitMenuItem[] => splitKindItems(session, start);
  const items: SplitMenuItem[] = docked
    ? [
      { label: 'Split', icon: icon('split'), submenu: kinds(kind => own.splitOverviewDockPane(id, 'auto', kind)) },
      { label: 'Split right', icon: icon('splitRight'), submenu: kinds(kind => own.splitOverviewDockPane(id, 'right', kind)) },
      { label: 'Split down', icon: icon('splitDown'), submenu: kinds(kind => own.splitOverviewDockPane(id, 'down', kind)) },
    ]
    : [
      { label: 'Split', icon: icon('split'), onClick: () => own.dockInOverview(id) },
      {
        label: 'New split session',
        icon: ICONS.launchConfig(14),
        submenu: kinds(kind => runTileAction('New split session', () => splitSession(id, { scope: 'overview', place: newId => { keepSplitResult(newId); own.dockInOverview(newId); }, kind }))),
      },
    ];
  return [...items, { sep: true }];
}

// ---- Drawing ----

/** mountSessionOverview's hook: the page's body as a tile layout, the cards area its leaf. */
export function mountOverviewDock(body: HTMLElement, cardsEl: HTMLElement): void {
  const leaf = document.createElement('div');
  leaf.className = 'ov-cards-leaf';
  leaf.appendChild(cardsEl);
  ovDock.cardsLeaf = leaf;
  ovDock.tree = TILE_CARDS;
  ovDock.observer = new MutationObserver(records => {
    if (records.some(r => [...r.removedNodes].some(n => elementOf(n)?.classList.contains('terminal-container')))) scheduleOverviewRefresh();
  });
  ovDock.mount = mountTileTree(body, TILE_CARDS, { renderLeaf: own.overviewDockLeaf, onRatio: own.saveOverviewDockRatio });
  stopDockKeys?.();
  stopDockKeys = listenOnBothWindows('window', 'keydown', own.onOverviewDockKeydown, { capture: true });
}

/** unmountSessionOverview's hook: the docked terminals go back to #terminals. */
export function unmountOverviewDock(): void {
  stopDockKeys?.();
  stopDockKeys = null;
  clearInterval(ovDock.timer);
  ovDock.timer = 0;
  ovDock.observer?.disconnect();
  ovDock.observer = null;
  for (const id of [...ovDock.panes.keys()]) own.releaseOverviewDockPane(id);
  ovDock.mount?.destroy();
  ovDock.mount = ovDock.cardsLeaf = ovDock.tree = ovDock.zoomedId = null;
}

/**
 * A render's first step: the sessions no longer open leave the dock (one
 * resuming for the page stays: its terminal is on its way), and the ids of
 * those still docked, which the model leaves out of the cards.
 */
export function pruneOverviewDock(): string[] {
  const keep = (id: string): boolean => dockOpen().has(id) || ovState.adopted.has(id);
  return tileIds(own.saveOverviewDock(parseTileDock(own.overviewDockValue(), keep)));
}

/** A render's last step: the dock's tree on the body, each docked terminal in its pane. */
export function drawOverviewDock(): void {
  if (!ovDock.mount) return;
  const tree = own.overviewDock() || TILE_CARDS;
  const ids = tileIds(tree);
  for (const id of [...ovDock.panes.keys()]) if (!ids.includes(id)) own.releaseOverviewDockPane(id);
  ovDock.tree = tree;
  own.paintOverviewDock();
  for (const id of ids) own.fillOverviewDockPane(id);
  // Those moves are the page's own.
  ovDock.observer?.takeRecords();
  if (ids.length && !ovDock.timer) ovDock.timer = setInterval(own.paintOverviewDockPanes, TILE_DOTS_MS);
  if (!ids.length && ovDock.timer) { clearInterval(ovDock.timer); ovDock.timer = 0; }
}

/** The pane in focus (the session in focus, when docked) and Maximize: a pane, or the cards area around a maximized card. */
export function paintOverviewDock(): void {
  if (!ovDock.mount) return;
  if (ovState.maximized || !ovDock.zoomedId || !ovDock.panes.has(ovDock.zoomedId)) ovDock.zoomedId = null;
  ovDock.mount.update(ovDock.tree, {
    focusedId: app.activeSessionId && ovDock.panes.has(app.activeSessionId) ? app.activeSessionId : null,
    zoomedId: ovState.maximized ? 'cards' : ovDock.zoomedId,
  });
  own.paintOverviewDockPanes();
}

export function paintOverviewDockPanes(): void {
  for (const [id, pane] of ovDock.panes) paintTilePaneHeader(pane, id, ovDock.zoomedId === id);
}

/** mountTileTree's renderLeaf: the cards area, or a docked session's pane (made once). */
export function overviewDockLeaf(key: string): HTMLElement {
  if (key === 'cards') return present(ovDock.cardsLeaf, 'cards area');
  const existing = ovDock.panes.get(key);
  if (existing) return existing;
  const pane = createTilePane(key, {
    split: id => own.splitOverviewDockPane(id),
    splitMenu: id => tileSplitKindItems(id, kind => own.splitOverviewDockPane(id, 'auto', kind)),
    maximize: own.toggleOverviewDockZoom,
    remove: own.undockFromOverview,
    menu: id => paneMenu(overviewCardMenuItems(sessionMap().get(id) || openSessions.get(id)?.session)),
    focus: (id, { focusTerminal }) => selectOverviewCard(id, { focusTerminal }),
    focused: id => app.activeSessionId === id,
  });
  pane.classList.add('ov-dock-pane');
  ovDock.observer?.observe(present(pane.querySelector('.tile-pane-body'), 'pane body'), { childList: true });
  ovDock.panes.set(key, pane);
  return pane;
}

/** A docked pane takes its session's terminal (none yet while it resumes). */
export function fillOverviewDockPane(id: string): void {
  const pane = ovDock.panes.get(id);
  const entry = dockOpen().get(id);
  if (!pane || !entry) return;
  const body = present(pane.querySelector('.tile-pane-body'), 'pane body');
  const container = entry.element;
  if (container.parentNode === body) return;
  container.classList.remove('visible', 'ov-mode');
  container.classList.add('tile-mode');
  // The pane's slot takes it (TerminalRegistry), out of an Overview card too.
  claimTilePaneTerminal(pane, id);
  fitAndScroll(entry);
}

/** A pane leaves: its terminal, if still in it, goes back to #terminals. */
export function releaseOverviewDockPane(id: string): void {
  const pane = ovDock.panes.get(id);
  if (!pane) return;
  ovDock.panes.delete(id);
  disposeTilePane(pane);
}

export function saveOverviewDockRatio(path: string[], ratio: number): void {
  const dock = own.overviewDock();
  // setTileRatio of a dock gives a dock back, so what is saved is one too.
  if (dock) ovDock.tree = own.saveOverviewDock(setTileRatio(dock, path, ratio));
}

// ---- Focus and Maximize ----

/** The pane of a docked session, for the page's focus (selectOverviewCard, overviewFocus). */
export function overviewDockPaneOf(id: unknown): TilePaneElement | null {
  return own.isOverviewDocked(id) ? ovDock.panes.get(String(id)) || null : null;
}

export function overviewDockZoomedId(): string | null {
  return ovDock.mount ? ovDock.zoomedId : null;
}

/** Maximize of a docked pane: it fills the page's body; again, or Esc, puts it back. False for a session not docked. */
export function toggleOverviewDockZoom(id: string): boolean {
  if (!ovDock.mount || !own.overviewDockPaneOf(id)) return false;
  // A maximized card goes back first.
  if (ovState.maximized) toggleOverviewMaximize(ovState.maximized.session.sessionId);
  ovDock.zoomedId = ovDock.zoomedId === id ? null : id;
  // The pane is the session in focus; the keys stay where they are, so Esc can put it back.
  selectOverviewCard(id, { focusTerminal: false });
  return true;
}

/** Cmd/Ctrl+Alt+Arrows from a docked pane: the pane next to it that way. The cards are Cmd/Ctrl+Arrows'. */
export function onOverviewDockKeydown(e: KeyboardEvent): void {
  if (!ovDock.mount || !isTileFocusKey(e)) return;
  const target = elementOf(e.target);
  const from = target === document.body ? app.activeSessionId : target?.closest<HTMLElement>('.ov-dock-pane')?.dataset.sessionId;
  if (!own.overviewDockPaneOf(from)) return;
  e.preventDefault();
  e.stopPropagation();
  if (ovDock.zoomedId) own.toggleOverviewDockZoom(ovDock.zoomedId);
  const whole: TileRect = { x: 0, y: 0, width: 100, height: 100 };
  const next = tileNeighbor(ovDock.tree, whole, String(from), TILE_KEY_DIRECTIONS[e.key]);
  if (next && dockOpen().has(next)) selectOverviewCard(next);
}

// ---- Events ----

/** Codex's real id, or a fork's: the dock and the pane follow the session. */
export function rekeyOverviewDock(oldId: string, newId: unknown): void {
  if (!own.isOverviewDockId(newId) || oldId === newId || !own.isOverviewDocked(oldId)) return;
  own.saveOverviewDock(rekeyTileTree(own.overviewDock(), oldId, newId));
  const pane = ovDock.panes.get(oldId);
  if (pane && !ovDock.panes.has(newId)) {
    ovDock.panes.delete(oldId);
    ovDock.panes.set(newId, pane);
    pane.dataset.sessionId = newId;
  }
  if (ovDock.zoomedId === oldId) ovDock.zoomedId = newId;
  // Drawn again once the shell (ipc.ts) has moved the session to its new id.
  if (isSessionOverviewOpen()) setTimeout(scheduleOverviewRefresh, 0);
}

/**
 * Whether the page is not the overview's: a project window or a session window
 * (the classic script registered its listeners only when it was not; the
 * listeners are registered at install, so they ask when an event comes).
 */
function overviewUnavailable(): boolean {
  return sessionOverviewUnavailable();
}

/**
 * Whether this window is a project window or a session window, where the page
 * does not open (sessionOverviewUnavailable), decided at install: project-window.js
 * and session-window.js, which define PROJECT_WINDOW and SESSION_WINDOW, load after
 * the islands bundle, so their constants are read when they exist, and the
 * address they come from otherwise.
 */
function windowWithoutOverview(): boolean {
  // A project window or a session window: PROJECT_WINDOW and SESSION_WINDOW may not be set yet when this runs.
  if (projectWindow()) return true;
  if (sessionWindow()) return true;
  try {
    const query = new URLSearchParams(location.search);
    return !!query.get('projectWindow') || !!query.get('sessionWindow');
  } catch { return false; }
}

const own: DockPage = {
  isOverviewDockId, overviewDockValue, overviewDock, isOverviewDocked, saveOverviewDock, dockInOverview,
  undockFromOverview, placeInOverviewDock, splitOverviewDockPane, paintOverviewDock, paintOverviewDockPanes,
  overviewDockLeaf, fillOverviewDockPane, releaseOverviewDockPane, saveOverviewDockRatio, overviewDockPaneOf,
  toggleOverviewDockZoom, onOverviewDockKeydown, rekeyOverviewDock,
};

/** Every page global session-overview-dock.js declared (only in the tests' worlds: testing/page-names/views/overview/dock.ts). */
export const overviewDockNames: Record<string, unknown> = {
  ovDock, isOverviewDockId, overviewDockValue, overviewDock, isOverviewDocked, saveOverviewDock, dockInOverview,
  undockFromOverview, placeInOverviewDock, splitOverviewDockPane, overviewDockMenuItems, overviewSplitMenuItems,
  mountOverviewDock, unmountOverviewDock, pruneOverviewDock, drawOverviewDock, paintOverviewDock,
  paintOverviewDockPanes, overviewDockLeaf, fillOverviewDockPane, releaseOverviewDockPane, saveOverviewDockRatio,
  overviewDockPaneOf, overviewDockZoomedId, toggleOverviewDockZoom, onOverviewDockKeydown, rekeyOverviewDock,
};

/** What session-overview-dock.js did when it loaded: its window.api listeners. */
export function installOverviewDock(): void {
  if (typeof window === 'undefined' || !window.api || windowWithoutOverview()) return;
  // Registered before the shell's own listeners (app/shell/ipc.ts, started at boot): the dock is re-keyed at once,
  // and nothing is drawn until the shell has re-keyed the session too.
  window.api.onSessionDetected?.((tempId, realId) => { if (!overviewUnavailable()) own.rekeyOverviewDock(tempId as string, realId); });
  window.api.onSessionForked?.((oldId, newId) => { if (!overviewUnavailable()) own.rekeyOverviewDock(oldId as string, newId); });
  window.api.onCliBusyState?.(sessionId => {
    if (overviewUnavailable()) return;
    if (ovDock.panes.has(sessionId as string)) setTimeout(own.paintOverviewDockPanes, 0);
  });
}
