// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a launch checks and settles before anything of the session is made: whether it starts at all, its options, its
// CLI and the environment files its shell sources.

import { agentLaunches } from '../agents/agent-launch';
import { LOCAL_INTERFACE } from '../other-cli-start';
import { optionsToStart } from './open-terminal-launch';
import { asText } from './open-terminal-plan';
import type { ChosenCli, ChosenOtherCli, LaunchRequest, OpenResult, OpenTerminalDeps, Options, StartOptions } from './open-terminal-types';

/** Why this call starts nothing: an archived session, an open one (reattached), one only to be shown, a folder that is gone. Null to go on. */
export function notStarted({ deps, event, sessionId, projectPath, isNew }: LaunchRequest, sessionOptions: Options): OpenResult | null {
  const isPlainTerminal = sessionOptions?.type === 'terminal';
  if (deps.shouldBlockArchivedSession({ isNew, isPlainTerminal, archived: deps.getMeta(sessionId)?.archived })) {
    return { ok: false, error: 'Session is archived. Unarchive it before resuming.' };
  }

  // Reattach to existing session; a window that only shows a running one (reattachOnly) never starts one that ended
  const live = deps.activeSessions.get(sessionId);
  if (live) return deps.reattachSession(sessionId, live, event?.sender || null);
  if (sessionOptions?.reattachOnly === true) return { ok: false, error: 'not running' };

  if (!deps.fs.existsSync(projectPath)) {
    return { ok: false, error: `project directory no longer exists: ${projectPath}` };
  }
  return null;
}

/** The project a session is in: the one its options name, else the one it is filed in. */
export function projectIdOf(deps: OpenTerminalDeps, sessionId: string, sessionOptions: Options): string | null {
  return sessionOptions?.projectId || deps.getMeta(sessionId)?.projectId || null;
}

/** A project worktree is already the isolated checkout; asking Claude for another one on top of it would nest worktrees. */
function withoutWorktree(options: Options): Options {
  if (!options?.worktree) return options;
  const without = { ...options };
  delete without.worktree;
  delete without.worktreeName;
  return without;
}

/**
 * A session that belongs to a project gets the project folder and every
 * attached folder as extra directories, so the brief loads wherever it
 * starts and the agent can edit the repos. New sessions say which project
 * in their options; resumed ones are looked up by their assignment.
 */
function withProjectContext({ deps, sessionId, projectPath }: LaunchRequest, options: Options): Pick<StartOptions, 'sessionOptions' | 'projectEnv'> {
  const { projects, log } = deps;
  let sessionOptions = options;
  let projectEnv: Record<string, string | undefined> = {};
  const launchProjectId = projectIdOf(deps, sessionId, sessionOptions);
  if (!launchProjectId) return { sessionOptions, projectEnv };
  try {
    const ctx = projects.launchContext(launchProjectId, projectPath);
    if (ctx && ctx.addDirs.length) {
      sessionOptions = { ...(sessionOptions || {}), addDirs: projects.mergeAddDirs(sessionOptions?.addDirs, ctx.addDirs) };
      projectEnv = ctx.env;
    }
    if (ctx?.worktree) sessionOptions = withoutWorktree(sessionOptions);
  } catch (err) {
    log.error('[projects] launch context failed', err);
  }
  return { sessionOptions, projectEnv };
}

/** Whether it starts anew or resumes, and the options it starts with. */
export function startOptions(request: LaunchRequest, windowOptions: Options): StartOptions {
  const { deps, event, sessionId, isNew } = request;
  const isPlainTerminal = windowOptions?.type === 'terminal';
  // A session that never wrote a transcript cannot be resumed — the CLI has no
  // record of the id, and asking it to resume one produces an error the user
  // can do nothing about ("No saved session found with ID ..."). Start it
  // fresh instead, which is what re-opening a session that never got going
  // means in practice.
  const cachedSession = deps.getCachedSession(sessionId);
  const startFresh = deps.shouldStartFresh({
    isNew,
    isPlainTerminal,
    hasCachedSession: !!cachedSession,
    resumeExisting: !!windowOptions?.resumeExisting,
  });
  if (startFresh && !isNew && !isPlainTerminal) {
    deps.log.info(`[open-terminal] ${sessionId} has no transcript; starting a new session instead of resuming`);
  }

  const sessionOptions = deps.withForkProject(optionsToStart(sessionId, windowOptions, { event, isNew, startFresh }), isPlainTerminal);
  const context = isPlainTerminal ? { sessionOptions, projectEnv: {} } : withProjectContext(request, sessionOptions);
  // The session's agent goes over what the folder and the project gave (agents/agent-launch.ts).
  return agentLaunches.withAgent(request, { isPlainTerminal, cachedSession, startFresh, ...context });
}

/**
 * Which CLI drives this session. The cached row is authoritative for anything
 * that already exists on disk; the caller only gets to say for a brand-new
 * session, which has no row yet.
 */
export function chooseCli({ deps }: LaunchRequest, { isPlainTerminal, cachedSession, sessionOptions }: StartOptions): ChosenCli {
  const runtimeId = isPlainTerminal ? null : cachedSession?.runtime || sessionOptions?.runtime || deps.DEFAULT_HARNESS;
  // Null only for a plain terminal, where it is read through `harness &&` and `harness?.`.
  const harness = runtimeId ? deps.getHarness(runtimeId) : null;
  return { runtimeId, harness, isClaudeSession: runtimeId === deps.DEFAULT_HARNESS };
}

const GONE = 'This CLI is no longer in Settings › CLIs. Add it again, or open a Terminal.';

/**
 * The CLI of the user's that a terminal is asked to run. A window gives its id alone, and the command is the one saved
 * (other-clis.ts). Only this computer's own interface may: a window, or Axiboard Server's terminal (other-cli-start.ts).
 * A phone, a schedule and another session, which call without an event, start none.
 */
export function chooseOtherCli({ deps, event }: LaunchRequest, { isPlainTerminal, sessionOptions }: StartOptions): ChosenOtherCli | { answer: OpenResult } {
  const id = isPlainTerminal ? (sessionOptions?.otherCliId ?? null) : null;
  if (id === null) return { otherCli: undefined };
  if (!event?.sender && event !== LOCAL_INTERFACE) return { answer: { ok: false, error: 'Only a window of Axiboard on this computer can start this CLI.' } };
  const otherCli = deps.otherCli(id);
  return otherCli ? { otherCli } : { answer: { ok: false, error: GONE } };
}

/** Why the raw shell text of the options cannot go in a command, or null. */
function multiline(sessionOptions: Options): OpenResult | null {
  // Both are raw shell by design, added to the command as they are (e.g.
  // --settings '{"outputStyle": "Learning"}', or "aws-vault exec profile --"):
  // only newlines are blocked, here, before anything is made or waited for.
  for (const key of ['customArgs', 'preLaunchCmd']) {
    const value = sessionOptions?.[key];
    if (value && /[\r\n]/.test(asText(value))) return { ok: false, error: `${key} must not contain newlines` };
  }
  return null;
}

/** What its CLI cannot do of what is asked, or what the command cannot hold. Null when it can start. */
export function unsupported({ harness }: ChosenCli, sessionOptions: Options): OpenResult | null {
  if (!harness) return null;
  if (!harness.buildLaunchArgs) {
    return { ok: false, error: `${harness.label} sessions cannot be launched yet` };
  }
  if (harness.canFork === false && sessionOptions?.forkFrom) {
    return { ok: false, error: `${harness.label} sessions cannot be forked yet` };
  }
  return multiline(sessionOptions);
}

/**
 * The local.sh files the session's shell sources before it starts: in
 * the project folder only the project's, in an attached folder the
 * project's and then the folder's (projects.envFilesFor). A file that
 * cannot be read is logged and the session starts without it.
 */
export async function envFilesOf({ deps, sessionId, projectPath }: LaunchRequest, sessionOptions: Options): Promise<{ envProjectId: string | null; envFiles: string[] }> {
  const envProjectId = projectIdOf(deps, sessionId, sessionOptions);
  if (!envProjectId) return { envProjectId, envFiles: [] };
  try {
    return { envProjectId, envFiles: await deps.projects.envFilesFor(envProjectId, projectPath) };
  } catch (err) {
    deps.log.error('[projects] environment files failed', err);
    return { envProjectId, envFiles: [] };
  }
}
