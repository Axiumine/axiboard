// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The session a launch makes of its process, and what follows its start: who watches it, and where it is filed.

import { isShell } from '../../../shared/src/other-cli';
import { agentLaunches } from '../agents/agent-launch';
import { addedDirs } from './open-terminal-plan';
import { launchEngineOf } from './session-launches';
import type { Launch, LaunchedSession, LaunchHarness, Made, Options, SessionPty } from './open-terminal-types';

/** What identifies the launch once the CLI records it: the id it was started on, or the env tag a CLI copies into its transcript (codex). */
function launchTag(harness: LaunchHarness, launchId: string, sessionId: string): string | null {
  if (launchId !== sessionId) return launchId;
  return harness.originatorTag ? harness.originatorTag(sessionId) : null;
}

/**
 * What the conversations an agent's process begins later carry, of a CLI that can be told (codex): its /new names no
 * other session (app/pending-launch.ts).
 */
export function originTagOf({ harness, sessionId, sessionOptions }: Pick<Launch, 'harness' | 'sessionId' | 'sessionOptions'>): string | undefined {
  return sessionOptions?.agentStart ? (harness?.originatorTag?.(sessionId) ?? undefined) : undefined;
}

/**
 * Set for a harness whose real session id only appears once its transcript
 * does; cleared by resolvePendingLaunches when the transcript is matched.
 */
function pendingLaunchOf({ harness, sessionId, launchId, startFresh, sessionOptions, projectPath }: Launch): LaunchedSession['pendingLaunch'] {
  if (!harness?.needsIdDetection?.({ isNew: startFresh, ...(sessionOptions !== undefined && { options: sessionOptions }) })) return null;
  return {
    tag: launchTag(harness, launchId, sessionId),
    // A fork is identified by its parent, not by our env tag — codex copies
    // the originator from the thread being forked.
    forkFrom: sessionOptions?.forkFrom || null,
    projectPath,
    spawnedAt: Date.now(),
  };
}

/**
 * A plain terminal has no CLI to report a busy state, so one is derived
 * from the shell's own OSC 133 prompt marks, or from the PTY's foreground
 * process when the shell sends none. A harness session already has the
 * OSC 0 / OSC 9;4 handlers.
 */
function activityOf({ deps, isPlainTerminal, otherCli, shell }: Launch): LaunchedSession['activity'] {
  if (!isShell({ isPlainTerminal, otherCli })) return null;
  return deps.createTerminalActivity({
    shellName: deps.path.basename(shell),
    // On Windows `pty.process` is the console title, not a process name.
    canPollProcess: deps.process.platform !== 'win32',
  });
}

/** Where its options say it belongs, and what it was forked from. */
function filedAs(sessionOptions: Options): Pick<LaunchedSession, 'forkFrom' | 'projectId' | 'trackId'> {
  return {
    forkFrom: sessionOptions?.forkFrom || null,
    // Plain terminals have no transcript row to carry their project filing.
    // Keep the launch context on the live PTY so renderer reloads can put a
    // terminal started in an attached folder back into the same project/track.
    projectId: sessionOptions?.projectId || null,
    trackId: sessionOptions?.trackId || null,
  };
}

export function sessionOf(launch: Launch, pty: SessionPty, { mcpServer, given }: Made): LaunchedSession {
  const { sessionId, projectPath, projectFolder, knownJsonlFiles, sessionSlug, isPlainTerminal, isClaudeSession, runtimeId, sessionOptions, launchAccount, otherCli } = launch;
  const originTag = originTagOf(launch);
  return {
    ...(originTag !== undefined && { originTag }),
    pty,
    rendererAttached: true,
    exited: false,
    outputBuffer: [],
    outputBufferSize: 0,
    altScreen: false,
    projectPath,
    firstResize: true,
    projectFolder,
    knownJsonlFiles,
    sessionSlug,
    isPlainTerminal,
    ...(otherCli && { otherCli: { id: otherCli.id, name: otherCli.name } }),
    runtime: runtimeId,
    ...filedAs(sessionOptions),
    // The folders the CLI was given with --add-dir: their skills and commands
    // are the session's too (the command catalog, command-catalog.js).
    launchAddDirs: isPlainTerminal ? [] : addedDirs(sessionOptions?.addDirs),
    activity: activityOf(launch),
    pendingLaunch: pendingLaunchOf(launch),
    mcpServer,
    _openedAt: Date.now(),
    tools: given?.tools || null,
    launchedAs: sessionId, // its first id, for findOpenSession
    launchAccount,
    ...(isClaudeSession && { _startup: {} }),
  };
}

/** Who follows a session that has just been added to the list. */
export function followSession({ deps, event }: Launch, session: LaunchedSession): void {
  deps.accountWatch.watch(session);
  // Started from a session window: its output goes there (session-windows.js).
  deps.sessionWindows.takeOwnership(session, event?.sender || null);
  if (session.activity) deps.startTerminalActivitySweep();
  // In herdr-core, what a later start needs to pick this session up again.
  if (session.pty.relabel) {
    session.pty.relabel({
      openedAt: session._openedAt,
      pendingTag: session.pendingLaunch?.tag || '',
      pendingSpawnedAt: session.pendingLaunch ? session.pendingLaunch.spawnedAt : '',
    });
  }
}

/**
 * A session launched from a project is filed there. Recorded under whatever
 * id the session has right now; resolvePendingLaunches moves it to the real
 * id for a harness that only learns its id from the transcript.
 */
function recordAssignment({ deps }: Launch, sessionId: string, session: LaunchedSession, sessionOptions: NonNullable<Options>): void {
  const { projects, log } = deps;
  try {
    const assignment = projects.recordLaunchAssignment(sessionId, sessionOptions);
    if (!assignment) return;
    session.projectId = assignment.projectId;
    session.trackId = assignment.trackId;
    // Started from a phase or a todo on the project page.
    const item = sessionOptions.planItem;
    if (item?.itemText) projects.recordPlanLink(assignment.projectId, { kind: item.file, itemText: item.itemText, sessionId, linkKind: 'started' });
  } catch (err) {
    log.error('[projects] could not record launch assignment', err);
  }
}

/**
 * Started by a schedule: the session remembers which, the schedule
 * remembers the run. Folder schedules have no project, so this is separate
 * from the assignment.
 */
function recordSchedule({ deps }: Launch, sessionId: string, scheduleId: string): void {
  try {
    deps.projects.recordScheduleRun(scheduleId, sessionId);
  } catch (err) {
    deps.log.error('[schedule] could not record the run', err);
  }
}

/** A resumed project session is a project session too, for the plan watcher. */
function fileResumed({ deps, isPlainTerminal }: Launch, sessionId: string, session: LaunchedSession): void {
  if (isPlainTerminal || session.projectId) return;
  const meta = deps.getMeta(session.realSessionId || sessionId);
  if (meta?.projectId) {
    session.projectId = meta.projectId;
    session.trackId = meta.trackId || null;
  }
}

/** Started by another session: which one, and its squad. And what the window asked for it, and the engine of its process (only herdr-core's outlives the app). */
function linkLaunch({ deps, startFresh, isPlainTerminal, sessionOptions }: Launch, sessionId: string, session: LaunchedSession, asked: Options): void {
  deps.recordLaunchLink(sessionId, {
    startFresh,
    isPlainTerminal,
    engine: launchEngineOf(session.pty),
    projectPath: session.projectPath,
    ...(sessionOptions !== undefined && { sessionOptions }),
    ...(asked !== undefined && { asked }),
  });
}

/** Records where a started session belongs and who asked for it. `asked` is what the window gave. */
export function fileSession(launch: Launch, sessionId: string, session: LaunchedSession, asked: Options): void {
  const { startFresh, isPlainTerminal, sessionOptions } = launch;
  if (startFresh && !isPlainTerminal && sessionOptions?.projectId) recordAssignment(launch, sessionId, session, sessionOptions);
  if (startFresh && !isPlainTerminal && sessionOptions?.scheduleId) recordSchedule(launch, sessionId, sessionOptions.scheduleId);
  if (launch.agentLink) agentLaunches.started(sessionId, launch.agentLink);
  linkLaunch(launch, sessionId, session, asked);
  fileResumed(launch, sessionId, session);
}
