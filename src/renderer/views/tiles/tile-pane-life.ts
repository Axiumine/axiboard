// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A pane filled with its session's terminal, painted as its session is, resumed and taken away.
import { paintSessionAgent } from '../agent-profiles/session-agent';
import { app, el, ideLostSessions, sessionBusyState } from '../../app/shell/state';
import { claimTilePaneTerminal, releaseTilePaneTerminal, renderTilePane, unmountTilePane } from './TilePane';
import { own, shell } from './tile-own';
import { tileOpen, tileState } from './tile-state';
import type { TilePaneElement } from './tile-state';

/**
 * The end of a pane createTilePane made: its observer stops, its terminal (if
 * still in it) goes back to #terminals as it is (still running, still .visible
 * and fitted again if it was), and the pane leaves the page.
 */
export function disposeTilePane(pane: TilePaneElement): void {
  pane.tileResize?.disconnect();
  const header = pane.querySelector('.tile-pane-header');
  if (header) paintSessionAgent(header, null, null);
  const container = pane.querySelector<HTMLElement>('.tile-pane-body > .terminal-container');
  if (container) {
    container.classList.remove('tile-mode');
    releaseTilePaneTerminal(pane, el('terminalsEl'));
    const entry = tileOpen().get(String(pane.dataset.sessionId));
    if (entry && entry.element === container && container.classList.contains('visible')) shell.fitAndScroll(entry);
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
  const body = pane.querySelector('.tile-pane-body');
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
  const ide = !!shell.filePanelState().get(id)?.mcpActive;
  const runningLabel = ideLost ? 'Running · IDE off' : 'Running';
  return { running, busy, ideLost, ide, label: running ? runningLabel : 'Stopped' };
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
    .then(() => shell.openSession(session))
    .catch((err: unknown) => console.warn(`[tiles] Could not resume the session ${id}:`, err))
    .finally(() => {
      if (button) button.disabled = false;
    });
}

/** A pane of the Session tab leaves; its terminal keeps running (disposeTilePane). */
export function releaseTilePane(id: string): void {
  const pane = tileState.panes.get(id);
  if (!pane) return;
  tileState.panes.delete(id);
  own.disposeTilePane(pane);
}
