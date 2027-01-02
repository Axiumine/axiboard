// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Sessions list: the shared model of the desktop's session pages (session-overview) over what the terminal knows of
// each session. The closed sessions of one conversation stand as one row (+n earlier) and old closed ones wait behind
// "+ N older". The rows' words are in list-rows.ts.
import type { Session, LiveState } from '@axiboard/shared/remote/dto';
import type { FileConflict } from '@axiboard/shared/remote/dto-agents-checks';
import type { SetAsideDto } from '@axiboard/shared/remote/dto-session-extras';
import { compareByRank, moveId } from '@axiboard/shared/pinned-order';
import { LATER_KEY } from '@axiboard/shared/session-later-group';
import { launchGroupOf } from '@axiboard/shared/session-launches';
import type { SessionPullRequest } from '@axiboard/shared/session-next-step';
import { buildOverviewGroups, overviewPlaces, type OverviewCard, type OverviewContext, type OverviewGroup } from '@axiboard/shared/session-overview';
import { folderOf, projectOf, type PlaceProject } from '@axiboard/shared/session-places';
import type { Notices } from '@axiboard/shared/session-rows';
import type { ListContext, Place, SessionView } from '@axiboard/shared/session-view-model';
import { isAwaitingNow } from '../../ui/awaited';
import { HERE } from '../../ui/sidebar-marks';

/** What the Sessions list says on its rows beyond what every list of sessions knows. */
export interface RowExtras {
  /** The files each session changed that another running one changed too. */
  readonly conflicts: Readonly<Partial<Record<string, readonly FileConflict[]>>>;
  /** The bytes each running session uses. */
  readonly memory: ReadonlyMap<string, number>;
  /** The branch of each folder that is not a project's root. */
  readonly branches: Readonly<Record<string, string>>;
  /** The sessions that continue another one. */
  readonly continued: ReadonlySet<string>;
  /** "Message Count in Sidebar". */
  readonly messages: boolean;
  /** Each row names its project: in the list of every session, not in a project's. */
  readonly owners?: boolean;
}

export interface ListFacts {
  readonly projects: readonly PlaceProject[];
  readonly live: Readonly<Record<string, LiveState>>;
  readonly notices: Notices;
  /** Sessions with a change that waits for a review. */
  readonly reviewing: ReadonlySet<string>;
  readonly launches: ReadonlyMap<string, Session>;
  readonly later: Readonly<Partial<Record<string, SetAsideDto>>>;
  /** Settings › Features has Later turned off: no menu offers it. */
  readonly laterOff?: boolean;
  readonly pullRequests: Readonly<Partial<Record<string, readonly SessionPullRequest[]>>>;
  readonly extras?: RowExtras | undefined;
}

/** A group as its row and its menu know it. */
export interface ListGroup {
  readonly key: string;
  readonly kind: OverviewGroup['kind'];
  readonly path?: string;
  readonly projectId?: string;
  /** Those behind "+ N older", the earlier ones of their conversations too. */
  readonly older: readonly Session[];
}

export type SessionRowItem =
  | { readonly kind: 'group'; readonly key: string; readonly label: string; readonly folded: boolean; readonly group: ListGroup }
  | { readonly kind: 'session'; readonly key: string; readonly card: OverviewCard<Session> }
  /** A closed session of the conversation of the card over it. */
  | { readonly kind: 'earlier'; readonly key: string; readonly session: Session }
  | { readonly kind: 'older'; readonly key: string; readonly open: boolean; readonly group: ListGroup };

export interface ListOptions {
  readonly inProject: boolean;
  /** The sessions a search found; null without one. */
  readonly searchIds: ReadonlySet<string> | null;
  readonly now: number;
  /** What follows is left out where the list shows everything. "Max Visible Sessions" and "Session Max Age (days)". */
  readonly limits?: { readonly visibleCount: number; readonly maxAgeDays: number };
  /** Grouped by track, with the name of each one. */
  readonly tracks?: ReadonlyMap<string, string>;
  readonly agents?: readonly string[];
  readonly places?: readonly Place[];
  /** Left out of this search. */
  readonly leftOut?: ReadonlySet<string>;
  /** The rows whose hidden ones show: `older:<group>` and `earlier:<session>`. */
  readonly open?: ReadonlySet<string>;
  readonly collapsed?: readonly string[];
  /** Where the last draw put the sessions and the groups: they stay there until a re-sort. */
  readonly order?: Map<string, string[]> | undefined;
  readonly groups?: string[] | undefined;
}

export const isRunning = (facts: Pick<ListFacts, 'live'>, id: string): boolean => {
  const state = facts.live[id];
  return !!state && !state.exited;
};

/** When the last thing happened in it: the start of the turn at work, else its last message. */
export function lastActivity(session: Session, live: ListFacts['live']): number {
  const state = live[session.sessionId];
  if (state?.busy && state.busySince !== undefined) return state.busySince;
  return Date.parse(session.modified || session.created || '') || 0;
}

/** What the shared model asks about a session, from what is known of it here. */
export function contextOf(facts: ListFacts, { inProject, searchIds, now }: Pick<ListOptions, 'inProject' | 'searchIds' | 'now'>): ListContext<Session> {
  const { live, notices, reviewing, projects, launches, pullRequests } = facts;
  const running = (id: string): boolean => isRunning(facts, id);
  return {
    now,
    inProject,
    searchIds: searchIds ? new Set(searchIds) : null,
    isOpen: running,
    isRunning: running,
    needsInput: (id) => !!live[id]?.attention || notices.attention.has(id) || reviewing.has(id),
    isBusy: (id) => !!live[id]?.busy,
    isResponseReady: (id) => notices.ready.has(id),
    isAwaiting: (id) => isAwaitingNow(id, { live, notices }),
    timeOf: (session) => lastActivity(session, live),
    folderOf: (session) => folderOf(session, projects),
    projectOf: (session) => projectOf(session, projects),
    launchGroupOf: (session) => launchGroupOf(session, launches, HERE),
    pullRequestsOf: (id) => pullRequests[id] ?? [],
  };
}

/** The shared model has no track: it groups them as it does "Launched by", with the tracks in the launchers' place. */
const trackGroup =
  (tracks: ReadonlyMap<string, string>) =>
  (session: Session): { key: string; label: string; last?: boolean } => {
    const label = tracks.get(session.trackId ?? '');
    return label === undefined ? { key: 'general', label: 'General', last: true } : { key: String(session.trackId), label };
  };

const NO_CUT = { visibleCount: Number.POSITIVE_INFINITY, maxAgeDays: Number.POSITIVE_INFINITY };

function contextFor(facts: ListFacts, options: ListOptions): OverviewContext<Session> {
  const { tracks, leftOut, order, groups, limits = NO_CUT, agents = [], places = [] } = options;
  // A filter shows all it matches, as on the desktop: these two the shared model does not know of.
  const cut = agents.length || places.length ? NO_CUT : limits;
  return {
    ...contextOf(facts, options),
    isSetAside: (session) => !!facts.later[session.sessionId],
    ...(tracks ? { launchGroupOf: trackGroup(tracks) } : {}),
    leftOut: new Set(leftOut),
    resort: false,
    ...(order ? { previousOrder: order } : {}),
    ...(groups ? { previousGroups: groups } : {}),
    ...cut,
  };
}

/** Whether a session is of one of the agents and in one of the places asked for. */
function chosen(sessions: readonly Session[], facts: ListFacts, { agents = [], places = [] }: ListOptions): Session[] {
  const isAt = (session: Session, place: Place): boolean => (place.kind === 'folder' ? folderOf(session, facts.projects).key === place.path : projectOf(session, facts.projects)?.id === place.id);
  const ofAgent = (session: Session): boolean => !agents.length || agents.includes(session.agentId ?? '');
  return sessions.filter((session) => ofAgent(session) && (!places.length || places.some((place) => isAt(session, place))));
}

type Card = OverviewCard<Session>;
type Built = OverviewGroup<Session>;

const byPinRank = compareByRank(
  (card: Card) => card.session.pinRank,
  () => 0,
);

/** In a project, the pinned ones come first, in the order the user gave them. */
function pinnedFirst(groups: readonly Built[]): Built[] {
  const apart = (group: Built): boolean => group.key === LATER_KEY;
  const pinned = groups.flatMap((group) => (apart(group) ? [] : group.cards.filter((card) => card.pinned))).toSorted(byPinRank);
  if (!pinned.length) return [...groups];
  const others = groups.map((group) => (apart(group) ? group : { ...group, label: group.kind === 'none' ? 'Others' : group.label, cards: group.cards.filter((card) => !card.pinned) }));
  return [{ key: 'pinned', label: 'Pinned', kind: 'other', cards: pinned, older: [] }, ...others.filter((group) => group.cards.length + group.older.length > 0)];
}

interface Rows {
  readonly options: ListOptions;
  readonly byId: ReadonlyMap<string, Session>;
}

/** Those of the ids, each of a session that is listed. */
const sessionsWith = (ids: readonly string[], byId: Rows['byId']): Session[] => ids.map((id) => byId.get(id)).filter((session) => session !== undefined);

function cardRows(card: Card, { options, byId }: Rows): SessionRowItem[] {
  const own: SessionRowItem = { kind: 'session', key: card.id, card };
  if (!options.open?.has(`earlier:${card.id}`)) return [own];
  return [own, ...sessionsWith(card.earlierIds, byId).map((session): SessionRowItem => ({ kind: 'earlier', key: session.sessionId, session }))];
}

function listGroup({ key, kind, path, projectId, older }: Built, byId: Rows['byId']): ListGroup {
  // As on the desktop, "+ N older" counts and archives every session behind it.
  const behind = older.flatMap((card) => [card.session, ...sessionsWith(card.earlierIds, byId)]);
  return { key, kind, ...(path ? { path } : {}), ...(projectId ? { projectId } : {}), older: behind };
}

/** A row for the group when it has a name, one for each session, and "+ N older" for those held back. */
function groupRows(built: Built, rows: Rows): SessionRowItem[] {
  const group = listGroup(built, rows.byId);
  const { key, label } = built;
  const count = built.cards.length + built.older.length;
  const folded = !!label && rows.options.collapsed?.includes(key) === true;
  const head: SessionRowItem[] = label ? [{ kind: 'group', key: `g:${key}`, label: `${label} (${count})`, folded, group }] : [];
  if (folded) return head;
  const shown = built.cards.flatMap((card) => cardRows(card, rows));
  if (!built.older.length) return [...head, ...shown];
  const open = rows.options.open?.has(`older:${key}`) === true;
  const older = open ? built.older.flatMap((card) => cardRows(card, rows)) : [];
  return [...head, ...shown, { kind: 'older', key: `older:${key}`, open, group }, ...older];
}

export interface SessionList {
  readonly rows: readonly SessionRowItem[];
  readonly total: number;
  readonly running: number;
  /** The running sessions the list shows: what "Stop N running" ends during a search. */
  readonly found: readonly Session[];
  /** For the next draw to keep the places. */
  readonly places: { readonly order: Map<string, string[]>; readonly groups: string[] };
}

export function sessionList(sessions: readonly Session[], view: SessionView, facts: ListFacts, options: ListOptions): SessionList {
  const grouped: SessionView = options.tracks ? { ...view, group: { by: 'launcher' } } : view;
  const built = buildOverviewGroups(chosen(sessions, facts, options), grouped, contextFor(facts, options));
  const groups = options.inProject ? pinnedFirst(built.groups) : built.groups;
  const rows = { options, byId: new Map(sessions.map((session) => [session.sessionId, session])) };
  const found = new Map(groups.flatMap((group) => group.cards.filter((card) => card.running)).map((card) => [card.id, card.session]));
  return {
    rows: groups.flatMap((group) => groupRows(group, rows)),
    total: built.total,
    running: built.running,
    found: [...found.values()],
    places: { order: overviewPlaces(built.groups), groups: built.groups.map((group) => group.key) },
  };
}

/** The pinned sessions of the list, in order, with the one of `id` a step up or down; null at an end. */
export function movedPinned(rows: readonly SessionRowItem[], id: string, step: 1 | -1): string[] | null {
  const ids = rows.flatMap((row) => (row.kind === 'session' && row.card.pinned ? [row.card.id] : []));
  const to = ids.indexOf(id) + step;
  if (!ids.includes(id) || to < 0 || to >= ids.length) return null;
  return [...moveId(ids, id, to)];
}
