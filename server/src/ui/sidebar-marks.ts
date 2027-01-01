// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a session's row of the side bar says beside its name, as the desktop's row does: the pin in its colour, the agent,
// the schedule and who started it, its pull request and the same-file warning, the context used and the branch. And what
// the side bar knows beyond the projects and their sessions.
import { contextLevel, contextShare, contextTokens } from '@axiboard/shared/context-usage-text';
import type { GroupMode } from '@axiboard/shared/drawer-groups';
import type { ContextUsage } from '@axiboard/shared/remote/dto';
import { launchChip, launcherOf, type launchIndex } from '@axiboard/shared/session-launches';
import { mainPullRequest, pullRequestShort, type SessionPullRequest } from '@axiboard/shared/session-next-step';
import type { SessionOrigin } from '@axiboard/shared/session-origin';
import type { Session } from '@axiboard/shared/session-rows';
import { starTintColor } from '@axiboard/shared/star-tints';
import type { Tone } from './tone';

interface ContextMark {
  readonly text: string;
  readonly tone: Tone;
}

export interface RowMarks {
  /** The colour of the pin's star, for a pinned session. */
  readonly pin?: string | undefined;
  /**
   * ◇ agent, ◷ scheduled task, ↳ started by a session, an app, a phone or the voice, ↪ continues another one, "⇢ 2" started two;
   * then its pull request ("#7") and ⇆ for a file another running session changed too.
   */
  readonly flags?: string | undefined;
  readonly context?: ContextMark | undefined;
  /** For a session that works in another folder than its project's root. */
  readonly branch?: string | undefined;
}

/** What the side bar shows beyond the projects and their sessions (sidebar-view.ts). */
export interface SidebarView {
  /** The sessions set aside until later. */
  readonly later: ReadonlySet<string>;
  /** The projects whose sessions are folded away. */
  readonly folded: ReadonlySet<string>;
  /** The notifications not read. */
  readonly unread: number;
  /** The branch of each folder that is not a project's root. */
  readonly branches: Readonly<Record<string, string>>;
  /** Keeps the rows of a group where they were: a session that writes does not move. */
  readonly order: (sessions: readonly Session[]) => Session[];
  /** How the sessions of a project are grouped. */
  readonly group: GroupMode;
  /** "Max Visible Sessions" and "Session Max Age (days)". */
  readonly limits: { readonly visibleCount: number; readonly maxAgeDays: number };
  /** The heads whose older sessions show. */
  readonly older: ReadonlySet<string>;
  readonly pulls: Readonly<Partial<Record<string, readonly SessionPullRequest[]>>>;
  /** The files each session changed that another running one changed too. */
  readonly conflicts: Readonly<Partial<Record<string, readonly unknown[]>>>;
  /** The sessions that continue another one. */
  readonly continued: ReadonlySet<string>;
  /** The scheduled tasks of each folder of no project. */
  readonly schedules: ReadonlyMap<string, number>;
  /** The tasks and servers that run in each project, by its id. */
  readonly tasks: ReadonlyMap<string, number>;
  /** "Message Count in Sidebar". */
  readonly messages: boolean;
  /** Nothing folded away or held back: what the filter looks in. */
  readonly all?: boolean;
  /** The user moved the cursor of the side bar. */
  readonly moved?: (() => void) | undefined;
}

export const PLAIN_VIEW: SidebarView = {
  later: new Set(),
  folded: new Set(),
  unread: 0,
  branches: {},
  order: (sessions) => [...sessions],
  group: 'time',
  limits: { visibleCount: 5, maxAgeDays: 3 },
  older: new Set(),
  pulls: {},
  conflicts: {},
  continued: new Set(),
  schedules: new Map(),
  tasks: new Map(),
  messages: false,
};

const WARNINGS: Readonly<Record<string, Tone>> = { warn: 'warning', full: 'danger' };

/** '55%', or '142k' while the size of the window is not known; the colour warns near its end. */
export function contextMark(usage: ContextUsage): ContextMark {
  const share = contextShare(usage);
  if (share === null) return { text: contextTokens(usage.tokens), tone: 'muted' };
  return { text: `${share}%`, tone: WARNINGS[contextLevel(share)] ?? 'muted' };
}

/** Where this interface is: a session the user started here is marked no more than one of the desktop's window. */
export const HERE: SessionOrigin = 'terminal';

/** The desktop's launch chip in a mark: who started it, else what it continues, else how many it started. */
function startedMark(session: Session, { launches, continued }: MarkFacts): string {
  const started = !!launcherOf(session, launches) || !!session.launchedFrom;
  if (!started && continued) return '↪';
  const chip = launchChip(session, launches, HERE) ?? '';
  return chip.startsWith('↳') ? '↳' : chip;
}

function flagsOf(session: Session, facts: MarkFacts): string | undefined {
  const own = [session.agentName ? '◇' : '', session.scheduleId ? '◷' : '', startedMark(session, facts)].join('');
  const { pulls = [], conflicted } = facts;
  const marks = [own, mainPullRequest(pulls) ? pullRequestShort(pulls) : '', conflicted ? '⇆' : ''].filter(Boolean).join(' ');
  return marks || undefined;
}

interface MarkFacts {
  readonly context: ContextUsage | undefined;
  /** The root of the session's project; none for a session of no project. */
  readonly root: string | undefined;
  readonly branches: SidebarView['branches'];
  /** Every listed session by its id: who started whom. */
  readonly launches: ReturnType<typeof launchIndex>;
  readonly pulls?: readonly SessionPullRequest[];
  /** Another running session changed a file it changed. */
  readonly conflicted?: boolean;
  readonly continued?: boolean;
}

export function marksOf(session: Session, facts: MarkFacts): RowMarks {
  const { context, root, branches } = facts;
  return {
    pin: session.starred ? starTintColor(session.starTint, session.sessionId) : undefined,
    flags: flagsOf(session, facts),
    context: context ? contextMark(context) : undefined,
    branch: root !== undefined && session.projectPath !== root ? branches[session.projectPath] || undefined : undefined,
  };
}

/**
 * The order the desktop keeps: rows stay where they were, and new ones go on top. What was listed once is remembered, so
 * that a part of the sessions is ordered as the whole of them.
 */
export function createOrder(): SidebarView['order'] {
  let listed: string[] = [];
  return (sessions) => {
    const known = new Set(listed);
    const added = sessions.map(({ sessionId }) => sessionId).filter((id) => !known.has(id));
    if (added.length) listed = [...added, ...listed];
    const places = new Map(listed.map((id, at) => [id, at]));
    return [...sessions].sort((a, b) => Number(places.get(a.sessionId)) - Number(places.get(b.sessionId)));
  };
}
