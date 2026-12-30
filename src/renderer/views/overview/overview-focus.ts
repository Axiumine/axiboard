// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The session in focus on the Session Overview (overview.ts), and the card that fills the page.
import { present } from '../../../common/present';
import { openTerminals, outer, own, ovState, part, someHelpers, vars } from './overview-state';
import type { TerminalEntry } from './overview-types';

/** What holds session `id` on the page: its card, or its pane beside the cards (dock.ts). */
export function overviewHolderOf(id: string): HTMLElement | null {
  return outer.gridCards().get(id) || outer.overviewDockPaneOf(id) || null;
}

/** The list's row of the session is the active one. */
function markInList(id: string): void {
  outer.queryAllInPage('.session-item.active').forEach((item) => item.classList.remove('active'));
  outer.queryInPage(`.session-item[data-session-id="${CSS.escape(id)}"]`)?.classList.add('active');
}

/** A project's Cards: the tab's Split shows this session when the user goes back to it. */
function rememberForSplit(id: string): void {
  const known = someHelpers();
  if (!vars.scope || typeof known.rememberProjectSession !== 'function') return;
  known.rememberProjectSession(vars.scope.projectId, id);
  if (typeof known.saveProjectsUi === 'function') known.saveProjectsUi();
}

/** The card, or the pane, is drawn as the one in focus, and brought into view. */
function showFocused(card: HTMLElement): void {
  for (const other of ovState.cards.values()) other.classList.toggle('focused', other === card);
  outer.paintOverviewDock();
  if (!ovState.maximized && card.classList.contains('ov-card')) card.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

/** Make a card, or a docked session's pane, the session in focus without leaving the page. */
export function selectOverviewCard(id: string | null | undefined, { focusTerminal = true }: { focusTerminal?: boolean | undefined } = {}): void {
  const card = id ? own.overviewHolderOf(id) : null;
  if (!id || !card || !ovState.root?.contains(card)) return;
  outer.setActiveSession(id);
  outer.clearNotifications(id);
  markInList(id);
  showFocused(card);
  rememberForSplit(id);
  outer.refreshSessionsBar();
  if (focusTerminal) openTerminals().get(id)?.terminal.focus();
}

/** An open session's card is its live one, even while its closed card is still drawn. */
const closedCard = (id: string): HTMLElement | null => (!openTerminals().has(id) ? outer.overviewClosedCardOf(id) : null);

/** A session that has no card drawn now gets one, and the page turns to it. */
function drawCardOf(root: HTMLElement, id: string): void {
  if (root.contains(own.overviewHolderOf(id) || closedCard(id) || null)) return;
  own.renderSessionOverview();
  const page = ovState.pageOf.get(id);
  if (page !== undefined && page !== ovState.page) {
    ovState.page = page;
    own.renderSessionOverview();
  }
}

/** Focus a session's card, turning to its page; a session just started gets its card first. */
export function overviewFocus(id: string | null | undefined): void {
  if (!id || !own.isSessionOverviewOpen()) return;
  const root = present(ovState.root, 'page');
  drawCardOf(root, id);
  if (root.contains(own.overviewHolderOf(id))) {
    own.selectOverviewCard(id);
  } else if (closedCard(id)) {
    // A closed session's card takes the keys; the session in focus stays the one it was.
    outer.focusOverviewClosedCard(id);
  } else {
    // Not on the page (filtered out): it is still the session in focus.
    outer.setActiveSession(id);
    outer.clearNotifications(id);
  }
}

/** `entry`'s card fills the page from now on, or none does. */
function setMaximized(entry: TerminalEntry, card: HTMLElement): void {
  const wasMaximized = ovState.maximized === entry;
  for (const other of ovState.cards.values()) {
    other.classList.remove('ov-maximized');
    other.querySelector('.ov-btn-max')?.classList.remove('active');
  }
  ovState.maximized = wasMaximized ? null : entry;
  card.classList.toggle('ov-maximized', !wasMaximized);
  part(card, '.ov-btn-max').classList.toggle('active', !wasMaximized);
}

/** The card fills the page's body; again, or Esc, puts it back. A docked session's pane does the same (dock.ts). */
export function toggleOverviewMaximize(id: string): void {
  if (outer.toggleOverviewDockZoom(id)) return;
  const card = outer.gridCards().get(id);
  const entry = openTerminals().get(id);
  if (!card || !entry || !ovState.root?.contains(card)) return;
  setMaximized(entry, card);
  // Beside docked sessions, the cards' area fills the body around it.
  outer.paintOverviewDock();
  // The card is the session in focus; the keys stay where they are, so Esc can put it back.
  own.selectOverviewCard(id, { focusTerminal: false });
}

/** The session that fills the page's body: a maximized card's, or a docked pane's. */
export function overviewMaximizedId(): string | null {
  if (ovState.maximized) return ovState.maximized.session.sessionId;
  return outer.overviewDockZoomedId();
}
