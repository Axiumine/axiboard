// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Composing an Overview: adding, moving, sizing and removing widgets, and saving them.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { VIEWS } from '../../../src/views/overview/index';
import { layout, source } from '../../support/overview-data';
import { show } from '../../support/work';

async function open(more: Parameters<typeof show>[2] = {}, found = layout(['note', 'tasks'])) {
  const view = await show(
    VIEWS,
    { projectId: 'p1' },
    { 'get-overview-layout': found, 'read-overview-source': source, 'see-project': {}, 'get-project-tree': { projects: [{ id: 'p1', name: 'Demo' }] }, 'save-overview-layout': { ok: true, revision: 4 }, 'reset-overview-layout': { ok: true }, ...more },
    { width: 120, height: 40 },
  );
  await view.press('e');
  return view;
}

type View = Awaited<ReturnType<typeof open>>;
const saved = (view: View): unknown[] => view.link.callsOf('save-overview-layout');

test('widgets are added, moved, sized and removed, each a step that can be undone', async () => {
  const view = await open();
  await view.press('a');
  await view.answer(null);
  await view.press('a');
  await view.answer('quota');
  assert.ok((await view.frame()).includes('Plan usage added'));
  await view.press('w');
  assert.ok((await view.frame()).includes('not saved'));
  await view.press('shift+w', 't', 'shift+t', 'shift+right', 'shift+left', 'shift+up', 'shift+down');
  await view.press('u', 'y', 'd');
  assert.ok((await view.frame()).includes('removed'));
  await view.press('down', 'up', 'b');
  await view.answer(null);
  await view.press('b');
  await view.answer('empty');
  assert.ok((await view.frame()).includes('No widgets'));
  await view.press('w', 'a');
  await view.answer('note');
  await view.destroy();
});

test('ctrl+s saves for this project, s for all of them', async () => {
  const view = await open();
  await view.press('d', 'ctrl+s');
  const [params] = saved(view);
  assert.match(JSON.stringify(params), /^\["p1",/);
  await view.press('e', 's', 'd', 'ctrl+s');
  assert.match(JSON.stringify(saved(view).at(-1)), /^\[null,/);
  assert.equal(view.link.callsOf('reset-overview-layout').length, 1);
  await view.destroy();
});

test('a layout changed somewhere else is shown or written over', async () => {
  const found = layout(['note', 'tasks', 'quota'], { revision: 9 });
  let stale = true;
  const view = await open({ 'save-overview-layout': () => (stale ? { stale: true, layout: found.layout, revision: 9 } : { ok: true, revision: 10 }) });
  view.link.answer('get-overview-layout', found);
  await view.press('d', 'ctrl+s');
  await view.answer('load');
  assert.ok((await view.frame()).includes('The new overview'));
  // A change on top of the one loaded is, once more, not what is saved.
  await view.press('d', 'ctrl+s');
  await view.answer(null);
  await view.press('ctrl+s');
  await view.answer('mine');
  stale = false;
  await view.press('ctrl+s');
  assert.ok(!(await view.frame()).includes('Edit overview'));
  await view.destroy();
});

test('what cannot be saved is told', async () => {
  const view = await open({ 'save-overview-layout': () => Promise.reject(new Error('disk full')) });
  await view.press('d', 'ctrl+s');
  assert.equal(view.noticed(), 'disk full');
  await view.destroy();
});

test('f goes back to the common Overview after a yes', async () => {
  const view = await open();
  await view.press('f');
  await view.answer(false);
  view.link.answer('reset-overview-layout', { error: 'locked' });
  await view.press('f');
  await view.answer(true);
  assert.equal(view.noticed(), 'locked');
  view.link.answer('reset-overview-layout', { ok: true });
  await view.press('f');
  await view.answer(true);
  assert.ok(!(await view.frame()).includes('Edit overview'));
  await view.destroy();
});

test('leaving with changes asks first', async () => {
  const view = await open({}, layout(['note'], { own: false, unreadable: true, common: { layout: { version: 1, items: [] }, revision: 0, unreadable: true } }));
  await view.press('s', 's', 'd', 'escape');
  assert.match(view.asked(), /all projects/);
  await view.answer(false);
  await view.press('escape');
  await view.answer(true);
  assert.ok(!(await view.frame()).includes('Edit overview'));
  await view.destroy();
});
