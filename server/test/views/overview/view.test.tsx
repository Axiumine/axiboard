// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Overview: its panels, the cursor among them and what its keys do.
import assert from 'node:assert/strict';
import { test } from 'node:test';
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

test('the desktop’s “Edit overview” opens the tab already being edited', async () => {
  const view = await show(VIEWS, { projectId: 'p1', focusOn: { edit: '1' } }, answers(), { width: 150, height: 40 });
  await view.settle();
  assert.ok((await view.frame()).includes('Edit overview'));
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

test('on Added Files, a copies a file of this computer into the project, of any size', async () => {
  const added = (_project: unknown, [file]: string[]) => (file?.endsWith('missing') ? { ok: true, errors: ['missing: not found'] } : { ok: true });
  const view = await show(VIEWS, { projectId: 'p1' }, answers(layout(['added'])), { link: { computer: { 'add-project-files': added } } });
  await view.settle();
  await view.press('a');
  await view.answer('  ');
  assert.equal(view.link.callsOf('add-project-files').length, 0);
  await view.press('a');
  await view.answer('/data/note.txt');
  assert.deepEqual(view.link.callsOf('add-project-files'), [['p1', ['/data/note.txt']]]);
  assert.equal(view.noticed(), 'Copied into added-files/');
  await view.press('a');
  await view.answer('/data/missing');
  assert.match(view.noticed(), /missing: not found/);
  await view.destroy();
});

/** The widgets side by side, as composed in Edit. */
const beside = (...ids: string[]) => layout(ids, { layout: { version: 1, items: ids.map((id, at) => ({ id, x: at * 6, y: 0, w: 6, h: 6 })) } });

const titlesShareALine = (frame: string): boolean => frame.split('\n').some((line) => line.includes('Todos') && line.includes('Tasks'));

test('a wide screen keeps the places of the layout, and a narrow one stacks them', async () => {
  const view = await open(beside('todos', 'tasks'));
  await view.settle();
  assert.ok(titlesShareALine(await view.frame()));
  await view.resize(60, 40);
  assert.ok(!titlesShareALine(await view.frame()));
  await view.destroy();
});

const MERGED = { role: 'merged', service: 'github', repoPath: '/r', number: 3, title: 'Add the tide table', author: 'ana', mergedAt: new Date().toISOString(), url: 'https://example.invalid/3' };
const SINCE: Record<string, unknown> = {
  visits: { sinceAt: null, finished: [] },
  mine: { parts: [{ key: '/r', name: 'r', repoPath: '/r', items: [MERGED], total: 1, isCut: false, readAt: Date.now() }] },
};
const since = (projectId: string, name: string): unknown => (name in SINCE ? { state: 'ready', value: SINCE[name], readAt: Date.now() } : source(projectId, name));

test('an address is shown as a link, copied with enter and closed with escape', async () => {
  const view = await show(VIEWS, { projectId: 'p1' }, { ...answers(layout(['since'])), 'read-overview-source': since }, { width: 100, height: 30 });
  await view.settle();
  await view.press('return');
  assert.match(await view.frame(), /https:\/\/example\.invalid\/3/);
  assert.ok(view.hints().some((hint) => hint.label === 'copy the address'));
  await view.press('return');
  assert.match(view.noticed(), /clipboard|cannot copy/);
  await view.press('escape');
  assert.ok(!(await view.frame()).includes('Enter copies the address'));
  assert.equal(view.place().viewId, 'overview.main');
  await view.destroy();
});
