// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Painting the Pull Requests tab again after something changed: the list, one
// row, an open row's detail; and opening a row. tab.tsx gives them out.
import { present } from '../../../common/present';
import { prFindPr, prTypingIn, prdState } from './detail-model';
import type { RowProps } from './list';
import { prMultiSummaryText, type MultiEntry } from './list-helpers';
import { prSearchMatch } from './search';
import { itemKey } from './tab-ctl';
import { host } from './tab-host';
import { prIsShown, prItemSelectorFor, prMultiViewKey, prRepoIndex, prRepoState, prSearchOf, prSelectedRepo, prShownRepos, prSummaryText, prTextOf, prViewKey, type Pr, type PrEntry, type PrRepoData, type PrTabState, type Project } from './tab-model';
import { prSearchEnsure } from './tab-reading';
import { prMergeRepoViews, prMultiEntries, prShownView, prTitleEditOf } from './tab-views';

const asMulti = (entries: PrEntry[]): MultiEntry[] => entries;

/**
 * Repaint the summary, the Remote choice and the list, when `repoPath` is one
 * of the repositories on screen. Several repositories answer together: their
 * repaints run once.
 */
export function prRepaint(project: Project, state: PrTabState, repoPath: string): void {
  const body = host().activeBody(project);
  if (!body || !prIsShown(state, repoPath) || !body.querySelector('#pr-list')) return;
  if (prShownRepos(state).length > 1) {
    prQueueRepaint(project, state);
    return;
  }
  prRepaintNow(project, state, body);
}

export function prQueueRepaint(project: Project, state: PrTabState): void {
  if (state.repaintQueued) return;
  state.repaintQueued = true;
  void Promise.resolve().then(() => {
    state.repaintQueued = false;
    const body = host().activeBody(project);
    if (body && body.querySelector('#pr-list')) prRepaintNow(project, state, body);
  });
}

export function prRepaintNow(project: Project, state: PrTabState, body: HTMLElement): void {
  const shown = prShownRepos(state);
  const ctl = host().controller(body);
  if (!shown.length || !ctl) return;
  if (shown.length > 1) {
    const entries = prMultiEntries(project, state);
    ctl.summary = prMultiSummaryText(asMulti(entries));
    ctl.touch('live');
    ctl.paint('remote');
  } else {
    const data = prRepoState(project.id, state, present(shown[0], 'repository').path);
    ctl.summary = prSummaryText(data);
    ctl.touch('live');
    if (!body.querySelector('#pr-remote-slot select:focus')) ctl.paint('remote');
  }
  prPaintList(project, state, body);
}

/** The list is drawn again from what the filter, People and the search show now, unless a field in it has the focus (then it waits). */
export function prPaintList(project: Project, state: PrTabState, body: HTMLElement): void {
  const ctl = host().controller(body);
  const list = body.querySelector<HTMLElement>('#pr-list');
  const repo = prSelectedRepo(state);
  if (!ctl || !list || !repo) return;
  if (prShownRepos(state).length > 1) {
    prPaintMultiList(project, state, body, list);
    return;
  }
  const data = prRepoState(project.id, state, repo.path);
  // Never under the fingers: while a field in the list has the focus, the repaint waits.
  if (prTypingIn(list)) {
    data.listPending = true;
    return;
  }
  data.listPending = false;
  // Painting again keeps the place: the view scrolls, not the list.
  const scroller = body;
  const scrollTop = scroller.scrollTop;
  ctl.statusSnap = null;
  ctl.rowOverrides.clear();
  if (!data.open) {
    ctl.list = data.error && !data.loading ? { kind: 'error', repoPath: repo.path, data } : { kind: 'loading' };
    ctl.paint('list');
    return;
  }
  const view = prShownView(data, state);
  data.viewKey = prViewKey(view);
  ctl.list = { kind: 'single', repoPath: repo.path, data, view, now: new Date(), deps: host().listDeps() };
  ctl.paint('list');
  scroller.scrollTop = scrollTop;
  prSearchEnsure(project, state, repo.path, view);
}

/** The list of several repositories: one merged list, each row its own repository's. */
export function prPaintMultiList(project: Project, state: PrTabState, body: HTMLElement, list: HTMLElement): void {
  const ctl = host().controller(body);
  if (!ctl) return;
  const entries = prMultiEntries(project, state);
  // The primary repository holds the "repaint waiting" flag, as the one repository does alone.
  const holder = prRepoState(project.id, state, present(prSelectedRepo(state), 'repository').path);
  if (prTypingIn(list)) {
    holder.listPending = true;
    return;
  }
  holder.listPending = false;
  const scroller = body;
  const scrollTop = scroller.scrollTop;
  const merged = prMergeRepoViews(entries, state);
  state.multiViewKey = prMultiViewKey(merged);
  ctl.statusSnap = null;
  ctl.rowOverrides.clear();
  ctl.list = { kind: 'multi', entries, merged, now: new Date(), deps: host().listDeps() };
  ctl.paint('list');
  scroller.scrollTop = scrollTop;
  for (const entry of entries) {
    const view = merged.views.get(entry.path);
    if (view) prSearchEnsure(project, state, entry.path, view);
  }
}

/** A row opens or closes: in place, what is under it with it (the tabs of the detail). */
export function prToggle(project: Project, state: PrTabState, repoPath: string, pr: Pr): void {
  const data = prRepoState(project.id, state, repoPath);
  const open = !data.expanded.has(pr.number);
  if (open) data.expanded.add(pr.number);
  else data.expanded.delete(pr.number);
  // The tab the search's words are in is chosen before the row draws what is under it.
  if (open) prOpenOnHits(data, state, pr);
  host()
    .projectController(project.id)
    ?.touch(`item:${itemKey(repoPath, pr.number)}`);
}

/**
 * Opened while the search is on: the tab where its words are, so they show
 * marked: Conversation for the description and the comments, Files changed
 * for the files. Not kept as the tab to open next time.
 */
export function prOpenOnHits(data: PrRepoData, state: PrTabState, pr: Pr): void {
  const search = prSearchOf(state);
  if (!search.terms.length) return;
  const where = prSearchMatch(pr, prTextOf(data, pr.number), search).where;
  const d = prdState(data, pr);
  if (where.body || where.comments) d.tab = 'conversation';
  else if (where.files.length) d.tab = 'files';
}

/** What a row is painted with again. */
function rowProps({ project, state, repoPath }: { project: Project; state: PrTabState; repoPath: string }, data: PrRepoData, pr: Pr): RowProps {
  const search = prSearchOf(state);
  const where = search.terms.length ? prSearchMatch(pr, prTextOf(data, pr.number), search).where : null;
  // Among several repositories, the row names its repository again.
  const multi = prShownRepos(state).length > 1;
  const repoOpts = multi ? { repoTag: prMultiEntries(project, state).find((entry) => entry.path === repoPath)?.tag, repoIndex: prRepoIndex(state, repoPath) } : {};
  return {
    pr,
    deps: host().listDeps(),
    expanded: data.expanded.has(pr.number),
    repo: data.open?.repo || null,
    now: new Date(),
    titleEdit: prTitleEditOf(data, pr),
    search: search.terms.length ? search : null,
    where,
    ...repoOpts,
  };
}

/** Paint one row again (after its title changed, or started or stopped being edited): new nodes where it is. */
export function prRepaintItem(project: Project, state: PrTabState, repoPath: string, number: number): HTMLElement | null {
  const body = host().activeBody(project);
  const ctl = host().controller(body);
  if (!body || !ctl || !prIsShown(state, repoPath)) return null;
  const data = prRepoState(project.id, state, repoPath);
  const selector = prItemSelectorFor(state, repoPath, number);
  const item = body.querySelector(selector);
  const pr = prFindPr(data, number);
  if (!item || !pr) return null;
  const key = itemKey(repoPath, number);
  ctl.rowOverrides.set(key, rowProps({ project, state, repoPath }, data, pr));
  ctl.paint(`item:${key}`);
  return body.querySelector<HTMLElement>(selector);
}

/** The repaint of one open row's detail (its files came), if it is still on screen and open. */
export function prRepaintDetail(project: Project, state: PrTabState, repoPath: string, pr: Pr): void {
  const body = host().activeBody(project);
  if (!body || !prIsShown(state, repoPath)) return;
  const data = prRepoState(project.id, state, repoPath);
  if (!data.expanded.has(pr.number)) return;
  const item = body.querySelector<HTMLElement>(prItemSelectorFor(state, repoPath, pr.number));
  if (item) host().redraw({ project, state, repoPath }, item, pr);
}
