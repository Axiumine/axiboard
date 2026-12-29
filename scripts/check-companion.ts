#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
/*
 * The checks of companion/ (Axiboard Mobile and Axiboard Remote), an app of its own: its packages, its ESLint, its
 * tests. scripts/hooks.ts runs it.
 *
 *   node scripts/check-companion.ts        what the pre-push hook runs: its typechecks and its lint, when the pushed
 *                                          commits change it or shared/, the modules both apps use. git gives the hook
 *                                          one line per ref: <local ref> <local sha> <remote ref> <remote sha>.
 *                                          With --no-lint, the typechecks alone (AXIBOARD_SKIP_SLOW_CHECKS, hooks.ts)
 *   node scripts/check-companion.ts --all  what `npm run check` runs: the same and the tests, whatever changed
 *
 * Without its packages (`npm ci` in companion/) it checks nothing and says so: whoever works on the desktop app alone
 * does not need them. The release always checks it (.github/workflows/release.yml).
 *
 * Exit 0: all passed, or nothing to check. 1: a check failed.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const NO_COMMIT = /^0+$/;
const REACHES = /^(?:companion|shared)\//;
const TYPECHECKS = ['typecheck', 'desktop:typecheck'] as const;

interface Context {
  readonly root: string;
  /** What git gave the hook on its standard input. */
  readonly refs: () => string;
  readonly write: (text: string) => void;
}

const DEFAULTS: Context = {
  root: ROOT,
  refs: () => readFileSync(0, 'utf8'),
  write: (text) => {
    process.stdout.write(text);
  },
};

// eslint-disable-next-line sonarjs/no-os-command-from-path -- git from the PATH, as every hook
const git = (root: string, args: readonly string[]): string => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });

/** The files the pushed commits change: against what the remote has or, for a new branch, against origin/main. */
function changedFiles(root: string, local: string, remote: string): string[] {
  const ranges = [...(NO_COMMIT.test(remote) ? [] : [`${remote}..${local}`]), `origin/main...${local}`];
  for (const range of ranges) {
    try {
      return git(root, ['diff', '--name-only', range]).split('\n');
    } catch {
      // That commit, or that branch, is not here.
    }
  }
  return git(root, ['ls-tree', '-r', '--name-only', local]).split('\n');
}

/** Whether the refs being pushed change a file whose path `pattern` takes. A deleted branch changes nothing. */
function reaches(root: string, refs: string, pattern: Pick<RegExp, 'test'>): boolean {
  return refs.split('\n').some((line) => {
    const [, local = '', , remote = ''] = line.split(' ');
    if (local === '' || NO_COMMIT.test(local)) return false;
    return changedFiles(root, local, remote).some((file) => pattern.test(file));
  });
}

/** Whether the refs being pushed change companion/ or shared/. */
const reachesCompanion = (root: string, refs: string): boolean => reaches(root, refs, REACHES);

/** Runs npm's `names` in `companion`, up to the first that fails: that one's name and what it wrote, or null. */
function firstFailure(companion: string, names: readonly string[]): string | null {
  for (const name of names) {
    // eslint-disable-next-line sonarjs/no-os-command-from-path -- npm from the PATH, as every hook
    const run = spawnSync('npm', ['run', '--silent', name], { cwd: companion, encoding: 'utf8', shell: process.platform === 'win32' });
    const said = `${run.stdout}${run.stderr}`.trimEnd();
    if (run.status !== 0) return `${said}\ncompanion/: npm run ${name} failed.\n`;
  }
  return null;
}

/** Whether the packages of companion/ and of its desktop/ are installed. */
const installed = (companion: string): boolean => ['.', 'desktop'].every((folder) => existsSync(join(companion, folder, 'node_modules')));

function main(argv: readonly string[], context: Partial<Context> = {}): number {
  const { root, refs, write } = { ...DEFAULTS, ...context };
  const all = argv.includes('--all');
  if (!all && !reachesCompanion(root, refs())) return 0;
  const companion = join(root, 'companion');
  if (!installed(companion)) {
    write('companion/ is not checked here: run npm ci and npm run desktop:install in it first. The release checks it.\n');
    return 0;
  }
  const lint = argv.includes('--no-lint') ? [] : ['lint'];
  const failure = firstFailure(companion, [...TYPECHECKS, ...lint, ...(all ? ['test'] : [])]);
  if (failure !== null) write(failure);
  return failure === null ? 0 : 1;
}

export { changedFiles, main, reaches, reachesCompanion };

const entry = process.argv.at(1);
if (entry !== undefined && realpathSync(entry) === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
