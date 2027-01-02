// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A session and what a program that drives Axiboard knows of it, as the desktop's pages show it: its title and CLI, its
// live state and its marks. The phone app and Axiboard Server read it.

import { isList } from './is-record';
import type { AwaitedThing, ContextUsage, Folder, LiveState, Session, SessionAwaiting, SessionBackground } from './remote/dto';

type SessionState = 'attention' | 'busy' | 'subagent' | 'running' | 'idle';

/**
 * Unread and needs-you marks, as the desktop window keeps them: a session that finished, or asked for something, while
 * nobody was looking. Opening it on the desktop or on a phone clears them.
 */
type Notices = { ready: Set<string>; attention: Set<string> };

/** What a row shows: the live states, plus finished and not yet read. */
type RowState = SessionState | 'unread';

/** The same, for a program that also shows a session whose turn is over and that waits for something else than the user. */
type ShownState = RowState | 'awaiting';

type LiveMap = Record<string, LiveState>;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

/** Same cleanup as the desktop's cleanDisplayName. */
function cleanDisplayName(name: string | null | undefined): string {
  if (!name) return '';
  let text = name;
  const prefix = 'Implement the following plan:';
  if (text.startsWith(prefix)) text = text.slice(prefix.length).trim();
  text = text.replace(/<\/?[a-z][\w-]*(?=\s|\/?>)[^>]*>/gi, ' ');
  return text.replace(/\s+/g, ' ').trim();
}

/** Name, then the CLI's title, then the summary, as the desktop shows it. */
function sessionTitle(session: Session): string {
  if (session.type === 'terminal') return cleanDisplayName(session.name) || 'Terminal';
  return cleanDisplayName(session.name || session.aiTitle || session.summary) || 'New session';
}

/** The last two parts of a path: "Axiboard/contributions". */
function shortProjectPath(projectPath: string): string {
  return projectPath.split(/[\\/]/).filter(Boolean).slice(-2).join('/');
}

/**
 * The CLIs the desktop runs, in its order: their names, and whether a session can be forked (OpenCode's fork goes through
 * its service, which the desktop does not use yet). The list of CLIs to start comes from the desktop (get-harnesses); this
 * names the sessions that already exist.
 */
const CLIS: Partial<Record<string, { label: string; canFork: boolean }>> = {
  claude: { label: 'Claude', canFork: true },
  codex: { label: 'Codex', canFork: true },
  opencode: { label: 'OpenCode', canFork: false },
};

/** A CLI's name. Sessions from before the desktop recorded the CLI are Claude's. */
function runtimeLabel(runtime: string | null | undefined): string {
  const id = runtime || 'claude';
  return CLIS[id]?.label ?? id.charAt(0).toUpperCase() + id.slice(1);
}

function cliLabel(session: Pick<Session, 'type' | 'runtime'>): string {
  if (session.type === 'terminal') return 'Terminal';
  return runtimeLabel(session.runtime);
}

/** Whether a session that is not running can be forked into a new one. */
function canFork(session: Pick<Session, 'type' | 'runtime'>): boolean {
  if (session.type === 'terminal') return false;
  return CLIS[session.runtime || 'claude']?.canFork ?? true;
}

function dateLabel(time: number, now: number): string {
  const date = new Date(time);
  const options: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric' };
  if (date.getFullYear() !== new Date(now).getFullYear()) options.year = 'numeric';
  return date.toLocaleDateString(undefined, options);
}

/** "just now", "5m ago", "3h ago", "2d ago", then the date. */
function relativeTime(iso: string | null | undefined, now = Date.now()): string {
  const time = Date.parse(iso || '');
  if (Number.isNaN(time)) return '';
  const minutes = Math.floor((now - time) / 60000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return days < 7 ? `${days}d ago` : dateLabel(time, now);
}

/** What a row shows: waiting for you first, then working, then a subagent working, then just running. */
function sessionState(live: LiveState | undefined): SessionState {
  if (!live || live.exited) return 'idle';
  if (live.attention) return 'attention';
  if (live.busy) return 'busy';
  if (live.subagents) return 'subagent';
  return 'running';
}

const idsOf = (list: unknown): Set<string> => new Set(isList(list) ? list.filter((id): id is string => typeof id === 'string') : []);

/** The marks from get-session-notices or its event. */
function noticesFrom(raw: unknown): Notices {
  const value = isRecord(raw) ? raw : {};
  return { ready: idsOf(value['ready']), attention: idsOf(value['attention']) };
}

/** Needs-you first (live, or kept by the desktop), then working, then a subagent working, then unread, as the desktop orders them. */
function rowState(sessionId: string, live: LiveState | undefined, notices: Notices): RowState {
  const state = sessionState(live);
  if (state === 'attention' || notices.attention.has(sessionId)) return 'attention';
  if (state === 'busy' || state === 'subagent') return state;
  if (notices.ready.has(sessionId)) return 'unread';
  return state;
}

/** As rowState, with 'awaiting' before unread: the session has not finished, and goes on by itself. */
function shownState(sessionId: string, live: LiveState | undefined, notices: Notices): ShownState {
  const state = rowState(sessionId, live, notices);
  return live?.awaiting && state !== 'attention' && sessionState(live) === 'running' ? 'awaiting' : state;
}

/**
 * The state of a session whose turn is over and that asks the user nothing (`asks`, as a mark kept says it): what it
 * awaits and what it still runs in the background show then, and not while it works or one of its subagents does.
 */
function stateAfterTurn(live: LiveState | undefined, asks: boolean): LiveState | undefined {
  return !asks && sessionState(live) === 'running' ? live : undefined;
}

/** A context as the computer sends it (a state's `context`, or the session-context event); none for anything else. */
function contextOf(raw: unknown): ContextUsage | undefined {
  if (!isRecord(raw)) return undefined;
  const { tokens, window } = raw;
  if (typeof tokens !== 'number') return undefined;
  return { tokens, window: typeof window === 'number' ? window : null };
}

const isQuiet = (value: unknown): value is NonNullable<LiveState['quiet']> => isRecord(value) && typeof value['workingSince'] === 'number' && typeof value['since'] === 'number';

/** What a session awaits, as the computer sends it. A kind of thing this program does not know stays, and no words are made of it. */
function awaitingOf(raw: unknown): SessionAwaiting | undefined {
  if (!isRecord(raw)) return undefined;
  const { since, until, for: things } = raw;
  if (typeof since !== 'number' || typeof until !== 'number' || !isList(things)) return undefined;
  return { since, until, for: things.filter((thing): thing is AwaitedThing => isRecord(thing)) };
}

function backgroundOf(raw: unknown): SessionBackground | undefined {
  if (!isRecord(raw)) return undefined;
  const { count, since } = raw;
  return typeof count === 'number' && typeof since === 'number' ? { count, since } : undefined;
}

/** `state` with that start of work, or with none. */
function withBusySince(state: LiveState, busySince: number | undefined): LiveState {
  const next: LiveState = { ...state };
  if (busySince === undefined) delete next.busySince;
  else next.busySince = busySince;
  return next;
}

function withContext(state: LiveState, context: ContextUsage | undefined): LiveState {
  const next: LiveState = { ...state };
  if (context === undefined) delete next.context;
  else next.context = context;
  return next;
}

function withQuiet(state: LiveState, quiet: unknown): LiveState {
  const next: LiveState = { ...state };
  if (isQuiet(quiet)) next.quiet = quiet;
  else delete next.quiet;
  return next;
}

function withAwaiting(state: LiveState, awaiting: unknown, background: unknown): LiveState {
  const next: LiveState = { ...state };
  const [awaited, running] = [awaitingOf(awaiting), backgroundOf(background)];
  if (awaited) next.awaiting = awaited;
  else delete next.awaiting;
  if (running) next.background = running;
  else delete next.background;
  return next;
}

/** What a map holds of a session, if anything. */
const known = (live: LiveMap, id: string): LiveState | undefined => live[id];

/** One row of get-session-states, after what was known of it before. */
function liveRow(row: Record<string, unknown>, before: LiveState | undefined): LiveState {
  let state: LiveState = { busy: !!row['busy'], attention: !!row['attention'], exited: !!row['exited'], starting: !!row['starting'], subagents: !!row['subagents'] };
  // A session that was working and still is keeps the start this program saw.
  if (state.busy && before?.busy) state = withBusySince(state, before.busySince);
  if (state.exited) return state;
  // The computer keeps the last value of a session that ended: a row that is not running shows none.
  return withAwaiting(withQuiet(withContext(state, contextOf(row['context'])), row['quiet']), row['awaiting'], row['background']);
}

/**
 * The live states from get-session-states. A session that was working and still is keeps the start this program saw; one
 * found working has none.
 */
function liveFromStates(states: readonly unknown[], previous: LiveMap = {}): LiveMap {
  const live: LiveMap = {};
  for (const row of states) {
    if (!isRecord(row)) continue;
    const id = row['sessionId'];
    if (typeof id === 'string') live[id] = liveRow(row, known(previous, id));
  }
  return live;
}

type Change = { live: LiveMap; id: string; current: LiveState; args: readonly unknown[]; now: number };

/** When the work of a session began, as it goes on or starts; nothing when it does not work. */
function startOfWork(current: LiveState, busy: boolean, now: number): number | undefined {
  if (!busy) return undefined;
  return current.busy ? current.busySince : now;
}

function busyEvent({ live, id, current, args, now }: Change): LiveMap {
  const busy = !!args[1];
  // Working again means the question was answered.
  const next = { ...current, exited: false, busy, attention: busy ? false : current.attention };
  return { ...live, [id]: withBusySince(next, startOfWork(current, busy, now)) };
}

function subagentEvent({ live, id, current, args }: Change): LiveMap {
  const subagents = !!args[1];
  // Nothing to clear for a session that is not known, and nothing to redraw when it already reads so.
  if (known(live, id) ? !!current.subagents === subagents : !subagents) return live;
  return { ...live, [id]: { ...current, subagents } };
}

function attentionEvent({ live, id, current, args }: Change): LiveMap {
  if (args[2] === 'attention') return { ...live, [id]: { ...current, attention: true } };
  // Answered on the computer, or dropped there.
  return args[2] === 'answered' && known(live, id) ? { ...live, [id]: { ...current, attention: false } } : live;
}

function quietEvent({ live, id, current, args }: Change): LiveMap {
  return known(live, id) ? { ...live, [id]: withQuiet(current, args[1]) } : live;
}

function awaitingEvent({ live, id, current, args }: Change): LiveMap {
  return known(live, id) ? { ...live, [id]: withAwaiting(current, args[1], args[2]) } : live;
}

/** The value the computer sent for a session's context, or took back. The same map when the row reads the same. */
function contextEvent({ live, id, current, args }: Change): LiveMap {
  const context = contextOf(args[1]);
  const before = current.context;
  if (before?.tokens === context?.tokens && before?.window === context?.window) return live;
  return { ...live, [id]: withContext(current, context) };
}

function exitedEvent({ live, id, current }: Change): LiveMap {
  const stopped = { ...current, exited: true, busy: false, attention: false, subagents: false };
  return { ...live, [id]: withAwaiting(withContext(withBusySince(stopped, undefined), undefined), null, null) };
}

/** The session got another id: its live state moves to it. */
function movedEvent({ live, id, args }: Change): LiveMap {
  const newId = args[1];
  const state = known(live, id);
  if (typeof newId !== 'string' || !state) return live;
  const rest = Object.fromEntries(Object.entries(live).filter(([key]) => key !== id));
  return { ...rest, [newId]: state };
}

const EVENTS: Partial<Record<string, (change: Change) => LiveMap>> = {
  'cli-busy-state': busyEvent,
  'cli-subagent-state': subagentEvent,
  'terminal-notification': attentionEvent,
  'session-quiet': quietEvent,
  'session-awaiting': awaitingEvent,
  'session-context': contextEvent,
  'process-exited': exitedEvent,
  'session-detected': movedEvent,
  'session-forked': movedEvent,
};

/** Apply one event from the desktop to the live states. Returns a new map, or the same one if nothing changed. */
function applyLiveEvent(live: LiveMap, event: string, args: readonly unknown[], now = Date.now()): LiveMap {
  const [id] = args;
  const apply = Object.hasOwn(EVENTS, event) ? EVENTS[event] : undefined;
  if (typeof id !== 'string' || !apply) return live;
  const current = known(live, id) ?? { busy: false, attention: false, exited: false, starting: false };
  return apply({ live, id, current, args, now });
}

/** How long something has run: "44s", "3m 5s", "1h 5m". */
function elapsedLabel(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ${seconds % 60}s`;
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

/** `working`: how long it has worked. `awaiting`: what it waits for, its turn over (session-awaiting-text.ts). */
type Doing = { track?: string | null; state: SessionState; working?: string; awaiting?: string };

function doingWords({ state, working, awaiting }: Doing): string {
  if (state === 'busy') return working ? `working ${working}` : 'working';
  if (state === 'attention') return 'waiting for you';
  if (state === 'subagent') return 'a subagent is working';
  if (state === 'running' && awaiting) return awaiting;
  return state === 'idle' ? 'not running' : '';
}

/** The line under a session's title: "Claude · Build · harbor-app · working 44s". `working` is how long it has worked, when known. */
function sessionSubtitle(session: Pick<Session, 'type' | 'runtime' | 'projectPath'>, doing: Doing): string {
  const folder = session.projectPath.split(/[\\/]/).filter(Boolean).pop();
  return [cliLabel(session), doing.track, folder, doingWords(doing)].filter(Boolean).join(' · ');
}

export { cleanDisplayName, sessionTitle, shortProjectPath, runtimeLabel, cliLabel, canFork, relativeTime, sessionState, noticesFrom, rowState, shownState, stateAfterTurn, liveFromStates, applyLiveEvent, elapsedLabel, sessionSubtitle };
export type { SessionState, RowState, ShownState, Notices, Session, Folder, LiveState };
