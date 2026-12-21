#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
/*
 * The stricter compiler options the code is moving to, ratcheted: every tsconfig of `npm run typecheck` is
 * compiled again with noUncheckedIndexedAccess and exactOptionalPropertyTypes, and the errors they add are
 * counted per file and error code against .strict-types-baseline.json. The errors that were there when this gate
 * came are tolerated; a new file must compile clean, and no file may get more. When a file's count drops,
 * --update-baseline locks it in; once the baseline is empty the options move into tsconfig.base.json and this
 * gate goes.
 *
 * `npm run typecheck` (without the options) still has to pass with no error at all: this gate only ratchets what
 * the two options add.
 *
 *   node scripts/check-strict-types.ts                    check (npm run typecheck:strict)
 *   node scripts/check-strict-types.ts --update-baseline  ratchet down
 *   node scripts/check-strict-types.ts --init [--force]   write the baseline from today's errors
 *
 * A key is `<file>::<TS code>`. An error is one file, line, column and code: it counts once, however many projects
 * compile its file (a type import brings a file into one project more, and that adds no error to the code).
 * Exit 0: nothing new. 1: something new. 2: the compiler or the baseline failed.
 */
import { spawn } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { countBy, parseFlags, runRatchet, STDIO, type Io } from './gates/ratchet.ts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PROJECTS = [
  'tsconfig.json',
  'tsconfig.common.json',
  'tsconfig.preload.json',
  'tsconfig.renderer.json',
  'tsconfig.scripts.json',
  'shared/tsconfig.json',
  'e2e/tsconfig.json',
];
const OPTIONS = ['--noUncheckedIndexedAccess', '--exactOptionalPropertyTypes'];
const ERROR = /^(.+?)(\(\d+,\d+\)): error (TS\d+): /;

interface Found {
  /** `<file>(<line>,<column>)::<code>`: the same for one error, whichever project reports it. */
  readonly site: string;
  /** `<file>::<code>`, what the baseline counts. */
  readonly key: string;
}

/** Every error line of tsc's `--pretty false` output. */
function errorsIn(output: string): Found[] {
  return output.split(/\r?\n/).flatMap((line) => {
    const match = ERROR.exec(line);
    if (!match) return [];
    const [, file = '', position = '', code = ''] = match;
    const path = file.split('\\').join('/');
    return [{ site: `${path}${position}::${code}`, key: `${path}::${code}` }];
  });
}

/** `<file>::<code>` of every error line of tsc's `--pretty false` output. */
function errorKeys(output: string): string[] {
  return errorsIn(output).map(({ key }) => key);
}

interface Compiled {
  readonly project: string;
  readonly status: number | null;
  readonly output: string;
}

function compile(root: string, project: string): Promise<Compiled> {
  const tsc = join(root, 'node_modules', 'typescript', 'bin', 'tsc');
  const child = spawn(process.execPath, [tsc, '-p', project, '--noEmit', '--pretty', 'false', ...OPTIONS], { cwd: root });
  let output = '';
  child.stdout.on('data', (chunk: Buffer) => (output += chunk.toString('utf8')));
  child.stderr.on('data', (chunk: Buffer) => (output += chunk.toString('utf8')));
  return new Promise((done) => {
    child.on('close', (status) => {
      done({ project, status, output });
    });
  });
}

/** The keys of the errors of every project, each error once. Throws when tsc stops without reporting errors. */
async function strictErrors(root: string): Promise<string[]> {
  const results = await Promise.all(PROJECTS.map((project) => compile(root, project)));
  const found = results.flatMap(({ project, status, output }) => {
    const errors = errorsIn(output);
    if (status !== 0 && errors.length === 0) throw new Error(`tsc -p ${project} failed: ${output.trim()}`);
    return errors;
  });
  return [...new Map(found.map(({ site, key }) => [site, key])).values()];
}

async function main(argv: readonly string[], io: Io = STDIO, root: string = ROOT): Promise<number> {
  const { flags, unknown } = parseFlags(argv);
  if (flags === undefined) {
    io.err(`strict types: unknown argument: ${unknown}`);
    return 2;
  }
  try {
    const gate = {
      label: 'strict types',
      baseline: join(root, '.strict-types-baseline.json'),
      hint: `Run tsc -p <tsconfig> ${OPTIONS.join(' ')} to see them.`,
    };
    return runRatchet(gate, countBy(await strictErrors(root)), flags, io);
  } catch (error) {
    io.err(`strict types: ${error instanceof Error ? error.message : String(error)}`);
    return 2;
  }
}

export { errorKeys, main, PROJECTS };

const entry = process.argv.at(1);
if (entry !== undefined && import.meta.url === pathToFileURL(resolve(entry)).href) {
  process.exitCode = await main(process.argv.slice(2));
}
