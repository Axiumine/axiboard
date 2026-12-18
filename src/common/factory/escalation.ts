// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a branch changed that a person must look at: files under the folder's
// protected paths, and the rules every job escalates on whatever the approver says.

/** A line of `git diff --name-status`: the status letter(s) and the path (the original one for a rename). */
interface Change {
  status: string;
  path: string;
}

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

/** The existing files under `globs` that a branch changed or removed: an added file is never one. */
function protectedChanges(changes: readonly Change[], globs: readonly string[]): string[] {
  const hits = changes
    .filter(
      (change) => !change.status.startsWith('A') && globs.some((glob) => matchesGlob(change.path, glob)),
    )
    .map((change) => change.path);
  return [...new Set(hits)];
}

interface Rule {
  reason: string;
  matches: (path: string) => boolean;
  /** The package.json fact that triggers the rule by itself. */
  flag?: 'dependencies';
}

const byGlobs =
  (...globs: string[]) =>
  (path: string): boolean =>
    globs.some((glob) => matchesGlob(path, glob));

const SENSITIVE_WORDS: ReadonlySet<string> = new Set([
  'auth',
  'login',
  'payment',
  'billing',
  'permission',
  'credential',
  'secret',
]);

/** A segment names a sensitive area when one of its words does: auth, auth-guard.ts, secrets. */
function isSensitive(path: string): boolean {
  return path
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .some((word) => SENSITIVE_WORDS.has(word) || SENSITIVE_WORDS.has(word.replace(/s$/, '')));
}

// In the order the reasons are reported.
const RULES: readonly Rule[] = [
  { reason: 'CI or workflow files changed.', matches: byGlobs('.github/**') },
  {
    reason: 'Dependencies changed.',
    flag: 'dependencies',
    matches: byGlobs(
      '**/package-lock.json',
      '**/npm-shrinkwrap.json',
      '**/yarn.lock',
      '**/pnpm-lock.yaml',
      '**/bun.lock',
      '**/bun.lockb',
      '**/Cargo.lock',
      '**/go.sum',
      '**/poetry.lock',
      '**/Gemfile.lock',
      '**/composer.lock',
    ),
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
];

/** The reasons a job must go to a person whatever the approver says, each once, in a fixed order. */
function mandatoryEscalations(
  changes: readonly Change[],
  pkg: { dependencies: boolean; scripts: boolean },
): string[] {
  return RULES.filter(
    (rule) =>
      (rule.flag !== undefined && pkg[rule.flag]) || changes.some((change) => rule.matches(change.path)),
  ).map((rule) => rule.reason);
}

export { matchesGlob, protectedChanges, mandatoryEscalations };
