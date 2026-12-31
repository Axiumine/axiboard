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
import { codeOf } from '../../common/unknown-values';
import { detectCheckCommand } from '../factory/folder-detect';
import { runOwnOutput } from '../factory/gate';
import type { GitOutput } from '../factory/git-run';
import type { Launch, ShellResult, ShellRun } from '../shell-run';
import { quoteArgvForShell } from '../shell-profiles';
import { borrowPackages, CannotBorrow, removeLinks } from './borrow';
import type { BranchRead } from './branch-read';

const RUN_MS = 10 * 60_000;
const OUTPUT_LINES = 40;
/** The folders a proof makes in the temporary folder: `axiboard-red-<pid of the app>-…`. */
const PREFIX = 'axiboard-red-';
const NO_HOOKS = ['-c', 'core.hooksPath=/dev/null'];
/** The exit codes of a shell that did not find the command, or could not run it. */
const NOT_RUN = new Set([126, 127]);
/** Lines a runner prints when it ran nothing: node:test, mocha, Jest and Vitest, pytest. */
const NONE_RAN: readonly RegExp[] = [/^[#ℹ] pass 0$/, /^0 passing\b/, /^no tests? (?:files )?found\b/i, /\bno tests ran\b/];
/** A summary that counts skipped tests, in words that start it: Jest's and Vitest's `Tests`, pytest's line. */
const SKIPPED_SUMMARY = /^(?:tests:? |=+ )\d+ (?:skipped|todo)\b/i;
const SOME_RAN: readonly RegExp[] = [/^[#ℹ] (?:pass|fail) [1-9]/m, /\b[1-9]\d* (?:passed|passing|failed|failing)\b/];

/** Whether the output says that no test was run: every one skipped, or none found. */
export function ranNoTest(output: string): boolean {
  const text = stripVTControlCharacters(output);
  if (SOME_RAN.some((pattern) => pattern.test(text))) return false;
  return text.split('\n').some((line) => {
    const said = line.trim().split(/\s+/).join(' ');
    return SKIPPED_SUMMARY.test(said) || NONE_RAN.some((pattern) => pattern.test(said));
  });
}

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

export function planOf({ root, report }: BranchRead): RedProofPlan {
  const tests = report.testFiles;
  if (!tests.length) throw new Error('This branch has no new or changed test.');
  const whole = detectCheckCommand(root);
  if (!whole) throw new Error('The files of this project declare no test command.');
  // The command is read by `sh`, whatever the user's shell is (factory/gate.ts): the names are quoted for it.
  const some = narrowed(whole, quoteArgvForShell('sh', tests));
  return { commands: some ? [some, whole] : [whole], tests, base: `${report.base.ref} (${report.base.commit})` };
}

async function must(deps: RedProofDeps, args: string[], cwd: string): Promise<void> {
  const { code, stderr } = await deps.git(args, cwd);
  if (code !== 0) throw new Error(`git could not prepare the worktree: ${stderr.trim()}`);
}

/** Puts in the worktree what the checkout has of the change: the branch as it stands, committed or not. */
async function overlay(root: string, tree: string, changes: readonly BranchChange[]): Promise<void> {
  // All that is gone first: a folder may have become a file, or a file a folder. A removed submodule is a folder too.
  const gone = changes.flatMap(({ status, path: file, from }) => (status === 'D' ? [file] : (from ?? [])));
  for (const file of gone) await fs.promises.rm(path.join(tree, file), { recursive: true, force: true });
  for (const { status, path: file } of changes) {
    if (status === 'D') continue;
    const source = path.join(root, file);
    if ((await fs.promises.lstat(source)).isDirectory()) continue; // a submodule
    await fs.promises.mkdir(path.dirname(path.join(tree, file)), { recursive: true });
    await fs.promises.rm(path.join(tree, file), { recursive: true, force: true });
    await fs.promises.cp(source, path.join(tree, file), { verbatimSymlinks: true });
  }
}

/** Gives back to the code, not to the tests, what it was at the base. */
async function rewind(deps: RedProofDeps, tree: string, commit: string, changes: readonly BranchChange[]): Promise<void> {
  const code = changes.filter((change) => !isTestMaterial(change.path));
  const added = code.filter((change) => change.status === 'A' || change.status === 'R' || change.status === 'C');
  for (const { path: file } of added) await fs.promises.rm(path.join(tree, file), { force: true });
  const back = code.flatMap(({ status, path: file, from }) => (status === 'A' ? [] : [from ?? file]));
  if (back.length) await must(deps, [...NO_HOOKS, '--literal-pathspecs', 'checkout', commit, '--', ...back], tree);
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
  if (before.code !== 0) return { outcome: 'failed-before', reason: 'The tests pass now and fail on the code of before. Read the end of the output: a missing import counts as a failure too.', output: before.output };
  if (ranNoTest(`${before.stdout}\n${before.stderr}`)) return cannot('No test was run on the code of before: they are all skipped, or none was found.', before.output);
  return { outcome: 'passed-before', reason: 'The tests pass on the code of before: they prove nothing about this change.', output: before.output };
}

export async function proveRed(deps: RedProofDeps, proof: Proof): Promise<RedProofResult> {
  const { root, report, changes } = proof.read;
  const folder = await fs.promises.mkdtemp(path.join(os.tmpdir(), `${PREFIX}${process.pid}-`));
  const tree = path.join(folder, 'tree');
  let links: string[] = [];
  try {
    await must(deps, [...NO_HOOKS, 'worktree', 'add', '--detach', tree, report.base.commit], root);
    await overlay(root, tree, changes);
    links = await borrowPackages(root, tree, report.testFiles, proof.context.env.VIRTUAL_ENV);
    return await compare(deps, tree, proof);
  } catch (err) {
    if (err instanceof CannotBorrow) return cannot(err.message);
    throw err;
  } finally {
    // The links first: removing the worktree must never reach what they point at.
    await removeLinks(links);
    await deps.git(['worktree', 'remove', '--force', tree], root);
    await fs.promises.rm(folder, { recursive: true, force: true });
  }
}

/** The links under `folder`, none of them followed. */
async function linksUnder(folder: string): Promise<string[]> {
  const found: string[] = [];
  for (const entry of await fs.promises.readdir(folder, { withFileTypes: true }).catch(() => [])) {
    const at = path.join(folder, entry.name);
    if (entry.isSymbolicLink()) found.push(at);
    else if (entry.isDirectory()) found.push(...(await linksUnder(at)));
  }
  return found;
}

function isRunning(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    // Alive, and of another user: its worktree is not to be touched.
    return codeOf(err) === 'EPERM';
  }
}

/** Removes the worktrees of the proofs of an app that quit before they ended. */
export async function sweepRedProofs(git: RedProofDeps['git'], tmp = os.tmpdir(), isAlive: (pid: number) => boolean = isRunning): Promise<void> {
  for (const name of await fs.promises.readdir(tmp)) {
    const pid = name.startsWith(PREFIX) ? Number(name.slice(PREFIX.length).split('-')[0]) : 0;
    if (!Number.isInteger(pid) || pid <= 0 || isAlive(pid)) continue;
    const folder = path.join(tmp, name);
    const tree = path.join(folder, 'tree');
    await removeLinks(await linksUnder(folder));
    // Run from inside it: which repository it is of is not known otherwise.
    if (fs.existsSync(tree)) await git(['worktree', 'remove', '--force', tree], tree);
    await fs.promises.rm(folder, { recursive: true, force: true });
  }
}
