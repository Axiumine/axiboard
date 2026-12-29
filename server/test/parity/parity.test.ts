// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The terminal version has everything the phone app has: every method of the remote API is called somewhere under
// src/, or is in excluded.ts with why the terminal does not have it, or, while the views are being written, in
// pending.ts, which is empty before a release. A method counts when a file of src/ names it in quotes: views call it
// through link.request, act and helpers of their own, and the typecheck holds every one of them to the contract.
import { REMOTE_METHODS } from '@axiboard/shared/remote/method-names';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { EXCLUDED } from './excluded';
import { PENDING } from './pending';

const SOURCES = fileURLToPath(new URL('../../src/', import.meta.url));

function calledIn(folder: string): Set<string> {
  const files = readdirSync(folder, { recursive: true, encoding: 'utf8' }).filter((file) => /\.tsx?$/.test(file));
  const quoted = files.flatMap((file) => [...readFileSync(join(folder, file), 'utf8').matchAll(/'([a-z][a-z0-9-]*)'/g)]);
  const names = new Set<string>(REMOTE_METHODS);
  return new Set(quoted.map((match) => match[1] ?? '').filter((name) => names.has(name)));
}

const called = calledIn(SOURCES);
const methods = new Set<string>(REMOTE_METHODS);
const excluded = new Set(Object.keys(EXCLUDED));
const pending = new Set<string>(PENDING);

test('every method a phone has is called by the terminal interface, or has its reason not to be', () => {
  const missing = REMOTE_METHODS.filter((name) => !called.has(name) && !excluded.has(name) && !pending.has(name));
  assert.deepEqual(missing, [], 'call these under src/, or add them to test/parity/excluded.ts with the reason');
});

test('what is excluded or pending is a method, listed once, and what is excluded is not called', () => {
  assert.deepEqual(
    [...excluded, ...pending].filter((name) => !methods.has(name)),
    [],
  );
  assert.deepEqual(
    [...excluded].filter((name) => called.has(name) || pending.has(name)),
    [],
  );
  assert.equal(pending.size, PENDING.length);
  for (const reason of Object.values(EXCLUDED)) assert.notEqual(reason.trim(), '');
});

test('nothing is pending at a release (AXIBOARD_RELEASE=1, release.yml)', () => {
  if (process.env['AXIBOARD_RELEASE'] === '1') assert.deepEqual(PENDING, []);
});

test('a call is found in the sources, over more than one line too', () => {
  const here = calledIn(fileURLToPath(new URL('./fixtures/', import.meta.url)));
  assert.deepEqual([...here], ['get-projects', 'stop-session']);
});
