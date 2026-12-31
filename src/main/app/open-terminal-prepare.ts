// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Everything a CLI's session waits for before its process starts: the code graph, the tools' server, the IDE server and
// OpenCode's service. Nothing may be awaited from the end of this until the process starts (open-terminal-cli.ts).

import { messageIn, present, saidBy } from '../../common/unknown-values';
import { withAgentChannel } from '../agents/agent-channel';
import type { PlanChoice } from '../opencode-tools';
import { projectIdOf } from './open-terminal-options';
import { undoLaunch } from './open-terminal-undo';
import type { GraphLaunch, Launch, LaunchHarness, Made, OpenResult, OpenTerminalDeps, Refusal } from './open-terminal-types';

export interface Prepared {
  cli: LaunchHarness;
  graph: GraphLaunch;
  opencodeChoice: PlanChoice | null;
}

const isRefusal = (choice: PlanChoice | Refusal | null): choice is Refusal => choice !== null && 'error' in choice && !!choice.error;

/** A project with the code graph on: its sessions get CBM's MCP server when the agent has none of its own (knowledge.js sessionLaunch). */
function codeGraph(launch: Launch, cli: LaunchHarness): GraphLaunch {
  const { deps, sessionId, sessionOptions, isClaudeSession, expectedAccount } = launch;
  const { accounts, knowledge, log } = deps;
  let graph: GraphLaunch = {};
  try {
    graph = knowledge.sessionLaunch(projectIdOf(deps, sessionId, sessionOptions), cli.id, ...(isClaudeSession && expectedAccount !== accounts.fallback() ? [accounts.configFile(expectedAccount)] : []));
    // The servers of Claude are for giveTools; the rest goes into the options.
    const graphOptions = { ...graph };
    delete graphOptions.claudeServers;
    if (graphOptions.mcpConfig || graphOptions.mcpServers) launch.sessionOptions = { ...(sessionOptions || {}), ...graphOptions };
  } catch (err) {
    log.warn('[knowledge] session launch', messageIn(err));
  }
  return graph;
}

/**
 * Start MCP server for this session so Claude CLI sends diffs/file opens to Axiboard
 * (skip if user disabled IDE emulation in global settings)
 */
async function ideServer({ deps, sessionId, projectPath, sessionOptions, isClaudeSession }: Launch, made: Made): Promise<void> {
  if (!isClaudeSession || sessionOptions?.mcpEmulation === false) return;
  try {
    made.mcpServer = await deps.startMcpServer(sessionId, [projectPath], deps.log);
  } catch (err) {
    deps.log.error(`[mcp] Failed to start MCP server for ${sessionId}: ${saidBy(err)}`);
  }
}

/** A model or effort chosen for OpenCode is checked with its service now, when one runs (opencode-tools.js checkChoice). */
async function opencodeChoiceOf({ deps, launchId, projectPath, startFresh, sessionOptions, shell }: Launch, cli: LaunchHarness): Promise<PlanChoice | Refusal | null> {
  if (cli.id !== 'opencode' || !(sessionOptions?.opencodeModel || sessionOptions?.opencodeEffort)) return null;
  return deps.opencodeTools.checkChoice({ launchId, projectPath, isNew: startFresh, options: sessionOptions, shell });
}

export async function prepareCli(get: () => OpenTerminalDeps, launch: Launch, made: Made): Promise<Prepared | { answer: OpenResult }> {
  const { deps } = launch;
  const cli = present(launch.harness, 'CLI of the session'); // no CLI only for a plain terminal
  const graph = codeGraph(launch, cli);
  // An agent's text goes where this CLI takes it (agents/agent-channel.ts).
  launch.sessionOptions = withAgentChannel(cli.id, launch);

  // Every wait comes before giveTools. While the app starts, the server for
  // the tools may not run yet. Even if this wait failed, the session starts.
  if (deps.CLIS_WITH_TOOLS.has(cli.id)) {
    try {
      await get().sessionControlReady;
    } catch (err) {
      deps.log.error('[session-control] not ready', err);
    }
  }

  await ideServer(launch, made);

  const checked = await opencodeChoiceOf(launch, cli);
  if (isRefusal(checked)) {
    undoLaunch(deps, made);
    return { answer: { ok: false, error: checked.error } };
  }
  return { cli, graph, opencodeChoice: checked };
}
