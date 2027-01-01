// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The rows of the side bar: Axiboard itself, what waits for the user, each project with its sessions.
import { compareByRank } from '@axiboard/shared/pinned-order';
import { launchIndex } from '@axiboard/shared/session-launches';
import { cliLabel, rowState, sessionTitle, type RowState, type Session } from '@axiboard/shared/session-rows';
import { quietShort } from '@axiboard/shared/session-quiet-text';
import type { Project } from '@axiboard/shared/remote/dto';
import type { ViewTarget } from './contract';
import type { LiveSessions } from './live-sessions';
import { marksOf, PLAIN_VIEW, type RowMarks, type SidebarView } from './sidebar-marks';
import type { Tone } from './tone';

export interface SidebarRow extends RowMarks {
  readonly key: string;
  readonly title: string;
  readonly detail?: string | undefined;
  /** The detail only names the CLI: the first to go where a row is narrow. */
  readonly bare?: boolean | undefined;
  readonly mark?: string | undefined;
  readonly tone?: Tone | undefined;
  readonly indent: number;
  readonly target: ViewTarget;
  /** The view it opens, when it is not the one of its scope. */
  readonly viewId?: string | undefined;
}

/**
 * A session's state in one character, each its own shape: the colour only adds to it. The side bar, the Sessions list and
 * the projects all read it here, so that a sign means one thing wherever it is.
 */
export const STATE_MARKS: Readonly<Record<RowState, { mark: string; tone: Tone; words: string }>> = {
  attention: { mark: '!', tone: 'warning', words: 'waiting for you' },
  busy: { mark: '●', tone: 'ok', words: 'working' },
  subagent: { mark: '◐', tone: 'ok', words: 'a subagent is working' },
  unread: { mark: '◆', tone: 'info', words: 'finished, not read' },
  running: { mark: '○', tone: 'ok', words: 'running' },
  idle: { mark: '·', tone: 'muted', words: '' },
};

/** The sessions of a project shown beside those at work or waiting. */
export const RECENT_SESSIONS = 5;

const modifiedOf = (session: Session): number => Date.parse(session.modified ?? session.created ?? '') || 0;

export const stateOfSession = (session: Session, data: Pick<LiveSessions, 'live' | 'notices'>): RowState => rowState(session.sessionId, data.live[session.sessionId], data.notices);

/** A session whose program runs. */
export function isOpen(data: Pick<LiveSessions, 'live'>, sessionId: string): boolean {
  const state = data.live[sessionId];
  return !!state && !state.exited;
}

/** Rows that must stay listed: the cursor's and the one of the place on screen. */
export type Kept = ReadonlySet<string>;

/**
 * The sessions the side bar shows of a group: those open or unread, then the last ones used, then any that must stay:
 * a row under the cursor must not leave as the others are ordered anew, or the cursor, and Enter, would be on another.
 */
export function shownSessions(sessions: readonly Session[], data: Pick<LiveSessions, 'live' | 'notices'>, kept: Kept = new Set()): Session[] {
  const newest = [...sessions].sort((a, b) => modifiedOf(b) - modifiedOf(a));
  const open = newest.filter((session) => stateOfSession(session, data) !== 'idle');
  const rest = newest.filter((session) => !open.includes(session)).slice(0, Math.max(0, RECENT_SESSIONS - open.length));
  const shown = [...open, ...rest];
  return [...shown, ...newest.filter((session) => kept.has(`session:${session.sessionId}`) && !shown.includes(session))];
}

/** That it went quiet, as on the desktop's row; else who runs it. */
function detailOf(session: Session, data: LiveSessions): string {
  const quiet = data.live[session.sessionId]?.quiet;
  if (quiet) return quietShort(quiet, Date.now());
  return session.agentName ? `◇ ${session.agentName}` : cliLabel(session);
}

/** What the rows are made of, beside the sessions of the group. */
interface Facts {
  readonly data: LiveSessions;
  readonly kept: Kept;
  readonly view: SidebarView;
  /** The group's project; none for the sessions of no project. */
  readonly project: Project | undefined;
  /** Every listed session by its id: who started whom. */
  readonly launches: ReturnType<typeof launchIndex>;
}

function sessionRow(session: Session, { data, view, project, launches }: Facts): SidebarRow {
  const state = STATE_MARKS[stateOfSession(session, data)];
  // The context is of a program that runs: an ended one has none to show.
  const context = isOpen(data, session.sessionId) ? data.live[session.sessionId]?.context : undefined;
  return {
    key: `session:${session.sessionId}`,
    title: sessionTitle(session),
    detail: detailOf(session, data),
    bare: !session.agentName && !data.live[session.sessionId]?.quiet,
    mark: state.mark,
    tone: state.tone,
    indent: 2,
    ...marksOf(session, { context, root: project?.root, branches: view.branches, launches }),
    target: { sessionId: session.sessionId, folder: session.projectPath, ...(project ? { projectId: project.id } : {}) },
  };
}

const byPinRank = compareByRank(
  (session: Session) => session.pinRank,
  (a, b) => modifiedOf(b) - modifiedOf(a),
);

/** The rows under a head: the pinned ones, then those at work and the last used, then those set aside until later. */
function groupRows(sessions: readonly Session[], head: SidebarRow, facts: Facts): SidebarRow[] {
  const { data, kept, view } = facts;
  const aside = sessions.filter((session) => view.later.has(session.sessionId));
  const rest = sessions.filter((session) => !view.later.has(session.sessionId));
  const pinned = rest.filter((session) => session.starred).sort(byPinRank);
  const others = view.order(
    shownSessions(
      rest.filter((session) => !session.starred),
      data,
      kept,
    ),
  );
  const row = (session: Session): SidebarRow => sessionRow(session, facts);
  const rows = [...pinned, ...others].map(row);
  if (!aside.length) return rows;
  const later: SidebarRow = { key: `later:${head.key}`, title: `Later (${aside.length})`, tone: 'muted', indent: 2, target: head.target };
  return [...rows, later, ...view.order(aside).map(row)];
}

/** "1 waiting ▶2": how many wait for the user, and how many run. */
function countsOf(sessions: readonly Session[], data: LiveSessions): { waiting: number; text: string | undefined } {
  const waiting = sessions.filter((session) => stateOfSession(session, data) === 'attention').length;
  const running = sessions.filter((session) => isOpen(data, session.sessionId)).length;
  const text = [waiting ? `${waiting} waiting` : '', running ? `▶${running}` : ''].filter(Boolean).join(' ');
  return { waiting, text: text || undefined };
}

function projectRows(project: Project, sessions: readonly Session[], facts: Facts): SidebarRow[] {
  const { waiting, text } = countsOf(sessions, facts.data);
  const folded = facts.view.folded.has(project.id);
  const head: SidebarRow = {
    key: `project:${project.id}`,
    title: project.name,
    detail: text,
    mark: folded ? '▹' : '▸',
    tone: waiting ? 'warning' : 'accent',
    indent: 0,
    target: { projectId: project.id, folder: project.root },
  };
  return folded ? [head] : [head, ...groupRows(sessions, head, facts)];
}

/** Every session once, though get-projects may list it under two folders. */
export function sessionsOf(data: Pick<LiveSessions, 'folders'>): Session[] {
  const byId = new Map(data.folders.flatMap((folder) => folder.sessions).map((session) => [session.sessionId, session]));
  return [...byId.values()];
}

/** Active projects first, starred before the others; a project that is done is not listed. */
export const listedProjects = (projects: readonly Project[]): Project[] => projects.filter((project) => project.status !== 'done').sort((a, b) => Number(!!b.starred) - Number(!!a.starred));

/** The rows over the projects: Axiboard with what runs, what waits, and what was not read. */
function headRows(data: LiveSessions, { view, block }: { view: SidebarView; block: readonly SidebarRow[] }): SidebarRow[] {
  const running = Object.keys(data.live).filter((id) => isOpen(data, id)).length;
  const rows: SidebarRow[] = [{ key: 'app', title: 'Axiboard', detail: running ? `${running} running` : undefined, mark: '≡', tone: 'accent', indent: 0, target: {} }, ...block];
  if (!block.length && data.confirmations.length) {
    rows.push({ key: 'confirmations', title: 'Questions to answer', detail: String(data.confirmations.length), mark: '!', tone: 'warning', indent: 0, target: {}, viewId: 'alerts.questions' });
  }
  if (view.unread) rows.push({ key: 'notifications', title: 'Notifications', detail: `${view.unread} unread`, mark: '◆', tone: 'info', indent: 0, target: {}, viewId: 'alerts.notifications' });
  return rows;
}

/** `block` is "Needs you", on top of all; while it is not known, the questions of Axiboard have a row of their own. */
export function sidebarRows(data: LiveSessions, kept: Kept = new Set(), block: readonly SidebarRow[] = [], view: SidebarView = PLAIN_VIEW): SidebarRow[] {
  const sessions = sessionsOf(data);
  const known = new Set(data.projects.map((project) => project.id));
  const rows = headRows(data, { view, block });
  const facts = { data, kept, view, launches: launchIndex(data.folders) };
  for (const project of listedProjects(data.projects)) {
    const own = sessions.filter((session) => session.projectId === project.id);
    rows.push(...projectRows(project, own, { ...facts, project }));
  }
  const head: SidebarRow = { key: 'others', title: 'Other sessions', mark: '▸', tone: 'muted', indent: 0, target: {} };
  const others = sessions.filter((session) => !session.projectId || !known.has(session.projectId));
  const under = groupRows(others, head, { ...facts, project: undefined });
  return under.length ? [...rows, head, ...under] : rows;
}

/** The row of the place on screen. */
export function rowOfTarget(target: ViewTarget): string {
  const need = target.focusOn?.['need'];
  if (need) return `need:${need}`;
  if (target.sessionId) return `session:${target.sessionId}`;
  return target.projectId ? `project:${target.projectId}` : 'app';
}
