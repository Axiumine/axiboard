#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
/*
 * The type check: tsc over every tsconfig of the desktop, side by side, and every error told, once however many projects
 * compile its file.
 *
 *   node scripts/typecheck.ts    (npm run typecheck, which writes testing/classic first)
 *
 * Exit 0: no error. 1: an error, or a tsc that failed. 2: an argument was given.
 */
import { spawn } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { STDIO, type Io } from './gates/io.ts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PROJECTS = ['tsconfig.json', 'tsconfig.common.json', 'tsconfig.preload.json', 'tsconfig.renderer.json', 'tsconfig.scripts.json', 'shared/tsconfig.json', 'e2e/tsconfig.json'];

interface Compiled {
  readonly project: string;
  readonly status: number | null;
  readonly output: string;
}

function compile(root: string, project: string): Promise<Compiled> {
  const tsc = join(root, 'node_modules', 'typescript', 'bin', 'tsc');
  const child = spawn(process.execPath, [tsc, '-p', project, '--noEmit', '--pretty', 'false'], { cwd: root });
  let output = '';
  child.stdout.on('data', (chunk: Buffer) => (output += chunk.toString('utf8')));
  child.stderr.on('data', (chunk: Buffer) => (output += chunk.toString('utf8')));
  return new Promise((done) => {
    child.on('close', (status) => {
      done({ project, status, output });
    });
  });
}

/** The messages of tsc's output, each with the indented lines that explain it. */
function messagesIn(output: string): string[] {
  return output
    .trim()
    .split(/\r?\n(?!\s)/)
    .filter((message) => message !== '');
}

async function main(argv: readonly string[], io: Io = STDIO, root: string = ROOT): Promise<number> {
  const unknown = argv.at(0);
  if (unknown !== undefined) {
    io.err(`typecheck: unknown argument: ${unknown}`);
    return 2;
  }
  const results = await Promise.all(PROJECTS.map((project) => compile(root, project)));
  const failed = results.filter(({ status }) => status !== 0);
  if (failed.length === 0) {
    io.out(`typecheck ok (${PROJECTS.length} projects)`);
    return 0;
  }
  const messages = new Set(failed.flatMap(({ output }) => messagesIn(output)));
  for (const message of messages) io.err(message);
  io.err(`typecheck FAILED: ${messages.size} error(s) in ${failed.map(({ project }) => project).join(', ')}`);
  return 1;
}

export { main, messagesIn, PROJECTS };

const entry = process.argv.at(1);
if (entry !== undefined && import.meta.url === pathToFileURL(resolve(entry)).href) {
  process.exitCode = await main(process.argv.slice(2));
}
