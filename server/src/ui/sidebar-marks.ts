// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a session's row of the side bar says beside its name, as the desktop's row does: the pin in its colour, the agent,
// the schedule and who started it, the context used and the branch. And the order the rows keep.
import { contextLevel, contextShare, contextTokens } from '@axiboard/shared/context-usage-text';
import type { ContextUsage } from '@axiboard/shared/remote/dto';
import { launchChip, type launchIndex } from '@axiboard/shared/session-launches';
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
  /** ◇ agent, ◷ scheduled task, ↳ started by a session, an app or a phone; "⇢ 2" for one that started two. */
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
}

export const PLAIN_VIEW: SidebarView = { later: new Set(), folded: new Set(), unread: 0, branches: {}, order: (sessions) => [...sessions] };

const WARNINGS: Readonly<Record<string, Tone>> = { warn: 'warning', full: 'danger' };

/** '55%', or '142k' while the size of the window is not known; the colour warns near its end. */
export function contextMark(usage: ContextUsage): ContextMark {
  const share = contextShare(usage);
  if (share === null) return { text: contextTokens(usage.tokens), tone: 'muted' };
  return { text: `${share}%`, tone: WARNINGS[contextLevel(share)] ?? 'muted' };
}

/** The desktop's launch chip in a mark: who started it, else how many it started. */
function startedMark(session: Session, launches: MarkFacts['launches']): string {
  const chip = launchChip(session, launches) ?? '';
  return chip.startsWith('↳') ? '↳' : chip;
}

function flagsOf(session: Session, launches: MarkFacts['launches']): string | undefined {
  const marks = [session.agentName ? '◇' : '', session.scheduleId ? '◷' : '', startedMark(session, launches)].join('');
  return marks || undefined;
}

interface MarkFacts {
  readonly context: ContextUsage | undefined;
  /** The root of the session's project; none for a session of no project. */
  readonly root: string | undefined;
  readonly branches: SidebarView['branches'];
  /** Every listed session by its id: who started whom. */
  readonly launches: ReturnType<typeof launchIndex>;
}

export function marksOf(session: Session, { context, root, branches, launches }: MarkFacts): RowMarks {
  return {
    pin: session.starred ? starTintColor(session.starTint, session.sessionId) : undefined,
    flags: flagsOf(session, launches),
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
