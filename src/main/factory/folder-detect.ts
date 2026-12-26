// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the factory finds out about a repository folder by itself, so that nothing has to be set: the command that runs its
// checks (read from the files of the repository, never run), whether it has submodules, and the folder as the factory uses it
// (the user's setting where there is one, what was found where the setting is empty). The base branch is found with git, by
// the git operations (git-branch.ts defaultBranch); it comes in here as a function.
import fs from 'node:fs';
import path from 'node:path';
import { builtInProtectedPaths, repositoryProtectedDirs, repositoryProtectedPaths } from '../../common/factory/protected-paths';
import { defaultFolderSettings } from '../../common/factory/settings';
import type { FolderSettings, FolderView } from '../../common/factory/types';

/** What `npm init` writes as the test script: a script that does nothing but fail. */
const NPM_PLACEHOLDER = /no test specified/;
const MAKE_TEST_TARGET = /^test\s*:/m;
const PYTEST_WORD = /pytest/;

/** The text of a file of the folder, or null when it is not there or cannot be read. */
function textOf(dir: string, name: string): string | null {
  try {
    return fs.readFileSync(path.join(dir, name), 'utf8');
  } catch {
    return null;
  }
}

/** The package manager of a package.json folder, by its lockfile; npm when there is none. */
function packageManagerOf(dir: string): string {
  if (fs.existsSync(path.join(dir, 'pnpm-lock.yaml'))) return 'pnpm';
  if (fs.existsSync(path.join(dir, 'yarn.lock'))) return 'yarn';
  return 'npm';
}

/** `npm test` (or pnpm's, or yarn's) when package.json has a test script that is not the placeholder of `npm init`. */
function nodeCheck(dir: string): string | null {
  const text = textOf(dir, 'package.json');
  if (text === null) return null;
  try {
    const { scripts } = JSON.parse(text) as { scripts?: { test?: unknown } };
    const script = scripts?.test;
    return typeof script === 'string' && script.trim() !== '' && !NPM_PLACEHOLDER.test(script) ? `${packageManagerOf(dir)} test` : null;
  } catch {
    return null;
  }
}

/** pytest, when the folder configures it (pytest.ini, or the word in pyproject.toml or setup.cfg). */
function pythonCheck(dir: string): string | null {
  if (fs.existsSync(path.join(dir, 'pytest.ini'))) return 'pytest';
  const configured = ['pyproject.toml', 'setup.cfg'].some((name) => PYTEST_WORD.test(textOf(dir, name) ?? ''));
  return configured ? 'pytest' : null;
}

/** `make test`, when the Makefile has a test target. */
function makeCheck(dir: string): string | null {
  return MAKE_TEST_TARGET.test(textOf(dir, 'Makefile') ?? '') ? 'make test' : null;
}

/** The first of the file-based checks to apply, in the order a project of that kind is most likely to mean it. */
const CHECKS: readonly ((dir: string) => string | null)[] = [
  nodeCheck,
  (dir) => (fs.existsSync(path.join(dir, 'Cargo.toml')) ? 'cargo test' : null),
  (dir) => (fs.existsSync(path.join(dir, 'go.mod')) ? 'go test ./...' : null),
  pythonCheck,
  makeCheck,
];

/** The command that runs the tests of the repository at `dir`, or '' when its files say none. */
function detectCheckCommand(dir: string): string {
  for (const check of CHECKS) {
    const found = check(dir);
    if (found !== null) return found;
  }
  return '';
}

/** Whether the repository at `dir` has submodules. */
function hasSubmodules(dir: string): boolean {
  return fs.existsSync(path.join(dir, '.gitmodules'));
}

/** The check command a folder runs: the one that is set, else the one found in the repository. */
function effectiveCheck(configured: string, dir: string): { command: string; auto: boolean } {
  return configured.trim() === '' ? { command: detectCheckCommand(dir), auto: true } : { command: configured.trim(), auto: false };
}

/** The names of the files of a folder of the repository (paths from its root; none when it cannot be read). */
function namesIn(dir: string, folder: string): string[] {
  try {
    return fs.readdirSync(path.join(dir, folder)).map((name) => (folder === '' ? name : `${folder}/${name}`));
  } catch {
    return [];
  }
}

/** What is protected in the folder whatever anyone sets: the built-in paths and the repository's own files that it has (as the checkout shows them; the gate reads the base commit). */
function protectedIn(dir: string): string[] {
  return [...builtInProtectedPaths(), ...repositoryProtectedPaths(repositoryProtectedDirs().flatMap((folder) => namesIn(dir, folder)))];
}

/** The folder as the factory uses it: what is set, and what was found where nothing is. `baseOf` finds the base branch (git). */
async function resolveFolder(dir: string, saved: FolderSettings | undefined, baseOf: (dir: string) => Promise<string>): Promise<FolderView> {
  const settings = { ...defaultFolderSettings(), ...saved };
  const check = effectiveCheck(settings.checkCommand, dir);
  const baseAuto = settings.baseBranch === '';
  return {
    path: dir,
    baseBranch: baseAuto ? await baseOf(dir) : settings.baseBranch,
    baseAuto,
    checkCommand: check.command,
    checkAuto: check.auto,
    submodules: hasSubmodules(dir),
    builtInPaths: protectedIn(dir),
    reviewSwitches: true,
    screenshots: true,
  };
}

export { detectCheckCommand, effectiveCheck, hasSubmodules, resolveFolder };
