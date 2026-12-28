// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One file of the node:test suite in a process of its own, as testing/run-node-tests.mjs runs it, for the Stryker test
// runner (node-test-runner.mts): with a mutant switched on, and giving back what of the mutated code it reached.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { nodeTestEnv } from '../node-test-env.mjs';

const PRELOAD = fileURLToPath(new URL('./preload.cjs', import.meta.url));
const HANG_GUARD = fileURLToPath(new URL('../hang-guard.cjs', import.meta.url));
const OUTPUT_KEPT = 4000;
/** How long the pipes of a test file may stay open once it has ended, held by a process that left its group. */
const PIPES_GRACE_MS = 2000;

/** The tree under test, and the runner's own temporary folder. */
export interface Place {
  readonly root: string;
  readonly tmp: string;
}

export interface FileRun {
  readonly file: string;
  readonly timeout: number;
  readonly mutant?: string;
  /** Stryker gives a mutant one; the dry run has none. */
  readonly hitLimit: number | undefined;
}

/** How many times each mutant was reached, by its id. */
export type Counts = Record<string, number>;

export interface FileResult {
  readonly file: string;
  readonly passed: boolean;
  readonly timedOut: boolean;
  readonly hitLimit: boolean;
  readonly output: string;
  readonly ms: number;
  readonly covered: Counts;
}

interface Ended {
  readonly code: number | null;
  readonly timedOut: boolean;
  readonly output: string;
}

/**
 * The temporary folder of the tests (os.tmpdir() in them): one for the whole life of the runner, as tsx keeps what it
 * compiled there, and takes no link to a cache elsewhere.
 */
const temporary = (place: Place): string => join(place.tmp, 't');

export function prepare(place: Place): void {
  mkdirSync(temporary(place), { recursive: true });
}

/** Removes what the tests left in their temporary folder, all but the caches of tsx. */
export function sweep(place: Place): void {
  const folder = temporary(place);
  for (const name of readdirSync(folder)) {
    if (!name.startsWith('tsx')) rmSync(join(folder, name), { recursive: true, force: true });
  }
}

export const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

export function addCounts(into: Counts, counts: unknown): void {
  if (!isRecord(counts)) return;
  for (const [id, count] of Object.entries(counts)) into[id] = (into[id] ?? 0) + Number(count);
}

/** What the processes of a run reached (preload.cjs): a test file is one test, so whatever a test id counted is its. */
function covered(folder: string): Counts {
  const all: Counts = {};
  for (const name of readdirSync(folder)) {
    if (!name.startsWith('coverage-')) continue;
    const data: unknown = JSON.parse(readFileSync(join(folder, name), 'utf8'));
    if (!isRecord(data)) continue;
    addCounts(all, data['static']);
    const perTest = data['perTest'];
    if (isRecord(perTest)) for (const counts of Object.values(perTest)) addCounts(all, counts);
  }
  return all;
}

function environment(place: Place, folder: string, run: FileRun): NodeJS.ProcessEnv {
  const suite = nodeTestEnv(place.root);
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    ...suite,
    NODE_OPTIONS: `${suite.NODE_OPTIONS} --require=${PRELOAD}`,
    NODE_COMPILE_CACHE: join(place.tmp, 'compiled'),
    TMPDIR: temporary(place),
    AXIBOARD_STRYKER_DIR: folder,
  };
  // Set when this runner is itself under `node --test`: the file would report to that runner, not on its own.
  delete env['NODE_TEST_CONTEXT'];
  delete env['__STRYKER_ACTIVE_MUTANT__'];
  if (run.mutant !== undefined) env['__STRYKER_ACTIVE_MUTANT__'] = run.mutant;
  if (run.hitLimit !== undefined) env['AXIBOARD_STRYKER_HIT_LIMIT'] = String(run.hitLimit);
  return env;
}

/** Kills the file's process and all it started, which share its group. */
function killGroup(pid: number | undefined): void {
  if (pid === undefined) return;
  try {
    process.kill(-pid, 'SIGKILL');
  } catch {
    // The group is gone already.
  }
}

function start(place: Place, folder: string, run: FileRun): Promise<Ended> {
  return new Promise((done) => {
    const args = ['--no-sparkplug', `--require=${HANG_GUARD}`, run.file];
    const child = spawn(process.execPath, args, { cwd: place.root, env: environment(place, folder, run), detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    let timedOut = false;
    const keep = (chunk: Buffer): void => {
      output = (output + chunk.toString('utf8')).slice(-OUTPUT_KEPT);
    };
    child.stdout.on('data', keep);
    child.stderr.on('data', keep);
    const timer = setTimeout(() => {
      timedOut = true;
      killGroup(child.pid);
    }, run.timeout);
    child.on('exit', () => {
      killGroup(child.pid);
      setTimeout(() => {
        child.stdout.destroy();
        child.stderr.destroy();
      }, PIPES_GRACE_MS).unref();
    });
    child.on('error', (error) => {
      output += error.message;
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      done({ code, timedOut, output });
    });
  });
}

export async function runFile(place: Place, run: FileRun): Promise<FileResult> {
  const folder = mkdtempSync(join(place.tmp, 'run-'));
  const started = Date.now();
  try {
    const { code, timedOut, output } = await start(place, folder, run);
    const hitLimit = existsSync(join(folder, 'hit-limit'));
    return { file: run.file, passed: code === 0, timedOut, hitLimit, output, ms: Date.now() - started, covered: covered(folder) };
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}
