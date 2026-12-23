// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A session and what the phone knows of it, as the desktop's pages show it:
// its title and CLI, its live state and its marks. Which sessions the Sessions
// tab lists, and how, is view.ts.

import type { ContextUsage, Folder, LiveState, Session } from '@axiboard/shared/remote/dto';

// The desktop's answers, in the remote contract (@axiboard/shared/remote/dto).
export type { Folder, LiveState, Session };

export type SessionState = 'attention' | 'busy' | 'subagent' | 'running' | 'idle';

/**
 * Unread and needs-you marks, as the desktop window keeps them: a session that
 * finished, or asked for something, while nobody was looking. Opening it on
 * the desktop or on a phone clears them.
 */
export type Notices = { ready: Set<string>; attention: Set<string> };

/** What a row shows: the live states, plus finished and not yet read. */
export type RowState = SessionState | 'unread';

/** Same cleanup as the desktop's cleanDisplayName. */
export function cleanDisplayName(name: string | null | undefined): string {
  if (!name) return '';
  let text = name;
  const prefix = 'Implement the following plan:';
  if (text.startsWith(prefix)) text = text.slice(prefix.length).trim();
  text = text.replace(/<\/?[a-zA-Z][a-zA-Z0-9_-]*(?:\s[^>]*)?\/?>/g, ' ');
  return text.replace(/\s+/g, ' ').trim();
}

/** Name, then the CLI's title, then the summary, as the desktop shows it. */
export function sessionTitle(session: Session): string {
  if (session.type === 'terminal') return cleanDisplayName(session.name) || 'Terminal';
  return cleanDisplayName(session.name || session.aiTitle || session.summary) || 'New session';
}

/** The last two parts of a path: "Axiboard/contributions". */
export function shortProjectPath(projectPath: string): string {
  return projectPath.split(/[\\/]/).filter(Boolean).slice(-2).join('/');
}

/**
 * The CLIs the desktop runs, in its order: their names, and whether a session
 * can be forked (OpenCode's fork goes through its service, which the desktop
 * does not use yet). The list of CLIs to start comes from the desktop
 * (get-harnesses); this names the sessions that already exist.
 */
const CLIS: Record<string, { label: string; canFork: boolean }> = {
  claude: { label: 'Claude', canFork: true },
  codex: { label: 'Codex', canFork: true },
  opencode: { label: 'OpenCode', canFork: false },
};

/** A CLI's name. Sessions from before the desktop recorded the CLI are Claude's. */
export function runtimeLabel(runtime: string | null | undefined): string {
  const id = runtime || 'claude';
  return CLIS[id]?.label ?? id.charAt(0).toUpperCase() + id.slice(1);
}

export function cliLabel(session: Pick<Session, 'type' | 'runtime'>): string {
  if (session.type === 'terminal') return 'Terminal';
  return runtimeLabel(session.runtime);
}

/** Whether a session that is not running can be forked into a new one. */
export function canFork(session: Pick<Session, 'type' | 'runtime'>): boolean {
  if (session.type === 'terminal') return false;
  return CLIS[session.runtime || 'claude']?.canFork !== false;
}

/** "just now", "5m ago", "3h ago", "2d ago", then the date. */
export function relativeTime(iso: string | null | undefined, now = Date.now()): string {
  const time = Date.parse(iso || '');
  if (Number.isNaN(time)) return '';
  const minutes = Math.floor((now - time) / 60000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  const date = new Date(time);
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', ...(date.getFullYear() !== new Date(now).getFullYear() ? { year: 'numeric' } : {}) });
}

/** What a row shows: waiting for you first, then working, then a subagent working, then just running. */
export function sessionState(live: LiveState | undefined): SessionState {
  if (!live || live.exited) return 'idle';
  if (live.attention) return 'attention';
  if (live.busy) return 'busy';
  if (live.subagents) return 'subagent';
  return 'running';
}

/** The marks from get-session-notices or its event. */
export function noticesFrom(raw: unknown): Notices {
  const ids = (list: unknown) => new Set(Array.isArray(list) ? list.filter((id): id is string => typeof id === 'string') : []);
  const value = (raw && typeof raw === 'object' ? raw : {}) as { ready?: unknown; attention?: unknown };
  return { ready: ids(value.ready), attention: ids(value.attention) };
}

/** Needs-you first (live, or kept by the desktop), then working, then a subagent working, then unread, as the desktop orders them. */
export function rowState(sessionId: string, live: LiveState | undefined, notices: Notices): RowState {
  const state = sessionState(live);
  if (state === 'attention' || notices.attention.has(sessionId)) return 'attention';
  if (state === 'busy' || state === 'subagent') return state;
  if (notices.ready.has(sessionId)) return 'unread';
  return state;
}

/** A context as the computer sends it (a state's `context`, or the session-context event); none for anything else. */
function contextOf(raw: any): ContextUsage | undefined {
  if (typeof raw?.tokens !== 'number') return undefined;
  return { tokens: raw.tokens, window: typeof raw.window === 'number' ? raw.window : null };
}

/** The value the computer sent for a session's context, or took back. The same map when the row reads the same. */
function applyContext(live: Record<string, LiveState>, id: string, current: LiveState, raw: unknown): Record<string, LiveState> {
  const context = contextOf(raw);
  const before = current.context;
  if (before?.tokens === context?.tokens && before?.window === context?.window) return live;
  return { ...live, [id]: { ...current, context } };
}

/**
 * The live states from get-session-states. A session that was working and
 * still is keeps the start the phone saw; one found working has none.
 */
export function liveFromStates(states: any[], previous: Record<string, LiveState> = {}): Record<string, LiveState> {
  const live: Record<string, LiveState> = {};
  for (const s of states) {
    const state: LiveState = { busy: !!s.busy, attention: !!s.attention, exited: !!s.exited, starting: !!s.starting, subagents: !!s.subagents };
    const before = previous[s.sessionId];
    if (state.busy && before?.busy && before.busySince !== undefined) state.busySince = before.busySince;
    // The computer keeps the last value of a session that ended: a row that is not running shows none.
    const context = state.exited ? undefined : contextOf(s.context);
    if (context) state.context = context;
    if (s.quiet && !state.exited) state.quiet = s.quiet;
    live[s.sessionId] = state;
  }
  return live;
}

/** Apply one event from the desktop to the live states. Returns a new map, or the same one if nothing changed. */
export function applyLiveEvent(live: Record<string, LiveState>, event: string, args: any[], now = Date.now()): Record<string, LiveState> {
  const [id] = args;
  if (typeof id !== 'string') return live;
  const current = live[id] || { busy: false, attention: false, exited: false, starting: false };
  switch (event) {
    case 'cli-busy-state': {
      const busy = !!args[1];
      const busySince = busy ? (current.busy ? current.busySince : now) : undefined;
      // Working again means the question was answered.
      return { ...live, [id]: { ...current, exited: false, busy, attention: busy ? false : current.attention, busySince } };
    }
    case 'cli-subagent-state': {
      const subagents = !!args[1];
      // Nothing to clear for a session the phone does not know, and nothing to redraw when it already reads so.
      if (live[id] ? !!current.subagents === subagents : !subagents) return live;
      return { ...live, [id]: { ...current, subagents } };
    }
    case 'terminal-notification':
      if (args[2] === 'attention') return { ...live, [id]: { ...current, attention: true } };
      // Answered on the computer, or dropped there.
      return args[2] === 'answered' && live[id] ? { ...live, [id]: { ...current, attention: false } } : live;
    case 'session-quiet': {
      if (!live[id]) return live;
      const { quiet: _quiet, ...rest } = current;
      return { ...live, [id]: args[1] ? { ...rest, quiet: args[1] } : rest };
    }
    case 'session-context':
      return applyContext(live, id, current, args[1]);
    case 'process-exited':
      return { ...live, [id]: { ...current, exited: true, busy: false, attention: false, busySince: undefined, subagents: false, context: undefined } };
    case 'session-detected':
    case 'session-forked': {
      const [oldId, newId] = args;
      if (typeof newId !== 'string' || !live[oldId]) return live;
      const { [oldId]: moved, ...rest } = live;
      return { ...rest, [newId]: moved };
    }
    default:
      return live;
  }
}

/** How long something has run: "44s", "3m 5s", "1h 5m". */
export function elapsedLabel(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ${seconds % 60}s`;
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

/**
 * The line under a session's title: "Claude · Build · harbor-app · working 44s".
 * `working` is how long it has worked, when known.
 */
export function sessionSubtitle(session: Pick<Session, 'type' | 'runtime' | 'projectPath'>, { track, state, working }: { track?: string | null; state: SessionState; working?: string }): string {
  const folder = session.projectPath.split(/[\\/]/).filter(Boolean).pop();
  const doing = state === 'busy' ? (working ? `working ${working}` : 'working')
    : state === 'attention' ? 'waiting for you'
      : state === 'subagent' ? 'a subagent is working'
        : state === 'idle' ? 'not running' : '';
  return [cliLabel(session), track, folder, doing].filter(Boolean).join(' · ');
}
