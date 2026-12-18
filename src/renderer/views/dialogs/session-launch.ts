// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The session launch helpers of the former dialogs.js that are not dialogs:
// the default launch options of a folder, fork, a raw terminal session, and a
// CLI's label. They import what they call (the app shell's state and
// functions, the terminals, the project helpers); launchNewSession and
// showSession are still called through the page's global, looked up when
// called, because the project and session windows replace them there.
// openRawTerminalSession is this module's: a chain those windows wrap.
import * as SessionConfig from '../../../../shared/src/session-config';
import { answerOfStart, sayStartFailed } from '../../app/shell/answer-of-start';
import { launchNewSession } from '../../app/shell/open-session';
import { pollActiveSessions } from '../../app/shell/running';
import { refreshSidebar } from '../../app/shell/sidebar-controls';
import { app, openSessions, pendingSessions, sessionMap } from '../../app/shell/state';
import type { PendingSession } from '../../app/shell/state';
import { alertOnTarget } from '../../ui/overlay-target';
import { createTerminalEntry, persistTerminalSession, showSession } from '../../terminal/terminal-manager';
import { encodeProjectPath, harnessLabel } from '../../ui/utils';
import { endTerminalReplay } from '../session-window/session-window';
import { reportError } from '../../app/report-error';
import { projectHelpers } from '../projects/helpers-island';

/** A folder (or one of its tracks) a session starts in. */
export interface LaunchProject {
  projectPath: string;
  projectId?: string | null;
  trackId?: string | null;
}

/** A session row as the sidebar keeps it (only what these helpers read or write). */
export interface LaunchSession {
  sessionId: string;
  projectPath: string;
  projectId?: string | null;
  trackId?: string | null;
  runtime?: string;
  [key: string]: unknown;
}

/** The launch options of a session: SessionConfig's fields, forkFrom, runtime. */
export type LaunchOptions = Record<string, unknown>;

interface TerminalEntry {
  terminal: { write(text: string): void };
  closed: boolean;
}

interface OpenTerminalResult {
  ok?: boolean;
  error?: string;
  /** Set here, not by main: the terminal was closed, or left this window, while it started. */
  gone?: boolean;
}

interface ProjectEntry {
  folder: string;
  projectPath: string;
  sessions: unknown[];
}

/**
 * What launchTerminalSession calls in the rest of the page, through the modules that define it.
 * A test seam: a test that runs it outside a page replaces entries (test/session-split.test.js).
 */
export const launchCalls = {
  injectPendingIntoTree: (session: LaunchSession): void => projectHelpers().injectPendingIntoTree(session),
  refreshSidebar: (): void => refreshSidebar(),
  pollActiveSessions: (): void => { void pollActiveSessions(); },
  openRawTerminalSession: (session: LaunchSession, options: { show?: boolean }): Promise<OpenTerminalResult> => openRawTerminalSession(session, options),
};

/**
 * The options a quick launch starts a folder's session with: its effective
 * settings, narrowed to the fields of the shared registry. A harness reads
 * only its own fields; explicit false/null/empty defaults remain intact
 * instead of being mistaken for missing settings.
 */
export async function resolveDefaultSessionOptions(project: { projectPath: string }): Promise<LaunchOptions> {
  const effective = (await window.api.getEffectiveSettings(project.projectPath)) as LaunchOptions | null | undefined;
  const keys = new Set(Object.keys(SessionConfig.FIELDS).flatMap(runtime =>
    SessionConfig.fieldsFor(runtime).map(field => field.key)));
  return Object.fromEntries([...keys].filter(key => SessionConfig.own(effective, key))
    .map(key => [key, (effective as LaunchOptions)[key]]));
}

export async function forkSession(session: LaunchSession, project: LaunchProject): Promise<void> {
  const options = await resolveDefaultSessionOptions(project);
  options.forkFrom = session.sessionId;
  // A fork runs on the CLI that wrote the session being forked, not whatever
  // the default is — `codex fork` cannot continue a Claude transcript.
  if (session.runtime) options.runtime = session.runtime;
  void launchNewSession(project as never, options);
}

export type OpenRawTerminalSessionFn = (session: LaunchSession, options?: { show?: boolean }) => Promise<OpenTerminalResult>;

// The starts main has not answered yet, by the terminal each was made for.
const rawStarts = new WeakMap<TerminalEntry, Promise<OpenTerminalResult>>();

const CLOSED_WHILE_STARTING = 'The terminal was closed while it started.';

/**
 * The terminal was taken away before main answered: nothing is saved or shown of it. One the user closed has its
 * row gone too, with no way back to it, so a shell that came up for it is stopped. One that only left this window
 * (another window took the session) keeps its shell.
 */
function startOfGoneTerminal(sessionId: string, result: OpenTerminalResult): OpenTerminalResult {
  if (!result.ok) return { ...result, gone: true };
  if (!sessionMap().has(sessionId)) {
    void Promise.resolve(window.api.stopSession(sessionId)).catch((error: unknown) => reportError('step', error, 'stop the closed terminal'));
  }
  return { ok: false, error: CLOSED_WHILE_STARTING, gone: true };
}

/** Asks main for the shell of `entry`, and says in the terminal when it did not start. */
async function startRawTerminal(session: LaunchSession, entry: TerminalEntry): Promise<OpenTerminalResult> {
  const { sessionId, projectPath } = session;
  // createTerminalEntry puts it in openSessions: one that is no longer there later was taken away meanwhile.
  const held = openSessions.get(sessionId) as unknown === entry;
  // A failed terminal started again is live from now: a click shows it instead of making another one.
  if (entry.closed) entry.closed = false;
  const result = await answerOfStart(async () => (await window.api.openTerminal(sessionId, projectPath, true, {
    type: 'terminal',
    projectId: session.projectId || null,
    trackId: session.trackId || null,
  })) as OpenTerminalResult);
  endTerminalReplay(entry as Parameters<typeof endTerminalReplay>[0], result);
  if (held && openSessions.get(sessionId) as unknown !== entry) return startOfGoneTerminal(sessionId, result);
  if (!result.ok) {
    sayStartFailed(entry, result);
    // A pending row is counted as running until its terminal is closed: draw it again.
    if (pendingSessions.has(sessionId)) refreshSidebar();
    return result;
  }
  entry.closed = false;
  persistTerminalSession(session);
  return result;
}

/** Start or reattach a raw terminal without routing it through a CLI harness. */
async function openRawTerminalSessionNow(session: LaunchSession, { show = true }: { show?: boolean } = {}): Promise<OpenTerminalResult> {
  const { sessionId } = session;
  const entry = (openSessions.get(sessionId) as TerminalEntry | undefined)
    || createTerminalEntry(session as Parameters<typeof createTerminalEntry>[0]) as unknown as TerminalEntry;
  // A call that comes while this terminal starts waits for that start: it is not started twice.
  let start = rawStarts.get(entry);
  if (!start) {
    start = startRawTerminal(session, entry).finally(() => rawStarts.delete(entry));
    rawStarts.set(entry, start);
  }
  const result = await start;
  // A start that failed is shown too: the reason is read where the user looks.
  if (show && !result.gone) showSession(sessionId);
  return result;
}

// openRawTerminalSession as the page calls it: a session window or a project window replaces it
// (wrapOpenRawTerminalSession).
let openRawTerminalSessionCurrent: OpenRawTerminalSessionFn = openRawTerminalSessionNow;

/** Start or reattach a raw terminal (through its wrappers: wrapOpenRawTerminalSession). */
export function openRawTerminalSession(session: LaunchSession, options?: { show?: boolean }): Promise<OpenTerminalResult> {
  return options === undefined ? openRawTerminalSessionCurrent(session) : openRawTerminalSessionCurrent(session, options);
}

/** Wraps openRawTerminalSession: from now on every caller goes through `wrap(current)` (the last one registered is the outermost). */
export function wrapOpenRawTerminalSession(wrap: (current: OpenRawTerminalSessionFn) => OpenRawTerminalSessionFn): void {
  openRawTerminalSessionCurrent = wrap(openRawTerminalSessionCurrent);
}

/** The current function of the chain (what an assignment to the page global replaced, in the tests' view of the page). */
export function getOpenRawTerminalSession(): OpenRawTerminalSessionFn {
  return openRawTerminalSessionCurrent;
}

/** A new terminal in the folder; resolves with its session id, or undefined when it did not start. */
export async function launchTerminalSession(project: LaunchProject, { show = true }: { show?: boolean } = {}): Promise<string | undefined> {
  const session: LaunchSession = {
    sessionId: window.crypto.randomUUID(),
    summary: 'Terminal',
    firstPrompt: '',
    projectPath: project.projectPath,
    name: null,
    starred: 0,
    archived: 0,
    messageCount: 0,
    modified: new Date().toISOString(),
    created: new Date().toISOString(),
    type: 'terminal',
  };
  // Started from a project or one of its tracks: the terminal belongs there,
  // so it shows in the project's list and not only in its own window.
  if (project.projectId) {
    session.projectId = project.projectId;
    session.trackId = project.trackId || null;
  }

  // Track as pending
  const { sessionId, projectPath } = session;
  const folder = encodeProjectPath(projectPath);
  pendingSessions.set(sessionId, { session, projectPath, folder });

  // Inject into cached project data
  sessionMap().set(sessionId, session);
  for (const projList of [app.cachedProjects, app.cachedAllProjects] as unknown as ProjectEntry[][]) {
    let proj = projList.find(p => p.projectPath === projectPath);
    if (!proj) {
      proj = { folder, projectPath, sessions: [] };
      projList.unshift(proj);
    }
    proj.sessions.unshift(session);
  }
  launchCalls.injectPendingIntoTree(session);
  launchCalls.refreshSidebar();

  const result = await launchCalls.openRawTerminalSession(session, { show });
  launchCalls.pollActiveSessions();
  return result?.ok ? sessionId : undefined;
}

/** What a raw terminal that did not start says when main gave no reason. */
const TERMINAL_FAILED = 'The terminal did not start.';

/**
 * A start another window ran for this one failed (relayed-start-failed): its pending row is not running (a pending
 * row counts as running until its terminal is closed, and no terminal is here to close), and the reason is shown
 * where the user looks. `startId` is the terminal's session id, or the token of a launch; an empty `error` says the
 * main window shows the reason itself (it came forward with the failed terminal), so no alert is made here.
 */
export function startFailedElsewhere(startId: string | null, error: string): void {
  const pending: (PendingSession & { exited?: boolean }) | undefined = startId ? pendingSessions.get(startId) : undefined;
  if (pending) {
    pending.exited = true;
    refreshSidebar();
  }
  if (error) alertOnTarget(error);
}

/** The window that asked this one for a start hears at once that it failed: main hands it the id of the start (a terminal's session id, a launch's token, or null) and the reason. */
export function tellStartFailed(windowId: unknown, startId: string | null, error: string): void {
  Promise.resolve(window.api.relayedStartFailed(windowId, startId, error))
    .catch((reason: unknown) => reportError('step', reason, 'tell a window that its start failed'));
}

/**
 * The answer of a raw terminal another window asked this one to start: when it did not start, that window hears why.
 * With `shownHere` the failed terminal is on screen in this window, with its reason, and the window hears none: it
 * only stops drawing the terminal as running.
 */
export function tellTerminalFailed(windowId: unknown, session: { sessionId?: string } | null | undefined, result: OpenTerminalResult | null | undefined, shownHere = false): void {
  if (result?.ok !== false) return;
  tellStartFailed(windowId, session?.sessionId ?? null, shownHere ? '' : result.error || TERMINAL_FAILED);
}

export function runtimeLabel(runtime?: string | null): string {
  return harnessLabel(runtime);
}
