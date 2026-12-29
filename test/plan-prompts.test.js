// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The first message of a session started on part of a plan (shared/src/plan-prompts.ts).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');

const { phaseItemPrompt, phasePrompt, todoPrompt } = require(srcPaths.file('shared/src/plan-prompts'));

test("prompts for a phase, an item of a phase and a todo are the desktop's", () => {
  const plan = { trackerPath: '/r/plan-tracker.md', planPath: '/r/plan.md', todosPath: '/r/todos.md', hasPlan: true };
  const phase = {
    title: 'Phase 2: API',
    line: 4,
    headingDone: false,
    ticked: 1,
    done: false,
    items: [
      { line: 5, text: 'Routes', done: true },
      { line: 6, text: 'Auth', done: false },
    ],
  };
  assert.equal(
    phasePrompt(plan, phase),
    ['Work on this phase of the plan. The tracker is /r/plan-tracker.md and the plan itself is /r/plan.md.', '', 'Phase: Phase 2: API', '', 'Open items:', '- Auth', '', 'When an item is finished, tick it in the tracker. Tick the phase heading once the whole phase is done.'].join('\n'),
  );
  assert.equal(phasePrompt({ ...plan, hasPlan: false }, { ...phase, items: [] }), 'Work on this phase of the plan. The tracker is /r/plan-tracker.md.\n\nPhase: Phase 2: API\n\nWhen an item is finished, tick it in the tracker. Tick the phase heading once the whole phase is done.');
  assert.equal(phaseItemPrompt(plan, phase, phase.items[1]), 'Work on this item from phase "Phase 2: API" of the plan. The tracker is /r/plan-tracker.md.\n\nAuth\n\nWhen it is done, tick it in the tracker.');
  assert.equal(todoPrompt(plan, { line: 2, text: 'Write docs', done: false }), 'Work on this todo from /r/todos.md:\n\nWrite docs\n\nWhen it is done, tick it in todos.md.');
});

test('since the plan is in the database, a prompt names what it works on by its id', () => {
  const plan = { trackerPath: 't', planPath: 'p', todosPath: 'd', hasPlan: true, store: 'db' };
  const phase = {
    id: 'p1',
    title: 'Phase 1',
    line: 0,
    headingDone: null,
    ticked: 0,
    done: false,
    items: [
      { id: 'i1', line: 1, text: 'Routes', done: false },
      { line: 2, text: 'Auth', done: true },
    ],
  };
  assert.equal(
    phasePrompt(plan, phase),
    ['Work on this phase of the project\'s plan: "Phase 1" (id p1). Axiboard keeps the plan: read it with read_plan.', '', 'Open items:', '- Routes (id i1)', '', 'When an item is finished, tick it with update_plan (set_done). Tick the phase itself once the whole phase is done.'].join('\n'),
  );
  assert.equal(phasePrompt(plan, { ...phase, items: [] }).includes('Open items:'), false);
  assert.equal(phaseItemPrompt(plan, phase, phase.items[0]), 'Work on this item from phase "Phase 1" of the project\'s plan (id i1). Axiboard keeps the plan: read it with read_plan.\n\nRoutes\n\nWhen it is done, tick it with update_plan (set_done).');
  assert.equal(todoPrompt(plan, { line: 1, text: 'Docs', done: false }), 'Work on this todo of the project. Axiboard keeps the todos: read them with read_plan.\n\nDocs\n\nWhen it is done, tick it with update_plan (set_done).');
});
