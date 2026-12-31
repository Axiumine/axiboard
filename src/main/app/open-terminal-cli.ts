// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The start of a CLI's session, after its last wait: nothing here waits, so nothing runs between the check that no
// other launch has this session and the process that starts.

import { cliCommand, cliEnv } from './open-terminal-command';
import type { Prepared } from './open-terminal-prepare';
import { originTagOf } from './open-terminal-session';
import { reattachIfOpened, undoLaunch } from './open-terminal-undo';
import type { Launch, Made, OpenResult, SessionPty, Started } from './open-terminal-types';

/** Why it cannot start now, with the tools it gets and, for OpenCode, its launch made; null when it can. */
function makeTools(launch: Launch, { cli, graph, opencodeChoice }: Prepared, made: Made): string | null {
  const { deps, sessionId, projectPath, launchId, startFresh, sessionOptions, shell } = launch;
  // The options are final (giveTools only adds MCP servers to them).
  const launchError = deps.launchedSessionError(sessionOptions);
  if (launchError) return launchError;
  made.given = deps.giveTools(sessionId, { harnessId: cli.id, projectPath, graph, launch: sessionOptions?.launch });
  // OpenCode gets them from the app once it has started, and the code
  // graph's server in its service; with either, or with a model chosen, it
  // starts through its launch script (opencode-tools.js).
  if (cli.id !== 'opencode') return null;
  made.opencodeLaunch = deps.opencodeTools.plan({
    launchId,
    projectPath,
    isNew: startFresh,
    options: sessionOptions,
    shell,
    choice: opencodeChoice,
    graph: graph.opencodeServer ?? null,
  });
  return made.opencodeLaunch.error || null;
}

/** What herdr-core keeps with the process, to pick the session up again. */
function cliLabels(launch: Launch, { mcpServer, given }: Made): Record<string, unknown> {
  const { sessionId, runtimeId, projectPath, sessionOptions } = launch;
  return {
    sid: sessionId,
    // Given to the process as it starts, and kept through a change of id: a later /clear or /new is told by it.
    launchedAs: sessionId,
    originTag: originTagOf(launch),
    kind: 'cli',
    runtime: runtimeId,
    projectPath,
    projectId: sessionOptions?.projectId,
    trackId: sessionOptions?.trackId,
    forkFrom: sessionOptions?.forkFrom,
    ide: mcpServer ? '1' : undefined,
    // The IDE server's key and port in the bridge: the next start finds the server again.
    ideKey: mcpServer?.key,
    idePort: mcpServer ? String(mcpServer.port) : undefined,
    // Its file's name and the hash of its token (never the token), which a
    // change of the session's id leaves as they are.
    launchId: given?.tools.launchId,
    tokenHash: given?.tools.tokenHash,
  };
}

function spawnCli(launch: Launch, { cli }: Prepared, made: Made): SessionPty {
  const { deps, projectPath, shell, shellExtraArgs, isWsl } = launch;
  const line = cliCommand(launch, cli, made);
  const ptyEnv = cliEnv(launch, cli, made, line);
  return deps.spawnSessionPty(
    shell,
    deps.shellArgs(shell, line.command, shellExtraArgs),
    {
      name: 'xterm-256color',
      cols: 120,
      rows: 30,
      cwd: isWsl ? deps.os.homedir() : projectPath,
      // TERM_PROGRAM=iTerm.app: Claude Code checks this to decide whether to emit
      // OSC 9 notifications (e.g. "needs your attention"). Without it, the packaged
      // app's minimal Electron environment won't trigger those sequences.
      env: ptyEnv,
    },
    cliLabels(launch, made),
    made.given?.token,
  );
}

export function startCli(launch: Launch, prepared: Prepared | { answer: OpenResult }, made: Made): Started {
  if ('answer' in prepared) return prepared;
  const reattached = reattachIfOpened(launch, made);
  if (reattached) return { answer: reattached };
  const error = makeTools(launch, prepared, made);
  if (error) {
    undoLaunch(launch.deps, made);
    return { answer: { ok: false, error } };
  }
  return { pty: spawnCli(launch, prepared, made) };
}
