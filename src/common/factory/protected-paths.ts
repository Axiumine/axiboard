// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The paths a job may not change. Two lists, so that no project sees what only one repository means:
//   - the built-in list: what judges a branch and what keeps the rules in any repository (CI, hooks, the agents' own folders,
//     the configuration of the checking tools, the files that define the check command). It always applies.
//   - the repository's own: files that only some repositories have (Axiboard's own gates, its protocol file). Each is protected
//     where the repository has the file at its base, which the gate reads from the base commit and never from the branch (a
//     branch cannot drop a protection by deleting the file it protects). When the base cannot be read, all of them apply.
// Pure: no I/O. The folder's own list (the user's) is added to both by effectiveProtectedPaths (settings.ts).
import { matchesGlob } from './escalation';

const BUILT_IN: readonly string[] = [
  '.githooks/**',
  '.github/**',
  '.claude/**',
  '.codex/**',
  'eslint-suppressions.json',
  // What judges a branch and what keeps the rules: the builder may not weaken them to pass. The tools' own files are
  // protected at any depth (a monorepo has them in every package), and so are the files that define the check commands
  // the factory finds by itself (make test, pytest, cargo test): a Makefile's test target or a pytest option could be
  // made to pass nothing. The manifests of those ecosystems escalate to a person instead (escalation.ts).
  '.cbmignore',
  // The Preload file that sessions source: it is normally untracked or excluded from git, so the base commit never lists it and
  // a rule read from the base would miss it. A branch may not add it to the repository, whatever the repository has at its base.
  'local.sh',
  '**/tsconfig*.json',
  '**/eslint.config.*',
  '**/.eslintrc*',
  '**/vitest.config.*',
  '**/jest.config.*',
  '**/.c8rc.json',
  '**/knip.json',
  '**/.dependency-cruiser.cjs',
  '**/Makefile',
  '**/GNUmakefile',
  '**/makefile',
  '**/pytest.ini',
  '**/tox.ini',
  '**/setup.cfg',
  '**/conftest.py',
  '**/.cargo/**',
];

/** A file that only some repositories have: the folder it is in ('' is the root of the repository) and its name (a glob). */
const REPOSITORY_FILES: readonly { dir: string; name: string }[] = [
  { dir: '', name: '.*-baseline.json' },
  { dir: 'scripts', name: 'hooks.ts' },
  { dir: 'scripts', name: 'third-party-extra.js' },
  { dir: 'shared/src', name: 'remote-protocol.ts' },
];

const globOf = ({ dir, name }: { dir: string; name: string }): string => (dir === '' ? name : `${dir}/${name}`);

/** The paths every repository protects, always. */
function builtInProtectedPaths(): string[] {
  return [...BUILT_IN];
}

/** The folders of the repository (relative to its root, '' for the root) in which its own protected files are looked for. */
function repositoryProtectedDirs(): string[] {
  return [...new Set(REPOSITORY_FILES.map(({ dir }) => dir))];
}

/** The repository's own protected paths whose file is in `listing` (the names of the files, relative to the root). */
function repositoryProtectedPaths(listing: readonly string[]): string[] {
  return REPOSITORY_FILES.map(globOf).filter((glob) => listing.some((name) => matchesGlob(name, glob)));
}

/** Every repository path, for when the repository cannot be read: nothing is protected less than before. */
function allRepositoryProtectedPaths(): string[] {
  return REPOSITORY_FILES.map(globOf);
}

/** What the lists held before they were split: a folder's saved list may hold copies of them, which are not the user's own. */
const COPIED: ReadonlySet<string> = new Set([...BUILT_IN, ...REPOSITORY_FILES.map(globOf)]);

/** The user's own paths in a saved list: the built-in ones and the repository's, which earlier builds copied into it, are left out. */
function ownProtectedPaths(saved: readonly string[]): string[] {
  return saved.filter((path) => !COPIED.has(path));
}

export { allRepositoryProtectedPaths, builtInProtectedPaths, ownProtectedPaths, repositoryProtectedDirs, repositoryProtectedPaths };
