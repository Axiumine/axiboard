// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// --- Session Grid Overview ---
// No reparenting: terminals stay in #terminals. We wrap each terminal container
// with an in-place card overlay (header/footer) and switch #terminals to grid
// layout. The session navigation keys (Cmd+Shift+[/], Cmd+Arrow) live here too.
//
// This was the classic script grid-view.js. Its names (wrapInGridCard, showGridView, toggleGridView, navigateSession,
// handleSessionNavKey...) and its two variables, gridCardMap (the same live Map) and gridFocusedSessionId, are
// page globals only in the tests' worlds (testing/page-names/views/grid/grid-view.ts).
//
// What it used as page globals it imports (R23): the app's state and elements
// (app/shell/state.ts), the utils and icons, fitAndScroll, setActiveSession,
// clearNotifications, updateRunningIndicators, confirmAndStopSession,
// projectsTabNavRows and the message viewer's search. showSession is the terminal
// manager's chain (a session window and the overview wrap it), the Overview's
// toggle is asked of overview.ts when called, and the command palette and the
// prompt improver are views/commands/page-calls.ts.
// The page's own functions that this module also publishes (focusGridCard,
// navigateGrid...) are called through `own`, at call time, so a test can replace
// them; navigateSession is the chain a session window wraps (wrapNavigateSession),
// called through `own` too.
import { unmountIsland } from '../../app/mount';
import { setActiveSession } from '../../app/shell/core';
import { hideAgentViewer } from '../../app/shell/agent-viewer';
import { clearNotifications } from '../../app/shell/activity';
import { confirmAndStopSession, updateRunningIndicators } from '../../app/shell/running';
import { app, el, openSessions, sessionMap } from '../../app/shell/state';
import { sessionStep } from '../../app/shortcuts/bindings';
import { replaceable } from '../../app/shell/replaceable';
import { fitAndScroll, platformIsMac, showSession } from '../../terminal/terminal-manager';
import { fieldsIn } from '../../../common/unknown-values';
import { present } from '../../../common/present';
import { ICONS } from '../../ui/icons';
import { cleanDisplayName, formatDate, shortProjectPath } from '../../ui/utils';
import { commandPaletteOpenAt, closeCommandPalette, openCommandPalette, openPromptImprover, promptImproverMade, sessionCanImprove, sessionHasCommandCatalog } from '../commands/page-calls';
import { overviewToggle } from '../overview/overview';
import { projectsTabNavRows } from '../projects/drawers-render';
import { getJsonlSearch } from '../transcript/viewer';
import { terminalRegistry } from '../../terminal/registry';
import { shownView } from '../sidebar/list-view';
import { queryAllInPage, queryInPage } from '../sidebar/owner-document';
import { createCard, listenToCard } from './grid-card';
import type { CardHeaderProps } from './grid-card';
import { nearestCard } from './grid-geometry';
import { createProjectHeading, placeInGroup } from './grid-headings';

/** A session row, as the app shell keeps it (the fields the grid reads). */
interface GridSession {
  name?: string | null;
  aiTitle?: string | null;
  summary?: string | null;
  projectPath?: string | null;
  modified?: string | number | Date;
  type?: string;
  [key: string]: unknown;
}

/** An openSessions entry (the fields the grid reads). */
interface GridEntry {
  element: HTMLElement;
  terminal: { focus(): void };
  session?: GridSession;
  closed?: boolean;
}

// The app's open terminals and sessions (app/shell/state.ts), with the fields the grid reads.
const gridOpen = (): Map<string, GridEntry> => openSessions;
const gridSessions = (): Map<string, GridSession> => sessionMap();

// The page variables of the classic script, this module's now (gridPageVariables gives the tests' page names
// their accessors): gridCardMap (one live Map: the shell reads it, the overview sets and deletes entries; a test may replace it) and
// gridFocusedSessionId.
let gridCardMap = new Map<string, HTMLElement>();
let gridFocusedSessionId: string | null = null;

/** The grid's cards by session (the live Map the page variable gridCards is). */
export function gridCards(): Map<string, HTMLElement> {
  return gridCardMap;
}

// showSession runs its chain (terminal-manager's hook: a session window and the overview wrap it).
const showSessionNow = (sessionId: string): void => {
  showSession(sessionId);
};

/** What a card's header shows, and what its buttons do. */
function headerProps(sessionId: string, session: GridSession): CardHeaderProps {
  return {
    sessionId,
    displayName: cleanDisplayName(session.name || session.aiTitle || session.summary) || sessionId,
    shortProject: shortProjectPath(session.projectPath),
    running: app.activePtyIds.has(sessionId),
    // The session's Commands palette (command-catalog-view.js), under this card's button.
    commandsIcon: sessionHasCommandCatalog(session) ? ICONS.commands(12) : null,
    // The prompt improver (prompt-improver-view.js), for a CLI session; hidden while it is off.
    improve: promptImproverMade() && session.type !== 'terminal' ? { icon: ICONS.sparkle(12), visible: sessionCanImprove(session) } : null,
    onStop: () => {
      void confirmAndStopSession(sessionId);
    },
    onCommands: (button) => {
      if (commandPaletteOpenAt(button)) {
        closeCommandPalette();
        return;
      }
      own.focusGridCard(sessionId);
      openCommandPalette({ anchor: button });
    },
    onImprove: (button) => {
      own.focusGridCard(sessionId);
      openPromptImprover({ anchor: button });
    },
  };
}

export function wrapInGridCard(sessionId: string): void {
  const entry = gridOpen().get(sessionId);
  const session = gridSessions().get(sessionId) || (entry && entry.session);
  if (!session || !entry) return;

  const parts = createCard(sessionId, headerProps(sessionId, session), formatDate(new Date(session.modified ?? Number.NaN)));
  const { card, header, footer } = parts;

  // Build the card DOM
  card.appendChild(header);
  entry.element.classList.add('visible', 'grid-mode');
  card.appendChild(footer);
  // The terminal goes between them through TerminalRegistry (the same xterm; the grid fits it when it shows).
  terminalRegistry.adopt(sessionId, card, { before: footer, fit: false });

  // Insert card into the correct project group in the grid; not in grid view, just where the terminal container was
  if (app.gridViewActive) placeInGroup(el('terminalsEl'), card, session.projectPath || '', app.sortedOrder);
  else el('terminalsEl').appendChild(card);

  listenToCard(parts, entry.element, {
    select: () => own.focusGridCard(sessionId),
    expand: () => {
      gridFocusedSessionId = sessionId;
      own.toggleGridView();
    },
    focused: () => {
      if (app.gridViewActive && gridFocusedSessionId !== sessionId) own.focusGridCard(sessionId);
    },
  });

  gridCardMap.set(sessionId, card);
  // Set initial status from the single source of truth
  updateRunningIndicators();
}

/** Takes down the React roots of a card's header and footer (they are removed with the card). */
function unmountCard(card: HTMLElement): void {
  for (const part of Array.from(card.children)) {
    if (part.classList.contains('grid-card-header') || part.classList.contains('grid-card-footer')) unmountIsland(part, { sync: true });
  }
}

export function unwrapGridCards(): void {
  for (const [sid, card] of gridCardMap) {
    const entry = gridOpen().get(sid);
    if (entry) {
      entry.element.classList.remove('grid-mode', 'visible');
      // The terminal goes back out of the card, before the card, whoever holds it now.
      terminalRegistry.restore(entry.element, { to: card.parentNode, before: card });
    }
    unmountCard(card);
    card.remove();
  }
  gridCardMap.clear();
  // Remove project headings inserted by showGridView
  el('terminalsEl')
    .querySelectorAll('.grid-project-heading')
    .forEach((heading) => {
      unmountIsland(heading, { sync: true });
      heading.remove();
    });
}

export function focusGridCard(sessionId: string): void {
  gridFocusedSessionId = sessionId;
  setActiveSession(sessionId);
  clearNotifications(sessionId);
  // Update sidebar active highlight
  queryAllInPage('.session-item.active').forEach((item) => item.classList.remove('active'));
  const sidebarItem = queryInPage(`.session-item[data-session-id="${sessionId}"]`);
  if (sidebarItem) sidebarItem.classList.add('active');
  // Update visual focus
  document.querySelectorAll('.grid-card').forEach((c) => c.classList.remove('focused'));
  const card = gridCardMap.get(sessionId);
  if (card) {
    card.classList.add('focused');
    card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }
  const entry = gridOpen().get(sessionId);
  if (entry) entry.terminal.focus();
}

/** The terminal area alone, with #terminals laid out as a grid. */
function showTerminalsAsGrid(): void {
  el('placeholder').style.display = 'none';
  el('terminalHeader').style.display = 'none';

  // Hide other viewers but keep terminal-area visible
  el('planViewer').style.display = 'none';
  el('statsViewer').style.display = 'none';
  el('memoryViewer').style.display = 'none';
  el('settingsViewer').style.display = 'none';
  el('processViewer').style.display = 'none';
  el('jsonlViewer').style.display = 'none';
  hideAgentViewer();
  getJsonlSearch()?.close(false);
  el('terminalArea').style.display = '';

  // Switch #terminals to grid layout
  el('terminalsEl').classList.add('grid-layout');
}

/** Wraps the open sessions in cards, in the sidebar's order and under their projects' headings; the sessions wrapped. */
function wrapInSidebarOrder(): string[] {
  // Collect open (non-closed) session IDs
  const openSet = new Set<string>();
  for (const [sid, entry] of openSessions) {
    if (!entry.closed) openSet.add(sid);
  }

  // Hide all terminals first, then wrap cards in sidebar order (grouped by project)
  document.querySelectorAll('.terminal-container').forEach((container) => container.classList.remove('visible'));
  const sessionIds: string[] = [];
  // Walk sidebar items to get sessions in display order, grouped by project
  const sidebarItems = el('sidebarContent').querySelectorAll<HTMLElement>('.session-item[data-session-id]');
  // The flat list can come back to a folder after another one: one heading each.
  const headed = new Set<string>();
  for (const item of sidebarItems) {
    const sid = String(item.dataset.sessionId);
    if (!openSet.has(sid)) continue;
    // Determine project path for this session
    const session = gridSessions().get(sid);
    const projectPath = session ? session.projectPath : null;
    // Add the project's heading the first time it comes up
    if (projectPath && !headed.has(projectPath)) {
      headed.add(projectPath);
      el('terminalsEl').appendChild(createProjectHeading(projectPath));
    }
    own.wrapInGridCard(sid);
    sessionIds.push(sid);
  }
  return sessionIds;
}

export function showGridView(): void {
  app.gridViewActive = true;
  localStorage.setItem('gridViewActive', '1');
  showTerminalsAsGrid();
  const sessionIds = wrapInSidebarOrder();

  // Show grid header bar with session count
  el('gridViewer').style.display = 'block';
  el('gridViewerCount').textContent = `${sessionIds.length} session${sessionIds.length !== 1 ? 's' : ''}`;

  // Fit all terminals after layout resolves
  for (const sid of sessionIds) {
    const entry = openSessions.get(sid);
    if (entry) fitAndScroll(entry);
  }
  // Focus active or first (deferred so fitAndScroll's rAF runs first)
  requestAnimationFrame(() => {
    const toFocus = app.activeSessionId && sessionIds.includes(app.activeSessionId) ? app.activeSessionId : sessionIds[0];
    if (toFocus) own.focusGridCard(toFocus);
  });
}

export function updateGridColumns(): void {
  if (!app.gridViewActive) return;
  const width = el('terminalsEl').clientWidth;
  const minCardWidth = 560;
  const gap = 14;
  const fitCols = Math.max(1, Math.floor((width + gap) / (minCardWidth + gap)));
  const cardCount = el('terminalsEl').querySelectorAll('.grid-card').length;
  const cols = Math.max(1, Math.min(fitCols, cardCount || 1));
  el('terminalsEl').style.gridTemplateColumns = `repeat(${cols}, 1fr)`;
}

// initGridObservers is called from the shell (app/shell/tabs.ts) after DOM refs are ready
export function initGridObservers(): void {
  new ResizeObserver(own.updateGridColumns).observe(el('terminalsEl'));
  new MutationObserver(own.updateGridColumns).observe(el('terminalsEl'), { childList: true });
}

export function hideGridView(): void {
  app.gridViewActive = false;
  localStorage.setItem('gridViewActive', '0');
  own.unwrapGridCards();
  el('terminalsEl').classList.remove('grid-layout');
  el('terminalsEl').style.gridTemplateColumns = '';
  el('gridViewer').style.display = 'none';
}

export function toggleGridView(): unknown {
  // The Session Overview takes the toggle wherever the page has it (index.html's islands install it in every window);
  // the grid's own toggle below is for a page without it (the grid's goldens). Asked when called, as the script did.
  const overview = overviewToggle().toggleSessionOverview;
  if (typeof overview === 'function') return overview();
  if (app.gridViewActive) {
    const restoreId = gridFocusedSessionId || app.activeSessionId;
    own.hideGridView();
    gridFocusedSessionId = null;
    if (restoreId && gridOpen().has(restoreId)) {
      showSessionNow(restoreId);
    } else {
      el('placeholder').style.display = '';
    }
  } else {
    el('terminalHeader').style.display = 'none';
    own.showGridView();
  }
  return undefined;
}

// --- Session navigation (Cmd+Shift+[/], Cmd+Arrow) ---

// The session rows in the order the user sees them. In the Projects tab that
// is the project's own list; following the Sessions sidebar from there jumped
// between projects in an order nobody could see. Which list that is, the
// page's track cards or a drawer in the sidebar, is projects-view.js's call.
export function sessionNavRows(): ArrayLike<Element | { dataset: { sessionId?: string } }> {
  if (app.activeTab === 'projects' && shownView() === 'projects' && !app.gridViewActive) return projectsTabNavRows();
  return el('sidebarContent').querySelectorAll<HTMLElement>('.session-item[data-session-id]');
}

// Returns ordered list of open (non-closed) session IDs matching the visible list.
export function getOrderedOpenSessionIds(): string[] {
  const ids: string[] = [];
  for (const item of Array.from(own.sessionNavRows())) {
    const sid = String(fieldsIn(fieldsIn(item).dataset).sessionId);
    const entry = gridOpen().get(sid);
    if (entry && !entry.closed && !ids.includes(sid)) ids.push(sid);
  }
  return ids;
}

/** navigateSession itself, without the wrappers. */
function navigateSessionNow(direction: number): void {
  const ids = own.getOrderedOpenSessionIds();
  const current = app.gridViewActive ? gridFocusedSessionId : app.activeSessionId;
  const idx = ids.findIndex((id) => id === current);
  let next: string | undefined;
  if (idx === -1) {
    next = ids[0];
  } else {
    next = ids[(idx + direction + ids.length) % ids.length];
  }
  if (ids.length === 0 || !next) return;
  if (app.gridViewActive) {
    own.focusGridCard(next);
  } else {
    showSessionNow(next);
  }
}

// A session window has no other sessions to go to (session-window.ts wraps the chain, as
// session-window.js replaced the page global): callers go through the chain.
const navigateSessionChain = replaceable<(direction: number) => void>(navigateSessionNow);

/** Go to the next (1) or previous (-1) open session, through the wrappers (wrapNavigateSession). */
export function navigateSession(direction: number): void {
  navigateSessionChain.call(direction);
}

/** From now on every navigateSession goes through `wrap(current)`. */
export function wrapNavigateSession(wrap: (current: (direction: number) => void) => (direction: number) => void): void {
  navigateSessionChain.wrap(wrap);
}

/** Focuses the session of a card. */
function focusCardOf(card: HTMLElement): void {
  for (const [sid, other] of gridCardMap) {
    if (other === card) {
      own.focusGridCard(sid);
      return;
    }
  }
}

// Navigate the grid in 2D by visual position (grid-geometry.ts).
export function navigateGrid(direction: string): void {
  if (!app.gridViewActive) return;
  const cards = [...el('terminalsEl').querySelectorAll<HTMLElement>('.grid-card')];
  if (cards.length === 0) return;
  const currentCard = gridCardMap.get(String(gridFocusedSessionId || app.activeSessionId));
  // With no card focused, the first one.
  const target = !currentCard || !cards.includes(currentCard) ? cards[0] : nearestCard(cards, currentCard, direction);
  if (target) focusCardOf(target);
}

// Cmd+Left/Right (Ctrl+Left/Right off the Mac) moves the cursor to the line
// start or end, or by word, in text fields, editors and terminals.
export function isLineJumpKey(e: KeyboardEvent): boolean {
  const mod = platformIsMac() ? e.metaKey : e.ctrlKey;
  return mod && !e.altKey && !e.shiftKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight');
}

// Text fields and editors (CodeMirror is contenteditable) keep Cmd+Arrow for
// moving the cursor, so session navigation leaves those keys to them.
export function isTextEditingTarget(el: (Element & { isContentEditable?: boolean }) | null | undefined): boolean | undefined {
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable);
}

const ARROWS = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'];

// Returns true if the key combo is a session nav shortcut (used by xterm to block without acting)
export function isSessionNavKey(e: KeyboardEvent): boolean {
  if (sessionStep(e)) return true;
  const mod = platformIsMac() ? e.metaKey : e.ctrlKey;
  if (!mod || e.altKey) return false;
  return !e.shiftKey && ARROWS.includes(e.key);
}

/** Cmd+Arrow: 2D navigation in the grid; in the single view, left and up go back a session, right and down forward. */
function followArrow(key: string): void {
  if (app.gridViewActive) {
    const dirMap: Record<string, string> = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' };
    own.navigateGrid(present(dirMap[key], 'direction of the arrow'));
    return;
  }
  own.navigateSession(key === 'ArrowLeft' || key === 'ArrowUp' ? -1 : 1);
}

export function handleSessionNavKey(e: KeyboardEvent): boolean {
  // Previous and Next session (Cmd+Shift+[ and ] until the user changes them)
  const step = sessionStep(e);
  if (step) {
    e.preventDefault();
    if (e.type === 'keydown') own.navigateSession(step);
    return true;
  }
  const mod = platformIsMac() ? e.metaKey : e.ctrlKey;
  if (!mod || e.altKey) return false;

  // Cmd+Arrow: in grid view: 2D grid navigation; in single view: left/right cycle sessions
  if (e.shiftKey || !ARROWS.includes(e.key)) return false;
  e.preventDefault();
  if (e.type === 'keydown') followArrow(e.key);
  return true;
}

/** The functions the calls between them go through: a test's world replaces one by assigning its name (testing/page-names). */
const own = {
  wrapInGridCard,
  unwrapGridCards,
  focusGridCard,
  showGridView,
  hideGridView,
  toggleGridView,
  updateGridColumns,
  sessionNavRows,
  getOrderedOpenSessionIds,
  navigateSession,
  navigateGrid,
};
export const gridCalls = own;

/** The module's variables, read and set by whoever replaces them (the page variables gridCards and gridFocusedSessionId of a test's world). */
export const gridPageVariables = {
  gridCards: {
    get: (): Map<string, HTMLElement> => gridCardMap,
    set: (value: Map<string, HTMLElement>): void => {
      gridCardMap = value;
    },
  },
  gridFocusedSessionId: {
    get: (): string | null => gridFocusedSessionId,
    set: (value: string | null): void => {
      gridFocusedSessionId = value;
    },
  },
};
