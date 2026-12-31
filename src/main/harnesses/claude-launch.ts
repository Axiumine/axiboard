// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The argv of the claude binary (claude.ts).

import { promptArgument } from './prompt-argument';
import type { LaunchArgsInput, LaunchOptions } from './types';

// The levels `claude --effort` accepts. Checked rather than passed blind: a
// stored setting can outlive the claude version that understood it, and an
// unknown level fails the launch.
const EFFORT_LEVELS = new Set(['low', 'medium', 'high', 'xhigh', 'max']);

/** An option as the argv holds it, whatever the settings stored. */
const asText = (value: unknown): string => String(value);

/** What a read-only session of an agent is not given: a help, not a barrier. A list, so it goes before the selector. */
function readOnlyArgs(options: LaunchOptions | null | undefined): string[] {
  return options?.agentStart?.readOnly || options?.agentReadOnly === true ? ['--disallowedTools', 'Write,Edit,NotebookEdit,Bash,PowerShell'] : [];
}

/** The text of the session's agent, and its skills. Given at every start: a resume does not keep the flags. */
function agentArgs(options: LaunchOptions | null | undefined): string[] {
  const agent = options?.agentStart;
  if (!agent) return [];
  return ['--append-system-prompt-file', agent.file, ...(agent.pluginDir ? ['--plugin-dir', agent.pluginDir] : [])];
}

/** The rule that lets Claude read what is in a folder: two slashes, from the root of the file system (C: is /c). */
function readRule(folder: string): string {
  const fromRoot = folder.replaceAll('\\', '/').replace(/^[a-z]:/i, (drive) => `/${drive.slice(0, 1).toLowerCase()}`);
  return `Read(/${fromRoot}/**)`;
}

/** What the session does with no question: what the user chose, and to read the files of its agent's skills, which are not in its folder. */
function allowedArgs(options: LaunchOptions | null | undefined): string[] {
  const skills = options?.agentStart?.pluginDir;
  const rules = [...(options?.allowedTools ? [asText(options.allowedTools)] : []), ...(skills ? [readRule(skills)] : [])];
  return rules.length ? ['--allowedTools', ...rules] : [];
}

/** The options that accept multiple values. */
function listArgs(options: LaunchOptions | null | undefined): string[] {
  const args = allowedArgs(options);
  // An MCP server for this session only (the project's code graph, when the
  // agent has none of its own: knowledge.js sessionLaunch).
  if (options?.mcpConfig) args.push('--mcp-config', asText(options.mcpConfig));
  if (options?.addDirs) {
    const dirs = asText(options.addDirs)
      .split(',')
      .map((d) => d.trim())
      .filter(Boolean);
    for (const dir of dirs) args.push('--add-dir', dir);
  }
  return args;
}

// --worktree only applies when STARTING a session — it creates a fresh
// isolated git worktree. Resuming (isNew === false) must reuse the
// session's existing directory, so ignore the worktree option on resume
// regardless of which call site supplied it (sidebar click, schedule
// creator, fork, …). Otherwise a resume tries to spin up a new worktree
// and fails to attach.
function worktreeArgs(isNew: boolean, options: LaunchOptions | null | undefined): string[] {
  if (!isNew || !options?.worktree) return [];
  return options.worktreeName ? ['--worktree', asText(options.worktreeName)] : ['--worktree'];
}

/** Which session the launch opens. */
function sessionArgs({ sessionId, isNew, options }: LaunchArgsInput): string[] {
  if (options?.forkFrom) {
    // The fork gets the id chosen for it, so its map key is its real id from the start.
    return ['--resume', asText(options.forkFrom), '--fork-session', '--session-id', asText(sessionId)];
  }
  return [isNew ? '--session-id' : '--resume', asText(sessionId)];
}

function permissionArgs(options: LaunchOptions): string[] {
  if (options.dangerouslySkipPermissions) return ['--dangerously-skip-permissions'];
  return options.permissionMode ? ['--permission-mode', asText(options.permissionMode)] : [];
}

/** What the session runs with. */
function choiceArgs(options: LaunchOptions | null | undefined): string[] {
  if (!options) return [];
  const args = permissionArgs(options);
  // Empty leaves the choice to claude's own default.
  if (options.model) {
    args.push('--model', asText(options.model));
  }
  if (typeof options.effort === 'string' && EFFORT_LEVELS.has(options.effort)) {
    args.push('--effort', options.effort);
  }
  if (options.chrome) {
    args.push('--chrome');
  }
  return args;
}

/**
 * Argv for the claude binary. Returned as an array so the caller can quote it
 * for the target shell rather than building a command string here.
 */
export function buildLaunchArgs(input: LaunchArgsInput): string[] {
  const { isNew, options, settings } = input;
  // These options accept multiple values. Keep them before the required
  // session selector so it ends their lists before the positional prompt.
  // Otherwise project attachments can consume a schedule's entire prompt
  // as one more --add-dir value, leaving an empty interactive session.
  // --worktree is with them because its name is optional: without one, it
  // could take the prompt as its name.
  const args = [...readOnlyArgs(options), ...listArgs(options)];
  // The app's own hooks for a session that another one started (main.js,
  // launched-settings.js), along with the user's settings.
  if (settings) args.push('--settings', typeof settings === 'string' ? settings : JSON.stringify(settings));
  args.push(...worktreeArgs(isNew, options), ...sessionArgs(input), ...choiceArgs(options), ...agentArgs(options));

  if (options?.appendSystemPrompt) {
    args.push('--append-system-prompt', asText(options.appendSystemPrompt));
  }

  // A prompt, last: the first of a new session, or the next of a resumed or forked one.
  if (options?.initialPrompt) {
    args.push(promptArgument(options.initialPrompt));
  }

  return args;
}
