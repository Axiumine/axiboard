// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// claude-args.ts: the arguments of one headless Claude run of the software factory. A judge only
// reads, and only its working folder and the folders it was given (the job folder), never a credential
// file, and answers with a structured verdict, keeping no session; a builder edits and commits in its
// worktree, can never push or call gh, and keeps its session to be resumed.
// The prompt is not an argument: it goes to the CLI's stdin.
//
// What a judge may read, verified with the real CLI (claude 2.1.352, haiku, a throwaway folder outside the
// repository, dontAsk mode): `--tools Read Grep Glob` makes exactly those three tools available (an allow rule
// that names a path alone hides Grep and Glob from the tool list), and `--allowedTools Read(//<absolute path>/**)`
// (two slashes: from the root of the file system) lets Read, Grep and Glob work inside that folder and nowhere else.
// A file outside (an absolute path, `../`, a symlink in the folder that points out, `~/.npmrc`, `/etc/hosts`) was
// denied by Read, Grep and Glob; a file in the working folder and one in a folder of --add-dir were read by all three;
// a working folder reached through a symlink (/tmp on macOS) worked with the rule written either way.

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

/** The Read rule of a folder: absolute (`//` is the root of the file system) and the whole tree under it. */
function folderRead(folder: string): string {
  const parts = folder.replaceAll('\\', '/').split('/').filter(Boolean);
  return `Read(//${parts.join('/')}/**)`;
}

/** A judge's tools: the three that read, allowed only in its working folder and the folders it was given. */
function judgeMode(spec: ClaudeStageSpec): string[] {
  const reads = [...new Set([spec.cwd, ...spec.addDirs].map(folderRead))];
  return [
    '--permission-mode', 'dontAsk', '--tools', 'Read', 'Grep', 'Glob',
    '--allowedTools', ...reads, '--disallowedTools', ...CREDENTIAL_READS, '--permission-prompts', 'none',
  ];
}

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
    ...(judge ? judgeMode(spec) : BUILDER_MODE),
    '--json-schema', spec.jsonSchema, '--max-budget-usd', String(spec.maxBudgetUsd),
    ...(judge ? ['--no-session-persistence'] : builderSession(spec)),
    ...spec.addDirs.flatMap((dir) => ['--add-dir', dir]),
  ];
}

export { claudeArgs };
export type { ClaudeStageSpec };
