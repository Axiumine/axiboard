// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The entry of the program, src/index.tsx, run as a process of its own: what it answers without starting anything.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const SERVER = fileURLToPath(new URL('../', import.meta.url));
const FLAGS = ['--experimental-ffi', '--disable-warning=ExperimentalWarning', '--import', 'tsx'];

const run = (args: string[]): Promise<{ stdout: string }> => promisify(execFile)(process.execPath, [...FLAGS, 'src/index.tsx', ...args], { cwd: SERVER });

test('axiboard-server says its version and how to use it, and refuses what is no terminal', async () => {
  const manifest: unknown = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.ok(typeof manifest === 'object' && manifest !== null && 'version' in manifest && typeof manifest.version === 'string');
  assert.equal((await run(['--version'])).stdout, `${manifest.version}\n`);
  assert.match((await run(['--help'])).stdout, /Usage: axiboard-server/);
  await assert.rejects(run([]), /needs an interactive terminal/);
});
