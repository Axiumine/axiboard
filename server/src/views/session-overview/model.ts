// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Session Overview shows: the shared model of its cards (session-overview) over what the terminal knows of each
// session, and its groups as the rows and cards the page draws.
import type { Session } from '@axiboard/shared/remote/dto';
import { buildOverviewGroups, type OverviewCard, type OverviewContext, type OverviewGroup, type OverviewResult } from '@axiboard/shared/session-overview';
import { projectOf, type PlaceProject } from '@axiboard/shared/session-places';
import { filtersActive, includesClosed, type SessionView } from '@axiboard/shared/session-view-model';
import { contextOf, isRunning, type ListFacts } from '../sessions/list-model';

export type Card = OverviewCard<Session>;

/** A card, a group's "+ N older", or a collapsed group: what the cursor can be on. */
export type Item = { readonly kind: 'card'; readonly key: string; readonly card: Card } | { readonly kind: 'older' | 'folded'; readonly key: string; readonly group: Shown };

export interface Shown {
  readonly key: string;
  readonly label: string;
  readonly kind: OverviewGroup['kind'];
  readonly path?: string;
  readonly projectId?: string;
  /** Every session of the group, those behind "+ N older" too. */
  readonly count: number;
  readonly older: number;
  readonly folded: boolean;
  readonly items: Item[];
}

export interface Limits {
  /** Settings: how many closed sessions a group shows, and how old they may be. */
  readonly visibleCount: number;
  readonly maxAgeDays: number;
}

export interface PageAsked {
  readonly facts: ListFacts;
  readonly view: SessionView;
  readonly inProject: boolean;
  readonly limits: Limits;
  readonly now: number;
  readonly searchIds: ReadonlySet<string> | null;
  readonly leftOut: ReadonlySet<string>;
  readonly docked: readonly string[];
  readonly held: ReadonlyMap<string, Session>;
  readonly newIds: ReadonlySet<string>;
  readonly expanded: ReadonlySet<string>;
  readonly order: Map<string, string[]> | undefined;
  readonly groups: string[] | undefined;
}

/** The sessions of the page: every one read, and those held that the lists no longer have; a project's page, its own. */
export function pageSessions(read: readonly Session[], held: ReadonlyMap<string, Session>, projectId: string | null, projects: readonly PlaceProject[]): Session[] {
  const known = new Set(read.map((session) => session.sessionId));
  const all = [...read, ...[...held.values()].filter((session) => !known.has(session.sessionId))];
  return projectId ? all.filter((session) => projectOf(session, projects)?.id === projectId) : all;
}

function contextOfPage(asked: PageAsked): OverviewContext<Session> {
  const { facts, inProject, searchIds, now, held, order, groups } = asked;
  return {
    ...contextOf(facts, { inProject, searchIds, now }),
    // A card stays on the page while its terminal is on it, also once the program ended.
    isOpen: (id) => held.has(id) || isRunning(facts, id),
    isSetAside: (session) => !!facts.later[session.sessionId],
    leftOut: new Set(asked.leftOut),
    excludeIds: new Set(asked.docked),
    newIds: new Set(asked.newIds),
    expanded: new Set(asked.expanded),
    resort: false,
    ...(order ? { previousOrder: order } : {}),
    ...(groups ? { previousGroups: groups } : {}),
    ...asked.limits,
  };
}

export const buildPage = (sessions: Session[], asked: PageAsked): OverviewResult<Session> => buildOverviewGroups(sessions, asked.view, contextOfPage(asked));

function shownGroup(group: OverviewGroup<Session>, folded: boolean): Shown {
  const { key, label, kind, path, projectId } = group;
  const older = group.older.length;
  const items: Item[] = [];
  const shown: Shown = { key, label, kind, ...(path ? { path } : {}), ...(projectId ? { projectId } : {}), count: group.cards.length + older, older, folded, items };
  if (folded) items.push({ kind: 'folded', key: `folded:${key}`, group: shown });
  else items.push(...group.cards.map((card): Item => ({ kind: 'card', key: card.id, card })));
  if (!folded && older) items.push({ kind: 'older', key: `older:${key}`, group: shown });
  return shown;
}

/** Whether the groups have headings: any grouping, or a last group set apart. */
export const isGrouped = (view: SessionView, groups: readonly OverviewGroup<Session>[]): boolean => view.group.by !== 'none' || groups.some((group) => group.last);

export function shownGroups(groups: readonly OverviewGroup<Session>[], view: SessionView, collapsed: readonly string[]): Shown[] {
  const grouped = isGrouped(view, groups);
  return groups.filter((group) => group.cards.length + group.older.length > 0).map((group) => shownGroup(group, grouped && collapsed.includes(group.key)));
}

/** The running sessions the page shows, each once: "Stop N running". */
export const runningCards = (groups: readonly OverviewGroup<Session>[]): Card[] => [...new Map(groups.flatMap((group) => group.cards.filter((card) => card.running)).map((card) => [card.id, card])).values()];

/** What the page says when it shows no session, in the desktop's words. */
export function emptyText(view: SessionView, searching: boolean): string {
  if (searching) return 'No session matches the search.';
  const closedToo = includesClosed(view);
  if (filtersActive(view.filters)) return `No ${closedToo ? '' : 'open '}session matches the filters.`;
  return closedToo ? 'No sessions.' : 'No open sessions.';
}
