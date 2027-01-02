// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a row of the Sessions list says: the desktop row's facts in its order, and, where the row is narrow, those that
// matter most.
import { conflictSentence } from '@axiboard/shared/agents-quality-checks';
import type { Session } from '@axiboard/shared/remote/dto';
import { launchChip, launcherOf } from '@axiboard/shared/session-launches';
import { mainPullRequest, pullRequestShort } from '@axiboard/shared/session-next-step';
import { projectOf } from '@axiboard/shared/session-places';
import { quietShort } from '@axiboard/shared/session-quiet-text';
import { awaitingShort } from '@axiboard/shared/session-awaiting-text';
import { elapsedLabel, relativeTime, sessionSubtitle, sessionTitle, shownState, type LiveState, type ShownState } from '@axiboard/shared/session-rows';
import { snoozeWakeDescription } from '@axiboard/shared/snooze';
import { starTintColor } from '@axiboard/shared/star-tints';
import { formatBytes } from '@axiboard/shared/usage-chart';
import { backgroundWords } from '../../ui/awaited';
import { fitParts, type Part } from '../../ui/fit-parts';
import type { ListRow, Tone } from '../../ui/kit';
import { plainText } from '../../ui/plain-text';
import { HERE } from '../../ui/sidebar-marks';
import { STATE_MARKS } from '../../ui/sidebar-model';
import type { ListFacts, SessionRowItem } from './list-model';

export const markOf = (state: ShownState): { mark: string; tone: Tone; words: string } => STATE_MARKS[state];

/** A fact of the row; the higher `keep`, the longer it stays. */
const said = (id: string, keep: number, text: string): Part => ({ id, keep, text });

/** "Continued" for one that continues another, else who launched it, or how many it launched. */
function chipOf(session: Session, { launches, extras }: ListFacts): string {
  const started = !!launcherOf(session, launches) || !!session.launchedFrom;
  if (!started && extras?.continued.has(session.sessionId)) return 'Continued';
  return launchChip(session, launches, HERE) ?? '';
}

/** The marks after the name: agent, quiet, pull request, set aside, who started it, archived, scheduled. */
function markParts(session: Session, facts: ListFacts, now: number): Part[] {
  const id = session.sessionId;
  const quiet = facts.live[id]?.quiet;
  const pulls = facts.pullRequests[id] ?? [];
  const later = facts.later[id];
  return [
    said('agent', 4, session.agentName ? `◇ ${session.agentName}` : ''),
    said('quiet', 7, quiet ? quietShort(quiet, now) : ''),
    said('pull', 6, mainPullRequest(pulls) ? pullRequestShort(pulls) : ''),
    said('later', 7, later ? `later: ${snoozeWakeDescription(later.until, new Date(now))}` : ''),
    said('launch', 5, chipOf(session, facts)),
    said('archived', 5, session.archived ? 'archived' : ''),
    said('schedule', 3, session.scheduleId ? '◷ scheduled' : ''),
  ];
}

/** "⇆ orders.ts also changed by Refactor +1": a warning, never a block. */
function conflictText(session: Session, { extras }: ListFacts): string {
  const [first, ...rest] = extras?.conflicts[session.sessionId] ?? [];
  if (!first) return '';
  const more = rest.length ? ` +${rest.length}` : '';
  return `⇆ ${conflictSentence(first)}${more}`;
}

/** The project of a row in the list of every session, where its folder's name does not say it already. */
function ownerOf(session: Session, { projects, extras }: ListFacts): string {
  const name = extras?.owners ? (projectOf(session, projects)?.name ?? '') : '';
  return session.projectPath.toLowerCase().endsWith(`/${name.toLowerCase()}`) ? '' : name;
}

/** What the session uses and where it works. */
function extraParts(session: Session, facts: ListFacts): Part[] {
  const bytes = facts.extras?.memory.get(session.sessionId);
  const branch = facts.extras?.branches[session.projectPath];
  const messages = facts.extras?.messages ? (session.messageCount ?? 0) : 0;
  const counted = messages === 1 ? '1 msg' : `${messages} msgs`;
  return [said('conflict', 8, conflictText(session, facts)), said('memory', 2, bytes ? formatBytes(bytes) : ''), said('branch', 3, branch ? `⎇ ${branch}` : ''), said('messages', 2, messages ? counted : ''), said('project', 5, ownerOf(session, facts))];
}

/** How long it has worked, or what it awaits. */
function doingMore(live: LiveState | undefined, now: number): { working?: string; awaiting?: string } {
  const since = live?.busySince;
  const awaited = live?.awaiting;
  return { ...(since === undefined ? {} : { working: elapsedLabel(now - since) }), ...(awaited === undefined ? {} : { awaiting: plainText(awaitingShort(awaited, now)) }) };
}

/** "Claude · harbor-app · working 44s" */
function subtitleOf(session: Session, facts: ListFacts, now: number): Part[] {
  const live = facts.live[session.sessionId];
  const state = shownState(session.sessionId, live, facts.notices);
  const doing = state === 'unread' || state === 'awaiting' ? 'running' : state;
  const subtitle = sessionSubtitle(session, { state: doing, ...doingMore(live, now) });
  return [said('subtitle', 10, subtitle), said('unread', 9, state === 'unread' ? 'not read' : ''), said('background', 8, backgroundWords(session.sessionId, facts, now) ?? '')];
}

/** Every fact of a session, or those that fit `room` columns. */
export function rowDetail(session: Session, facts: ListFacts, { now, earlier = 0, room = Number.POSITIVE_INFINITY }: { now: number; earlier?: number; room?: number }): string {
  const parts = [...markParts(session, facts, now), ...extraParts(session, facts), ...subtitleOf(session, facts, now), said('earlier', 6, earlier ? `+${earlier} earlier` : ''), said('time', 4, relativeTime(session.modified, now))];
  const written = parts.filter((part) => part.text);
  const fitting = fitParts(written, room);
  // Where not even one fits, what the session is stays, and the row cuts it.
  return (fitting.length ? fitting : written.filter((part) => part.id === 'subtitle')).map((part) => part.text).join(' · ');
}

function sessionRow(session: Session, facts: ListFacts, asked: { now: number; earlier?: number; room?: number | undefined }): ListRow {
  const { mark, tone } = markOf(shownState(session.sessionId, facts.live[session.sessionId], facts.notices));
  const { now, earlier, room } = asked;
  const detail = rowDetail(session, facts, { now, ...(earlier ? { earlier } : {}), ...(room === undefined ? {} : { room }) });
  // The star of a pinned one has its own colour, so that several pinned ones tell apart.
  const pin = session.starred ? starTintColor(session.starTint, session.sessionId) : undefined;
  return { title: sessionTitle(session), detail, mark, tone, pin };
}

export function listRow(row: SessionRowItem, facts: ListFacts, now: number, room?: number): ListRow {
  switch (row.kind) {
    case 'group':
      return { title: row.label, mark: row.folded ? '▹' : '▸', tone: 'accent' };
    case 'older':
      return { title: row.open ? '- hide older' : `+ ${row.group.older.length} older`, tone: 'muted', indent: 2 };
    case 'earlier':
      return { ...sessionRow(row.session, facts, { now, room }), indent: 2 };
    default:
      return sessionRow(row.card.session, facts, { now, earlier: row.card.earlier, room });
  }
}
