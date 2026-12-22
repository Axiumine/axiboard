// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a branch changed that a person must look at: files under the folder's
// protected paths, and the rules every job escalates on whatever the approver says.
import { isSecretName } from './secret-files';
import { isTestFile } from './test-files';
import type { FolderSettings } from './types';

/**
 * A line of `git diff --name-status`: the status letter(s) and the path (the new one for a rename or a copy, which
 * also carries `from`, the one it came from). Every check below looks at both paths.
 */
interface Change {
  status: string;
  path: string;
  from?: string;
}

/** The paths a change touches: where the file is now, and where it came from. */
const pathsOf = (change: Change): string[] => (change.from === undefined ? [change.path] : [change.path, change.from]);

/** Whether a name (one path segment) matches a pattern in which * is any run of characters. */
function segmentMatches(name: string, pattern: string): boolean {
  let n = 0;
  let p = 0;
  let star = -1;
  let mark = 0;
  while (n < name.length) {
    if (pattern.charAt(p) === '*') {
      star = p++;
      mark = n;
    } else if (pattern.charAt(p) === name.charAt(n)) {
      n++;
      p++;
    } else if (star >= 0) {
      p = star + 1;
      n = ++mark;
    } else {
      return false;
    }
  }
  while (pattern.charAt(p) === '*') p++;
  return p === pattern.length;
}

function partsMatch(path: readonly string[], glob: readonly string[]): boolean {
  const head = glob.at(0);
  if (head === undefined) return path.length === 0;
  const restGlob = glob.slice(1);
  if (head === '**') {
    // Any number of segments, none included.
    for (let skip = 0; skip <= path.length; skip++) {
      if (partsMatch(path.slice(skip), restGlob)) return true;
    }
    return false;
  }
  const first = path.at(0);
  return first !== undefined && segmentMatches(first, head) && partsMatch(path.slice(1), restGlob);
}

/**
 * Whether a path matches a glob: * is any run of characters inside one segment,
 * a segment of ** is any number of segments, anything else is literal (a dot too,
 * at the start of a name as anywhere: .* matches .a and not a).
 */
function matchesGlob(path: string, glob: string): boolean {
  return partsMatch(path.split('/'), glob.split('/'));
}

/**
 * The files under `globs` that a branch touched, each once: changed, removed or added (a new file under a protected path
 * is a change to it), and a rename or copy counts at both its old and its new path.
 */
function protectedChanges(changes: readonly Change[], globs: readonly string[]): string[] {
  const hits = changes
    .flatMap(pathsOf)
    .filter((path) => globs.some((glob) => matchesGlob(path, glob)));
  return [...new Set(hits)];
}

/** What the engine read besides the changed paths: package.json facts, and whether a submodule moved to another commit. */
interface Facts {
  dependencies: boolean;
  scripts: boolean;
  version?: boolean;
  /** The sharedRef field of a package.json changed. */
  sharedRef?: boolean;
  /** The commit a submodule points to changed. */
  submodules?: boolean;
}

interface Rule {
  reason: string;
  matches: (path: string) => boolean;
  /** The fact that triggers the rule by itself. */
  flag?: 'dependencies' | 'version' | 'sharedRef' | 'submodules';
  /** A rule about the change as a whole, not about one path. */
  together?: (changes: readonly Change[]) => boolean;
}

const underOf = (changes: readonly Change[], folder: string): boolean =>
  changes.some((change) => pathsOf(change).some((path) => matchesGlob(path, `${folder}/**`)));

const byGlobs =
  (...globs: string[]) =>
  (path: string): boolean =>
    globs.some((glob) => matchesGlob(path, glob));

/** The lock files of the ecosystems the factory knows: a change to one is a change of the dependencies. */
const LOCK_FILES: readonly string[] = [
  'package-lock.json',
  'npm-shrinkwrap.json',
  'yarn.lock',
  'pnpm-lock.yaml',
  'bun.lock',
  'bun.lockb',
  'Cargo.lock',
  'go.sum',
  'poetry.lock',
  'Gemfile.lock',
  'composer.lock',
];

const nameOf = (path: string): string => path.slice(path.lastIndexOf('/') + 1);
const isLockFile = (path: string): boolean => LOCK_FILES.includes(nameOf(path));
const isSecretPath = (path: string): boolean => isSecretName(nameOf(path));

const SENSITIVE_WORDS: ReadonlySet<string> = new Set([
  'auth',
  'login',
  'payment',
  'billing',
  'permission',
  'credential',
  'secret',
  'authentication',
  'authorization',
  'oauth',
  'token',
  'jwt',
  'password',
  'passwd',
  'keychain',
]);
// `session` is left out on purpose: it names the agent sessions of an app such as this one, in a third of its files.

/** The words of a path: split at what is not a letter or a digit and at the humps of camelCase and PascalCase (AuthProvider, remoteAuth, OAuthToken), in lower case. */
function wordsOf(path: string): string[] {
  return path
    .replace(/(?<=[a-z0-9])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])/g, ' ')
    .toLowerCase()
    .split(/[^a-z0-9]+/);
}

/** A segment names a sensitive area when one of its words does: auth, auth-guard.ts, secrets, LoginForm.tsx. */
function isSensitive(path: string): boolean {
  return wordsOf(path)
    .some((word) => SENSITIVE_WORDS.has(word) || SENSITIVE_WORDS.has(word.replace(/s$/, '')));
}

// In the order the reasons are reported.
const RULES: readonly Rule[] = [
  { reason: 'CI or workflow files changed.', matches: byGlobs('.github/**') },
  { reason: 'The git hooks changed.', matches: byGlobs('.githooks/**') },
  {
    reason: 'Dependencies changed.',
    flag: 'dependencies',
    matches: byGlobs(
      ...LOCK_FILES.map((name) => `**/${name}`),
      // The manifests of the other ecosystems: a library does not commit its lock file, and Maven and Gradle have none.
      '**/requirements*.txt',
      '**/Pipfile',
      '**/pyproject.toml',
      '**/setup.py',
      '**/Cargo.toml',
      '**/go.mod',
      '**/pom.xml',
      '**/build.gradle',
      '**/build.gradle.kts',
      '**/Gemfile',
      '**/composer.json',
    ),
  },
  {
    reason: 'The package manager or submodule configuration changed (.npmrc, .yarnrc, .gitmodules).',
    matches: byGlobs('**/.npmrc', '**/.yarnrc', '**/.yarnrc.yml', '**/.pnpmfile.cjs', '**/.gitmodules'),
  },
  {
    reason: 'A database migration changed.',
    matches: byGlobs('**/migrations/**', '**/*.sql'),
  },
  {
    reason: 'The remote protocol changed.',
    matches: byGlobs('shared/src/remote-protocol.ts'),
  },
  {
    reason: 'The shared modules (shared/) changed: both apps use them.',
    matches: (path) => path !== 'shared/src/remote-protocol.ts' && matchesGlob(path, 'shared/**'),
  },
  {
    reason: 'The change touches shared/ and companion/ together.',
    matches: () => false,
    together: (changes) => underOf(changes, 'shared') && underOf(changes, 'companion'),
  },
  { reason: 'The pin of shared/ (sharedRef) changes.', flag: 'sharedRef', matches: () => false },
  { reason: 'A submodule moves to another commit.', flag: 'submodules', matches: () => false },
  {
    reason: 'Deploy or hosting configuration changed.',
    matches: byGlobs(
      '**/Dockerfile',
      '**/Dockerfile.*',
      '**/docker-compose*.yml',
      '**/docker-compose*.yaml',
      '**/fly.toml',
      '**/vercel.json',
      '**/netlify.toml',
      '**/deploy/**',
    ),
  },
  {
    reason: 'A signing script changed.',
    matches: byGlobs('scripts/sign*'),
  },
  {
    reason: 'The version of package.json changed (a release).',
    flag: 'version',
    matches: () => false,
  },
  {
    reason: 'A quality baseline or lint suppression file changed.',
    matches: byGlobs('**/.*-baseline.json', '**/eslint-suppressions.json'),
  },
  {
    reason: 'The licence changed.',
    matches: byGlobs('LICENSE', 'scripts/third-party-extra.js'),
  },
  {
    reason:
      'A security-sensitive path changed (auth, login, payment, billing, permissions, credentials, secrets).',
    matches: isSensitive,
  },
  // The reviewers do not get the content of these (change-list.ts), so a person looks.
  { reason: 'A file that may hold secrets changed (.env, keys, certificates, credentials).', matches: isSecretPath },
];

/** The most removed test files a reason names. */
const NAMED_TESTS = 5;

/** The test files a branch deleted, or renamed to a path that is no test: nothing runs what they checked any more. */
function removedTests(changes: readonly Change[]): string[] {
  return changes.flatMap(({ status, path, from }) => {
    if (status === 'D' && isTestFile(path)) return [path];
    return status === 'R' && from !== undefined && isTestFile(from) && !isTestFile(path) ? [from] : [];
  });
}

/** The reason that names the removed tests, none when the folder does not ask or none was removed. */
function testReasons(changes: readonly Change[], folder: Pick<FolderSettings, 'askOnTestRemoval'>): string[] {
  const removed = folder.askOnTestRemoval === false ? [] : removedTests(changes);
  if (removed.length === 0) return [];
  const more = removed.length > NAMED_TESTS ? ` and ${removed.length - NAMED_TESTS} more` : '';
  return [`Test files were removed (${removed.slice(0, NAMED_TESTS).join(', ')}${more}).`];
}

/** The reasons a job must go to a person whatever the approver says, each once, in a fixed order. */
function mandatoryEscalations(changes: readonly Change[], pkg: Facts, folder: Pick<FolderSettings, 'askOnTestRemoval'> = {}): string[] {
  const reasons = RULES.filter(
    (rule) =>
      (rule.flag !== undefined && pkg[rule.flag] === true) ||
      rule.together?.(changes) === true ||
      changes.some((change) => pathsOf(change).some(rule.matches)),
  ).map((rule) => rule.reason);
  return [...reasons, ...testReasons(changes, folder)];
}

export { matchesGlob, protectedChanges, mandatoryEscalations, pathsOf, isLockFile, isSecretPath };
