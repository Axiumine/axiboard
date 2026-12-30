// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Sessions tab's bar says of the view on screen (sessions-tab.ts draws it): the view switched to, why Chat
// is off, and the Cards' Sort, Reverse order and "Filter & view" count.
import type { OverviewPrefs } from '../overview/session-overview-model';
import { ensureOverviewPrefs, overviewAppliedPrefs } from '../overview/overview';
import { getOverviewSearch } from '../overview/panel';
import { activeElementInPage } from '../sidebar/owner-document';
import type { SessionsBarState, SessionsTabMode } from './SessionsBar';

export function switchedTo({ cards, inChat }: { cards: boolean; inChat: object | null }): SessionsTabMode {
  if (cards) return 'cards';
  return inChat ? 'chat' : 'terminal';
}

/** Why Chat cannot be chosen, or null when it can; `noneToTell`: no session in focus says so, the project has none. */
export function chatOffReason({ available, noneToTell }: { available: boolean; noneToTell: boolean }): string | null {
  if (available) return null;
  return noneToTell ? 'No session with a coding agent is open in this project, so there is no chat to show' : 'A plain terminal session has no chat: open a session with a coding agent to see its chat';
}

/** How many choices hide sessions or search them: the filters set, Include closed, a search. */
export function sessionsViewChoicesOn(prefs: OverviewPrefs): number {
  const f = prefs.filters;
  let n = Number(f.status !== 'all') + Number(f.pinned !== 'all') + Number(f.clis.length > 0) + Number(f.period !== 'any') + Number(!!f.place);
  if (prefs.includeClosed) n++;
  if (getOverviewSearch()) n++;
  return n;
}

/**
 * The bar's controls of the cards, and the Sort's value: null while the list is in focus, which leaves it alone
 * (React does not hold it). `choicesOn` counts the choices that hide sessions.
 */
export function cardsControls(bar: HTMLElement, choicesOn: (prefs: OverviewPrefs) => number): { patch: Partial<SessionsBarState>; sortValue: string | null } {
  const prefs = ensureOverviewPrefs();
  const sort = bar.querySelector('.ax-sort');
  const sortValue = activeElementInPage() !== sort ? prefs.sort.by : null;
  const dirAsc = prefs.sort.dir === 'asc';
  const active = choicesOn(overviewAppliedPrefs());
  return { patch: { dirAsc, badgeHidden: active === 0, badgeText: String(active) }, sortValue };
}
