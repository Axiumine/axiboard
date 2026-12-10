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
import { createElement } from 'react';
import { mountIsland, unmountIsland } from '../../app/mount';
import { setActiveSession } from '../../app/shell/core';
import { clearNotifications } from '../../app/shell/activity';
import { confirmAndStopSession, updateRunningIndicators } from '../../app/shell/running';
import { app, el, openSessions, sessionMap } from '../../app/shell/state';
import { replaceable } from '../../app/shell/replaceable';
import { fitAndScroll, platformIsMac, showSession } from '../../terminal/terminal-manager';
import { ICONS } from '../../ui/icons';
import { cleanDisplayName, formatDate, shortProjectPath } from '../../ui/utils';
import {
  commandPaletteOpenAt, closeCommandPalette, openCommandPalette, openPromptImprover, promptImproverMade, sessionCanImprove,
  sessionHasCommandCatalog,
} from '../commands/page-calls';
import { overviewToggle } from '../overview/overview';
import { projectsTabNavRows } from '../projects/drawers-render';
import { getJsonlSearch } from '../transcript/viewer';
import { terminalRegistry } from '../../terminal/registry';
import { queryAllInPage, queryInPage } from '../sidebar/owner-document';
import { GridCardFooter, GridCardHeader, GridProjectHeading } from './GridCard';

/** A session row, as the app shell keeps it (the fields the grid reads). */
interface GridSession {
  name?: string;
  aiTitle?: string;
  summary?: string;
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

interface ProjectOrder { projectPath: string }

// The app's open terminals and sessions (app/shell/state.ts), with the fields the grid reads.
const gridOpen = (): Map<string, GridEntry> => openSessions as unknown as Map<string, GridEntry>;
const gridSessions = (): Map<string, GridSession> => sessionMap() as unknown as Map<string, GridSession>;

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
const showSessionNow = (sessionId: string): void => { showSession(sessionId); };

export function wrapInGridCard(sessionId: string): void {
  const entry = gridOpen().get(sessionId);
  const session = gridSessions().get(sessionId) || (entry && entry.session);
  if (!session || !entry) return;

  const displayName = cleanDisplayName(session.name || session.aiTitle || session.summary) || sessionId;
  const shortProject = shortProjectPath(session.projectPath);

  // Create card wrapper
  const card = document.createElement('div');
  card.className = 'grid-card';
  card.dataset.sessionId = sessionId;

  // Header: React draws its content (dot, name, project, buttons) inside it.
  const header = document.createElement('div');
  header.className = 'grid-card-header';
  mountIsland(header, createElement(GridCardHeader, {
    sessionId,
    displayName,
    shortProject,
    running: app.activePtyIds.has(sessionId),
    // The session's Commands palette (command-catalog-view.js), under this card's button.
    commandsIcon: sessionHasCommandCatalog(session) ? ICONS.commands(12) : null,
    // The prompt improver (prompt-improver-view.js), for a CLI session; hidden while it is off.
    improve: promptImproverMade() && session.type !== 'terminal'
      ? { icon: ICONS.sparkle(12), visible: sessionCanImprove(session) }
      : null,
    onStop: () => confirmAndStopSession(sessionId),
    onCommands: (button) => {
      if (commandPaletteOpenAt(button)) { closeCommandPalette(); return; }
      own.focusGridCard(sessionId);
      openCommandPalette({ anchor: button });
    },
    onImprove: (button) => {
      own.focusGridCard(sessionId);
      openPromptImprover({ anchor: button });
    },
  }), { sync: true });

  // Footer
  const footer = document.createElement('div');
  footer.className = 'grid-card-footer';
  mountIsland(footer, createElement(GridCardFooter, { time: formatDate(new Date(session.modified as string)) }), { sync: true });

  // Build the card DOM
  card.appendChild(header);
  entry.element.classList.add('visible', 'grid-mode');
  card.appendChild(footer);
  // The terminal goes between them through TerminalRegistry (the same xterm; the grid fits it when it shows).
  terminalRegistry.adopt(sessionId, card, { before: footer, fit: false });

  // Insert card into the correct project group in the grid
  if (app.gridViewActive) {
    const pp = session.projectPath || '';
    // Find or create the project heading for this session
    let targetHeading: HTMLElement | null = null;
    for (const h of el('terminalsEl').querySelectorAll<HTMLElement>('.grid-project-heading')) {
      if (h.dataset.projectPath === pp) { targetHeading = h; break; }
    }
    if (!targetHeading) {
      targetHeading = document.createElement('div');
      targetHeading.className = 'grid-project-heading';
      targetHeading.dataset.projectPath = pp;
      mountIsland(targetHeading, createElement(GridProjectHeading, { text: pp ? shortProjectPath(pp) : 'Other' }), { sync: true });
      // Insert heading in sortedOrder position
      const orderIndex = new Map(app.sortedOrder.map((e, i) => [e.projectPath, i]));
      const myIdx = orderIndex.get(pp);
      let inserted = false;
      if (myIdx !== undefined) {
        for (const h of el('terminalsEl').querySelectorAll<HTMLElement>('.grid-project-heading')) {
          const hIdx = orderIndex.get(h.dataset.projectPath as string);
          if (hIdx !== undefined && hIdx > myIdx) {
            el('terminalsEl').insertBefore(targetHeading, h);
            inserted = true;
            break;
          }
        }
      }
      if (!inserted) el('terminalsEl').appendChild(targetHeading);
    }
    // Insert card after the heading and any existing cards in this group
    // (find next heading or end of container)
    let insertBefore = targetHeading.nextSibling as HTMLElement | null;
    while (insertBefore && !insertBefore.classList.contains('grid-project-heading')) {
      insertBefore = insertBefore.nextSibling as HTMLElement | null;
    }
    el('terminalsEl').insertBefore(card, insertBefore);
  } else {
    // Not in grid view: just place where the terminal container was
    el('terminalsEl').appendChild(card);
  }

  // Click header or footer to focus
  header.addEventListener('mousedown', (e) => {
    e.stopPropagation();
    own.focusGridCard(sessionId);
  });
  // Double-click header to switch to full terminal view
  header.addEventListener('dblclick', (e) => {
    e.stopPropagation();
    gridFocusedSessionId = sessionId;
    own.toggleGridView();
  });
  footer.addEventListener('mousedown', (e) => {
    e.stopPropagation();
    own.focusGridCard(sessionId);
  });

  // Clicking/focusing the terminal area also selects the card
  entry.element.addEventListener('focusin', () => {
    if (app.gridViewActive && gridFocusedSessionId !== sessionId) {
      own.focusGridCard(sessionId);
    }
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
      terminalRegistry.restore(entry.element, { to: card.parentNode!, before: card });
    }
    unmountCard(card);
    card.remove();
  }
  gridCardMap.clear();
  // Remove project headings inserted by showGridView
  el('terminalsEl').querySelectorAll('.grid-project-heading').forEach(heading => {
    unmountIsland(heading, { sync: true });
    heading.remove();
  });
}

export function focusGridCard(sessionId: string): void {
  gridFocusedSessionId = sessionId;
  setActiveSession(sessionId);
  clearNotifications(sessionId);
  // Update sidebar active highlight
  queryAllInPage('.session-item.active').forEach(item => item.classList.remove('active'));
  const sidebarItem = queryInPage(`.session-item[data-session-id="${sessionId}"]`);
  if (sidebarItem) sidebarItem.classList.add('active');
  // Update visual focus
  document.querySelectorAll('.grid-card').forEach(c => c.classList.remove('focused'));
  const card = gridCardMap.get(sessionId);
  if (card) {
    card.classList.add('focused');
    card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }
  const entry = gridOpen().get(sessionId);
  if (entry) entry.terminal.focus();
}

export function showGridView(): void {
  app.gridViewActive = true;
  localStorage.setItem('gridViewActive', '1');
  el('placeholder').style.display = 'none';
  el('terminalHeader').style.display = 'none';

  // Hide other viewers but keep terminal-area visible
  el('planViewer').style.display = 'none';
  el('statsViewer').style.display = 'none';
  el('memoryViewer').style.display = 'none';
  el('settingsViewer').style.display = 'none';
  el('processViewer').style.display = 'none';
  el('jsonlViewer').style.display = 'none';
  getJsonlSearch()?.close(false);
  el('terminalArea').style.display = '';

  // Switch #terminals to grid layout
  el('terminalsEl').classList.add('grid-layout');

  // Collect open (non-closed) session IDs
  const openSet = new Set<string>();
  for (const [sid, entry] of openSessions) {
    if (!entry.closed) openSet.add(sid);
  }

  // Use cachedProjects sorted by sortedOrder: same grouping & order as sidebar
  const projects = [...app.cachedProjects];
  if (app.sortedOrder.length > 0) {
    const orderIndex = new Map(app.sortedOrder.map((e, i) => [e.projectPath, i]));
    projects.sort((a, b) => {
      const aPos = orderIndex.get(a.projectPath);
      const bPos = orderIndex.get(b.projectPath);
      if (aPos !== undefined && bPos !== undefined) return aPos - bPos;
      if (aPos === undefined && bPos !== undefined) return -1;
      if (aPos !== undefined && bPos === undefined) return 1;
      return 0;
    });
  }

  // Hide all terminals first, then wrap cards in sidebar order (grouped by project)
  document.querySelectorAll('.terminal-container').forEach(container => container.classList.remove('visible'));
  const sessionIds: string[] = [];
  // Walk sidebar items to get sessions in display order, grouped by project
  const sidebarItems = el('sidebarContent').querySelectorAll<HTMLElement>('.session-item[data-session-id]');
  // The flat list can come back to a folder after another one: one heading each.
  const headed = new Set<string>();
  for (const item of sidebarItems) {
    const sid = item.dataset.sessionId as string;
    if (!openSet.has(sid)) continue;
    // Determine project path for this session
    const session = gridSessions().get(sid);
    const projectPath = session ? session.projectPath : null;
    // Add the project's heading the first time it comes up
    if (projectPath && !headed.has(projectPath)) {
      headed.add(projectPath);
      const heading = document.createElement('div');
      heading.className = 'grid-project-heading';
      heading.dataset.projectPath = projectPath;
      mountIsland(heading, createElement(GridProjectHeading, { text: shortProjectPath(projectPath) }), { sync: true });
      el('terminalsEl').appendChild(heading);
    }
    own.wrapInGridCard(sid);
    sessionIds.push(sid);
  }

  // Show grid header bar with session count
  el('gridViewer').style.display = 'block';
  el('gridViewerCount').textContent = sessionIds.length + ' session' + (sessionIds.length !== 1 ? 's' : '');

  // Fit all terminals after layout resolves
  for (const sid of sessionIds) {
    const entry = gridOpen().get(sid);
    if (entry) fitAndScroll(entry as unknown as Parameters<typeof fitAndScroll>[0]);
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
export function sessionNavRows(): ArrayLike<HTMLElement> {
  if (app.activeTab === 'projects' && !app.gridViewActive) return projectsTabNavRows() as unknown as ArrayLike<HTMLElement>;
  return el('sidebarContent').querySelectorAll<HTMLElement>('.session-item[data-session-id]');
}

// Returns ordered list of open (non-closed) session IDs matching the visible list.
export function getOrderedOpenSessionIds(): string[] {
  const ids: string[] = [];
  for (const item of Array.from(own.sessionNavRows())) {
    const sid = item.dataset.sessionId as string;
    const entry = gridOpen().get(sid);
    if (entry && !entry.closed && !ids.includes(sid)) ids.push(sid);
  }
  return ids;
}

/** navigateSession itself, without the wrappers. */
function navigateSessionNow(direction: number): void {
  const ids = own.getOrderedOpenSessionIds();
  const current = app.gridViewActive ? gridFocusedSessionId : app.activeSessionId;
  const idx = ids.indexOf(current as string);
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

// Navigate the grid in 2D by visual position using bounding rects.
// Project headings break the simple index math, so we use actual screen positions.
export function navigateGrid(direction: string): void {
  if (!app.gridViewActive) return;
  const cards = [...el('terminalsEl').querySelectorAll<HTMLElement>('.grid-card')];
  if (cards.length === 0) return;
  const currentCard = gridCardMap.get((gridFocusedSessionId || app.activeSessionId) as string);
  if (!currentCard || !cards.includes(currentCard)) {
    for (const [sid, card] of gridCardMap) {
      if (card === cards[0]) { own.focusGridCard(sid); return; }
    }
    return;
  }
  const cur = currentCard.getBoundingClientRect();
  const curCx = cur.left + cur.width / 2;
  const curCy = cur.top + cur.height / 2;
  let best: HTMLElement | null = null;
  let bestDist = Infinity;
  for (const card of cards) {
    if (card === currentCard) continue;
    const r = card.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    // Filter by direction
    const dx = cx - curCx;
    const dy = cy - curCy;
    let valid = false;
    switch (direction) {
      case 'left': valid = dx < -10; break;
      case 'right': valid = dx > 10; break;
      case 'up': valid = dy < -10; break;
      case 'down': valid = dy > 10; break;
    }
    if (!valid) continue;
    // For left/right prefer same row (small dy), for up/down prefer same column (small dx)
    let dist: number;
    if (direction === 'left' || direction === 'right') {
      dist = Math.abs(dy) * 3 + Math.abs(dx);
    } else {
      dist = Math.abs(dx) * 3 + Math.abs(dy);
    }
    if (dist < bestDist) {
      bestDist = dist;
      best = card;
    }
  }
  if (!best) return;
  for (const [sid, card] of gridCardMap) {
    if (card === best) { own.focusGridCard(sid); return; }
  }
}

// Cmd+Left/Right (Ctrl+Left/Right off the Mac) moves the cursor to the line
// start or end, or by word, in text fields, editors and terminals.
export function isLineJumpKey(e: KeyboardEvent): boolean {
  const mod = platformIsMac() ? e.metaKey : e.ctrlKey;
  return mod && !e.altKey && !e.shiftKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight');
}

// Text fields and editors (CodeMirror is contenteditable) keep Cmd+Arrow for
// moving the cursor, so session navigation leaves those keys to them.
export function isTextEditingTarget(el: Element | null | undefined): boolean {
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || (el as HTMLElement).isContentEditable);
}

// Returns true if the key combo is a session nav shortcut (used by xterm to block without acting)
export function isSessionNavKey(e: KeyboardEvent): boolean {
  const mod = platformIsMac() ? e.metaKey : e.ctrlKey;
  if (!mod || e.altKey) return false;
  if (e.shiftKey && (e.code === 'BracketLeft' || e.code === 'BracketRight')) return true;
  if (!e.shiftKey && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return true;
  return false;
}

export function handleSessionNavKey(e: KeyboardEvent): boolean {
  const mod = platformIsMac() ? e.metaKey : e.ctrlKey;
  if (!mod || e.altKey) return false;

  // Cmd+Shift+[ or Cmd+Shift+]: prev/next session
  // On macOS, Shift changes e.key to { / }, so check code for reliable matching
  if (e.shiftKey && (e.code === 'BracketLeft' || e.code === 'BracketRight')) {
    e.preventDefault();
    if (e.type === 'keydown') own.navigateSession(e.code === 'BracketLeft' ? -1 : 1);
    return true;
  }

  // Cmd+Arrow: in grid view: 2D grid navigation; in single view: left/right cycle sessions
  if (!e.shiftKey && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) {
    e.preventDefault();
    if (e.type === 'keydown') {
      if (app.gridViewActive) {
        const dirMap: Record<string, string> = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' };
        own.navigateGrid(dirMap[e.key]);
      } else {
        const dir = (e.key === 'ArrowLeft' || e.key === 'ArrowUp') ? -1 : 1;
        own.navigateSession(dir);
      }
    }
    return true;
  }

  return false;
}

/** The functions the calls between them go through: a test's world replaces one by assigning its name (testing/page-names). */
const own = {
  wrapInGridCard, unwrapGridCards, focusGridCard, showGridView, hideGridView, toggleGridView, updateGridColumns, sessionNavRows,
  getOrderedOpenSessionIds, navigateSession, navigateGrid,
};
export const gridCalls = own;

/** The module's variables, read and set by whoever replaces them (the page variables gridCards and gridFocusedSessionId of a test's world). */
export const gridPageVariables = {
  gridCards: { get: (): Map<string, HTMLElement> => gridCardMap, set: (value: Map<string, HTMLElement>): void => { gridCardMap = value; } },
  gridFocusedSessionId: { get: (): string | null => gridFocusedSessionId, set: (value: string | null): void => { gridFocusedSessionId = value; } },
};
