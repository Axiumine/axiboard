// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Overview being composed, as the three apps hold it (shared/src/overview/{edit-store,edit-save}.ts), with a
// computer that keeps the layouts as the real one does: a save from an older revision is refused.
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { BEFORE_LAYOUT, DEFAULT_LAYOUT } = require('../shared/src/overview/catalog');
const { EditStore } = require('../shared/src/overview/edit-store');
const { followCommon } = require('../shared/src/overview/edit-save');
const { moveInOrder } = require('../shared/src/overview/phone-layout');

const START = DEFAULT_LAYOUT.items;

/** A computer: the common layout, the project's own, and every call it was asked. `fails` names the calls that answer an error. */
function computer({ own = null, fails = [] } = {}) {
  const saved = { all: { layout: DEFAULT_LAYOUT, revision: 3 }, own };
  const calls = [];
  const refused = (name) => (fails.includes(name) ? { error: `No ${name}.` } : null);
  const answer = () => (saved.own ? { ...saved.own, own: true, common: saved.all } : { layout: saved.all.layout, revision: 0, own: false, common: saved.all });
  const port = {
    read: async (project) => {
      calls.push(['read', project]);
      return refused('read') ?? answer();
    },
    save: async (project, layout, revision) => {
      calls.push(['save', project, revision]);
      if (refused('save')) return refused('save');
      const place = project === null ? 'all' : 'own';
      const now = saved[place] ?? { layout: saved.all.layout, revision: 0 };
      if (now.revision !== revision) return { stale: true, ...now };
      saved[place] = { layout, revision: revision + 1 };
      return { ok: true, revision: revision + 1 };
    },
    reset: async (project) => {
      calls.push(['reset', project]);
      if (refused('reset')) return refused('reset');
      saved.own = null;
      return { ok: true };
    },
  };
  return { saved, calls, port, answer, fails, store: () => new EditStore('shop', answer(), port) };
}

const OWN = { layout: BEFORE_LAYOUT, revision: 5 };
const itemsOf = (store) => store.state().edit.items;
const find = (store, id) => itemsOf(store).find((item) => item.id === id);
const said = (store) => store.state().last.text;

test('every step is a step to undo, said with where its widget is', () => {
  const store = computer().store();
  assert.deepEqual(store.state().last, { text: '', id: null, turn: 0, isNew: false });
  store.drop('needs', { x: 4, y: 0 });
  assert.equal(said(store), 'Needs you, column 5, row 1');
  store.undo();
  assert.equal(said(store), 'Undone: Needs you, column 5, row 1');
  assert.deepEqual(itemsOf(store), START);
  store.redo();
  assert.equal(said(store), 'Needs you, column 5, row 1');
  assert.deepEqual([find(store, 'needs').x, find(store, 'needs').y], [4, 0]);
  assert.equal(store.state().last.turn, 3);
});

test('with nothing to undo or to do again, nothing is said and nobody is told', () => {
  const store = computer().store();
  let told = 0;
  const stop = store.subscribe(() => {
    told++;
  });
  store.undo();
  store.redo();
  store.loadFound();
  assert.equal(told, 0);
  store.remove('kpi');
  assert.equal(told, 1);
  stop();
  store.undo();
  assert.equal(told, 1);
});

test('a widget is added once, removed, and comes back with an undo as a new one', () => {
  const store = computer().store();
  store.add('graph');
  assert.match(said(store), /^Latest commits added, column \d+, row \d+$/);
  assert.equal(store.state().last.isNew, true);
  const { turn } = store.state().last;
  store.add('graph');
  assert.equal(itemsOf(store).filter(({ id }) => id === 'graph').length, 1);
  assert.equal(store.state().last.turn, turn, 'nothing was done');
  store.remove('graph');
  assert.deepEqual([said(store), store.state().last.isNew], ['Latest commits removed', false]);
  store.undo();
  assert.deepEqual([said(store), store.state().last.isNew], ['Undone: Latest commits removed', true]);
  store.add('of-a-newer-version');
  store.drop('of-a-newer-version', { x: 0, y: 0 });
  store.nudge('of-a-newer-version', 'up');
  assert.equal(said(store), 'Undone: Latest commits removed');
});

test('a size is never under the smallest, and a step with nowhere to go is said', () => {
  const store = computer().store();
  store.resize('phase', 1, 1);
  assert.deepEqual([find(store, 'phase').w, find(store, 'phase').h, said(store)], [3, 3, 'Current phase, 3 columns wide, 3 rows high']);
  store.resize('phase', 2, 2);
  assert.equal(said(store), 'Current phase stays 3 columns wide, 3 rows high');
  store.resize('phase', 12, 3);
  assert.deepEqual([find(store, 'phase').x, find(store, 'phase').w], [8, 4], 'by its corner its left side stays');
  store.setSize('phase', 12, 3);
  assert.deepEqual([find(store, 'phase').x, find(store, 'phase').w], [0, 12], 'by its numbers it moves left');
  store.setSize('phase', 12, 3);
  assert.equal(said(store), 'Current phase stays 12 columns wide, 3 rows high');
});

test('the arrows move a widget, and say when it stays', () => {
  const store = computer().store();
  store.nudge('kpi', 'up');
  assert.equal(said(store), 'At a glance stays in column 1, row 1');
  store.nudge('kpi', 'down');
  assert.equal(said(store), 'At a glance, column 1, row 4');
});

test('the list of the phone gives the order the computer shows', () => {
  const store = computer().store();
  store.order('needs', 0);
  assert.deepEqual(itemsOf(store), moveInOrder(START, 'needs', 0));
  assert.equal(said(store), 'Needs you, column 1, row 1');
  store.order('needs', 0);
  assert.equal(said(store), 'Needs you stays in column 1, row 1');
});

test('what is dragged is let go as a move, a size or a new widget', () => {
  const store = computer().store();
  store.drop('kpi', { x: 4, y: 0 });
  assert.equal(said(store), 'At a glance, column 5, row 1');
  store.drop('kpi', { w: 6, h: 4 });
  assert.equal(said(store), 'At a glance, 6 columns wide, 4 rows high');
  store.drop('graph', { x: 0, y: 0 });
  assert.equal(said(store), 'Latest commits added, column 1, row 1');
});

test('a composition to start from takes the place of all, or is said to be there already', () => {
  const store = computer().store();
  store.startFrom('default');
  assert.deepEqual([said(store), store.isUnsaved], ['Already the suggested composition', false]);
  store.startFrom('before');
  assert.deepEqual(itemsOf(store), BEFORE_LAYOUT.items);
  assert.equal(said(store), 'The classic Overview, 8 widgets');
  store.startFrom('before');
  assert.equal(said(store), 'Already the classic composition');
  store.startFrom('empty');
  assert.equal(said(store), 'An empty Overview');
  store.startFrom('empty');
  assert.equal(said(store), 'Already empty');
  assert.equal(store.isUnsaved, true);
});

test('nothing is written until it is saved: to give up is to forget the store', () => {
  const { store: open, calls } = computer();
  const store = open();
  store.drop('needs', { x: 4, y: 0 });
  store.setScope('project');
  store.undo();
  assert.deepEqual(calls, []);
});

test('saved for all the projects: once, from the revision it started from', async () => {
  const { store: open, calls, saved, answer } = computer();
  const store = open();
  store.remove('kpi');
  const first = store.save();
  const second = store.save();
  assert.equal(first, second, 'asked again while it saves, it is the same save');
  const { isSaving } = store.state();
  assert.equal(isSaving, true);
  // While it saves nothing of it changes.
  store.remove('needs');
  store.setScope('project');
  store.startFrom('empty');
  const { turn } = store.state().last;
  store.startFrom('default');
  assert.equal(store.state().last.turn, turn);
  assert.deepEqual([store.state().edit.scope, Boolean(find(store, 'needs'))], ['all', true]);
  assert.deepEqual(await first, answer());
  assert.deepEqual(calls, [['save', null, 3]]);
  assert.equal(saved.all.revision, 4);
  assert.deepEqual([store.state().isSaving, store.state().error, store.state().found], [false, null, null]);
});

test('saved only for this project, the common one stays and the project no longer follows it', async () => {
  const { store: open, calls, saved } = computer();
  const store = open();
  store.setScope('project');
  store.remove('kpi');
  const shown = await store.save();
  assert.deepEqual([shown.own, shown.revision, shown.common], [true, 1, saved.all]);
  assert.deepEqual(calls, [['save', 'shop', 0]]);
});

test('with nothing changed nothing is written', async () => {
  const { store: open, calls, answer } = computer({ own: OWN });
  assert.deepEqual(await open().save(), answer());
  assert.deepEqual(calls, []);
});

test('saved for all from a project with its own Overview, that one goes', async () => {
  const { store: open, calls, saved, answer } = computer({ own: OWN });
  const store = open();
  store.setScope('all');
  const shown = await store.save();
  assert.deepEqual(calls, [
    ['read', 'shop'],
    ['save', null, 3],
    ['reset', 'shop'],
  ]);
  assert.deepEqual(shown, answer());
  assert.equal(saved.own, null);
});

test('when its own Overview cannot go, that is said', async () => {
  const { store: open } = computer({ own: OWN, fails: ['reset'] });
  const store = open();
  store.setScope('all');
  assert.equal(await store.save(), null);
  assert.equal(store.state().error, 'It was saved for all projects, but this one still has its own Overview: No reset.');
});

test('its own Overview changed elsewhere is not thrown away unseen: nothing is written', async () => {
  const there = computer({ own: OWN });
  const store = there.store();
  store.setScope('all');
  there.saved.own = { layout: DEFAULT_LAYOUT, revision: 6 };
  assert.equal(await store.save(), null);
  assert.deepEqual(there.calls, [['read', 'shop']]);
  assert.equal(store.state().found.revision, 6);
  // Read, and it cannot be: said, and nothing is written.
  there.fails.push('read');
  assert.equal(await store.save(), null);
  assert.equal(store.state().error, 'No read.');
});

test('changed on another device: the new one is loaded, and Undo brings back what was composed', async () => {
  const there = computer();
  const store = there.store();
  store.remove('kpi');
  const mine = itemsOf(store);
  there.saved.all = { layout: BEFORE_LAYOUT, revision: 4 };
  assert.equal(await store.save(), null);
  assert.equal(there.saved.all.revision, 4, 'nothing was written over it');
  assert.deepEqual(store.state().found.common, there.saved.all);
  store.closeFound();
  assert.equal(store.state().found, null);
  assert.deepEqual(itemsOf(store), mine);

  await store.save();
  store.loadFound();
  assert.deepEqual([itemsOf(store), said(store), store.isUnsaved], [BEFORE_LAYOUT.items, 'The new Overview is here', false]);
  store.undo();
  assert.deepEqual([itemsOf(store), said(store)], [mine, 'Undone: The Overview changed on another device']);
  assert.deepEqual((await store.save()).layout.items, mine);
});

test('changed on another device: mine is kept, and saved over the new one', async () => {
  const there = computer();
  const store = there.store();
  store.remove('kpi');
  there.saved.all = { layout: BEFORE_LAYOUT, revision: 9 };
  await store.save();
  const shown = await store.keepMine();
  assert.deepEqual(there.saved.all, { layout: { version: 1, items: itemsOf(store) }, revision: 10 });
  assert.deepEqual(shown, there.answer());
});

test('a save whose answer was lost is not a conflict when asked again', async () => {
  const there = computer();
  const store = there.store();
  store.remove('kpi');
  there.saved.all = { layout: { version: 1, items: itemsOf(store) }, revision: 4 };
  assert.deepEqual(await store.save(), there.answer());
  assert.equal(store.state().found, null);
});

test('its own Overview removed meanwhile is a conflict too', async () => {
  const there = computer({ own: OWN });
  const store = there.store();
  store.remove('plan');
  there.saved.own = null;
  assert.equal(await store.save(), null);
  assert.equal(store.state().found.own, false);
  store.loadFound();
  assert.deepEqual(itemsOf(store), START);
});

test('a save that fails says why, and what was composed is still there', async () => {
  const there = computer({ fails: ['save'] });
  const store = there.store();
  store.remove('kpi');
  assert.equal(await store.save(), null);
  assert.deepEqual([store.state().error, store.state().isSaving, store.isUnsaved], ['No save.', false, true]);
  store.setScope('project');
  assert.equal(store.state().error, null);
  there.fails.splice(0, 1, 'read');
  there.saved.own = { layout: BEFORE_LAYOUT, revision: 2 };
  assert.equal(await store.save(), null);
  assert.equal(store.state().error, 'No read.');
});

test('a layout that could not be read is replaced by what is saved, even with nothing changed', async () => {
  const there = computer();
  there.saved.all = { ...there.saved.all, unreadable: true };
  const store = there.store();
  await store.save();
  assert.deepEqual(there.saved.all, { layout: DEFAULT_LAYOUT, revision: 4 });
});

test('a project goes back to the common Overview, or it is said why not', async () => {
  const there = computer({ own: OWN });
  assert.deepEqual(await followCommon(there.port, 'shop', there.answer()), { state: 'saved', shown: { layout: DEFAULT_LAYOUT, revision: 0, own: false, common: there.saved.all } });
  assert.equal(there.saved.own, null);
  there.fails.push('reset');
  assert.deepEqual(await followCommon(there.port, 'shop', there.answer()), { state: 'failed', message: 'No reset.' });
});
