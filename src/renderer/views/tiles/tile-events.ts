// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What moves the focus to a pane, and what a pane does when its session is re-keyed or its process exits.
import { app, sessionWindow } from '../../app/shell/state';
import { pageGpu } from '../../terminal/terminal-gpu';
import type { TerminalEntry } from '../../terminal/terminal-manager';
import { activeElementInPage, queryAllInPage, queryInPage } from '../sidebar/owner-document';
import type { SplitSourceSession } from '../split/session-split';
import { forgetGone } from './tile-missing';
import { own, shell } from './tile-own';
import { isTileId, tileOpen, tileSessions, tileState } from './tile-state';
import type { TileSeen } from './tile-state';

/** The sidebar's row, the header, the file panel and the project's remembered session follow the pane of `id`. */
function showAsActive(id: string, entry: TerminalEntry): void {
  // The layout stays on screen: the .visible terminal is the one in focus.
  const shown = [...tileState.panes.values()]
    .map(pane => pane.querySelector('.tile-pane-body > .terminal-container.visible')).find(Boolean);
  if (shown) {
    shown.classList.remove('visible');
    entry.element.classList.add('visible');
  }
  shell.setActiveSession(id);
  shell.clearNotifications(id);
  queryAllInPage('.session-item.active').forEach(el => el.classList.remove('active'));
  queryInPage(`.session-item[data-session-id="${CSS.escape(id)}"]`)?.classList.add('active');
  const session = own.tileSessionOf(id) || entry.session;
  void shell.showTerminalHeader(session);
  rememberInProject(session, id);
  shell.refreshProjectDrawers();
}

function rememberInProject(session: SplitSourceSession, id: string): void {
  const projects = shell.helpers();
  const info = typeof projects.projectForSession === 'function' ? projects.projectForSession(session) : null;
  if (info && typeof projects.rememberProjectSession === 'function') {
    projects.rememberProjectSession(info.project, id);
    if (typeof projects.saveProjectsUi === 'function') projects.saveProjectsUi();
  }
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
  if (app.activeSessionId !== id) showAsActive(id, entry);
  tileState.focusedId = id;
  tileState.mount?.update(tileState.tree, { focusedId: id, zoomedId: tileState.zoomedId });
  pageGpu()?.touch(id);
  own.refreshTileHeaderButtons();
  // Browse files is pressed for the pane in focus only.
  own.paintTilePanes();
  if (focusTerminal) entry.terminal.focus();
  return true;
}

/** The pane, the focus and the zoom of the old id are the new one's. */
function rekeyPane(oldId: string, newId: string): void {
  const pane = tileState.panes.get(oldId);
  if (pane && !tileState.panes.has(newId)) {
    tileState.panes.delete(oldId);
    tileState.panes.set(newId, pane);
    pane.dataset.sessionId = newId;
  }
  if (tileState.focusedId === oldId) tileState.focusedId = newId;
  if (tileState.zoomedId === oldId) tileState.zoomedId = newId;
}

function keepHeader(newId: string): void {
  // The shell (ipc.ts) writes the new id into #terminal-header even when another pane has the focus.
  if (app.activeSessionId !== newId && app.activeSessionId && tileState.panes.has(app.activeSessionId) && own.tileViewOnScreen()) {
    const active = own.tileSessionOf(app.activeSessionId);
    if (active) void shell.showTerminalHeader(active);
  }
}

/** Codex's real id, or a fork's: the layouts, the launch spec and the pane follow it. */
export function rekeyTile(oldId: unknown, newId: unknown): void {
  if (!isTileId(oldId) || !isTileId(newId) || oldId === newId) return;
  tileState.rekeys.set(oldId, newId);
  for (const old of [...tileState.rekeys.keys()].slice(0, -50)) tileState.rekeys.delete(old);
  own.tileStore().rekey(oldId, newId);
  shell.rekeyLaunchSpec(oldId, newId);
  rekeyPane(oldId, newId);
  if (tileState.tree && own.tileHasLeaf(tileState.tree, oldId)) own.refreshTileView();
  keepHeader(newId);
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
    forgetGone(own.tileStore(), id, !!sessionWindow());
    return;
  }
  const layout = own.tileStore().layoutOf(id, tileState.scope);
  if (!layout || layout.id !== tileState.layoutId) return;
  own.refreshTileView();
  if (seen.onScreen && seen.focused && !tileOpen().has(id)) {
    const next = own.tileFocusAfter(layout.tree, id);
    if (!next) return;
    const away = seen.keys === false ? activeElementInPage() : null;
    shell.showSession(next);
    own.keepTileKeysAway(away);
  }
}
