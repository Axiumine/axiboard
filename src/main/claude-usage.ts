// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How much of a Claude plan is used, asked of the Claude Code of the user with `/usage`, not in a terminal: no turn of a
// model, and no session kept. Claude Code asks Anthropic with its own sign-in, which is not read here. Its answer is the
// `usage_report` beside the text, which is never looked at: https://code.claude.com/docs/en/agent-sdk/typescript.md
// (SDKUsageReport). The type is experimental there, so each row is looked at before it counts.
//
// Why there is none is always said in words of ours: those of Claude Code may name the account.

import os from 'node:os';
import { versionAtLeast } from '../../shared/src/command-catalog-model';
import { fieldsOf, isList } from '../common/unknown-values';
import { programOf } from './reasoning/cli-question';
import { claudeAccountPrefix } from './shell-profiles';
import { runThroughShell, type ShellResult, type ShellRun } from './shell-run';
import { messageOfLine, NotThisTime, NoUsage, type UsageSource } from './usage-source';

/** A row of the report as Claude Code gives it, with a percent. */
export type ClaudeLimit = Record<string, unknown> & { percent: number };

export interface ClaudeLimits {
  limits: ClaudeLimit[];
}

interface ClaudeUsageDeps {
  run?: (spec: ShellRun) => Promise<ShellResult>;
  platform?: NodeJS.Platform;
  /** Where it starts: always the same folder, as Claude Code remembers each one it was started in. */
  home?: string;
}

/** It takes 6 seconds, and more than 20 on a computer that is very busy. */
const WITHIN_MS = 45_000;
/** The settings of the account alone: the home it starts in has those of ~/.claude, which would count as a project's for any other. */
const ARGS = ['-p', '--safe-mode', '--setting-sources', 'user', '--output-format', 'stream-json', '--verbose', '--no-session-persistence', '--tools', '', '--strict-mcp-config'];
/** With one of these Claude Code would answer for another sign-in than the account's. */
const KEYS = ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'CLAUDE_CODE_OAUTH_TOKEN'];
const FOLDER = 'CLAUDE_CONFIG_DIR';
/** An older version that gives no report is told to be updated: the report is not known to be in one. */
const REPORTS_FROM = '2.1.273';

const isLimit = (row: Record<string, unknown>): row is ClaudeLimit => typeof row.percent === 'number' && Number.isFinite(row.percent);

function whyNot(messages: readonly Record<string, unknown>[], timedOut: boolean): string {
  if (timedOut) return 'Claude Code did not answer in time.';
  if (!messages.length) return 'Claude Code did not say how much of your plan is used. Check that it is installed and up to date.';
  const version = messages.map((message) => message.claude_code_version).find((one) => typeof one === 'string');
  if (typeof version === 'string' && versionAtLeast(version, REPORTS_FROM) === false) return 'Update Claude Code to see the usage of your plan.';
  return 'Claude Code gave no usage of a plan for this sign-in.';
}

function limitsIn({ stdout, timedOut }: ShellResult): ClaudeLimits {
  const messages = stdout
    .split('\n')
    .map(messageOfLine)
    .filter((message) => message !== null);
  const report = messages.find((message) => message.usage_report)?.usage_report;
  const { limits } = fieldsOf(fieldsOf(report).rate_limits);
  // It happens now and then, and the next answer has them: it says nothing of the sign-in.
  if (report && !isList(limits)) throw new NotThisTime('Claude Code gave no limits this time. It is asked again in a few minutes.');
  const rows = (isList(limits) ? limits : []).map(fieldsOf).filter(isLimit);
  if (!rows.length) throw new NoUsage(whyNot(messages, timedOut));
  return { limits: rows };
}

/** How much of the plan of an account is used (`configDir`: its CLAUDE_CONFIG_DIR as it is written, null when unset); it rejects with why that cannot be said, in words for the user. */
export async function readClaudeUsage(configDir: string | null, { launch, env, onKill }: UsageSource, { run = runThroughShell, platform = process.platform, home = os.homedir() }: ClaudeUsageDeps = {}): Promise<ClaudeLimits> {
  const without = configDir === null ? [...KEYS, FOLDER] : KEYS;
  const set = { ENABLE_CLAUDEAI_MCP_SERVERS: 'false', ...(configDir === null ? {} : { [FOLDER]: configDir }) };
  const kept = Object.fromEntries(Object.entries(env).filter(([name]) => !without.includes(name)));
  const shell = launch();
  const result = await run({
    cli: 'claude',
    // Set after the files of the shell, which may have a key or a folder of their own: by `env` and, on Windows, which has
    // none, by a shell as Git Bash. What those of PowerShell and of cmd set stays, as it does in a session.
    ...programOf('claude', ARGS, { env: set, without }, platform),
    stdin: '/usage',
    cwd: home,
    env: { ...kept, ...set, NO_COLOR: '1' },
    launch: platform === 'win32' ? { ...shell, accountPrefix: `unset ${KEYS.join(' ')}; ${claudeAccountPrefix(shell.shell, configDir)}` } : shell,
    timeoutMs: WITHIN_MS,
    onKill,
  });
  return limitsIn(result);
}

/** The usage without the windows that started again since it was read: what it says of them is over. null when none is left. */
export function claudeStillOpen({ limits }: ClaudeLimits, now: number): ClaudeLimits | null {
  const open = limits.filter((limit) => !(typeof limit.resets_at === 'string' && Date.parse(limit.resets_at) <= now));
  return open.length ? { limits: open } : null;
}
