// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sessions split in one page, as the sidebar's drawers list them: a group under the name of the
// session at the top left of the page, with every session of the page in it. The groups are read from
// the saved layouts (tiles/tile-layout-model.ts) each time a drawer is drawn and kept nowhere else, so
// they say what the page says. Pure functions over the lists: no DOM here.
import { tileIds } from '../tiles/tile-layout-model';
import type { TileLayout } from '../tiles/tile-layout-model';
import type { PSession } from './types';

/** What a group is read from: a saved layout's id and tree. */
export type SplitLayout = Pick<TileLayout, 'id' | 'tree'>;

/** The sessions of one page, two or more. */
export interface SplitGroup {
  /** The layout's id. */
  id: string;
  /** The session at the top left of the page: it names the group. */
  head: PSession;
  /** Every session of the page in reading order, `head` first. */
  sessions: PSession[];
}

/** A section of a drawer's list, as far as the groups go. */
interface Section {
  sessions: PSession[];
  /** In an order of its own (Pinned), not newest first. */
  ordered?: boolean;
  /** The groups it holds: their sessions are one after the other in `sessions`. */
  splits?: SplitGroup[];
}

/** One thing a list shows: a session's row, or a group with its rows. */
export type DrawerItem = { session: PSession } | { split: SplitGroup };

/** The groups of the sessions given: the ones a layout has that are not among them, or are archived, are left out. */
export function splitsOf(layouts: readonly SplitLayout[], sessions: readonly PSession[]): SplitGroup[] {
  const listed = new Map(sessions.filter((s) => !s.archived).map((s) => [s.sessionId, s]));
  return layouts.flatMap(({ id, tree }) => {
    const shown = tileIds(tree).flatMap((sid) => listed.get(sid) ?? []);
    const head = shown.at(0);
    return head && shown.length > 1 ? [{ id, head, sessions: shown }] : [];
  });
}

const holds = (split: SplitGroup, session: PSession): boolean => split.sessions.some((s) => s.sessionId === session.sessionId);

/** The sessions of an ordered section: a group takes the place of the first of its sessions there. */
function placedByRank(sessions: readonly PSession[], splits: readonly SplitGroup[], moved: ReadonlySet<string>): PSession[] {
  const placed = new Set<SplitGroup>();
  return sessions.flatMap((session) => {
    const split = splits.find((s) => holds(s, session));
    if (!split) return moved.has(session.sessionId) ? [] : [session];
    if (placed.has(split)) return [];
    placed.add(split);
    return split.sessions;
  });
}

/** The sessions of a section that is newest first: a group stands where the session that names it would. */
function placedByTime(rest: readonly PSession[], splits: readonly SplitGroup[], timeOf: (session: PSession) => number): PSession[] {
  const blocks = [...rest.map((session) => ({ time: timeOf(session), sessions: [session] })), ...splits.map((split) => ({ time: timeOf(split.head), sessions: split.sessions }))];
  return blocks.toSorted((a, b) => b.time - a.time).flatMap((block) => block.sessions);
}

/**
 * The sections with every group whole: all of it in the first section that has one of its sessions, one
 * after the other, where its first session would be. So a session started beside another does not go on
 * top by itself, and a page with a session at work is among the ones at work.
 */
export function keepSplitsWhole<T extends Section>(sections: T[], splits: readonly SplitGroup[], timeOf: (session: PSession) => number): T[] {
  if (!splits.length) return sections;
  const homes = new Map(splits.map((split) => [split, sections.find((section) => section.sessions.some((s) => holds(split, s)))]));
  const moved = new Set(splits.flatMap((split) => split.sessions.map((s) => s.sessionId)));
  return sections.map((section) => {
    if (!section.sessions.some((s) => moved.has(s.sessionId))) return section;
    const own = splits.filter((split) => homes.get(split) === section);
    const sessions = section.ordered
      ? placedByRank(section.sessions, own, moved)
      : placedByTime(
          section.sessions.filter((s) => !moved.has(s.sessionId)),
          own,
          timeOf,
        );
    return { ...section, sessions, splits: own };
  });
}

/** A list of a drawer: a section's sessions, as keepSplitsWhole left them. */
type DrawerList = Pick<Section, 'sessions' | 'splits'>;

/**
 * What a list of `limit` shows, in order: the newest sessions up to the limit, as a list without groups would, each
 * with the others of its page. So a group is never cut, and a new session beside an old one is not left among the older.
 */
export function shownItems({ sessions, splits = [] }: DrawerList, limit: number, timeOf: (session: PSession) => number): DrawerItem[] {
  const newest = new Set(sessions.toSorted((a, b) => timeOf(b) - timeOf(a)).slice(0, limit));
  return sessions.flatMap((session): DrawerItem[] => {
    const split = splits.find((s) => holds(s, session));
    if (!split) return newest.has(session) ? [{ session }] : [];
    return split.head === session && split.sessions.some((s) => newest.has(s)) ? [{ split }] : [];
  });
}

/** The sessions of an item, one or a page's. */
export const itemSessions = (item: DrawerItem): PSession[] => ('split' in item ? item.split.sessions : [item.session]);

/** Whether a list of `limit` shows the session, or leaves it to its "+ N more". */
export function listShows(list: DrawerList, limit: number, timeOf: (session: PSession) => number, sessionId: string): boolean {
  return shownItems(list, limit, timeOf).some((item) => itemSessions(item).some((s) => s.sessionId === sessionId));
}

/** The session a click on a group's heading shows its page with: the one on screen, else the first that runs, else the one that names it. */
export function splitTarget(split: SplitGroup, activeId: string | null, isRunning: (sessionId: string) => boolean): PSession {
  return split.sessions.find((s) => s.sessionId === activeId) ?? split.sessions.find((s) => isRunning(s.sessionId)) ?? split.head;
}
