// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// session-lists.ts — the widgets of the project's sessions whether they run or not: by track, the latest, the finished ones
// not read yet, the ones set aside, the squads, and what sessions changed in Axiboard.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import { isClientId } from '../../client-id';
import { CATALOG } from '../catalog';
import type { ChangeItem, LaterItem, ListedItem, MarksSource, OpenSession, SessionsSource, SquadMember, TreeSource, UnreadItem } from '../sources-sessions';
import type { Row, Tone, WidgetView } from '../types';
import { fromSources } from '../view-state';
import { agoText, dueText } from '../when';
import type { WidgetDef } from '../widget';
import { countOf, nameOf } from './session-words';

const NO_SESSIONS: WidgetView = { state: 'empty', text: 'No sessions yet', act: { label: 'New session', action: { op: 'new-session' } } };

/** The lists of the project: a session that does not run is in them too. */
const LIST = { op: 'open-sessions', withClosed: true } as const;

const tracks: WidgetDef = {
  ...CATALOG.tracks,
  sources: ['tree'],
  shape: 'own',
  opens: LIST,
  view: (input) =>
    fromSources(input, ['tree'], ({ tree }) => {
      if (!tree.total && !tree.tracks) return NO_SESSIONS;
      return { state: 'ready', body: { kind: 'own' }, count: [tree.tracks ? countOf(tree.tracks, 'track') : '', countOf(tree.total, 'session')].filter(Boolean).join(' · ') };
    }),
};

/** The sessions that run, by their id. */
const openIn = ({ sessions }: SessionsSource): ReadonlyMap<string, OpenSession> => new Map(sessions.map((one) => [one.session.sessionId, one]));

/** How a session is now; nothing of one that does not run. */
function stateNow(open: OpenSession | undefined): { state: string; tone: Tone } | null {
  if (!open || open.live.exited) return null;
  if (open.asks) return { state: 'needs you', tone: 'warn' };
  if (open.live.quiet) return { state: 'quiet', tone: 'warn' };
  if (open.live.busy || open.live.subagents) return { state: 'working', tone: 'busy' };
  return { state: open.live.awaiting ? 'awaiting' : 'open', tone: 'neutral' };
}

function recentRow({ sessionId, title, at, track }: ListedItem, open: OpenSession | undefined, now: number): Row {
  const when = agoText(at, now);
  return {
    key: sessionId,
    icon: 'session',
    text: nameOf(title),
    ...(track && { detail: track }),
    ...stateNow(open),
    ...(when && { meta: when }),
    open: { op: 'open-session', id: sessionId },
  };
}

function recentView({ recent: latest, total }: TreeSource, sessions: SessionsSource, now: number): WidgetView {
  if (!latest.length) return NO_SESSIONS;
  const open = openIn(sessions);
  return { state: 'ready', body: { kind: 'rows', rows: latest.map((item) => recentRow(item, open.get(item.sessionId), now)) }, count: countOf(total, 'session'), total };
}

const recent: WidgetDef = {
  ...CATALOG.recent,
  sources: ['tree', 'sessions'],
  shape: 'rows',
  opens: LIST,
  view: (input) => fromSources(input, ['tree', 'sessions'], ({ tree, sessions }) => recentView(tree, sessions, input.now)),
};

/** The lines of a session's last message a card shows at most. */
const MOST_LINES = 5;

function unreadRow({ sessionId, title, finishedAt, said }: UnreadItem, now: number): Row {
  const when = agoText(finishedAt, now);
  return {
    key: sessionId,
    icon: 'check',
    tone: 'good',
    text: nameOf(title),
    ...(said && { detail: said, lines: MOST_LINES }),
    ...(when && { meta: when }),
    open: { op: 'open-session', id: sessionId },
  };
}

function unreadView({ unread: finished }: MarksSource, now: number): WidgetView {
  if (!finished.length) return { state: 'empty', text: 'Nothing new to read' };
  return { state: 'ready', body: { kind: 'rows', rows: finished.map((item) => unreadRow(item, now)) }, count: countOf(finished.length, 'session') };
}

/** One that waits for the user, or works again, is told by another widget: the mark that it finished is gone with that. */
const unread: WidgetDef = {
  ...CATALOG.unread,
  sources: ['marks'],
  shape: 'rows',
  view: (input) => fromSources(input, ['marks'], ({ marks }) => unreadView(marks, input.now)),
};

function laterRow({ sessionId, title, until, note }: LaterItem, now: number): Row {
  return {
    key: sessionId,
    icon: 'clock',
    text: nameOf(title),
    detail: [`back ${dueText(until, now)}`, note].filter(Boolean).join(' · '),
    open: { op: 'open-session', id: sessionId },
    buttons: [{ label: 'Bring back', action: { op: 'bring-back', id: sessionId } }],
  };
}

const later: WidgetDef = {
  ...CATALOG.later,
  sources: ['later'],
  shape: 'rows',
  view: (input) =>
    fromSources(input, ['later'], ({ later: aside }) => {
      // The computer looks at the dates now and then: one whose time has come is back already.
      const rows = aside.sessions.filter(({ until }) => until > input.now).map((item) => laterRow(item, input.now));
      return rows.length ? { state: 'ready', body: { kind: 'rows', rows }, count: `${rows.length} set aside` } : { state: 'empty', text: 'Nothing set aside' };
    }),
};

/** Under more than these a name would have no room: those further down stand beside them. */
const MOST_INDENTS = 4;

function squadRow(member: SquadMember, open: OpenSession | undefined, now: number): Row {
  const { sessionId, title, name, depth, at, startedBy } = member;
  const text = nameOf(title);
  const detail = [name === text ? '' : name, startedBy ? `started by ${startedBy}` : ''].filter(Boolean).join(' · ');
  const when = agoText(at, now);
  return {
    key: sessionId,
    icon: depth ? 'session' : 'tree',
    text,
    ...(depth && { indent: Math.min(depth, MOST_INDENTS) }),
    ...(detail && { detail, lines: 1 }),
    ...stateNow(open),
    ...(when && { meta: when }),
    open: { op: 'open-session', id: sessionId },
  };
}

function squadsView({ squads: members, squadsTotal, membersTotal }: TreeSource, sessions: SessionsSource, now: number): WidgetView {
  if (!members.length) return { state: 'empty', text: 'No squads' };
  const open = openIn(sessions);
  const rows = members.map((member) => squadRow(member, open.get(member.sessionId), now));
  return { state: 'ready', body: { kind: 'rows', rows }, count: countOf(squadsTotal, 'squad'), total: membersTotal };
}

const squads: WidgetDef = {
  ...CATALOG.squads,
  sources: ['tree', 'sessions'],
  shape: 'rows',
  opens: LIST,
  view: (input) => fromSources(input, ['tree', 'sessions'], ({ tree, sessions }) => squadsView(tree, sessions, input.now)),
};

function changeRow({ id, sessionId, title, at, what, canUndo, isUndone }: ChangeItem, now: number): Row {
  return {
    key: String(id),
    icon: 'tool',
    text: what,
    detail: `by ${title || 'a session'}`,
    lines: 1,
    ...(isUndone && { state: 'undone' }),
    meta: agoText(at, now),
    // An app outside Axiboard has no session to open.
    ...(!isClientId(sessionId) && { open: { op: 'open-session', id: sessionId } as const }),
    ...(canUndo && { buttons: [{ label: 'Undo', action: { op: 'undo-change', sessionId, changeId: id }, confirm: `Undo this change?\n\n${what}` }] }),
  };
}

const changed: WidgetDef = {
  ...CATALOG.changed,
  sources: ['changes'],
  shape: 'rows',
  view: (input) =>
    fromSources(input, ['changes'], ({ changes: { changes, hasMore } }) => {
      if (!changes.length) return { state: 'empty', text: 'Nothing changed lately' };
      return { state: 'ready', body: { kind: 'rows', rows: changes.map((item) => changeRow(item, input.now)) }, ...(hasMore && { total: changes.length + 1, isLeast: true }) };
    }),
};

export { changed, later, recent, squads, tracks, unread };
