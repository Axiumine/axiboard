// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The proof of the red: the new and changed tests run in a worktree of their own, first with the code of the branch and
// then with the code of its base. A test that passes on both proves nothing. The command is the one the project's files
// declare, and it runs only after the user's yes to it as it is written.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { stripVTControlCharacters } from 'node:util';
import type { BranchChange, RedProofPlan, RedProofResult } from '../../common/ipc/agents-checks-api';
import { isTestMaterial } from '../../common/checks/test-material';
import { detectCheckCommand } from '../factory/folder-detect';
import { runOwnOutput } from '../factory/gate';
import type { GitOutput } from '../factory/git-run';
import type { Launch, ShellResult, ShellRun } from '../shell-run';
import { quoteArgvForShell } from '../shell-profiles';
import type { BranchRead } from './branch-read';

const RUN_MS = 10 * 60_000;
const OUTPUT_LINES = 40;
/** The folders of installed packages a fresh worktree lacks: it borrows those of the checkout. */
const BORROWED = ['node_modules', '.venv', 'venv', 'vendor'];
/** The exit codes of a shell that did not find the command, or could not run it. */
const NOT_RUN = new Set([126, 127]);

export interface ProofContext {
  launch: Launch;
  env: Record<string, string>;
}

export interface RedProofDeps {
  git: (args: string[], cwd: string) => Promise<GitOutput>;
  run: (spec: ShellRun) => Promise<ShellResult>;
  /** The shell and the environment of a session of this folder (app/cli-run-context.ts). */
  context: (sessionId: string) => Promise<ProofContext>;
}

/** The command for some test files only, where the runner takes them as arguments. */
function narrowed(command: string, files: string): string | null {
  if (command === 'npm test') return `npm test -- ${files}`;
  return ['pnpm test', 'yarn test', 'pytest'].includes(command) ? `${command} ${files}` : null;
}

export function planOf({ root, report }: BranchRead, shell: string): RedProofPlan {
  const tests = report.testFiles;
  if (!tests.length) throw new Error('This branch has no new or changed test.');
  const whole = detectCheckCommand(root);
  if (!whole) throw new Error('The files of this project declare no test command.');
  const some = narrowed(whole, quoteArgvForShell(shell, tests));
  return { commands: some ? [some, whole] : [whole], tests, base: `${report.base.ref} (${report.base.commit})` };
}

async function must(deps: RedProofDeps, args: string[], cwd: string): Promise<void> {
  const { code, stderr } = await deps.git(args, cwd);
  if (code !== 0) throw new Error(`git could not prepare the worktree: ${stderr.trim()}`);
}

/** Puts in the worktree what the checkout has of the change: the branch as it stands, committed or not. */
async function overlay(root: string, tree: string, changes: readonly BranchChange[]): Promise<void> {
  for (const { status, path: file, from } of changes) {
    if (from !== undefined) await fs.promises.rm(path.join(tree, from), { force: true });
    if (status === 'D') {
      await fs.promises.rm(path.join(tree, file), { force: true });
      continue;
    }
    const source = path.join(root, file);
    if ((await fs.promises.lstat(source)).isDirectory()) continue; // a submodule
    await fs.promises.mkdir(path.dirname(path.join(tree, file)), { recursive: true });
    await fs.promises.rm(path.join(tree, file), { force: true });
    await fs.promises.cp(source, path.join(tree, file), { verbatimSymlinks: true });
  }
}

/** Gives back to the code, not to the tests, what it was at the base. */
async function rewind(deps: RedProofDeps, tree: string, commit: string, changes: readonly BranchChange[]): Promise<void> {
  const code = changes.filter((change) => !isTestMaterial(change.path));
  const added = code.filter((change) => change.status === 'A' || change.status === 'R' || change.status === 'C');
  for (const { path: file } of added) await fs.promises.rm(path.join(tree, file), { force: true });
  const back = code.flatMap(({ status, path: file, from }) => (status === 'A' ? [] : [from ?? file]));
  if (back.length) await must(deps, ['--literal-pathspecs', 'checkout', commit, '--', ...back], tree);
}

/** Links the installed packages of the checkout into the worktree; answers the links, to take away before it goes. */
async function borrow(root: string, tree: string, tests: readonly string[]): Promise<string[]> {
  const folders = new Set(['.']);
  for (const test of tests) {
    for (let folder = path.dirname(test); folder !== '.'; folder = path.dirname(folder)) folders.add(folder);
  }
  const links: string[] = [];
  for (const folder of folders) {
    for (const name of BORROWED) {
      const source = path.join(root, folder, name);
      const link = path.join(tree, folder, name);
      if (!fs.existsSync(source) || fs.existsSync(link) || !fs.existsSync(path.dirname(link))) continue;
      await fs.promises.symlink(source, link, 'junction');
      links.push(link);
    }
  }
  return links;
}

interface Proof {
  read: BranchRead;
  command: string;
  context: ProofContext;
  onKill: (kill: () => void) => void;
}

async function runOn(deps: RedProofDeps, tree: string, { command, context, onKill }: Proof) {
  const result = await runOwnOutput(deps.run, { cwd: tree, env: context.env, launch: context.launch, timeoutMs: RUN_MS, onKill }, command);
  const output = stripVTControlCharacters(`${result.stdout}\n${result.stderr}`).trim().split('\n').slice(-OUTPUT_LINES).join('\n');
  return { ...result, output };
}

/** Why a run says nothing about the tests; null when it does. */
function unusable({ timedOut, cancelled, started, code }: Awaited<ReturnType<typeof runOn>>): string | null {
  if (cancelled) return 'The run was stopped.';
  if (timedOut) return `The command did not end within ${RUN_MS / 60_000} minutes.`;
  return !started || NOT_RUN.has(code) ? 'The shell could not run the command.' : null;
}

const cannot = (reason: string, output = ''): RedProofResult => ({ outcome: 'cannot-check', reason, output });

async function compare(deps: RedProofDeps, tree: string, proof: Proof): Promise<RedProofResult> {
  const now = await runOn(deps, tree, proof);
  if (unusable(now) || now.code !== 0) return cannot(unusable(now) ?? 'The command fails with the code of the branch too, in a fresh worktree.', now.output);
  await rewind(deps, tree, proof.read.report.base.commit, proof.read.changes);
  const before = await runOn(deps, tree, proof);
  const why = unusable(before);
  if (why) return cannot(why, before.output);
  if (before.code === 0) return { outcome: 'passed-before', reason: 'The tests pass on the code of before: they prove nothing about this change.', output: before.output };
  return { outcome: 'failed-before', reason: 'The tests pass now and fail on the code of before. Read the end of the output: a missing import counts as a failure too.', output: before.output };
}

export async function proveRed(deps: RedProofDeps, proof: Proof): Promise<RedProofResult> {
  const { root, report, changes } = proof.read;
  const folder = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'axiboard-red-'));
  const tree = path.join(folder, 'tree');
  let links: string[] = [];
  try {
    await must(deps, ['-c', 'core.hooksPath=/dev/null', 'worktree', 'add', '--detach', tree, report.base.commit], root);
    await overlay(root, tree, changes);
    links = await borrow(root, tree, report.testFiles);
    return await compare(deps, tree, proof);
  } finally {
    // The links first: removing the worktree must never reach what they point at.
    for (const link of links) await fs.promises.rm(link, { force: true });
    await deps.git(['worktree', 'remove', '--force', tree], root);
    await fs.promises.rm(folder, { recursive: true, force: true });
  }
}
