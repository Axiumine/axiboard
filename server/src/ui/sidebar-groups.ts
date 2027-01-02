// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A project's sessions of the side bar in their groups, as the desktop's drawers group them: by time, track, state, next
// step or who launched them. A group with no session is not listed.
import { TIME_GROUPS, timeBand, type GroupMode } from '@axiboard/shared/drawer-groups';
import type { Track } from '@axiboard/shared/remote/dto';
import { launchGroupOf, type launchIndex } from '@axiboard/shared/session-launches';
import { NEXT_STEPS, nextStepOf, type SessionPullRequest } from '@axiboard/shared/session-next-step';
import type { Session, ShownState } from '@axiboard/shared/session-rows';
import { HERE } from './sidebar-marks';

export interface RowGroup {
  readonly key: string;
  readonly title: string;
  readonly sessions: readonly Session[];
}

export interface GroupFacts {
  readonly stateOf: (session: Session) => ShownState;
  /** Whether its program runs. */
  readonly isOpen: (session: Session) => boolean;
  readonly pulls: Readonly<Partial<Record<string, readonly SessionPullRequest[]>>>;
  readonly launches: ReturnType<typeof launchIndex>;
  readonly tracks: readonly Track[];
}

/** When it was last used; a session just started has no date yet, and is as new as `now`. */
export const modifiedOf = (session: Session, now = Date.now()): number => Date.parse(session.modified ?? session.created ?? '') || now;

/** One group for each key of `known`, in that order. */
function banded(sessions: readonly Session[], known: readonly (readonly [string, string])[], keyOf: (session: Session) => string): RowGroup[] {
  const keys = new Map(sessions.map((session) => [session, keyOf(session)]));
  return known.map(([key, title]) => ({ key, title, sessions: sessions.filter((session) => keys.get(session) === key) }));
}

function timeGroups(sessions: readonly Session[], { stateOf }: GroupFacts): RowGroup[] {
  const now = Date.now();
  return banded(sessions, TIME_GROUPS, (session) => (stateOf(session) === 'idle' ? timeBand(modifiedOf(session, now), now) : 'now'));
}

const STATES = [
  ['attention', 'Needs you'],
  ['awaiting', 'Awaiting'],
  ['running', 'Open'],
  ['idle', 'Idle'],
] as const;

function stateGroups(sessions: readonly Session[], { stateOf, isOpen }: GroupFacts): RowGroup[] {
  return banded(sessions, STATES, (session) => {
    const state = stateOf(session);
    if (state === 'attention' || state === 'awaiting') return state;
    return isOpen(session) ? 'running' : 'idle';
  });
}

/** What the state says to "Next step": a subagent at work is work. */
const DOING: Readonly<Partial<Record<ShownState, 'attention' | 'working' | 'awaiting'>>> = { attention: 'attention', busy: 'working', subagent: 'working', awaiting: 'awaiting' };

const nextGroups = (sessions: readonly Session[], { stateOf, pulls }: GroupFacts): RowGroup[] => banded(sessions, NEXT_STEPS, (session) => nextStepOf(DOING[stateOf(session)] ?? 'idle', pulls[session.sessionId] ?? []));

/** One group for each track, then "General" for those of none. */
function trackGroups(sessions: readonly Session[], { tracks }: GroupFacts): RowGroup[] {
  const known = [...tracks.map((track) => [track.id, track.name] as const), ['general', 'General'] as const];
  return banded(sessions, known, (session) => tracks.find((track) => track.id === session.trackId)?.id ?? 'general');
}

/** In the order of their first session, those no session launched last. */
function launcherGroups(sessions: readonly Session[], { launches }: GroupFacts): RowGroup[] {
  const groups = sessions.map((session) => launchGroupOf(session, launches, HERE));
  const known = [...new Map(groups.map((group) => [group.key, group])).values()];
  const ordered = [...known.filter((group) => !group.last), ...known.filter((group) => group.last)];
  return banded(
    sessions,
    ordered.map((group) => [group.key, group.label] as const),
    (session) => launchGroupOf(session, launches, HERE).key,
  );
}

const GROUPS: Readonly<Record<GroupMode, (sessions: readonly Session[], facts: GroupFacts) => RowGroup[]>> = { time: timeGroups, track: trackGroups, state: stateGroups, next: nextGroups, launcher: launcherGroups };

export const rowGroups = (sessions: readonly Session[], mode: GroupMode, facts: GroupFacts): RowGroup[] => GROUPS[mode](sessions, facts).filter((group) => group.sessions.length > 0);
