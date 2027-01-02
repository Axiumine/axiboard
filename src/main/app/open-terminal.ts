// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A session's launch: open-terminal, the handler a window, a phone, a schedule and another session start or reattach a
// session through, and the session's PTY, in herdr-core or in node-pty. Moved from main.js unchanged. main.js's state
// is read through `get` when a session starts: once when a launch begins, and again for main.js's lets that a launch
// reads after it waited (the main window and the tools' server). main.js keeps a spawnSessionPty function that hands
// over to this one, so a test may still replace it on its vm, and register() is called where main.js registered the
// handler. The parts of a launch are in the open-terminal-* modules.

import type * as NodePty from 'node-pty';
import { agentLaunches } from '../agents/agent-launch';
import { saidBy } from '../../common/unknown-values';
import type { HcPty } from '../hc-engine';
import { startCli } from './open-terminal-cli';
import { startOptions, chooseCli, chooseOtherCli, envFilesOf, notStarted, unsupported } from './open-terminal-options';
import { startPlain } from './open-terminal-plain';
import { asksTrust, chooseAccount, launchIdOf, launchShell, noTranscript, renewsTrust, transcriptSnapshot, trustAddedDirs } from './open-terminal-plan';
import { prepareCli } from './open-terminal-prepare';
import { fileSession, followSession, sessionOf } from './open-terminal-session';
import type { IpcEvent, Launch, LaunchedSession, LaunchRequest, Made, OpenResult, OpenTerminalDeps, Options, SessionPty, SessionPtyOptions, SpawnSessionPtyDeps } from './open-terminal-types';
import { nothingMade, undoLaunch } from './open-terminal-undo';

export type { OpenTerminalDeps, SessionPtyOptions, SpawnSessionPtyDeps } from './open-terminal-types';

/** The labels of a session's process, and its token when it has one. */
type LabelsAndToken = [labels: Record<string, unknown>, privateToken?: string];

export function createSpawnSessionPty(get: () => SpawnSessionPtyDeps) {
  /** A session's PTY: in herdr-core when it runs, else node-pty. `labels` let a later start find it. */
  function spawnSessionPty(file: string, args: string[], options: SessionPtyOptions, ...[labels, privateToken]: LabelsAndToken): HcPty | NodePty.IPty {
    const { hcEngine, pty, began } = get();
    if (hcEngine) return hcEngine.spawn(file, args, { cwd: options.cwd, env: options.env, cols: options.cols, rows: options.rows, labels, privateToken });
    const own = pty.spawn(file, args, options);
    began(own.pid, labels);
    return own;
  }
  return { spawnSessionPty };
}

/** Settles how the session starts; what the call answers when it does not. */
async function planLaunch(get: () => OpenTerminalDeps, request: LaunchRequest, windowOptions: Options): Promise<Launch | { answer: OpenResult }> {
  const openBefore = new Set(request.deps.activeSessions.values()); // for reattachIfOpened
  const options = startOptions(request, windowOptions);
  if (options.refused) return { answer: options.refused };
  const cli = chooseCli(request, options);
  const cannot = unsupported(cli, options.sessionOptions);
  if (cannot) return { answer: cannot };
  const other = chooseOtherCli(request, options);
  if ('answer' in other) return other;
  const why = await agentLaunches.refusal(request, options, cli.runtimeId);
  if (why) return { answer: { ok: false, error: why } };
  const { envProjectId, envFiles } = await envFilesOf(request, options.sessionOptions);
  const account = chooseAccount({ ...request, ...options, ...cli, envProjectId });
  if ('refused' in account) return { answer: account.refused };
  if (asksTrust(cli, options.sessionOptions)) await trustAddedDirs(get, request, options.sessionOptions?.addDirs);
  if (renewsTrust(cli, request, options.sessionOptions)) await request.deps.renewFolderTrust(envProjectId);
  const shell = launchShell(request, options.isPlainTerminal);
  const transcript = cli.isClaudeSession ? transcriptSnapshot(request, options, account) : noTranscript();
  const launchId = launchIdOf(cli, options, request.sessionId);
  return { ...request, ...options, ...cli, ...other, ...account, ...shell, ...transcript, envFiles, launchId, openBefore };
}

/** What follows the start of a session: an OpenCode one's tools, where it is filed, and its output. */
async function finishStart(launch: Launch, session: LaunchedSession, made: Made, asked: Options): Promise<OpenResult> {
  const { deps, harness, sessionOptions } = launch;
  let { sessionId } = launch;
  // An OpenCode session gets the tools now, and the start its script waits for
  // is prepared (opencode-tools.js). Only one whose model was chosen waits for
  // that here: it must not start without it, and then nothing of it stays.
  const opencodeRequired = made.opencodeLaunch ? deps.opencodeTools.started(sessionId, session, made.opencodeLaunch) : null;
  if (opencodeRequired) {
    deps.wireSessionPty(sessionId, session, harness);
    const prepared = await opencodeRequired;
    if (!prepared.ok) return deps.endFailedStart(sessionId, session, prepared.error);
    // OpenCode may have written its row meanwhile, and resolvePendingLaunches
    // re-keyed the session: what follows is recorded under the id it has now.
    sessionId = session.realSessionId || sessionId;
  }

  fileSession(launch, sessionId, session, asked);
  if (!opencodeRequired) deps.wireSessionPty(sessionId, session, harness);

  if (sessionOptions?.forkFrom) {
    deps.log.info(`[fork-spawn] id=${sessionId} forkFrom=${sessionOptions.forkFrom} folder=${launch.projectFolder} knownFiles=${launch.knownJsonlFiles.size}`);
  }

  return { ok: true, reattached: false, mcpActive: !!made.mcpServer };
}

/** Starts the process and adds the session to the list, with nothing awaited between the two. */
async function startSession(get: () => OpenTerminalDeps, launch: Launch, asked: Options): Promise<OpenResult> {
  const { deps, sessionId } = launch;
  const { activeSessions } = deps;
  const made = nothingMade();
  let ptyProcess: SessionPty;
  try {
    const prepared = launch.isPlainTerminal ? null : await prepareCli(get, launch, made);
    const started = prepared ? startCli(launch, prepared, made) : startPlain(launch, made);
    if ('answer' in started) return started.answer;
    ptyProcess = started.pty;
  } catch (err) {
    undoLaunch(deps, made);
    return { ok: false, error: `Error spawning PTY: ${deps.withoutToken(saidBy(err), made.given?.token)}` };
  }

  const session = sessionOf(launch, ptyProcess, made);
  activeSessions.set(sessionId, session);
  deps.claimKnownClaudeId(sessionId, session, { resumed: !launch.startFresh });
  followSession(launch, session);
  return finishStart(launch, session, made, asked);
}

/** One call of open-terminal. */
async function openSession(get: () => OpenTerminalDeps, request: LaunchRequest, asked: Options): Promise<OpenResult> {
  const { deps } = request;
  const windowOptions = deps.withoutWindowLaunch(request.event, asked); // `asked` stays as the window gave it, for recordLaunchLink
  if (!deps.mainWindow) return { ok: false, error: 'no window' };
  await deps.sessionsReady;

  const refused = notStarted(request, windowOptions);
  if (refused) return refused;
  const launch = await planLaunch(get, request, windowOptions);
  return 'answer' in launch ? launch.answer : startSession(get, launch, asked);
}

/** What open-terminal is called with after the event. */
type OpenArguments = [sessionId: string, projectPath: string, isNew: boolean, asked: Options];

export function register(ipcMain: { handle(channel: string, listener: (...args: never[]) => unknown): unknown }, get: () => OpenTerminalDeps): void {
  ipcMain.handle('open-terminal', async (event: IpcEvent | null | undefined, ...[sessionId, projectPath, isNew, asked]: OpenArguments) => openSession(get, { deps: get(), event, sessionId, projectPath, isNew }, asked));
}
