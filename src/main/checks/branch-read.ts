// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Reads what a branch changed, from its base to the files on disk, committed or not. It runs in a worker
// (workers/branch-check.ts): git is run one command after the other.
import { DEFAULT_BASES, measuresFrom } from '../../common/checks/default-bases';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { BranchChange, BranchReport } from '../../common/ipc/agents-checks-api';
import { branchRisks, removedTestsOf, type BranchFacts } from '../../common/checks/branch-risks';
import { parsePatch, weakenings, type PatchedFile } from '../../common/checks/weakened';
import { isTestFile } from '../../common/factory/test-files';
import { fieldsOf } from '../../common/unknown-values';

/** A branch report with what the proof of the red needs besides: the root of the checkout and every change. */
export interface BranchRead {
  root: string;
  report: BranchReport;
  changes: BranchChange[];
}

/** Runs git and answers what it printed; throws when it failed. */
export type ReadGit = (args: string[], cwd: string) => string;

const GIT_TIMEOUT_MS = 20_000;
const MAX_OUTPUT = 32 * 1024 * 1024;
const MOST_PATHS = 400;
const MOST_UNTRACKED_BYTES = 512 * 1024;
const PLAIN = ['-c', 'core.quotePath=false', '-c', 'core.fsmonitor=false', '-c', 'diff.noprefix=false', '-c', 'diff.mnemonicPrefix=false', '--literal-pathspecs'];
// The prefixes are said, as the configuration of a repository may change them and the paths are read from them.
const DIFF = ['diff', '--no-ext-diff', '--no-textconv', '--no-color', '--src-prefix=a/', '--dst-prefix=b/', '-M'];
/** The extensions of the files whose lines are read: code and the configuration of the checks. */
const CODE_EXTENSIONS: ReadonlySet<string> = new Set('js jsx mjs cjs ts tsx mts cts py go rs java kt kts swift rb php cs c cc cpp h hpp scala dart vue svelte json toml cfg ini yml yaml c8rc nycrc coveragerc'.split(' '));
const isRead = (file: string): boolean => CODE_EXTENSIONS.has(file.slice(file.lastIndexOf('.') + 1).toLowerCase());
const PACKAGE_FIELDS = { dependencies: ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies', 'overrides', 'resolutions'], scripts: ['scripts'], version: ['version'] } as const;

export const readGit: ReadGit = (args, cwd) =>
  // eslint-disable-next-line sonarjs/no-os-command-from-path -- the user's own Git, as everywhere in the app
  execFileSync('git', [...PLAIN, ...args], { cwd, encoding: 'utf8', timeout: GIT_TIMEOUT_MS, maxBuffer: MAX_OUTPUT, stdio: ['ignore', 'pipe', 'ignore'], env: { ...process.env, GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0', LC_ALL: 'C' } });

function attempt(git: ReadGit, args: string[], cwd: string): string | null {
  try {
    return git(args, cwd);
  } catch {
    return null;
  }
}

export const NO_BASE = 'This branch has no main branch to be compared with.';

/** Where the branch left the main line: of the places each main branch says, the latest one. */
function baseOf(git: ReadGit, root: string): { ref: string; commit: string } {
  const current = attempt(git, ['rev-parse', '--abbrev-ref', 'HEAD'], root)?.trim() ?? '';
  let best: { ref: string; commit: string } | null = null;
  for (const ref of DEFAULT_BASES) {
    const commit = attempt(git, ['merge-base', 'HEAD', ref], root)?.trim();
    if (!commit || !measuresFrom(ref, commit, { current, commit: '' })) continue;
    if (!best || attempt(git, ['merge-base', '--is-ancestor', best.commit, commit], root) !== null) best = { ref, commit };
  }
  if (!best) throw new Error(NO_BASE);
  return best;
}

/** One record of `git diff --raw -z`: the modes and the status, then one path, or two for a rename. */
function rawRecord(header: string, paths: readonly string[]): { change: BranchChange; isModeChange: boolean; used: number } {
  const [before = '', after = '', , , code = ''] = header.slice(1).split(' ');
  const status = code.charAt(0);
  const [first = '', second = first] = paths;
  const isModeChange = before !== after && ![before, after].includes('000000');
  if (status === 'R' || status === 'C') return { change: { status, path: second, from: first }, isModeChange, used: 3 };
  return { change: { status, path: first }, isModeChange, used: 2 };
}

function trackedChanges(raw: string): { changes: BranchChange[]; modes: string[] } {
  const parts = raw.split('\0');
  const changes: BranchChange[] = [];
  const modes: string[] = [];
  let at = 0;
  while (at + 1 < parts.length) {
    const { change, isModeChange, used } = rawRecord(String(parts[at]), parts.slice(at + 1, at + 3));
    changes.push(change);
    if (isModeChange) modes.push(change.path);
    at += used;
  }
  return { changes, modes };
}

/** A new file git does not know yet, as a patch would tell it; `isSkipped` when it is too large to read. */
function untrackedFile(root: string, file: string): PatchedFile & { isSkipped: boolean } {
  let added: string[] = [];
  let isSkipped = false;
  try {
    const full = path.join(root, file);
    const stat = fs.lstatSync(full);
    isSkipped = stat.isFile() && stat.size > MOST_UNTRACKED_BYTES;
    if (stat.isFile() && !isSkipped) added = fs.readFileSync(full, 'utf8').split('\n');
  } catch {
    // Gone since it was listed: it has no lines.
  }
  return { path: file, added, removed: [], isSkipped };
}

function parsed(text: string | null): Record<string, unknown> {
  try {
    return fieldsOf(JSON.parse(text ?? '{}') as unknown);
  } catch {
    return {};
  }
}

/** Which package.json files changed their dependencies, scripts or version. */
function packageFacts(git: ReadGit, root: string, commit: string, changes: readonly BranchChange[]): Omit<BranchFacts, 'modes'> {
  const facts: Omit<BranchFacts, 'modes'> = { dependencies: [], scripts: [], version: [] };
  for (const { status, path: file, from } of changes) {
    if (path.posix.basename(file) !== 'package.json') continue;
    const isNew = status === 'A';
    const before = parsed(isNew ? null : attempt(git, ['show', `${commit}:${from ?? file}`], root));
    const after = parsed(status === 'D' ? null : textOf(path.join(root, file)));
    // The first version of a new package is no change of a version.
    for (const kind of isNew ? (['dependencies', 'scripts'] as const) : (['dependencies', 'scripts', 'version'] as const)) {
      if (PACKAGE_FIELDS[kind].some((field) => JSON.stringify(before[field]) !== JSON.stringify(after[field]))) facts[kind].push(file);
    }
  }
  return facts;
}

function textOf(file: string): string | null {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}

/** The lines that changed in the files of code and configuration; `isPartial` when they are too many to read. */
function patched(git: ReadGit, root: string, commit: string, changes: readonly BranchChange[]): { files: PatchedFile[]; isPartial: boolean } {
  const wanted = changes.filter((change) => change.status !== 'D' && isRead(change.path));
  const paths = wanted.slice(0, MOST_PATHS).flatMap(({ path: file, from }) => (from === undefined ? [file] : [from, file]));
  if (!paths.length) return { files: [], isPartial: false };
  const patch = attempt(git, [...DIFF, '-U0', commit, '--', ...paths], root);
  return { files: patch === null ? [] : parsePatch(patch), isPartial: patch === null || wanted.length > MOST_PATHS };
}

export function readBranch(folder: string, git: ReadGit = readGit): BranchRead {
  const root = attempt(git, ['rev-parse', '--show-toplevel'], folder)?.trim();
  if (!root) throw new Error('This session does not work in a git repository.');
  const base = baseOf(git, root);
  const tracked = trackedChanges(git([...DIFF, '--raw', '-z', '--ignore-submodules=none', base.commit, '--'], root));
  const untracked = git(['ls-files', '--others', '--exclude-standard', '-z'], root).split('\0').filter(Boolean);
  const changes = [...tracked.changes, ...untracked.map((file) => ({ status: 'A', path: file }))];
  const lines = patched(git, root, base.commit, tracked.changes);
  const readable = untracked.filter(isRead);
  const fresh = readable.slice(0, MOST_PATHS).map((file) => untrackedFile(root, file));
  const report: BranchReport = {
    base: { ref: base.ref, commit: base.commit.slice(0, 8) },
    risks: branchRisks(changes, { ...packageFacts(git, root, base.commit, changes), modes: tracked.modes }),
    weakened: weakenings([...lines.files, ...fresh]),
    removedTests: removedTestsOf(changes),
    testFiles: changes.filter((change) => change.status !== 'D' && isTestFile(change.path)).map((change) => change.path),
    isPartial: lines.isPartial || readable.length > MOST_PATHS || fresh.some((file) => file.isSkipped),
  };
  return { root, report, changes };
}
