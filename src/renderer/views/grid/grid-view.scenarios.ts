// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page and the helpers of the session grid's coverage tests (grid-view.coverage-*.test.tsx).
import { vi } from 'vitest';
import { app, openSessions, sessionMap } from '../../app/shell/state';
import type { AppSession, OpenSessionEntry } from '../../app/shell/state';
import { gridPageVariables } from './grid-view';

const PAGE = `
<div id="sidebar-content"></div>
<div id="plan-viewer" style="display:block"></div><div id="stats-viewer" style="display:block"></div>
<div id="memory-viewer" style="display:block"></div><div id="settings-viewer" style="display:block"></div>
<div id="process-viewer" style="display:block"></div><div id="jsonl-viewer" style="display:block"></div>
<div id="terminal-area" style="display:none">
  <div id="placeholder"></div><div id="terminal-header"></div>
  <div id="grid-viewer" style="display:none"><span id="grid-viewer-count"></span></div>
  <div id="terminals"></div>
</div>`;

export const byId = (id: string): HTMLElement => document.getElementById(id) as HTMLElement;
export const terminalOf = (id: string): { focus: ReturnType<typeof vi.fn> } => (openSessions.get(id) as unknown as { terminal: { focus: ReturnType<typeof vi.fn> } }).terminal;

/** The made-up page, and the shell's state and the grid's variables as a new page has them. */
export function resetGridPage(): void {
  document.body.replaceChildren(...new DOMParser().parseFromString(PAGE, 'text/html').body.childNodes);
  localStorage.clear();
  openSessions.clear();
  sessionMap().clear();
  app.gridViewActive = false;
  app.activeSessionId = null;
  app.activePtyIds = new Set();
  app.sortedOrder = [];
  app.cachedProjects = [];
  app.activeTab = 'sessions';
  gridPageVariables.gridCards.set(new Map());
  gridPageVariables.gridFocusedSessionId.set(null);
}

/** Opens a session: its terminal container in #terminals and, when asked, its row in the sidebar. */
export function open(id: string, session: Partial<AppSession> | null, options: { row?: boolean; closed?: boolean; own?: boolean } = {}): HTMLElement {
  const element = document.createElement('div');
  element.className = 'terminal-container';
  element.dataset.id = id;
  byId('terminals').appendChild(element);
  const entry = { element, terminal: { focus: vi.fn() }, closed: options.closed ?? false } as unknown as OpenSessionEntry & { session?: unknown };
  if (session && options.own) entry.session = { sessionId: id, ...session };
  openSessions.set(id, entry);
  if (session && !options.own) sessionMap().set(id, { sessionId: id, ...session });
  if (options.row !== false) {
    const row = document.createElement('div');
    row.className = 'session-item';
    row.dataset.sessionId = id;
    byId('sidebar-content').appendChild(row);
  }
  return element;
}

/** What #terminals holds, in order: H for a project heading, C for a card, T for a terminal that is not wrapped. */
export function layout(): string[] {
  return Array.from(byId('terminals').children, (c) => {
    const el = c as HTMLElement;
    if (el.classList.contains('grid-project-heading')) return `H:${el.textContent}`;
    if (el.classList.contains('grid-card')) return `C:${el.dataset.sessionId}`;
    return `T:${el.dataset.id}`;
  });
}
