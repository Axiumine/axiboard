#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
/*
 * Knip (unused files, exports, types and dependencies; dependencies imported but not listed): any finding fails,
 * whatever its age. There is no baseline. Many exports Knip would flag are reached by name (the IPC table, the
 * tests), so look before you delete one: an export reached by a path Knip does not follow says who reaches it in a
 * @public JSDoc comment, and a dependency used where Knip cannot see it is named in knip.json.
 *
 *   node scripts/check-knip.ts   (npm run knip)
 *
 * A finding is printed as `<file>::<kind>::<name>`. Exit 0: none. 1: some. 2: Knip failed.
 */
import { spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { byCodePoint, STDIO, type Io } from './gates/ratchet.ts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** The issue lists of Knip's JSON report that name one finding per entry. */
const KINDS = ['files', 'dependencies', 'devDependencies', 'optionalPeerDependencies', 'unlisted', 'binaries', 'unresolved', 'exports', 'types', 'enumMembers', 'namespaceMembers', 'catalog', 'catalogReferences', 'subpaths'] as const;

/** What to do with a finding. */
const HINT = 'Delete what nothing uses, take `export` off what only its own file uses, or mark an export Knip cannot follow `/** @public <who reaches it and how>. */`.';

interface Named {
  readonly name: string;
}

type Issue = { readonly file: string; readonly duplicates?: readonly (readonly Named[])[] } & {
  readonly [kind in (typeof KINDS)[number]]?: readonly Named[];
};

/** Every finding of a Knip JSON report as a key. */
function keysOf(report: { readonly issues: readonly Issue[] }): string[] {
  return report.issues.flatMap((issue) => [...KINDS.flatMap((kind) => (issue[kind] ?? []).map((entry) => `${issue.file}::${kind}::${entry.name}`)), ...(issue.duplicates ?? []).map((group) => `${issue.file}::duplicates::${group.map((e) => e.name).join('|')}`)]);
}

/** Knip's report over `root`. Knip exits 1 when it finds anything, so only its output says whether it ran. */
function runKnip(root: string): { readonly issues: readonly Issue[] } {
  const done = spawnSync(join(root, 'node_modules', '.bin', 'knip'), ['--reporter', 'json', '--no-progress'], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  if (done.error) throw done.error;
  try {
    return JSON.parse(done.stdout) as { readonly issues: readonly Issue[] };
  } catch {
    throw new Error(`knip did not report (exit ${String(done.status)}): ${done.stderr.trim()}`);
  }
}

/** Prints every finding and what to do with them; the exit code. */
function judge(found: readonly string[], io: Io): number {
  if (found.length === 0) {
    io.out('knip ok');
    return 0;
  }
  for (const key of [...found].sort(byCodePoint)) io.err(key);
  io.err(`knip FAILED: ${String(found.length)} finding(s). ${HINT}`);
  return 1;
}

function main(argv: readonly string[], io: Io = STDIO, root: string = ROOT): number {
  if (argv.length > 0) {
    io.err(`knip: unknown argument: ${argv.join(' ')}`);
    return 2;
  }
  try {
    return judge(keysOf(runKnip(root)), io);
  } catch (error) {
    io.err(`knip: ${error instanceof Error ? error.message : String(error)}`);
    return 2;
  }
}

export { keysOf, main };

const entry = process.argv.at(1);
if (entry !== undefined && import.meta.url === pathToFileURL(resolve(entry)).href) {
  process.exitCode = main(process.argv.slice(2));
}
