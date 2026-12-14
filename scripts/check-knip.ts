#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
/*
 * Knip (unused files, exports, types and dependencies; dependencies imported but not listed), ratcheted against
 * .knip-baseline.json: what Knip found when this gate came is tolerated, anything new fails. Knip has no baseline
 * of its own, and many of the exports it flags are reached by name (the IPC table, the tests), so they are not
 * deleted blindly: remove one when you know it is dead, then lock the drop in with --update-baseline.
 *
 *   node scripts/check-knip.ts                    check (npm run knip)
 *   node scripts/check-knip.ts --update-baseline  ratchet down
 *   node scripts/check-knip.ts --init [--force]   write the baseline from today's findings
 *
 * A key is `<file>::<kind>::<name>`. Exit 0: nothing new. 1: something new. 2: Knip or the baseline failed.
 */
import { spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { countBy, parseFlags, runRatchet, STDIO, type Io } from './gates/ratchet.ts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** The issue lists of Knip's JSON report that name one finding per entry. */
const KINDS = [
  'files',
  'dependencies',
  'devDependencies',
  'optionalPeerDependencies',
  'unlisted',
  'binaries',
  'unresolved',
  'exports',
  'types',
  'enumMembers',
  'namespaceMembers',
  'catalog',
  'subpaths',
] as const;

interface Named {
  readonly name: string;
}

type Issue = { readonly file: string; readonly duplicates?: readonly (readonly Named[])[] } & {
  readonly [kind in (typeof KINDS)[number]]?: readonly Named[];
};

/** Every finding of a Knip JSON report as a key. */
function keysOf(report: { readonly issues: readonly Issue[] }): string[] {
  return report.issues.flatMap((issue) => [
    ...KINDS.flatMap((kind) => (issue[kind] ?? []).map((entry) => `${issue.file}::${kind}::${entry.name}`)),
    ...(issue.duplicates ?? []).map((group) => `${issue.file}::duplicates::${group.map((e) => e.name).join('|')}`),
  ]);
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

function main(argv: readonly string[], io: Io = STDIO, root: string = ROOT): number {
  const { flags, unknown } = parseFlags(argv);
  if (flags === undefined) {
    io.err(`knip: unknown argument: ${unknown}`);
    return 2;
  }
  try {
    const gate = { label: 'knip', baseline: join(root, '.knip-baseline.json'), hint: 'Run npx knip to see them.' };
    return runRatchet(gate, countBy(keysOf(runKnip(root))), flags, io);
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
