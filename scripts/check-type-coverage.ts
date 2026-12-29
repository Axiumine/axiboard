#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
/*
 * Type coverage (the type-coverage tool, --strict: an `any`, an `any` inside a type argument, a type assertion
 * and a non-null assertion all count as uncovered): every tsconfig of `npm run typecheck` at 100%.
 *
 *   node scripts/check-type-coverage.ts   check (npm run type-coverage)
 *
 * Exit 0: every project at 100%. 1: one below. 2: the tool failed, or an argument was given.
 */
import { spawn } from 'node:child_process';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { STDIO, type Io } from './gates/ratchet.ts';
import { PROJECTS } from './check-strict-types.ts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const TARGET = 100;
// The tsconfig of the renderer takes more than 2 GB, which is all the default heap of a computer with 8 GB gives: each
// project is measured with 4 GB, before any NODE_OPTIONS of the computer, so one that sets its own heap wins.
const HEAP = '--max-old-space-size=4096';

/** A percentage cut, never rounded up, to two decimals. */
const floor2 = (value: number): number => Math.floor(value * 100) / 100;

/** What the tool writes of a project: the names it counted, those with a type, and where the others are. */
interface Counted {
  readonly correctCount: number;
  readonly totalCount: number;
  readonly details?: readonly { readonly filePath: string; readonly line: number; readonly character: number; readonly text: string }[];
}

interface Measured {
  readonly value: number;
  /** Every name with no type of its own, as `file:line:column name`. */
  readonly places: readonly string[];
}

function measure(root: string, project: string): Promise<Measured> {
  const bin = join(root, 'node_modules', '.bin', 'type-coverage');
  const env = { ...process.env, NODE_OPTIONS: [HEAP, process.env.NODE_OPTIONS].filter(Boolean).join(' ') };
  const child = spawn(bin, ['-p', project, '--strict', '--detail', '--json-output'], { cwd: root, env });
  let output = '';
  child.stdout.on('data', (chunk: Buffer) => (output += chunk.toString('utf8')));
  child.stderr.on('data', (chunk: Buffer) => (output += chunk.toString('utf8')));
  return new Promise((done, fail) => {
    child.on('error', fail);
    child.on('close', () => {
      try {
        const { correctCount, totalCount, details = [] } = JSON.parse(output) as Counted;
        const places = details.map(({ filePath, line, character, text }) => `${relative(root, filePath)}:${String(line + 1)}:${String(character + 1)} ${text}`);
        done({ value: totalCount === 0 ? TARGET : floor2((correctCount / totalCount) * 100), places });
      } catch {
        fail(new Error(`type-coverage -p ${project} did not report: ${output.trim()}`));
      }
    });
  });
}

async function measureAll(root: string): Promise<Record<string, Measured>> {
  const entries = await Promise.all(PROJECTS.map(async (project) => [project, await measure(root, project)] as const));
  return Object.fromEntries(entries);
}

/** Each project's line, and whether any project is below the target. */
function report(current: Readonly<Record<string, number>>): { lines: string[]; below: boolean } {
  let below = false;
  const lines = Object.entries(current).map(([project, value]) => {
    const full = value >= TARGET;
    if (!full) below = true;
    return `${project}: ${value.toFixed(2)}% (target ${String(TARGET)}%) ${full ? 'ok' : 'BELOW'}`;
  });
  return { lines, below };
}

async function main(argv: readonly string[], io: Io = STDIO, root: string = ROOT): Promise<number> {
  const unknown = argv.at(0);
  if (unknown !== undefined) {
    io.err(`type coverage: unknown argument: ${unknown}`);
    return 2;
  }
  try {
    const measured = await measureAll(root);
    const { lines, below } = report(Object.fromEntries(Object.entries(measured).map(([project, { value }]) => [project, value])));
    for (const line of lines) (below ? io.err : io.out)(line);
    if (!below) return 0;
    // Where, as the projects are measured in CI alone and a run of it takes minutes.
    for (const place of new Set(Object.values(measured).flatMap(({ places }) => places))) io.err(place);
    io.err('type coverage FAILED: a project is below 100%. Run npx type-coverage -p <tsconfig> --strict --detail.');
    return 1;
  } catch (error) {
    io.err(`type coverage: ${error instanceof Error ? error.message : String(error)}`);
    return 2;
  }
}

export { floor2, main, report };

const entry = process.argv.at(1);
if (entry !== undefined && import.meta.url === pathToFileURL(resolve(entry)).href) {
  process.exitCode = await main(process.argv.slice(2));
}
