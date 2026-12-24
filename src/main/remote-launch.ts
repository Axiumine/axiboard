// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Start, resume and fork sessions for a remote client, the way the window
// does (resolveDefaultSessionOptions of the session dialogs, and the
// shell's launchNewSession and openSession, in src/renderer), but with the session id minted here so
// the caller knows it before the PTY writes anything.

import crypto from 'crypto';
import { findOpenSession } from './session-launch';
import { withSetup, type WorktreeSetup } from './worktree-setup';
import type { SessionOrigin } from '../../shared/src/session-origin';

/** The options of a session, as open-terminal reads them. */
type SessionOptions = Record<string, unknown>;

/** The part of the app's open session (main.js activeSessions) that this module reads. */
interface OpenSession {
  exited?: boolean;
  realSessionId?: string;
}

/** The legacy page module session-config (UMD, still JavaScript): what is used here. */
interface SessionConfigModule {
  FIELDS: Record<string, unknown>;
  fieldsFor(runtime: string): Array<{ key: string }>;
  own(values: unknown, key: string): boolean;
  resolveOptions(runtime: string, defaults: unknown, overrides: unknown): SessionOptions;
}

export interface LaunchSpec {
  mode?: string;
  sessionId?: string;
  projectPath?: string;
  projectId?: string;
  trackId?: string;
  runtime?: string;
  initialPrompt?: string;
  options?: SessionOptions;
  planItem?: unknown;
  scheduleId?: string;
}

/** What only code in the main process may say about a launch. */
export interface TrustedLaunch {
  launch?: { launchedBy?: string; squadId?: string; squadName?: string };
  /** The session the new one continues, and so may read (remote-handoff.ts). */
  continueFrom?: string;
  /** Where the user asks for it from, when not from the window. A session that goes on keeps what is said of its start. */
  origin?: SessionOrigin;
  /** The post-create command to run in front of the CLI, in the worktree an agent asked for. Never in the options, which are saved. */
  setup?: WorktreeSetup;
}

export interface LaunchResult {
  sessionId?: string;
  alreadyRunning?: boolean;
  error?: string;
}

interface OpenTerminalResult {
  ok?: boolean;
  error?: string;
  reattached?: boolean;
}

interface CachedSessionRow {
  projectPath: string;
  runtime?: string;
}

interface ScheduleLaunch {
  error?: string;
  runtime?: string;
  schedule: { id: string; prompt?: string; sessionConfig?: Record<string, unknown> };
  target: { projectPath: string; projectId?: string; trackId?: string };
}

interface SessionLauncherDeps {
  openTerminal(sessionId: string, projectPath: string, isNew: boolean, options: SessionOptions): Promise<OpenTerminalResult | null | undefined>;
  effectiveSettings(projectPath: string): SessionOptions | null | undefined;
  sessionConfig: SessionConfigModule;
  getCachedSession(sessionId: string | undefined): CachedSessionRow | null | undefined;
  activeSessions: Map<string, OpenSession>;
  onLaunched?: (sessionId: string) => void;
  resolveScheduleLaunch?: (scheduleId: string) => ScheduleLaunch | null | undefined;
}

/**
 * Takes out of a client's options what only the computer may say: who started the session (`launch`, which would
 * make it look like another's child), where the user started it from (`origin`), and the one it continues, which it
 * would be given to read (`continueFrom`). What the main process says of them itself (`trusted`) goes in.
 */
function applyTrusted(options: SessionOptions, trusted: TrustedLaunch | null, isNew: boolean): void {
  delete options.launch;
  delete options.origin;
  delete options.continueFrom;
  if (options.type === 'terminal') return;
  if (trusted?.launch) options.launch = { ...trusted.launch };
  if (trusted?.origin && isNew) options.origin = trusted.origin;
  if (trusted?.continueFrom) options.continueFrom = trusted.continueFrom;
}

export function createSessionLauncher({ openTerminal, effectiveSettings, sessionConfig, getCachedSession, activeSessions, onLaunched = () => {}, resolveScheduleLaunch = () => null }: SessionLauncherDeps): {
  launch(spec: LaunchSpec, trusted?: TrustedLaunch): Promise<LaunchResult>;
  runSchedule(scheduleId: string): Promise<LaunchResult>;
  defaultOptions(projectPath: string): SessionOptions;
} {
  /** The folder's defaults for every option any CLI reads, as the window resolves them. */
  function defaultOptions(projectPath: string): SessionOptions {
    const effective = effectiveSettings(projectPath) || {};
    const keys = new Set(Object.keys(sessionConfig.FIELDS).flatMap(runtime =>
      sessionConfig.fieldsFor(runtime).map(field => field.key)));
    return Object.fromEntries([...keys].filter(key => sessionConfig.own(effective, key)).map(key => [key, effective[key]]));
  }

  function isRunning(sessionId: string | undefined): boolean {
    for (const [key, session] of activeSessions) {
      if (!session.exited && (key === sessionId || session.realSessionId === sessionId)) return true;
    }
    return false;
  }

  /**
   * spec: { mode: 'new'|'resume'|'fork', sessionId (resume, fork), projectPath,
   * projectId, trackId, runtime ('claude'|'codex'|'terminal'), initialPrompt,
   * options, planItem { file, itemText }, scheduleId }. Resolves { sessionId }
   * or { error }. Resuming a session that is open already, or that another
   * launch opened meanwhile, also says `alreadyRunning`.
   *
   * `trusted` comes from code in the main process, never from a client:
   * { launch: { launchedBy, squadId, squadName } } says which session started
   * this one. The spec's own `options.launch` is dropped, so a phone cannot
   * make a session look like another's child.
   */
  async function launch(spec: LaunchSpec, trusted: TrustedLaunch | null = {}): Promise<LaunchResult> {
    const mode = spec.mode;
    let sessionId: string;
    let projectPath: string;
    let isNew: boolean;
    let options: SessionOptions;

    if (mode === 'resume' || mode === 'fork') {
      const row = getCachedSession(spec.sessionId);
      if (!row || spec.sessionId === undefined) return { error: 'Session not found' };
      projectPath = row.projectPath;
      options = { ...(spec.options || defaultOptions(projectPath)) };
      if (row.runtime) options.runtime = row.runtime;
      if (mode === 'resume') {
        if (isRunning(spec.sessionId)) return { sessionId: spec.sessionId, alreadyRunning: true };
        sessionId = spec.sessionId;
        isNew = false;
      } else {
        sessionId = crypto.randomUUID();
        isNew = true;
        options.forkFrom = spec.sessionId;
      }
    } else if (mode === 'new') {
      if (!spec.projectPath) return { error: 'A new session needs a folder' };
      projectPath = spec.projectPath;
      sessionId = crypto.randomUUID();
      isNew = true;
      if (spec.runtime === 'terminal') {
        options = { type: 'terminal' };
      } else {
        options = { ...(spec.options || defaultOptions(projectPath)), runtime: spec.runtime || 'claude' };
        if (spec.scheduleId) options.scheduleId = spec.scheduleId;
      }
      if (spec.projectId) {
        options.projectId = spec.projectId;
        if (spec.trackId) options.trackId = spec.trackId;
        // The project page links the item to the session, as from the window.
        if (spec.planItem && options.type !== 'terminal') options.planItem = spec.planItem;
      }
    } else {
      return { error: `Unknown launch mode: ${mode}` };
    }

    if (spec.initialPrompt && options.type !== 'terminal') options.initialPrompt = spec.initialPrompt;
    applyTrusted(options, trusted, isNew);

    // Nobody may be at the desktop to review a diff: Claude asks for
    // permission in the terminal instead, where the phone can answer.
    // Nor to answer the desktop's question about trusting attached folders:
    // Claude's own question shows in the terminal the phone sees.
    if (options.type !== 'terminal') {
      options.mcpEmulation = false;
      options.unattended = true;
    }

    const openBefore = new Set(activeSessions.values());
    const result = await withSetup(sessionId, trusted?.setup, () => openTerminal(sessionId, projectPath, isNew, options));
    if (!result?.ok) return { error: result?.error || 'Could not start the session' };
    // Another launch was faster. Its session may have another id by now.
    const [openId] = (result.reattached && (findOpenSession(activeSessions, sessionId, openBefore) as [string, OpenSession] | null)) || [sessionId];
    onLaunched(openId);
    return { sessionId: openId, ...(result.reattached && { alreadyRunning: true }) };
  }

  /** Start a schedule's session now, with the schedule's own options, as the window's Run now does. */
  async function runSchedule(scheduleId: string): Promise<LaunchResult> {
    const resolved = resolveScheduleLaunch(scheduleId);
    if (!resolved || resolved.error) return { error: resolved?.error || 'Schedule not found' };
    const { schedule, target } = resolved;
    const runtime = resolved.runtime || 'claude';
    const options = sessionConfig.resolveOptions(runtime, effectiveSettings(target.projectPath) || {}, schedule.sessionConfig?.[runtime] || {});
    return launch({
      mode: 'new', projectPath: target.projectPath, projectId: target.projectId, trackId: target.trackId,
      runtime, initialPrompt: schedule.prompt, scheduleId: schedule.id, options,
    });
  }

  return { launch, runSchedule, defaultOptions };
}
