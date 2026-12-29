// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Sessions list: the sessions listed, filtered, sorted and grouped by the shared model (session-view-model), and how
// each row reads.
import type { Session, LiveState } from '@axiboard/shared/remote/dto';
import type { SetAsideDto } from '@axiboard/shared/remote/dto-session-extras';
import { groupWithLater } from '@axiboard/shared/session-later-group';
import { launchChip, launchGroupOf } from '@axiboard/shared/session-launches';
import { mainPullRequest, pullRequestShort, type SessionPullRequest } from '@axiboard/shared/session-next-step';
import { folderOf, projectOf, type PlaceProject } from '@axiboard/shared/session-places';
import { quietShort } from '@axiboard/shared/session-quiet-text';
import { elapsedLabel, relativeTime, rowState, sessionSubtitle, sessionTitle, type Notices, type RowState } from '@axiboard/shared/session-rows';
import { buildSessionGroups, scopeView, type SessionCard, type SessionView, type ListContext } from '@axiboard/shared/session-view-model';
import { snoozeWakeDescription } from '@axiboard/shared/snooze';
import type { ListRow, Tone } from '../../ui/kit';

export interface ListFacts {
  readonly projects: readonly PlaceProject[];
  readonly live: Readonly<Record<string, LiveState>>;
  readonly notices: Notices;
  /** Sessions with a change that waits for a review. */
  readonly reviewing: ReadonlySet<string>;
  readonly launches: ReadonlyMap<string, Session>;
  readonly later: Readonly<Partial<Record<string, SetAsideDto>>>;
  readonly pullRequests: Readonly<Partial<Record<string, readonly SessionPullRequest[]>>>;
}

export type SessionRowItem = { readonly kind: 'group'; readonly key: string; readonly label: string } | { readonly kind: 'session'; readonly key: string; readonly card: SessionCard<Session> };

export interface ListOptions {
  readonly inProject: boolean;
  /** The sessions a search of the messages found; null without one. */
  readonly searchIds: ReadonlySet<string> | null;
  readonly now: number;
}

export const isRunning = (facts: Pick<ListFacts, 'live'>, id: string): boolean => {
  const state = facts.live[id];
  return !!state && !state.exited;
};

/** What the shared model asks about a session, from what is known of it here. */
function contextOf(facts: ListFacts, { inProject, searchIds, now }: ListOptions): ListContext<Session> {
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
    timeOf: (session) => {
      const state = live[session.sessionId];
      if (state?.busy && state.busySince !== undefined) return state.busySince;
      return Date.parse(session.modified || session.created || '') || 0;
    },
    folderOf: (session) => folderOf(session, projects),
    projectOf: (session) => projectOf(session, projects),
    launchGroupOf: (session) => launchGroupOf(session, launches),
    pullRequestsOf: (id) => pullRequests[id] ?? [],
  };
}

export interface SessionList {
  readonly rows: readonly SessionRowItem[];
  readonly total: number;
  readonly running: number;
}

/** The rows of the list: a row for each group that has a name, and a row for each session. */
export function sessionList(sessions: readonly Session[], view: SessionView, facts: ListFacts, options: ListOptions): SessionList {
  const context = contextOf(facts, options);
  const applied = scopeView(view, { inProject: options.inProject });
  const all = buildSessionGroups(sessions, { ...applied, group: { by: 'none' } }, context);
  const cards = all.groups.flatMap((group) => group.cards);
  const aside = { ...context, isSetAside: (session: Session) => !!facts.later[session.sessionId] };
  const groups = groupWithLater(cards, applied.group.by, aside);
  const rows = groups.flatMap((group): SessionRowItem[] => [...(group.label ? [{ kind: 'group' as const, key: `g:${group.key}`, label: `${group.label} (${group.cards.length})` }] : []), ...group.cards.map((card): SessionRowItem => ({ kind: 'session', key: card.id, card }))]);
  return { rows, total: all.total, running: all.running };
}

const MARKS: Readonly<Record<RowState, { mark: string; tone: Tone; words: string }>> = {
  attention: { mark: '!', tone: 'warning', words: 'waiting for you' },
  busy: { mark: '◐', tone: 'accent', words: 'working' },
  subagent: { mark: '◑', tone: 'accent', words: 'a subagent is working' },
  unread: { mark: '●', tone: 'info', words: 'finished, not read' },
  running: { mark: '○', tone: 'ok', words: 'running' },
  idle: { mark: ' ', tone: 'muted', words: '' },
};

export const markOf = (state: RowState): { mark: string; tone: Tone; words: string } => MARKS[state];

/** The marks after the name: quiet, pull request, set aside, who started it, archived. */
function extrasOf(session: Session, facts: ListFacts, now: number): string[] {
  const id = session.sessionId;
  const quiet = facts.live[id]?.quiet;
  const pulls = facts.pullRequests[id] ?? [];
  const later = facts.later[id];
  return [quiet ? quietShort(quiet, now) : '', mainPullRequest(pulls) ? pullRequestShort(pulls) : '', later ? `later: ${snoozeWakeDescription(later.until, new Date(now))}` : '', launchChip(session, facts.launches) ?? '', session.archived ? 'archived' : ''].filter(Boolean);
}

/** "Claude · harbor-app · working 44s · 5m ago" */
function detailOf(session: Session, facts: ListFacts, now: number): string {
  const state = rowState(session.sessionId, facts.live[session.sessionId], facts.notices);
  const since = facts.live[session.sessionId]?.busySince;
  const doing = state === 'unread' ? 'running' : state;
  const subtitle = sessionSubtitle(session, { state: doing, ...(since === undefined ? {} : { working: elapsedLabel(now - since) }) });
  return [...extrasOf(session, facts, now), subtitle, state === 'unread' ? 'not read' : '', relativeTime(session.modified, now)].filter(Boolean).join(' · ');
}

export function listRow(row: SessionRowItem, facts: ListFacts, now: number): ListRow {
  if (row.kind === 'group') return { title: row.label, tone: 'accent' };
  const session = row.card.session;
  const { mark, tone } = markOf(rowState(session.sessionId, facts.live[session.sessionId], facts.notices));
  return { title: `${session.starred ? '★ ' : ''}${sessionTitle(session)}`, detail: detailOf(session, facts, now), mark, tone };
}
