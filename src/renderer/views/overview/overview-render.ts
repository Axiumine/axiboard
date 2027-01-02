// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A render of the Session Overview (overview.ts): what the model is given, and the groups and cards it draws.
import { isAwaitingNow } from '../../app/shell/awaiting-now';
import type { OverviewContext } from './session-overview-model';
import { layOutModel, rememberModel } from './overview-pages';
import { currentLaunchIndex, openTerminals, outer, ovState, own, panel, part, vars } from './overview-state';
import type { DrawnGroup, OverviewSession } from './overview-types';

// ---- What the model is given ----

/** The places of the last render, which a re-sort forgets. */
function keptPlaces(resort: boolean): Pick<OverviewContext<OverviewSession>, 'previousOrder' | 'previousGroups'> {
  if (resort) return {};
  const order = ovState.previousOrder ? { previousOrder: ovState.previousOrder } : {};
  const groups = ovState.previousGroups ? { previousGroups: ovState.previousGroups } : {};
  return { ...order, ...groups };
}

/** `docked`: the sessions docked beside the cards, which are no cards. */
export function overviewContext({ resort, docked = [] }: { resort: boolean; docked?: string[] }): OverviewContext<OverviewSession> {
  return {
    // A terminal still mounted is open, also behind its exit banner: the app keeps
    // a session that died (or failed to start) on screen so its error can be read.
    // It is not running, though.
    isOpen: (id) => openTerminals().has(id),
    isRunning: (id) => outer.isSessionRunning(id) && !openTerminals().get(id)?.closed,
    needsInput: (id) => outer.attentionSessions.has(id),
    isBusy: (id) => outer.sessionBusyState.get(id) === true,
    isAwaiting: isAwaitingNow,
    isResponseReady: (id) => outer.responseReadySessions.has(id),
    timeOf: (session) => outer.sessionEventTime(session),
    folderOf: own.overviewFolderOf,
    projectOf: own.overviewProjectOf,
    launchGroupOf: (session) => outer.launchGroupOf(session, currentLaunchIndex()),
    pullRequestsOf: outer.pullRequestsOf,
    isSetAside: outer.isSetAside,
    // A project's Cards: no project to filter, group or sort by (SessionViewModel.scopeView).
    inProject: !!vars.scope,
    searchIds: outer.getOverviewSearch()?.ids ?? null,
    leftOut: panel().overviewLeftOut ?? new Set<string>(),
    excludeIds: new Set(docked),
    // Sessions just launched: on top, whatever place the render before their terminal gave them.
    newIds: ovState.newIds,
    ...keptPlaces(resort),
    resort,
    // Groups showing every closed card ("+ N older", session-overview-closed.js).
    expanded: outer.overviewExpanded,
    visibleCount: outer.app.visibleSessionCount,
    maxAgeDays: outer.app.sessionMaxAgeDays,
    now: Date.now(),
  };
}

// ---- Render ----

export function renderSessionOverview({ resort = false }: { resort?: boolean } = {}): void {
  if (!ovState.root) return;
  // Terminals made since the observer last ran; the moves below are this page's own.
  if (ovState.terminalsObserver) own.noteNewTerminals(ovState.terminalsObserver.takeRecords());
  const prefs = own.ensureOverviewPrefs();
  // The sessions no longer open leave the dock first: they come back as cards.
  const docked = outer.pruneOverviewDock();
  const ctx = own.overviewContext({ resort, docked });
  const model = outer.buildOverview(own.overviewSessions(), prefs, ctx);
  // On top now, they keep that place from here on, as every card does.
  ovState.newIds.clear();
  rememberModel(model);
  const layout = layOutModel(model, prefs);
  const { shown, grouped, carousels, paged } = layout;

  // The header counts every session on the page, the docked ones too; they are
  // no search results, so the results bar (ovState.results) leaves them out.
  const dockedRunning = docked.filter((id) => ctx.isRunning(id)).length;
  ovState.layout = layout;
  own.drawOverviewHeader({ total: model.total + docked.length, running: model.running + dockedRunning }, paged);
  own.drawOverviewCards(shown, { grouped, carousels, prefs });
  // After the cards: a session just docked has left its card, one just undocked has its card.
  outer.drawOverviewDock();
  own.layoutSessionOverview();
  // The moves above are this page's own, not news.
  ovState.terminalsObserver?.takeRecords();
  ovState.cardsObserver?.takeRecords();
  outer.updateRunningIndicators();
  // "N results" and "Stop N running" follow every render, not only the panel's own.
  panel().refreshOverviewResults?.();
}

/** A group's element with its header, its list left empty. */
function newGroup(key: string): HTMLElement {
  const groupEl = document.createElement('div');
  groupEl.className = 'ov-group';
  groupEl.dataset.groupKey = key;
  const header = document.createElement('div');
  header.className = 'ov-group-header';
  header.addEventListener('click', () => own.toggleOverviewGroup(key));
  const list = document.createElement('div');
  list.className = 'ov-group-cards';
  groupEl.append(header, list);
  ovState.groupEls.set(key, groupEl);
  return groupEl;
}

export function ensureOverviewGroup(group: DrawnGroup, { grouped, collapsed }: { grouped: boolean; collapsed: boolean }): HTMLElement {
  const groupEl = ovState.groupEls.get(group.key) ?? newGroup(group.key);
  const header = part(groupEl, '.ov-group-header');
  header.hidden = !grouped;
  header.title = group.path || group.label;
  // Every session of the group, the ones behind "+ N older" too.
  const count = group.cards.reduce((n, card) => n + ('kind' in card ? card.count : 1), 0);
  own.paintOverviewGroupHeader(header, group.label, String(count));
  groupEl.classList.toggle('collapsed', collapsed);
  // A folder's or a project's + and ⋯ (session-overview-groups.js).
  outer.decorateOverviewGroupHeader(header, group);
  return groupEl;
}
