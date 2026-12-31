// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The rows of the side bar: Axiboard itself, what waits for the user, each project with its sessions.
import { cliLabel, rowState, sessionTitle, type RowState, type Session } from '@axiboard/shared/session-rows';
import type { Project } from '@axiboard/shared/remote/dto';
import type { ViewTarget } from './contract';
import type { LiveSessions } from './live-sessions';
import type { Tone } from './tone';

export interface SidebarRow {
  readonly key: string;
  readonly title: string;
  readonly detail?: string | undefined;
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

function sessionRow(session: Session, data: LiveSessions, project: string | undefined): SidebarRow {
  const state = STATE_MARKS[stateOfSession(session, data)];
  return {
    key: `session:${session.sessionId}`,
    title: sessionTitle(session),
    detail: session.agentName ? `◇ ${session.agentName}` : cliLabel(session),
    mark: state.mark,
    tone: state.tone,
    indent: 2,
    target: { sessionId: session.sessionId, folder: session.projectPath, ...(project ? { projectId: project } : {}) },
  };
}

function projectRows(project: Project, sessions: readonly Session[], { data, kept }: { data: LiveSessions; kept: Kept }): SidebarRow[] {
  const waiting = sessions.filter((session) => stateOfSession(session, data) === 'attention').length;
  const head: SidebarRow = {
    key: `project:${project.id}`,
    title: project.name,
    detail: waiting ? `${waiting} waiting` : undefined,
    mark: '▸',
    tone: waiting ? 'warning' : 'accent',
    indent: 0,
    target: { projectId: project.id, folder: project.root },
  };
  return [head, ...shownSessions(sessions, data, kept).map((session) => sessionRow(session, data, project.id))];
}

/** Every session once, though get-projects may list it under two folders. */
export function sessionsOf(data: Pick<LiveSessions, 'folders'>): Session[] {
  const byId = new Map(data.folders.flatMap((folder) => folder.sessions).map((session) => [session.sessionId, session]));
  return [...byId.values()];
}

/** Active projects first, starred before the others; a project that is done is not listed. */
export const listedProjects = (projects: readonly Project[]): Project[] => projects.filter((project) => project.status !== 'done').sort((a, b) => Number(!!b.starred) - Number(!!a.starred));

export function sidebarRows(data: LiveSessions, kept: Kept = new Set()): SidebarRow[] {
  const sessions = sessionsOf(data);
  const projects = listedProjects(data.projects);
  const known = new Set(data.projects.map((project) => project.id));
  const others = sessions.filter((session) => !session.projectId || !known.has(session.projectId));
  const rows: SidebarRow[] = [{ key: 'app', title: 'Axiboard', mark: '≡', tone: 'accent', indent: 0, target: {} }];
  if (data.confirmations.length) {
    rows.push({ key: 'confirmations', title: 'Questions to answer', detail: String(data.confirmations.length), mark: '!', tone: 'warning', indent: 0, target: {}, viewId: 'alerts.questions' });
  }
  for (const project of projects) {
    rows.push(
      ...projectRows(
        project,
        sessions.filter((session) => session.projectId === project.id),
        { data, kept },
      ),
    );
  }
  const shown = shownSessions(others, data, kept);
  if (shown.length) {
    rows.push({ key: 'others', title: 'Other sessions', mark: '▸', tone: 'muted', indent: 0, target: {} });
    rows.push(...shown.map((session) => sessionRow(session, data, undefined)));
  }
  return rows;
}

/** The row of the place on screen. */
export function rowOfTarget(target: ViewTarget): string {
  if (target.sessionId) return `session:${target.sessionId}`;
  return target.projectId ? `project:${target.projectId}` : 'app';
}
