// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a page of the Session Overview draws from: its choices and memory, what the Sessions list reads, the settings of
// the "+ N older" cut, and the model of its cards. A draw writes the places the cards took, for the next one to keep.
import type { Session } from '@axiboard/shared/remote/dto';
import { overviewPlaces, type OverviewResult } from '@axiboard/shared/session-overview';
import { folderOf } from '@axiboard/shared/session-places';
import { scopeView, type SessionView } from '@axiboard/shared/session-view-model';
import { parseTileDock } from '@axiboard/shared/tile-layout';
import type { TileNode } from '@axiboard/shared/tile-layout-types';
import { useContext } from 'react';
import { useLoaded, useShell } from '../../ui/hooks';
import { isCurrent } from '../../ui/live-sessions';
import { PreferencesContext, usePreference, type Preferences } from '../../ui/preferences';
import { useStore } from '../../ui/store';
import { isRunning } from '../sessions/list-model';
import { useList } from '../sessions/use-list';
import { namesOf } from '../sessions/list-filter';
import { dockedIds } from './dock';
import type { Names } from './filters';
import { pageMemory, type Page, type PageState } from './memory';
import { buildPage, pageSessions, runningCards, shownGroups, type Limits, type Shown } from './model';
import { prefsOf, type PagePrefs } from './prefs';

/** As the desktop app's settings have them when they were never set. */
const LIMITS: Limits = { visibleCount: 5, maxAgeDays: 3 };

function useLimits(): Limits {
  const read = useLoaded('overview-limits', async (link) => (link.has('get-global-settings') ? (await link.request('get-global-settings')).values : null), ['global-settings-changed']);
  return { visibleCount: read.data?.visibleSessionCount ?? LIMITS.visibleCount, maxAgeDays: read.data?.sessionMaxAgeDays ?? LIMITS.maxAgeDays };
}

type Data = ReturnType<typeof useList>;

export interface Asked {
  /** 'all', or the id of the project whose Cards these are. */
  readonly scope: string;
  readonly projectId: string | null;
}

export interface Overview extends Asked {
  readonly preferences: Preferences;
  readonly prefs: PagePrefs;
  readonly save: (prefs: PagePrefs) => void;
  readonly page: Page;
  readonly state: PageState;
  readonly data: Data;
  /** The sessions of the page. */
  readonly sessions: readonly Session[];
  /** The choices as they apply on this page. */
  readonly view: SessionView;
  readonly names: Names;
  readonly model: OverviewResult<Session>;
  readonly groups: readonly Shown[];
  /** The dock without the sessions that are gone. */
  readonly dock: TileNode | null;
}

/**
 * One that runs and has its card is awaited no longer. Until then it keeps the front, and no other card takes its keys.
 */
function settle({ places }: Page, data: Data, shown: readonly string[]): void {
  for (const id of shown) if (isRunning(data.facts, id)) places.pending.delete(id);
}

/** Places taken from the lists of before a start are taken anew once these are of now (ui/live-sessions.ts). */
function renew({ places }: Page, ofNow: boolean): void {
  if (!places.early || !ofNow) return;
  places.early = null;
  places.order = undefined;
  places.groups = undefined;
}

type Drawn = Pick<Overview, 'page' | 'data' | 'model'> & { readonly ofNow: boolean };

/** The sessions that run keep their card once they end; the places taken are kept until a re-sort. */
function remember({ page, data, model, ofNow }: Drawn, docked: readonly Session[]): void {
  const { places } = page;
  for (const session of docked.filter((one) => isRunning(data.facts, one.sessionId))) places.held.set(session.sessionId, session);
  for (const card of runningCards(model.groups)) places.held.set(card.id, card.session);
  // Nothing read yet is no place to keep.
  if (data.loading || !model.total) return;
  places.order = overviewPlaces(model.groups);
  places.groups = model.groups.map((group) => group.key);
  places.early ??= !ofNow;
  const placed = new Set([...places.order.values(), docked.map((session) => session.sessionId)].flat());
  for (const id of [...places.newIds].filter((one) => placed.has(one))) places.newIds.delete(id);
}

export function useOverview({ scope, projectId }: Asked): Overview {
  const preferences = useContext(PreferencesContext);
  const [prefs, save] = usePreference(prefsOf(scope));
  const page = pageMemory(preferences, scope);
  const state = useStore(page.state);
  const data = useList(prefs.view.showArchived || !!state.search);
  // Asked after the lists: the draw that gets the first ones of now already says so.
  const ofNow = isCurrent(useShell().link);
  renew(page, ofNow);
  const limits = useLimits();
  const { held } = page.places;
  const sessions = pageSessions(data.sessions, held, projectId, data.facts.projects);
  const inProject = projectId !== null;
  const folderKeys = inProject ? new Set(sessions.map((session) => folderOf(session, data.facts.projects).key)) : null;
  const view = scopeView(prefs.view, { inProject, folderKeys });
  const dock = data.loading ? null : parseTileDock(prefs.dock, (id) => held.has(id) || isRunning(data.facts, id));
  const inDock = new Set(dockedIds(dock));
  const docked = sessions.filter((session) => inDock.has(session.sessionId));
  const model = buildPage(sessions, {
    facts: data.facts,
    view,
    inProject,
    limits,
    now: data.now,
    searchIds: state.search?.ids ?? null,
    leftOut: state.leftOut,
    docked: docked.map((session) => session.sessionId),
    held,
    newIds: page.places.newIds,
    expanded: state.expanded,
    order: page.places.order,
    groups: page.places.groups,
  });
  remember({ page, data, model, ofNow }, docked);
  const groups = shownGroups(model.groups, view, prefs.collapsed);
  settle(page, data, [...groups.flatMap((group) => group.items.map((item) => item.key)), ...inDock]);
  return { scope, projectId, preferences, prefs, save, page, state, data, sessions, view, names: namesOf(sessions, data.facts.projects), model, groups, dock };
}
