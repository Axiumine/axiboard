// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The argv of the codex binary (codex.ts).

import { isList, isObject } from '../../common/unknown-values';
import { SERVER_NAME } from '../session-mcp-config';
import { promptArgument } from './prompt-argument';
import type { LaunchOptions } from './types';

/** One MCP server of the launch options, as the settings form and the launchers write it. */
interface McpServerOption {
  name?: unknown;
  url?: unknown;
  command?: unknown;
  args?: unknown;
  bearerTokenEnvVar?: unknown;
  toolTimeoutSec?: unknown;
  approvalMode?: unknown;
}

/** The options of a codex launch. */
interface CodexLaunchOptions extends LaunchOptions {
  codexSandbox?: unknown;
  codexApproval?: unknown;
  codexModel?: unknown;
  codexEffort?: unknown;
  mcpServers?: unknown;
  addDirs?: unknown;
  /** The developer instructions of an agent's session, merged with the user's own (agents/agent-channel.ts). */
  agentInstructions?: unknown;
}

export interface CodexLaunchInput {
  sessionId: string;
  isNew: boolean;
  options?: CodexLaunchOptions | null;
}

const SANDBOX_MODES = new Set<unknown>(['read-only', 'workspace-write', 'danger-full-access']);
const APPROVAL_POLICIES = new Set<unknown>(['on-request', 'never']);
// Reasoning efforts across codex's model catalog. Codex has no --effort flag:
// it is the model_reasoning_effort config key, passed as a -c override. The
// value is parsed as TOML, so only these exact words are ever written into it.
const REASONING_EFFORTS = new Set<unknown>(['low', 'medium', 'high', 'xhigh', 'max', 'ultra']);

/** An option as the argv holds it, whatever the settings stored. */
const asText = (value: unknown): string => String(value);

type Setting = [string, unknown];

function urlSettings(url: string, { name, bearerTokenEnvVar, toolTimeoutSec, approvalMode }: McpServerOption): Setting[] {
  const settings: Setting[] = [['url', url]];
  if (bearerTokenEnvVar) settings.push(['bearer_token_env_var', asText(bearerTokenEnvVar)]);
  if (Number.isFinite(toolTimeoutSec)) settings.push(['tool_timeout_sec', toolTimeoutSec]);
  // Codex then asks about none of its tools. For Axiboard's own only.
  if (name === SERVER_NAME && approvalMode === 'approve') settings.push(['default_tools_approval_mode', approvalMode]);
  return settings;
}

/**
 * What codex's config says of one MCP server, as [key, value]: reached by its
 * URL, or started as a program. Nothing for one that has neither. A token is
 * never a value here, only the name of the variable that has it. JSON strings,
 * numbers and arrays of strings are valid TOML values.
 */
function mcpServerSettings(server: McpServerOption): Setting[] {
  const { url, command, args } = server;
  if (typeof url === 'string' && url) return urlSettings(url, server);
  if (typeof command !== 'string' || !command) return [];
  return [
    ['command', command],
    ['args', isList(args) ? args.map(String) : []],
  ];
}

function permissionArgs(options: CodexLaunchOptions): string[] {
  if (options.dangerouslySkipPermissions) return ['--dangerously-bypass-approvals-and-sandbox'];
  const args: string[] = [];
  if (SANDBOX_MODES.has(options.codexSandbox)) {
    args.push('--sandbox', asText(options.codexSandbox));
  }
  if (APPROVAL_POLICIES.has(options.codexApproval)) {
    args.push('--ask-for-approval', asText(options.codexApproval));
  }
  return args;
}

function modelArgs(options: CodexLaunchOptions): string[] {
  const args: string[] = [];
  if (options.codexModel) {
    args.push('--model', asText(options.codexModel));
  }
  if (REASONING_EFFORTS.has(options.codexEffort)) {
    args.push('-c', `model_reasoning_effort="${asText(options.codexEffort)}"`);
  }
  return args;
}

// MCP servers for this session only: the project's code graph, when codex
// has none of its own (knowledge.js sessionLaunch), and Axiboard's tools
// (session-mcp-config.js).
function mcpArgs(options: CodexLaunchOptions): string[] {
  const args: string[] = [];
  for (const server of isList(options.mcpServers) ? options.mcpServers : []) {
    if (!isObject(server) || !/^[A-Za-z0-9_-]{1,64}$/.test(String(server.name))) continue;
    for (const [key, value] of mcpServerSettings(server)) {
      args.push('-c', `mcp_servers.${asText(server.name)}.${key}=${JSON.stringify(value)}`);
    }
  }
  return args;
}

// --add-dir names extra writable roots, and codex refuses to start when
// the sandbox cannot grant them ("effective permissions do not allow
// additional writable roots"). Read-only, the default, can already read
// every path, and the bypass flag can already write everywhere, so the
// dirs only go on the command line for the two modes that take them.
function addDirArgs(options: CodexLaunchOptions): string[] {
  const canAddDirs = !options.dangerouslySkipPermissions && (options.codexSandbox === 'workspace-write' || options.codexSandbox === 'danger-full-access');
  if (!options.addDirs || !canAddDirs) return [];
  const dirs = asText(options.addDirs)
    .split(',')
    .map((d) => d.trim())
    .filter(Boolean);
  return dirs.flatMap((dir) => ['--add-dir', dir]);
}

// A JSON string is a TOML string. It covers the configuration's own, which the text already holds.
function instructionArgs({ agentInstructions }: CodexLaunchOptions): string[] {
  return typeof agentInstructions === 'string' ? ['-c', `developer_instructions=${JSON.stringify(agentInstructions)}`] : [];
}

/** An agent's read-only start comes before what the folder says of the sandbox. */
function sandboxed(options: CodexLaunchOptions): CodexLaunchOptions {
  return options.agentStart?.readOnly ? { ...options, codexSandbox: 'read-only', dangerouslySkipPermissions: false } : options;
}

const optionArgs = (options: CodexLaunchOptions): string[] => [...permissionArgs(options), ...modelArgs(options), ...mcpArgs(options), ...instructionArgs(options), ...addDirArgs(options)];

/**
 * Argv for the codex binary.
 *
 * `codex resume <id>` accepts the same flags as a fresh launch, so the option
 * mapping is shared. Claude-only keys in the options bag (permissionMode,
 * worktree, chrome, appendSystemPrompt) are ignored rather than translated —
 * codex has no equivalent, and passing an unknown flag fails the launch.
 *
 * Enumerated values are checked against what the CLI accepts instead of being
 * interpolated blind: these come from stored settings, which can outlive the
 * codex version that understood them.
 */
export function buildLaunchArgs({ sessionId, isNew, options }: CodexLaunchInput): string[] {
  // Axiboard needs OSC 9 to know when a session finishes a turn or blocks on
  // the user, and codex only emits it when notifications are on. Forced for the
  // same reason main.js forces TERM_PROGRAM=iTerm.app for Claude: the signal is
  // what drives the sidebar, and 'unfocused' would suppress it. Passed as -c
  // overrides so the user's own config.toml is untouched.
  const args = [
    '-c',
    'tui.notifications=true',
    '-c',
    'tui.notification_method="osc9"',
    '-c',
    'tui.notification_condition="always"',
    // Pin the title to [activity, project-name]. `activity` is the item that
    // carries the spinner and the "Action Required" message, and the list is
    // otherwise whatever the user configured — a title without it would leave
    // Axiboard unable to see a session working or blocked at all.
    '-c',
    'tui.terminal_title=["activity","project-name"]',
  ];
  if (options?.forkFrom) {
    args.unshift('fork', asText(options.forkFrom));
  } else if (!isNew) {
    args.unshift('resume', asText(sessionId));
  }
  // A new session takes no subcommand — and no id, because codex will not let
  // one be pre-assigned. See harnesses/codex.js header and the detection step.

  if (options) args.push(...optionArgs(sandboxed(options)));

  // A prompt, last: the first of a new session, or the next of a resumed or forked one.
  if (options?.initialPrompt) {
    args.push(promptArgument(options.initialPrompt));
  }

  return args;
}
