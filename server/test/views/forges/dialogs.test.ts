// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { menu, pickMany, written } from '../../../src/views/forges/dialogs';
import { scriptedDialogs } from '../../support/forges';

const DONE = '\u0000done';
const CHOICES = [
  { id: 'a', title: 'Alpha' },
  { id: 'b', title: 'Beta' },
];

test('a menu offers the entries there are and runs the chosen one', async () => {
  const ran: string[] = [];
  const { dialogs, asked } = scriptedDialogs(['1', null]);
  const entries = [false, { title: 'One', run: () => ran.push('one') }, null, { title: 'Two', detail: 'second', run: () => ran.push('two') }, undefined] as const;
  await menu(dialogs, 'Actions', entries);
  assert.deepEqual(asked[0]?.titles, ['One', 'Two']);
  assert.deepEqual(asked[0].choices, ['0', '1']);
  await menu(dialogs, 'Actions', entries);
  assert.deepEqual(ran, ['two']);
});

test("a menu draws others' words without their codes", async () => {
  const { dialogs, asked } = scriptedDialogs([null]);
  await menu(dialogs, 'job \u001b[31mred', [{ title: 'Open \u001b]0;x\u0007main', run: () => undefined }]);
  assert.deepEqual(asked[0]?.titles, ['Open main']);
  assert.equal(asked[0].title, 'job red');
});

test('pickMany turns choices on and off until Done, and stays on the last one', async () => {
  const { dialogs, asked } = scriptedDialogs(['b', 'a', DONE]);
  const chosen = await pickMany(dialogs, 'Labels', CHOICES, ['a']);
  assert.deepEqual([...(chosen ?? [])], ['b']);
  assert.deepEqual(asked[0]?.titles, ['Done', '[x] Alpha', '[ ] Beta']);
  assert.deepEqual(
    asked.map((one) => one.initial),
    [DONE, 'b', 'a'],
  );
  assert.deepEqual(asked[2]?.titles, ['Done', '[ ] Alpha', '[x] Beta']);
});

test('pickMany answers null when it is left', async () => {
  const { dialogs } = scriptedDialogs([null]);
  assert.equal(await pickMany(dialogs, 'Labels', CHOICES, []), null);
});

test('written answers the text, and null when nothing was written', async () => {
  const { dialogs, asked } = scriptedDialogs(['Hello', '  \n ', null]);
  assert.equal(await written(dialogs, 'Comment'), 'Hello');
  assert.equal(await written(dialogs, 'Comment', 'Draft'), null);
  assert.equal(await written(dialogs, 'Comment'), null);
  assert.deepEqual(
    asked.map((one) => one.initial),
    ['', 'Draft', ''],
  );
});
