// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
/*
 * The baseline ratchet of the strict-types gate (scripts/check-strict-types.ts): a JSON file of counts per key.
 * Today's findings are tolerated; a new key or a higher count fails; a lower count or a key that is gone is locked
 * in with --update-baseline, which never adds anything. The other gates take `Io` and `byCodePoint` from here.
 * docs/quality-gates.md has the gates.
 *
 *   { "version": 1, "counts": { "<key>": <count>, ... } }
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

type Counts = Readonly<Record<string, number>>;

interface Verdict {
  readonly added: readonly (readonly [string, number])[];
  readonly grown: readonly (readonly [string, number, number])[];
  readonly improved: readonly (readonly [string, number, number])[];
  readonly fixed: readonly string[];
}

interface Io {
  readonly out: (line: string) => void;
  readonly err: (line: string) => void;
}

interface Flags {
  readonly init: boolean;
  readonly force: boolean;
  readonly update: boolean;
}

interface Gate {
  /** What the messages call the gate, e.g. "strict types". */
  readonly label: string;
  /** The baseline file, absolute. */
  readonly baseline: string;
  /** What the hint after a failure says to do. */
  readonly hint: string;
}

const BASELINE_VERSION = 1;
const FLAGS = ['--init', '--force', '--update-baseline'];

const STDIO: Io = {
  out: (line) => process.stdout.write(`${line}\n`),
  err: (line) => process.stderr.write(`${line}\n`),
};

/** Codepoint order: the same order on every machine and locale. */
function byCodePoint(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

function countBy(keys: Iterable<string, unknown, unknown>): Record<string, number> {
  const counts = new Map<string, number>();
  for (const key of keys) counts.set(key, (counts.get(key) ?? 0) + 1);
  return Object.fromEntries(counts);
}

function isCounts(value: unknown): value is Record<string, number> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  return Object.values(value).every((count: unknown) => Number.isInteger(count) && Number(count) > 0);
}

/** The counts of a baseline file; `{}` when it is missing. Throws when it is not a baseline. */
function loadCounts(path: string): Record<string, number> {
  if (!existsSync(path)) return {};
  const data: unknown = JSON.parse(readFileSync(path, 'utf8'));
  const counts = typeof data === 'object' && data !== null ? (data as { counts?: unknown }).counts : undefined;
  if (!isCounts(counts)) throw new Error(`${path} is not a valid baseline`);
  return { ...counts };
}

function writeCounts(path: string, counts: Counts): void {
  const sorted = Object.fromEntries(Object.entries(counts).sort(([a], [b]) => byCodePoint(a, b)));
  writeFileSync(path, `${JSON.stringify({ version: BASELINE_VERSION, counts: sorted }, null, 2)}\n`, 'utf8');
}

function compareCounts(current: Counts, baseline: Counts): Verdict {
  const tolerated = new Map(Object.entries(baseline));
  const added: (readonly [string, number])[] = [];
  const grown: (readonly [string, number, number])[] = [];
  const improved: (readonly [string, number, number])[] = [];
  for (const [key, now] of Object.entries(current).sort(([a], [b]) => byCodePoint(a, b))) {
    const allowed = tolerated.get(key);
    if (allowed === undefined) added.push([key, now]);
    else if (now > allowed) grown.push([key, allowed, now]);
    else if (now < allowed) improved.push([key, allowed, now]);
  }
  const fixed = Object.keys(baseline)
    .filter((key) => !(key in current))
    .sort(byCodePoint);
  return { added, grown, improved, fixed };
}

const failed = (verdict: Verdict): boolean => verdict.added.length > 0 || verdict.grown.length > 0;

/** The baseline lowered to the current counts; keys that are gone dropped; nothing is ever added. */
function ratchetDown(current: Counts, baseline: Counts): Record<string, number> {
  const now = new Map(Object.entries(current));
  return Object.fromEntries(
    Object.entries(baseline).flatMap(([key, old]) => {
      const value = now.get(key);
      return value === undefined ? [] : [[key, Math.min(old, value)]];
    }),
  );
}

function report(verdict: Verdict, io: Io): void {
  for (const [key, now] of verdict.added) io.err(`NEW   ${key} (${String(now)})`);
  for (const [key, old, now] of verdict.grown) io.err(`GREW  ${key} ${String(old)} -> ${String(now)}`);
  for (const [key, old, now] of verdict.improved) {
    io.out(`better: ${key} ${String(old)} -> ${String(now)} (run --update-baseline to lock it in)`);
  }
  for (const key of verdict.fixed) io.out(`fixed: ${key} (run --update-baseline to drop it)`);
}

type Parsed = { readonly flags: Flags; readonly unknown?: never } | { readonly flags?: never; readonly unknown: string };

/** The flags of `argv`, or the first argument that is not one. */
function parseFlags(argv: readonly string[]): Parsed {
  const unknown = argv.find((arg) => !FLAGS.includes(arg));
  if (unknown !== undefined) return { unknown };
  return { flags: { init: argv.includes('--init'), force: argv.includes('--force'), update: argv.includes('--update-baseline') } };
}

function total(counts: Counts): number {
  return Object.values(counts).reduce((sum, count) => sum + count, 0);
}

function runInit(gate: Gate, current: Counts, flags: Flags, io: Io): number {
  if (existsSync(gate.baseline) && !flags.force) {
    io.err(`${gate.label}: ${gate.baseline} exists: use --force to overwrite`);
    return 2;
  }
  writeCounts(gate.baseline, current);
  io.out(`${gate.label}: wrote the baseline with ${String(total(current))} tolerated finding(s)`);
  return 0;
}

function runUpdate(gate: Gate, current: Counts, baseline: Counts, io: Io): number {
  const verdict = compareCounts(current, baseline);
  if (failed(verdict)) {
    report(verdict, io);
    io.err(`${gate.label}: refusing to update: fix the new or grown findings first`);
    return 1;
  }
  writeCounts(gate.baseline, ratchetDown(current, baseline));
  io.out(`${gate.label}: baseline updated`);
  return 0;
}

function runCheck(gate: Gate, current: Counts, baseline: Counts, io: Io): number {
  const verdict = compareCounts(current, baseline);
  report(verdict, io);
  if (failed(verdict)) {
    io.err(`${gate.label} FAILED: new or grown findings (see above). ${gate.hint}`);
    return 1;
  }
  io.out(`${gate.label} ok (${String(total(current))} tolerated finding(s) in the baseline)`);
  return 0;
}

/** Init, update or check the counts `current` of `gate` as `flags` say. */
function runRatchet(gate: Gate, current: Counts, flags: Flags, io: Io = STDIO): number {
  if (flags.init) return runInit(gate, current, flags, io);
  const baseline = loadCounts(gate.baseline);
  return flags.update ? runUpdate(gate, current, baseline, io) : runCheck(gate, current, baseline, io);
}

export { byCodePoint, compareCounts, countBy, failed, loadCounts, parseFlags, ratchetDown, runRatchet, STDIO, writeCounts };
export type { Counts, Flags, Gate, Io, Verdict };
