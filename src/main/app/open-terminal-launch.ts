// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The helpers open-terminal uses for a session's launch: the launch a window
// may not give, the project a fork belongs to, the link to the session that
// asked for it, the command guard's rules, and the end of a start that failed.
// Moved from main.js unchanged; main.js's state is read through `get` when
// they run, so it may be declared after these are made.

import type * as PathModule from 'path';
import { isShell, type OtherCli } from '../../../shared/src/other-cli';
import { isOrigin, originId } from '../../../shared/src/session-origin';
import { isClientSession } from '../external/client-id';
import { continuations } from '../handoff/continuations';
import { sessionLaunches } from './session-launches';
import type { LaunchEngine } from './session-launch-store';
import { quoteArgvForShell } from '../shell-profiles';
import { messageIn } from '../../common/unknown-values';

/** What open-terminal is given for a session; only what these read. */
interface LaunchOptions {
  launch?: unknown;
  origin?: unknown;
  forkFrom?: string | null;
  projectId?: string | null;
  trackId?: string | null;
  [option: string]: unknown;
}

type Options = LaunchOptions | null | undefined;

interface StartedSession {
  /** The id a session of Codex's or a fork's took when its transcript turned up. */
  realSessionId?: string;
  stopRequested?: boolean;
  rendererAttached?: boolean;
  firstResize?: boolean;
  isPlainTerminal?: boolean;
  otherCli?: OtherCli;
  mcpServer?: unknown;
  ideLost?: boolean;
  pty: { kill(): void };
}

interface Log {
  error(...args: unknown[]): void;
}

export interface LaunchHelpersDeps {
  getMeta: (sessionId: string) => { projectId?: string | null; trackId?: string | null } | null | undefined;
  projects: { recordSessionLaunch(sessionId: string, launch: unknown): unknown };
  log: Log;
  hcEngine: { isConnected(): boolean; reconnectIfLost(): void } | null;
  activeSessions: Map<string, StartedSession>;
  /** session-windows.ts reads its own part of the session it is handed. */
  sessionWindows: { reattach(key: string, session: object, sender: unknown): void };
  getCachedSession: (sessionId: string) => unknown;
}

/**
 * Once the sessions herdr-core kept are picked up, as the app starts: the launches of the sessions with no process left
 * go (session-launches.ts, settle). `kept` has the ids of what herdr-core may have been running when the app started
 * (hc-adopt.ts, recordedIds), or is null when they are not all known. Without herdr-core running, or with its list
 * unknown, it cannot be asked: the launches of its sessions stay, and those of sessions that ran inside the app go.
 */
function settleLaunches({ activeSessions, hcEngine, getCachedSession, log }: LaunchHelpersDeps, kept: string[] | null): void {
  try {
    sessionLaunches.settle(activeSessions, hcEngine ? kept : null, getCachedSession);
  } catch (err) {
    log.error('[session-launches] could not let go of the launches of ended sessions', messageIn(err));
  }
}

type Start = Record<'sessionOptions' | 'asked', Options> & { engine: LaunchEngine | undefined; projectPath: string | undefined };

/** What is kept of a session the user started from elsewhere than the window; null for any other. */
const originLaunch = (origin: unknown): { launchedBy: string } | null => (isOrigin(origin) ? { launchedBy: originId(origin) } : null);

/** A new session was started: what its window asked for it is kept, and what it continues (handoff/continuations.ts). */
function keepStart(sessionId: string, cached: (sessionId: string) => unknown, { sessionOptions, asked, engine, projectPath }: Start): void {
  sessionLaunches.remember(sessionId, asked, cached, engine);
  if (projectPath !== undefined) sessionLaunches.startedIn(sessionId, projectPath);
  continuations.started(sessionId, sessionOptions);
}

/** What main alone puts in the options of an agent's session (agents/agent-launch.ts): never taken from a call. */
const isAgentsOwn = (key: string): boolean => key === 'agentStart' || key === 'agentClaudeConfigDir' || key === 'agentInstructions' || key.startsWith('agentContext');

function withoutAgentsOwn(options: LaunchOptions | null | undefined): LaunchOptions | null | undefined {
  if (!options || !Object.keys(options).some(isAgentsOwn)) return options;
  return Object.fromEntries(Object.entries(options).filter(([key]) => !isAgentsOwn(key)));
}

/**
 * The options a session starts with, from those of the call. A session that
 * never wrote a transcript starts again with the launch kept for it. A window
 * that resumes one that did gives no prompt: what it holds of the first launch
 * was sent then. Only the session launcher (no event) resumes with a prompt.
 */
export function optionsToStart(sessionId: string, given: Options, { event, isNew, startFresh }: { event: unknown; isNew: boolean; startFresh: boolean }): Options {
  const options = withoutAgentsOwn(given);
  // What is kept of a launch is what its call asked for: cleared too.
  if (startFresh && !isNew) return withoutAgentsOwn(sessionLaunches.startWith(sessionId, options));
  if (startFresh || !event || !options?.initialPrompt) return options;
  const resumed = { ...options };
  delete resumed.initialPrompt;
  return resumed;
}

type GetDeps = () => LaunchHelpersDeps;

/**
 * `launch` in a session's options says which session started it
 * (session-control.js), and `origin` where the user did. Only the session
 * launcher (remote-launch.js) may set them, the one caller of open-terminal without an
 * event. Drops a window's values from a copy, before anything reads the options.
 */
function withoutWindowLaunch(event: unknown, sessionOptions: Options): Options {
  const mainOnly = ['launch', 'origin', 'renewTrust'];
  if (!event || !sessionOptions || !mainOnly.some((key) => Object.hasOwn(sessionOptions, key))) return sessionOptions;
  return Object.fromEntries(Object.entries(sessionOptions).filter(([key]) => !mainOnly.includes(key)));
}

/**
 * A fork of a project session belongs to the same project and track, even when
 * it is started from the Sessions tab where no project is in play. The fork is
 * filed under the id it was started with, which is its real one.
 */
const forkProjectOf =
  (get: GetDeps) =>
  (sessionOptions: Options, isPlainTerminal: boolean): Options => {
    const { getMeta } = get();
    if (isPlainTerminal || !sessionOptions?.forkFrom || sessionOptions.projectId) return sessionOptions;
    const source = getMeta(sessionOptions.forkFrom);
    if (!source?.projectId) return sessionOptions;
    return { ...sessionOptions, projectId: source.projectId, trackId: source.trackId || null };
  };

/** How a session was started, for recordLaunchLink. */
interface LaunchLink {
  startFresh: boolean;
  isPlainTerminal: boolean;
  sessionOptions?: LaunchOptions | null;
  asked?: LaunchOptions | null;
  engine?: LaunchEngine;
  projectPath?: string;
}

/** Record who launched a new session, and keep what its window asked for it, whole (`asked`, session-launches.ts), with the engine its process runs in. A failure is logged and the session still starts. */
function recordLaunchLink(get: GetDeps, sessionId: string, { startFresh, isPlainTerminal, sessionOptions, asked, engine, projectPath }: LaunchLink): void {
  const { projects, log, getCachedSession } = get();
  if (startFresh && !isPlainTerminal) keepStart(sessionId, getCachedSession, { sessionOptions, asked, engine, projectPath });
  const launch = sessionOptions?.launch ?? originLaunch(sessionOptions?.origin);
  if (isPlainTerminal || !launch) return;
  try {
    projects.recordSessionLaunch(sessionId, launch);
  } catch (err) {
    log.error('[session-control] could not record the launch', err);
  }
}

/**
 * Why a session that another one asked for (`launch` in its options) cannot
 * start now, or null. herdr-core would only start it once it is reconnected,
 * long after this check; asking starts new tries if all had failed. Else it
 * starts as the user's own session in the same folder would.
 */
function launchedSessionError(get: GetDeps, sessionOptions: Options): string | null {
  const { hcEngine } = get();
  if (!sessionOptions?.launch || !hcEngine || hcEngine.isConnected()) return null;
  hcEngine.reconnectIfLost();
  return 'Axiboard is reconnecting to herdr-core. Try again in a few seconds.';
}

/**
 * A start that failed after its process had started: the process is ended, and
 * the session is no longer open. Its exit then takes away what it was given.
 */
function endFailedStart(get: GetDeps, sessionId: string, session: StartedSession, error: unknown): { ok: false; error: unknown } {
  const { activeSessions } = get();
  session.stopRequested = true;
  try {
    session.pty.kill();
  } catch {
    // It has ended already: what it was given goes with its exit.
  }
  if (activeSessions.get(sessionId) === session) activeSessions.delete(sessionId);
  return { ok: false, error };
}

/** What open-terminal does, and returns, for a session that is open under `key`. A remote call has no `sender`. */
function reattachSession(get: GetDeps, key: string, session: StartedSession, sender: unknown): { ok: true; reattached: true; mcpActive: boolean; ideLost: boolean } {
  const { sessionWindows } = get();
  session.rendererAttached = true;
  session.firstResize = !isShell(session);

  // The replay answers this window's request, so it goes to the window
  // only; a broadcast would repeat the backlog in every other client.
  // The window that asks takes the session, and gets the replay in the same
  // step (session-windows.js); a remote call leaves the owner as it is.
  sessionWindows.reattach(key, session, sender);

  return { ok: true, reattached: true, mcpActive: !!session.mcpServer, ideLost: !!session.ideLost };
}

export function createLaunchHelpers(get: GetDeps) {
  return {
    withoutWindowLaunch,
    withForkProject: forkProjectOf(get),
    recordLaunchLink: (sessionId: string, link: LaunchLink): void => recordLaunchLink(get, sessionId, link),
    launchedSessionError: (sessionOptions: Options): string | null => launchedSessionError(get, sessionOptions),
    endFailedStart: (sessionId: string, session: StartedSession, error: unknown) => endFailedStart(get, sessionId, session, error),
    reattachSession: (key: string, session: StartedSession, sender: unknown) => reattachSession(get, key, session, sender),
    settleLaunches: (kept: string[] | null): void => settleLaunches(get(), kept),
  };
}

export interface GuardRulesDeps {
  getMeta: (sessionId: string) => { launchedBy?: string | null } | null | undefined;
  path: Pick<typeof PathModule, 'join'>;
  sessionMcpDir: () => string;
  effectiveSettings: (projectPath: string | null) => { agentSessionsGuard?: unknown; agentSessionsForbid?: unknown };
  launchedClaudeSettings: (hooks?: unknown) => unknown;
  writeGuardRules: (file: string, forbid: unknown) => void;
  guardHooks: (rulesFile: string) => unknown;
  settingsArgument: (rulesFile: string, settings: unknown) => unknown;
  followGuardRules: (file: string, forbid: unknown) => void;
  log: Log;
}

/**
 * What goes after a folder's own arguments (customArgs): for a session of an app
 * outside Axiboard, its --settings again. Claude takes only the last one of a
 * command, so one among those arguments would take the guard away.
 */
const guardAgainOf =
  (get: () => Pick<GuardRulesDeps, 'getMeta'>) =>
  (shell: string, sessionOptions: Options, sessionId: string, settings: unknown): string => {
    if (!settings || !isClientSession(sessionOptions?.launch, get().getMeta(sessionId))) return '';
    return ` ${quoteArgvForShell(shell, ['--settings', typeof settings === 'string' ? settings : JSON.stringify(settings)])}`;
  };

/** The command guard's rules, for the Claude sessions another one asked for (agent-guard.js). */
export function createGuardRules(get: () => GuardRulesDeps) {
  /** Where the command guard's rules are: the hook of each session it checks reads them at every command. */
  function guardRulesFile(): string {
    const { path, sessionMcpDir } = get();
    return path.join(sessionMcpDir(), 'forbid.txt');
  }

  /**
   * The --settings of a Claude session that another one asked for: only the
   * app's own hooks (launched-settings.js), the command guard's while it is on,
   * with its rules written first. null for any other. One that an app outside
   * Axiboard asked for has the guard always, also when it is resumed.
   */
  function launchedSessionSettings(harnessId: string, sessionOptions: Options, projectPath: string | null, sessionId: string): unknown {
    const { effectiveSettings, getMeta, launchedClaudeSettings, writeGuardRules, guardHooks, settingsArgument, log } = get();
    const isClients = isClientSession(sessionOptions?.launch, getMeta(sessionId));
    if (harnessId !== 'claude' || !(sessionOptions?.launch || isClients)) return null;
    const { agentSessionsGuard, agentSessionsForbid } = effectiveSettings(projectPath);
    if (!agentSessionsGuard && !isClients) return launchedClaudeSettings();
    const file = guardRulesFile();
    try {
      writeGuardRules(file, agentSessionsForbid);
    } catch (err) {
      // The hook then reads the rules written before, or holds every command without any.
      log.error('[session-control] could not write the command rules', err);
    }
    const settings = launchedClaudeSettings(guardHooks(file));
    try {
      return settingsArgument(file, settings);
    } catch (err) {
      log.error('[session-control] could not write the settings file', err);
      return settings;
    }
  }

  /** A change of the rules reaches the sessions the guard already checks. */
  function guardRulesChanged(): void {
    const { followGuardRules, effectiveSettings, log } = get();
    try {
      followGuardRules(guardRulesFile(), effectiveSettings(null).agentSessionsForbid);
    } catch (err) {
      log.error('[session-control] could not write the command rules', err);
    }
  }

  return { guardRulesFile, launchedSessionSettings, guardAgain: guardAgainOf(get), guardRulesChanged };
}
