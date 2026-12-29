// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Overview: its panels, the cursor among them and what its keys do.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { VIEWS } from '../../../src/views/overview/index';
import { layout, source } from '../../support/overview-data';
import { show } from '../../support/work';

const OK = { ok: true };
const answers = (found: unknown = layout(['todos', 'tasks', 'actions'])) => ({
  'get-overview-layout': found,
  'read-overview-source': source,
  'see-project': { sinceAt: null },
  'apply-plan-ops': OK,
});

const open = (found?: unknown, options: Parameters<typeof show>[3] = { width: 150, height: 40 }) => show(VIEWS, { projectId: 'p1' }, answers(found), options);

test('it draws the widgets of the layout as panels, and says the project is on screen', async () => {
  const view = await open();
  await view.settle();
  const frame = await view.frame();
  for (const words of ['Todos · 2 open', 'First todo', 'Could not read the tasks of p', 'Quick actions', 'New session']) assert.ok(frame.includes(words), words);
  assert.deepEqual(view.link.callsOf('see-project')[0], ['p1', true]);
  await view.destroy();
  assert.deepEqual(view.link.callsOf('see-project').at(-1), ['p1', false]);
});

test('the cursor walks the entries and the panels, and return, space, b and o act', async () => {
  const view = await open();
  await view.settle();
  await view.press('space');
  assert.deepEqual(view.link.callsOf('apply-plan-ops'), [['p1', [{ op: 'set_done', id: 't1', done: true }]]]);
  await view.press('down', 'j', 'up', 'k');
  await view.press('o');
  assert.equal(view.place().viewId, 'plan.todos');
  await view.press('right');
  await view.press('o');
  assert.equal(view.place().viewId, 'tasks.list');
  await view.press('return');
  await view.press('b');
  await view.press('left', 'l', 'h', 'r');
  assert.ok(view.link.callsOf('read-overview-source').length > 2);
  await view.destroy();
});

test('several buttons are picked from, and a click moves the cursor', async () => {
  const view = await open(layout(['todos']));
  await view.settle();
  await view.press('b');
  assert.equal(view.place().viewId, 'overview.main');
  await view.click('Second todo');
  await view.press('space');
  assert.deepEqual(view.link.callsOf('apply-plan-ops').at(-1), ['p1', [{ op: 'set_done', id: 't2', done: true }]]);
  await view.destroy();
});

test('a source that changed is read again, and a narrow screen has one column', async () => {
  const view = await open(layout(['todos', 'tasks']), { width: 40, height: 40 });
  await view.settle();
  const before = view.link.callsOf('read-overview-source').length;
  await view.run(() => view.link.emit('overview-source-changed', 'p1', ['plan']));
  await view.run(() => view.link.emit('overview-source-changed', 'other', ['plan']));
  await view.run(() => view.link.emit('overview-source-changed', null, 'plan'));
  await view.run(() => view.link.emit('activity-changed', 'p1'));
  assert.equal(view.link.callsOf('read-overview-source').length, before + 1);
  await view.destroy();
});

test('an empty Overview says how to fill it, and e composes it', async () => {
  const view = await open(layout([]));
  assert.ok((await view.frame()).includes('This Overview has no widgets'));
  await view.press('e');
  assert.ok((await view.frame()).includes('Edit overview'));
  await view.press('escape');
  assert.ok((await view.frame()).includes('This Overview has no widgets'));
  await view.destroy();
});

test('a computer that cannot save the layout offers no edit, and a failed read is shown', async () => {
  const unseen = { 'get-overview-layout': layout(['todos']), 'read-overview-source': source };
  const view = await show(VIEWS, { projectId: 'p1' }, unseen, { link: { missing: ['save-overview-layout'] } });
  await view.press('e');
  assert.ok(!(await view.frame()).includes('Edit overview'));
  await view.destroy();
  const failed = await open({ error: 'No such project' });
  assert.ok((await failed.frame()).includes('No such project'));
  await failed.destroy();
});

test('on Added Files, a copies a file of this computer into the project', async () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-added-'));
  const file = path.join(folder, 'note.txt');
  fs.writeFileSync(file, 'hello');
  const view = await show(VIEWS, { projectId: 'p1' }, { ...answers(layout(['added'])), 'add-project-file-bytes': { ok: true } });
  await view.settle();
  await view.press('a');
  await view.answer('  ');
  assert.equal(view.link.callsOf('add-project-file-bytes').length, 0);
  await view.press('a');
  await view.answer(file);
  // The file is read from the disk before it is sent.
  await view.run(() => delay(100));
  assert.deepEqual(view.link.callsOf('add-project-file-bytes'), [['p1', 'note.txt', Buffer.from('hello').toString('base64')]]);
  assert.equal(view.noticed(), 'Copied into added-files/');
  await view.press('a');
  await view.answer(path.join(folder, 'missing'));
  await view.run(() => delay(100));
  assert.match(view.noticed(), /ENOENT/);
  await view.destroy();
  fs.rmSync(folder, { recursive: true, force: true });
});
