#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
/*
 * Type coverage (the type-coverage tool, --strict: an `any`, an `any` inside a type argument, a type assertion
 * and a non-null assertion all count as uncovered), for every tsconfig of `npm run typecheck`, held against the
 * floors of .type-coverage-baseline.json. The target is 100% for every project; until a project is there, its
 * floor is what it had when this gate came, and a floor only goes up: --update-baseline raises each floor to
 * today's value, and a project below its floor fails.
 *
 *   node scripts/check-type-coverage.ts                    check (npm run type-coverage)
 *   node scripts/check-type-coverage.ts --update-baseline  raise the floors
 *   node scripts/check-type-coverage.ts --init [--force]   write the floors from today's values
 *
 * Exit 0: every project at or above its floor. 1: one below. 2: the tool or the baseline failed.
 */
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseFlags, STDIO, type Flags, type Io } from './gates/ratchet.ts';
import { PROJECTS } from './check-strict-types.ts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const BASELINE_NAME = '.type-coverage-baseline.json';
const TARGET = 100;
// The tsconfig of the renderer takes more than 2 GB, which is all the default heap of a computer with 8 GB gives: each
// project is measured with 4 GB, before any NODE_OPTIONS of the computer, so one that sets its own heap wins.
const HEAP = '--max-old-space-size=4096';

type Floors = Readonly<Record<string, number>>;

/** A percentage cut, never rounded up, to two decimals. */
const floor2 = (value: number): number => Math.floor(value * 100) / 100;

function measure(root: string, project: string): Promise<number> {
  const bin = join(root, 'node_modules', '.bin', 'type-coverage');
  const env = { ...process.env, NODE_OPTIONS: [HEAP, process.env.NODE_OPTIONS].filter(Boolean).join(' ') };
  const child = spawn(bin, ['-p', project, '--strict', '--json-output'], { cwd: root, env });
  let output = '';
  child.stdout.on('data', (chunk: Buffer) => (output += chunk.toString('utf8')));
  child.stderr.on('data', (chunk: Buffer) => (output += chunk.toString('utf8')));
  return new Promise((done, fail) => {
    child.on('error', fail);
    child.on('close', () => {
      try {
        const { correctCount, totalCount } = JSON.parse(output) as { correctCount: number; totalCount: number };
        done(totalCount === 0 ? TARGET : floor2((correctCount / totalCount) * 100));
      } catch {
        fail(new Error(`type-coverage -p ${project} did not report: ${output.trim()}`));
      }
    });
  });
}

async function measureAll(root: string): Promise<Record<string, number>> {
  const entries = await Promise.all(PROJECTS.map(async (project) => [project, await measure(root, project)] as const));
  return Object.fromEntries(entries);
}

function isFloors(value: unknown): value is Record<string, number> {
  return typeof value === 'object' && value !== null && Object.values(value).every((v: unknown) => typeof v === 'number');
}

function loadFloors(path: string): Record<string, number> {
  if (!existsSync(path)) return {};
  const data = JSON.parse(readFileSync(path, 'utf8')) as { floors?: unknown };
  const floors = data.floors;
  if (!isFloors(floors)) throw new Error(`${BASELINE_NAME} is not a valid type-coverage baseline`);
  return { ...floors };
}

function writeFloors(path: string, floors: Floors): void {
  writeFileSync(path, `${JSON.stringify({ version: 1, target: TARGET, floors }, null, 2)}\n`, 'utf8');
}

/** Each project's line, and whether any project is below its floor. */
function compare(current: Floors, floors: Floors): { lines: string[]; below: boolean } {
  const known = new Map(Object.entries(floors));
  let below = false;
  const lines = Object.entries(current).map(([project, value]) => {
    const floor = known.get(project) ?? TARGET;
    if (value < floor) below = true;
    let mark = 'ok';
    if (value < floor) mark = 'BELOW';
    else if (value > floor) mark = 'better (run --update-baseline to raise the floor)';
    return `${project}: ${value.toFixed(2)}% (floor ${floor.toFixed(2)}%, target ${String(TARGET)}%) ${mark}`;
  });
  return { lines, below };
}

function run(path: string, current: Floors, flags: Flags, io: Io): number {
  if (flags.init && existsSync(path) && !flags.force) {
    io.err(`type coverage: ${BASELINE_NAME} exists: use --force to overwrite`);
    return 2;
  }
  const floors = flags.init ? current : loadFloors(path);
  const { lines, below } = compare(current, floors);
  for (const line of lines) (below ? io.err : io.out)(line);
  if (below) {
    io.err('type coverage FAILED: a project is below its floor. Run npx type-coverage -p <tsconfig> --strict --detail.');
    return 1;
  }
  if (flags.init || flags.update) {
    const kept = new Map(Object.entries(floors));
    writeFloors(path, Object.fromEntries(Object.entries(current).map(([p, v]) => [p, Math.max(v, kept.get(p) ?? 0)])));
    io.out(`type coverage: ${BASELINE_NAME} written`);
  }
  return 0;
}

async function main(argv: readonly string[], io: Io = STDIO, root: string = ROOT): Promise<number> {
  const { flags, unknown } = parseFlags(argv);
  if (flags === undefined) {
    io.err(`type coverage: unknown argument: ${unknown}`);
    return 2;
  }
  try {
    return run(join(root, BASELINE_NAME), await measureAll(root), flags, io);
  } catch (error) {
    io.err(`type coverage: ${error instanceof Error ? error.message : String(error)}`);
    return 2;
  }
}

export { compare, floor2, main };

const entry = process.argv.at(1);
if (entry !== undefined && import.meta.url === pathToFileURL(resolve(entry)).href) {
  process.exitCode = await main(process.argv.slice(2));
}
