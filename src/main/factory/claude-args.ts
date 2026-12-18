// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// claude-args.ts: the arguments of one headless Claude run of the software factory. A judge only
// reads (never a credential file) and answers with a structured verdict, keeping no session; a builder
// edits and commits in its worktree, can never push or call gh, and keeps its session to be resumed.
// The prompt is not an argument: it goes to the CLI's stdin.

import type { Launch } from '../shell-run';

/** One headless stage run. */
interface ClaudeStageSpec {
  mode: 'judge' | 'builder';
  cwd: string;
  prompt: string;
  model: string;
  effort?: string;
  /** The JSON schema of the structured answer, as JSON text. */
  jsonSchema: string;
  maxBudgetUsd: number;
  addDirs: string[];
  /** A new builder conversation. */
  sessionId?: string;
  /** An earlier builder conversation to go on with (wins over sessionId). */
  resume?: string;
  env: NodeJS.ProcessEnv;
  launch: Launch | null;
  timeoutMs: number;
  logFile?: string;
  onKill?: (kill: () => void) => void;
}

/** Where credentials live: a judge reads text written by anyone, so it may not read them (a Read rule covers Grep and Glob too). */
const CREDENTIAL_READS = [
  '~/.ssh/**',
  '~/.aws/**',
  '~/.config/gh/**',
  '~/.netrc',
  '~/.gnupg/**',
  '~/.claude/.credentials.json',
  '**/.env',
  '**/.env.*',
].map((path) => `Read(${path})`);
const JUDGE_MODE = ['--permission-mode', 'dontAsk', '--allowedTools', 'Read', 'Grep', 'Glob', '--disallowedTools', ...CREDENTIAL_READS, '--permission-prompts', 'none'];
const BUILDER_MODE = ['--permission-mode', 'bypassPermissions', '--disallowedTools', 'Bash(git push:*)', 'Bash(gh:*)', 'Bash(git remote:*)'];

/** The conversation flags of a builder: resume an earlier one, or start one with an id. */
function builderSession(spec: ClaudeStageSpec): string[] {
  if (spec.resume) return ['--resume', spec.resume];
  return spec.sessionId ? ['--session-id', spec.sessionId] : [];
}

function claudeArgs(spec: ClaudeStageSpec): string[] {
  const judge = spec.mode === 'judge';
  return [
    '-p', '--output-format', 'stream-json', '--verbose', '--model', spec.model,
    ...(spec.effort ? ['--effort', spec.effort] : []),
    ...(judge ? JUDGE_MODE : BUILDER_MODE),
    '--json-schema', spec.jsonSchema, '--max-budget-usd', String(spec.maxBudgetUsd),
    ...(judge ? ['--no-session-persistence'] : builderSession(spec)),
    ...spec.addDirs.flatMap((dir) => ['--add-dir', dir]),
  ];
}

export { claudeArgs };
export type { ClaudeStageSpec };
