// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Changed files and their diffs (pull-files.tsx).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FileDiff, Files } from '../../../src/views/github/pull-files';
import { harness, REF } from '../../support/forges';
import { aFile, mount, HEAD_OID } from './pull-fixtures';

const PATCH = '@@ -1 +1 @@\n-a\n+b\n';

test('a file with its patch shows the diff', async (t) => {
  const h = harness();
  const file = aFile({ path: 'new.ts', oldPath: 'old.ts', status: 'renamed' });
  const screen = await mount(t, <FileDiff file={file} repo={REF} of={{ number: 1 }} focused />, h);
  assert.match(await screen.frame(), /new\.ts/);
  assert.equal(h.link.calls.length, 0);
});

test('a file with no patch is read from its text', async (t) => {
  const h = harness({ 'get-pull-request-file-diff': { ok: true, patch: PATCH } });
  const screen = await mount(t, <FileDiff file={aFile({ patch: null })} repo={REF} of={{ number: 1 }} focused />, h);
  assert.match(await screen.frame(), /a\.ts/);
  assert.deepEqual(h.link.callsOf('get-pull-request-file-diff')[0]?.[2], { number: 1, path: 'a.ts', oldPath: null, status: 'modified' });
});

test('a text that did not change says so', async (t) => {
  const h = harness({ 'get-pull-request-file-diff': { ok: true, patch: '' } });
  const screen = await mount(t, <FileDiff file={aFile({ patch: null })} repo={REF} of={{ sha: HEAD_OID }} focused />, h);
  assert.match(await screen.frame(), /Its text did not change\./);
});

test('without the method, or with a diff too large, only why is said', async (t) => {
  const old = harness({}, [], { missing: ['get-pull-request-file-diff'] });
  const screen = await mount(t, <FileDiff file={aFile({ patch: null })} repo={REF} of={{ number: 1 }} focused />, old);
  assert.match(await screen.frame(), /A binary file, or a diff GitHub does not show\./);

  const h = harness();
  const large = await mount(t, <FileDiff file={aFile({ patch: null, tooLarge: true })} repo={REF} of={{ number: 1 }} focused />, h);
  assert.match(await large.frame(), /too large to show them all here/);
  assert.equal(h.link.calls.length, 0);
});

const FILES = [aFile({ path: 'new.ts', oldPath: 'old.ts', status: 'renamed' }), aFile({ path: 'same.ts', oldPath: 'same.ts', status: 'added' }), aFile({ path: 'gone.ts', status: 'deleted' })];

test('files are listed and opened; without marks there is no space key', async (t) => {
  const opened: string[] = [];
  const screen = await mount(t, <Files files={FILES} focused onOpen={(file) => opened.push(file.path)} />, harness());
  const frame = await screen.frame();
  assert.match(frame, /3 files/);
  assert.match(frame, /old\.ts → new\.ts/);
  assert.doesNotMatch(frame, /same\.ts → same\.ts/);
  assert.ok(!screen.hints().some((hint) => hint.label === 'viewed'));
  await screen.press('return');
  assert.deepEqual(opened, ['new.ts']);
});

test('space turns the viewed mark on or off', async (t) => {
  const marks: unknown[] = [];
  const viewed = { 'new.ts': 'DISMISSED' as const, 'same.ts': 'VIEWED' as const };
  const screen = await mount(t, <Files files={FILES} focused onOpen={() => undefined} viewed={viewed} onViewed={(file, on) => marks.push([file.path, on])} />, harness());
  assert.match(await screen.frame(), /viewed, changed since/);
  await screen.press('space', 'down', 'space');
  assert.deepEqual(marks, [
    ['new.ts', true],
    ['same.ts', false],
  ]);
});

test('no file has no mark to turn', async (t) => {
  const screen = await mount(t, <Files files={[]} focused onOpen={() => undefined} onViewed={() => undefined} />, harness());
  assert.match(await screen.frame(), /No files changed\./);
  assert.ok(!screen.hints().some((hint) => hint.label === 'viewed'));
});
