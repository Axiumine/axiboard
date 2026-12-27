// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const { setup } = require('../testing/projects-fixture');

const projects = require(srcPaths.file('projects'));

test('readProjectPlan without the archive has the active phases and todos, with the counts and the lines of the whole plan', async () => {
  const t = setup();
  try {
    const { project } = await projects.createProject({ name: 'Archive' });
    const { ids } = projects.applyPlanOps(project.id, [
      { op: 'add_phase', text: 'Old', done: true, ref: 'old' },
      { op: 'add_phase', text: 'Now', ref: 'now' },
      { op: 'add_item', phase: 'now', text: 'go' },
      { op: 'add_todo', text: 'made', done: true },
      { op: 'add_todo', text: 'to make' },
    ]);
    const all = projects.readProjectPlan(project.id);
    assert.deepEqual(
      all.plan.phases.map((p) => [p.title, !!p.archivedAt]),
      [
        ['Old', true],
        ['Now', false],
      ],
      'a phone gets all of it',
    );
    assert.deepEqual(
      all.todos.map((x) => [x.text, !!x.archivedAt]),
      [
        ['made', true],
        ['to make', false],
      ],
    );
    const active = projects.readProjectPlan(project.id, { archive: false });
    assert.deepEqual(active.plan.phases, [all.plan.phases[1]], 'the same line as in the whole tracker');
    assert.deepEqual(active.todos, [all.todos[1]]);
    assert.deepEqual(active.archive, { phases: 1, phasesDone: 1, todos: 1, todosDone: 1 });
    assert.deepEqual([active.plan.done, active.plan.total, active.hasPlan], [1, 2, true]);
    // With everything archived there is still a plan.
    projects.applyPlanOps(project.id, [{ op: 'archive', id: ids.now }]);
    const none = projects.readProjectPlan(project.id, { archive: false });
    assert.deepEqual([none.plan.phases, none.plan.next, none.hasPlan, none.plan.total], [[], null, true, 2]);
  } finally {
    t.cleanup();
  }
});
