// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The one coding session of a trial: a headless run of the agent's CLI in a worktree of its own. It may edit the files
// there and run no command of its own: the commands of a case are run by Axiboard, after. Nothing the user added to
// the CLI as a server is loaded, and no session is left in the lists. Nothing here starts a process.

import type { AgentCli } from '../../../../shared/src/agent-profile';
import { opencodeCleanupSpec, parseClaude, parseCodex, parseOpencode, type Parsed } from '../../prompt-improver-runners';
import type { ShellResult } from '../../shell-run';

export interface TrialSession {
  cli: AgentCli;
  model: string;
  effort: string;
  /** Who the agent is and what it knows. */
  system: string;
  request: string;
  worktree: string;
  /** A folder of the run, outside the worktree, for the files the CLI reads and writes. */
  scratch: string;
  /** OpenCode's new session. */
  sessionId: string;
}

export interface TrialCommand {
  args: string[];
  stdin: string;
  env: Record<string, string>;
  /** A file to write before it starts. */
  file?: { path: string; text: string };
}

export const SYSTEM_FILE = 'system.txt';
export const ANSWER_FILE = 'answer.txt';

/** Claude Code: it edits without asking, and everything else that would ask is refused, as nobody is there. */
function claude({ model, effort, system, request, scratch }: TrialSession): TrialCommand {
  const file = `${scratch}/${SYSTEM_FILE}`;
  return {
    // The settings of the repository are left out: a commit of a closed pull request could carry hooks.
    args: [
      '-p',
      '--output-format',
      'json',
      '--no-session-persistence',
      '--permission-mode',
      'acceptEdits',
      '--setting-sources',
      'user',
      '--strict-mcp-config',
      '--disallowedTools',
      'Bash',
      'PowerShell',
      'WebFetch',
      'WebSearch',
      '--append-system-prompt-file',
      file,
      ...(effort ? ['--effort', effort] : []),
      ...(model ? ['--model', model] : []),
    ],
    stdin: request,
    env: { ENABLE_CLAUDEAI_MCP_SERVERS: 'false' },
    file: { path: file, text: system },
  };
}

const prompt = ({ system, request }: TrialSession): string => `${system}\n\n## Your task\n${request}`;

/** Codex: it writes in the worktree alone, with no network and nothing to approve. */
function codex(session: TrialSession): TrialCommand {
  const { model, effort, worktree, scratch } = session;
  const set = (...values: string[]): string[] => values.flatMap((value) => ['-c', value]);
  return {
    args: [
      'exec',
      '--ephemeral',
      '--skip-git-repo-check',
      '--ignore-user-config',
      '-C',
      worktree,
      '--sandbox',
      'workspace-write',
      '-o',
      `${scratch}/${ANSWER_FILE}`,
      ...(model ? ['-m', model] : []),
      ...set('approval_policy="never"', 'web_search="disabled"', 'features.hooks=false', 'sandbox_workspace_write.network_access=false', ...(effort ? [`model_reasoning_effort=${JSON.stringify(effort)}`] : [])),
      '-',
    ],
    stdin: prompt(session),
    env: { CODEX_INTERNAL_ORIGINATOR_OVERRIDE: 'axiboard_trial' },
  };
}

const DENIED = ['shell', 'bash', 'webfetch', 'websearch', 'external_directory'];
const OPENCODE_RULES = JSON.stringify({
  permissions: DENIED.map((action) => ({ action, resource: '*', effect: 'deny' })),
  agent: { build: { permission: { ...Object.fromEntries(DENIED.map((action) => [action, 'deny'])), edit: 'allow' } } },
  snapshot: false,
});

function opencode(session: TrialSession): TrialCommand {
  const { model, effort, sessionId } = session;
  const named = model && effort ? `${model}#${effort}` : model;
  return {
    args: ['run', '--standalone', '--format', 'json', '--title', 'axiboard trial', '--agent', 'build', '--session', sessionId, ...(named ? ['-m', named] : [])],
    stdin: prompt(session),
    env: { OPENCODE_CONFIG_CONTENT: OPENCODE_RULES, OPENCODE_DISABLE_PROJECT_CONFIG: '1', OPENCODE_DISABLE_AUTOUPDATE: '1' },
  };
}

const COMMANDS: Record<AgentCli, (session: TrialSession) => TrialCommand> = { claude, codex, opencode };

export const trialCommand = (session: TrialSession): TrialCommand => COMMANDS[session.cli](session);

/** What the session answered, or why it did not. `answerFile` is what Codex wrote of it. */
export function trialAnswer(cli: AgentCli, result: ShellResult, answerFile: string): Parsed {
  if (result.cancelled) return { error: 'Cancelled.' };
  if (result.timedOut) return { error: 'It took too long, and was stopped.' };
  if (cli === 'claude') return parseClaude(result);
  if (cli === 'opencode') return parseOpencode(result);
  return parseCodex({ ...result, fileText: answerFile });
}

/** What deletes the session OpenCode kept. */
export const forgetArgs = (sessionId: string): string[] => opencodeCleanupSpec(sessionId).args;
