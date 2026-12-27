// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// read_plan's answer (planView, in session-control-tools.js): the plan is the real store's,
// the refusal is the test's own.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { createPlanStore } = require(srcPaths.file('plan-store'));
const { TOOLS, planView, readArguments } = require(srcPaths.file('session-control-tools'));
const { makeMemoryPlanDb } = require('../testing/memory-plan-db');

const refuse = (message) => {
  throw new Error(message);
};

test('planView gives an index of what is active, and the rest only when asked', () => {
  let ids = 0;
  const store = createPlanStore({ db: makeMemoryPlanDb(), newId: () => `entry-${++ids}` });
  const { ids: refs } = store.applyOps('p1', [
    { op: 'add_phase', text: 'Old', ref: 'old' },
    { op: 'add_item', phase: 'old', text: 'made', done: true },
    { op: 'add_phase', text: 'Now', ref: 'now' },
    { op: 'add_item', phase: 'now', text: 'one', done: true },
    { op: 'add_item', phase: 'now', text: 'two' },
    { op: 'add_phase', text: 'Dropped', ref: 'dropped' },
    { op: 'archive', id: 'dropped' },
    { op: 'add_todo', text: 'called', done: true },
    { op: 'add_todo', text: 'call', ref: 'call' },
  ]);
  const project = { id: 'p1', name: 'App' };
  const view = (options = {}) => {
    const shot = store.snapshot('p1');
    return planView(project, { phases: shot.plan.phases, todos: shot.todos }, options, refuse);
  };
  assert.deepEqual(view(), {
    project,
    phases: [{ id: refs.now, title: 'Now', openItems: 1, totalItems: 2 }],
    openTodos: 1,
    archived: { phases: 2, todos: 1 },
  });
  // With an option, only what it asks for.
  assert.deepEqual(view({ todos: true }), { project, todos: [{ id: refs.call, text: 'call' }] });
  const archive = view({ archived: true });
  assert.deepEqual(Object.keys(archive), ['project', 'archived']);
  assert.deepEqual(archive.archived.phases, [
    { id: refs.old, title: 'Old', done: true },
    { id: refs.dropped, title: 'Dropped', done: false },
  ]);
  assert.deepEqual(
    archive.archived.todos.map((todo) => todo.text),
    ['called'],
  );
  // A phase whole, in the order asked, an archived one too.
  assert.deepEqual(
    view({ phases: [refs.now, refs.old] }).phases.map((phase) => [phase.title, phase.done, phase.archived, phase.items.map((item) => [item.text, item.done])]),
    [
      [
        'Now',
        false,
        undefined,
        [
          ['one', true],
          ['two', false],
        ],
      ],
      ['Old', true, true, [['made', true]]],
    ],
  );
  assert.throws(() => view({ phases: ['nope'] }), /no phase nope in this plan/);
  // A done phase taken out of the archive says so in the index.
  store.applyOps('p1', [{ op: 'unarchive', id: refs.old }]);
  assert.deepEqual(view().phases[0], { id: refs.old, title: 'Old', openItems: 0, totalItems: 1, done: true });
});

test('planView takes a phase without items for an empty one', () => {
  const plan = { phases: [{ id: 'a', title: 'Bare', done: false }], todos: [] };
  assert.deepEqual(planView({ id: 'p', name: 'P' }, plan, {}, refuse).phases, [{ id: 'a', title: 'Bare', openItems: 0, totalItems: 0 }]);
  assert.deepEqual(planView({ id: 'p', name: 'P' }, plan, { phases: ['a'] }, refuse).phases, [{ id: 'a', title: 'Bare', done: false, items: [] }]);
});

test('read_plan takes 1 to 20 phases to read', () => {
  const readPlan = TOOLS.find((tool) => tool.name === 'read_plan');
  assert.deepEqual(readArguments(readPlan, { phases: [] }), { error: '"phases" must be a list of 1 to 20 ids of phases.' });
});

test('without the plans, or with one that cannot be read, the agent is told', () => {
  const { createPlanControl } = require(srcPaths.file('session-control-tools'));
  const refuse = (message) => {
    throw new Error(message);
  };
  const project = { id: 'p1', name: 'App' };
  const control = (plans) => createPlanControl({ plans, listProjects: () => [project], projectOf: () => project, refuse });
  const none = control(undefined);
  assert.throws(() => none.readPlan({ id: 's' }, {}), /cannot reach the projects' plans/);
  assert.throws(() => none.updatePlan({ id: 's' }, { changes: [] }), /cannot reach the projects' plans/);
  const broken = control({ read: () => ({ error: 'Not now.' }), applyOps: () => ({ ok: false, error: 'No such phase.' }) });
  assert.throws(() => broken.readPlan({ id: 's' }, {}), /Not now/);
  assert.throws(() => broken.updatePlan({ id: 's' }, { changes: [{ op: 'delete', id: 'x' }] }), /No such phase/);
});
