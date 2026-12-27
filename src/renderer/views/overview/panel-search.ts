// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The panel's search (panel.ts): by title and folder name, and by what the messages say; what it leaves out and keeps,
// its results bar and "Stop N running".
import type { MenuItem } from '../../ui/menu-model';
import type { RunningWork } from '../project-flows/flows-env';
import type { OverviewSession } from './overview';
import { part } from './panel-parts';
import { OVP_MESSAGE_SEARCH_MIN, OVP_SEARCH_DEBOUNCE_MS, outer, own, ovPanel, overviewLeftOut, overviewSearchKept, search } from './panel-state';
import type { FolderInfo, OverviewResults, OverviewSearch } from './panel-state';
import { present } from '../../../common/present';

interface SearchDeps {
  sessions: OverviewSession[];
  folderOf: (session: OverviewSession) => FolderInfo | undefined;
  search: { inMessages: boolean; which: string; n: number };
  searchMessages: ((query: string, options: { which: string; n: number }) => Promise<string[] | null | undefined>) | null;
}

/** What the messages say the query finds; none when they cannot be searched. */
async function messageHits(q: string, { search: how, searchMessages }: SearchDeps): Promise<string[]> {
  if (!how.inMessages || q.length < OVP_MESSAGE_SEARCH_MIN || typeof searchMessages !== 'function') return [];
  try {
    return (await searchMessages(q, { which: how.which, n: how.n })) || [];
  } catch {
    return []; /* the titles and folders stay */
  }
}

/**
 * The sessions a query finds: by title or folder name always, and with
 * "Search in messages" by what their messages say, from 3 characters.
 * `searchMessages(query, { which, n })` resolves to ids.
 */
export async function overviewSearchIds(query: string | null | undefined, deps: SearchDeps): Promise<Set<string>> {
  const q = (query || '').trim();
  const ids = new Set<string>();
  if (!q) return ids;
  const lower = q.toLowerCase();
  for (const session of deps.sessions) {
    const folder = (deps.folderOf(session)?.label || '').toLowerCase();
    if (outer.sessionTitleMatches(session, q) || folder.includes(lower)) ids.add(session.sessionId);
  }
  for (const id of await messageHits(q, deps)) ids.add(id);
  return ids;
}

/** Search the page for `query`; an empty one ends the search. A search that ends after a later one is dropped. */
export async function runOverviewSearch(query: string | null | undefined): Promise<void> {
  const q = (query || '').trim();
  const seq = ++ovPanel.seq;
  if (!q) {
    own.setOverviewSearch(null);
    return;
  }
  const searchSessions = outer.panelApi()?.searchSessions;
  const ids = await own.overviewSearchIds(q, {
    sessions: outer.overviewSessions(),
    folderOf: outer.overviewFolderOf,
    search: outer.ensureOverviewPrefs().search,
    searchMessages: typeof searchSessions === 'function' ? (text, options) => searchSessions(text, options) : null,
  });
  if (seq !== ovPanel.seq) return;
  own.setOverviewSearch({ query: q, ids });
}

/** A query typed in a search field (the panel's, a project's Cards bar's): run once the typing pauses. */
export function typeOverviewSearch(query: string): void {
  clearTimeout(ovPanel.timer);
  ovPanel.timer = setTimeout(() => {
    void own.runOverviewSearch(query);
  }, OVP_SEARCH_DEBOUNCE_MS);
}

/** The page's setOverviewSearch (published by that name): swaps the search and redraws; the exported setOverviewSearch above only assigns the variable. */
export function changeOverviewSearch(next: OverviewSearch | null): void {
  // A new query starts with nothing left out and nothing kept; the same query keeps what was.
  const changed = (next?.query ?? null) !== (search.current?.query ?? null);
  if (changed) {
    overviewLeftOut.clear();
    overviewSearchKept.clear();
  } else if (next) {
    for (const id of overviewSearchKept) next.ids.add(id);
  }
  search.current = next;
  // A new or ended search draws the page anew, in the sort's order, from its first page.
  if (changed) outer.ovState.page = 0;
  own.refreshOverviewTab({ resort: changed });
}

/**
 * A session started from the page while a search is on is one of its results:
 * it would get no card otherwise. It stays one when the same query runs again.
 */
export function keepInOverviewSearch(id: string): void {
  if (!search.current || !id) return;
  search.current.ids.add(id);
  overviewSearchKept.add(id);
}

/**
 * A session changed id (Codex's real id, a fork, a plan accepted): a result
 * is still one, and a session left out is still left out, under the new id.
 * The old id stays: a fork's earlier session is still the one it was.
 */
export function followOverviewSearchRekey(oldId: string, newId: string): void {
  if (!oldId || !newId || oldId === newId) return;
  if (search.current?.ids.has(oldId)) search.current.ids.add(newId);
  if (overviewSearchKept.has(oldId)) overviewSearchKept.add(newId);
  if (overviewLeftOut.has(oldId)) overviewLeftOut.add(newId);
}

/** The search again, now: "Search in messages", First / Last / All or N changed. A box just emptied ends it. */
export function rerunOverviewSearch(): Promise<void> | undefined {
  clearTimeout(ovPanel.timer);
  const input = ovPanel.el?.querySelector<HTMLInputElement>('.ovp-search-input');
  return input ? own.runOverviewSearch(input.value) : undefined;
}

/**
 * "N results" and "Stop N running", from what the page's last render counted
 * (overviewLastResults): its total, as the page's header says, and its running
 * cards once each. Null without a render (the page closed).
 */
export function overviewSearchSummary(results: OverviewResults | null): { count: number; running: number } | null {
  if (!results) return null;
  return { count: results.total, running: new Set(results.runningIds).size };
}

/**
 * "Leave out of this search", for a card's menu (session-overview.js and
 * session-overview-closed.js): while a search is on, one item that takes the
 * card's sessions off the page until "Restore N left out" or a new query.
 * Nothing without a search.
 */
export function overviewLeaveOutItems(ids: Array<string | null | undefined> | undefined): MenuItem[] {
  const list = (ids || []).filter((id): id is string => !!id);
  if (!search.current || list.length === 0) return [];
  return [{ sep: true }, { label: 'Leave out of this search', icon: outer.PICONS.x(14), onClick: () => own.leaveOutOfOverviewSearch(list) }];
}

/** The sessions go off the page for this search; the page and the panel (Restore N left out) are drawn again. */
export function leaveOutOfOverviewSearch(ids: string[]): void {
  for (const id of ids) overviewLeftOut.add(id);
  own.refreshOverviewTab();
}

/** The running sessions of `ids`, each once, as the app or the open terminals know them. */
function sessionsOf(ids: string[]): OverviewSession[] {
  return [...new Set(ids)].map((id) => outer.sessionMap().get(id) || outer.openSessions.get(id)?.session).filter((s) => !!s);
}

/** Stop every running session the search shows on the page, after one confirmation. */
export async function stopOverviewResults(): Promise<void> {
  const results = outer.overviewLastResults();
  if (!search.current || !results) return;
  const sessions = sessionsOf(results.runningIds);
  if (!sessions.length) return;
  const busy = sessions.filter((s) => outer.sessionBusyState.get(s.sessionId) === true);
  const running: RunningWork = { sessions, tasks: [], busy };
  if (!(await outer.projectFlows().confirmStopWork(null, running, { where: `matching "${search.current.query}"` }))) return;
  await outer.projectFlows().stopRunningWork(running);
  outer.refreshSidebar();
}

/** "N results", while the page's last render counted them. */
function paintCount(bar: HTMLElement, summary: { count: number } | null): void {
  const count = part(bar, '.ovp-results-count');
  count.hidden = !summary;
  if (!summary) {
    count.textContent = '';
    return;
  }
  const plural = summary.count === 1 ? '' : 's';
  count.textContent = `${summary.count} result${plural}`;
}

/**
 * The bar under the search: "N results" and "Stop N running" as the page's
 * last render counted them (drawn after it: refreshOverviewTab and
 * setOverviewPrefs draw the page first), and "Restore N left out" when some are.
 */
export function syncOverviewResults(): void {
  const bar = part(present(ovPanel.el, 'panel'), '.ovp-results');
  const summary = search.current ? own.overviewSearchSummary(outer.overviewLastResults()) : null;
  bar.hidden = !search.current || (!summary && overviewLeftOut.size === 0);
  if (bar.hidden) return;
  paintCount(bar, summary);
  const restore = part(bar, '.ovp-restore');
  restore.hidden = overviewLeftOut.size === 0;
  restore.textContent = `Restore ${overviewLeftOut.size} left out`;
  const stop = part(bar, '.ovp-stop');
  stop.hidden = !summary || summary.running === 0;
  stop.textContent = `Stop ${summary?.running || 0} running`;
}
