// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The plan by voice: read in a few lines, changed only after a yes to all that the change does, on entries named as the
// user said them, and given back by "undo the last thing" while it is still as the voice left it.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');
const { createToolsApp, worldOnDisk } = require('../testing/voice-tools');

const { VoiceConversation } = require(srcPaths.file('src/main/voice/conversation'));
const { changePlan, entriesOf, undoPlan } = require(srcPaths.file('src/main/manage/plan-undo'));
const { entryNamed, planOf } = require(srcPaths.file('src/main/voice/tools/plan-entries'));

const json = (value) => JSON.parse(JSON.stringify(value));
function setUp(t) {
  const { world } = worldOnDisk(t);
  const app = createToolsApp({ world });
  const shape = () => {
    const { phases, todos } = app.plans.read('vela');
    return { phases: phases.map(({ title, done, archivedAt, items }) => [title, done, Boolean(archivedAt), items.map((item) => `${item.done ? 'x' : ' '} ${item.text}`)]), todos: todos.map(({ text, done }) => `${done ? 'x' : ' '} ${text}`) };
  };
  const change = (...changes) => app.call('update_plan', { changes });
  /** Asked, and given a yes. */
  const changed = async (...changes) => {
    const { ok, value, error } = await change(...changes);
    assert.equal(ok, true, error);
    assert.equal(value.status, 'waiting');
    return app.yes(value.requestId);
  };
  /** The change of the log, taken back as the user does it. */
  const undo = () => app.world.userUndo('user:voice', app.changes.of('user:voice')[0].id);
  return { ...app, shape, change, changed, undo };
}
const asked = (app) => app.question().details.map(({ label, value }) => `${label}: ${value}`);

test('read_plan gives what is open, or what is done, and with a phase its items', async (t) => {
  const app = setUp(t);
  const { value } = await app.call('read_plan');
  assert.deepEqual(
    [value.phases.map(({ title, openItems }) => [title, openItems]), value.todos.map(({ text }) => text), value.howMany],
    [
      [
        ['Phase 1: Login', 1],
        ['Phase 2: Payments', 0],
      ],
      ['Choose the logo', 'Ask for the texts'],
      { phases: 2, todos: 2 },
    ],
  );
  assert.deepEqual(
    (await app.call('read_plan', { done: true })).value.phases.map(({ title }) => title),
    ['Setup'],
  );
  const items = (await app.call('read_plan', { phase: 'login' })).value;
  assert.deepEqual(
    [items.phase, items.howMany, items.items.map(({ text, done }) => [text, done])],
    [
      'Phase 1: Login',
      2,
      [
        ['Draw the form', true],
        ['Check the password', false],
      ],
    ],
  );
  const { ref } = value.phases[0];
  assert.equal((await app.call('read_plan', { phase: ref })).value.phase, 'Phase 1: Login');
  assert.match((await app.call('read_plan', { phase: 'xyzzy' })).error, /^Nothing is called "xyzzy"/);
});

test('each change is read by the user as it is, before it is made', async (t) => {
  const app = setUp(t);
  const cases = [
    [{ op: 'add_phase', text: 'Security' }, 'Add the phase: Security'],
    [{ op: 'add_phase', text: 'First', after: '' }, 'Add the phase: First, in the first place'],
    [{ op: 'add_todo', text: 'Call', after: 'logo' }, 'Add the todo: Call, after "Choose the logo"'],
    [{ op: 'add_item', phase: 'payments', text: 'Card' }, 'Add to the phase "Phase 2: Payments": Card'],
    [{ op: 'set_done', entry: 'logo' }, 'Tick the todo: "Choose the logo"'],
    [{ op: 'set_done', entry: 'draw the form', done: false }, 'Untick the item: "Draw the form"'],
    [{ op: 'set_text', entry: 'logo', text: 'Draw the logo' }, 'Rename the todo "Choose the logo": Draw the logo'],
    [{ op: 'delete', entry: 'payments' }, 'Delete the phase and its items: "Phase 2: Payments"'],
    [{ op: 'delete', entry: 'logo' }, 'Delete the todo: "Choose the logo"'],
    [{ op: 'archive', entry: 'payments' }, 'Archive the phase: "Phase 2: Payments"'],
    [{ op: 'move', entry: 'check the password', phase: 'payments' }, 'Move the item: "Check the password", to the phase "Phase 2: Payments", to the last place'],
    [{ op: 'move', entry: 'texts', after: '' }, 'Move the todo: "Ask for the texts", in the first place'],
  ];
  const before = app.shape();
  for (const [change, label] of cases) {
    const { ok, error } = await app.change(change);
    assert.equal(ok, true, error);
    assert.deepEqual([app.question().title, app.question().answers, asked(app)], ['Change the plan', 'voice-or-click', ['Project: "Vela"', label]]);
    app.host.app.confirmations().closeAll();
  }
  assert.deepEqual([app.shape(), app.changes.of('user:voice')], [before, []]);
});

test('every kind of change is made on the yes, and is given back by the user', async (t) => {
  for (const change of [
    { op: 'add_phase', text: 'Security', after: 'login' },
    { op: 'add_todo', text: 'Call' },
    { op: 'add_item', phase: 'payments', text: 'Card' },
    { op: 'set_done', entry: 'logo' },
    { op: 'set_text', entry: 'logo', text: 'Draw the logo' },
    { op: 'delete', entry: 'login' },
    { op: 'archive', entry: 'payments' },
    { op: 'move', entry: 'check the password', phase: 'payments' },
    { op: 'move', entry: 'texts', after: '' },
    { op: 'move', entry: 'check the password', after: '' },
  ]) {
    const app = setUp(t);
    const before = app.shape();
    const { status, message } = await app.changed(change);
    assert.equal(status, 'done', message);
    assert.notDeepEqual(app.shape(), before, change.op);
    assert.deepEqual([app.steps.at(-1).is, app.steps.at(-1).acted.outcome], ['done', 'The plan was changed.']);
    const result = await app.undo();
    assert.equal(result.ok, true, `${change.op}: ${result.error}`);
    assert.deepEqual(app.shape(), before, change.op);
  }
});

test('several changes together are made together, and go back together', async (t) => {
  const app = setUp(t);
  const before = app.shape();
  await app.changed({ op: 'set_done', entry: 'logo' }, { op: 'set_text', entry: 'texts', text: 'Write the texts' }, { op: 'add_todo', text: 'Print' });
  assert.deepEqual(app.shape().todos, ['x Choose the logo', '  Write the texts', '  Print']);
  assert.equal(app.changes.of('user:voice').length, 1);
  assert.equal((await app.undo()).ok, true);
  assert.deepEqual(app.shape(), before);
});

test('what was changed since is not given back', async (t) => {
  const app = setUp(t);
  await app.changed({ op: 'set_done', entry: 'logo' });
  const { id } = app.plans.read('vela').todos[0];
  app.plans.applyOps('vela', [{ op: 'set_text', id, text: 'Mine' }], null);
  assert.match((await app.undo()).error, /changed since/);
  assert.equal(app.shape().todos[0], 'x Mine');
});

test('a plan that changed after the user was asked is left as it is', async (t) => {
  const app = setUp(t);
  const { value } = await app.change({ op: 'delete', entry: 'logo' });
  const { id } = app.plans.read('vela').todos[0];
  app.plans.applyOps('vela', [{ op: 'set_text', id, text: 'The only copy of the keys' }], null);
  const { status, message } = await app.yes(value.requestId);
  assert.equal(status, 'failed');
  assert.match(message, /changed after the user was asked/);
  assert.equal(app.shape().todos.length, 2);
});

test('a name of several: one that is open before one that is done, and else the user chooses which', async (t) => {
  const app = setUp(t);
  await app.changed({ op: 'add_todo', text: 'Logo of the shop' });
  const { error } = await app.change({ op: 'add_todo', text: 'Other' }, { op: 'set_done', entry: 'logo' });
  assert.match(error, /the user is choosing/);
  const { candidates, withChosen } = app.steps.at(-1);
  assert.deepEqual(
    candidates.map(({ name, where }) => [name, where]),
    [
      ['Choose the logo', 'Todo'],
      ['Logo of the shop', 'Todo'],
    ],
  );
  assert.deepEqual(withChosen('t9'), {
    changes: [
      { op: 'add_todo', text: 'Other' },
      { op: 'set_done', entry: 't9' },
    ],
  });
  await app.changed({ op: 'set_done', entry: candidates[0].ref });
  assert.equal((await app.change({ op: 'set_done', entry: 'logo' })).value.status, 'waiting', 'the other one is done');
  assert.match(asked(app)[1], /Logo of the shop/);
  app.host.app.confirmations().closeAll();
  // The items say which phase they are of.
  await app.changed({ op: 'add_item', phase: 'payments', text: 'Check the password again' });
  await app.change({ op: 'set_done', entry: 'check password' });
  assert.deepEqual(
    app.steps.at(-1).candidates.map(({ where }) => where),
    ['Item of Phase 1: Login', 'Item of Phase 2: Payments'],
  );
  assert.match((await app.call('read_plan', { phase: 'phase' })).error, /the user is choosing/);
  assert.deepEqual(app.steps.at(-1).withChosen('h1'), { done: false, phase: 'h1' });
});

test('a change that lacks what it needs is refused before anyone is asked', async (t) => {
  const app = setUp(t);
  for (const [change, why] of [
    [{ op: 'add_phase' }, /needs "text"/],
    [{ op: 'add_item', text: 'x' }, /needs "phase"/],
    [{ op: 'set_done' }, /needs "entry"/],
    [{ op: 'set_text', entry: 'logo' }, /needs "text"/],
    [{ op: 'archive', entry: 'texts' }, /^Nothing is called "texts"/],
    [{ op: 'explode' }, /^"changes" must be a list of 1 to 20 changes, .* entry, phase/],
    [{ op: 'set_done', id: 'x' }, /^"changes" must be a list of 1 to 20/],
  ])
    assert.match((await app.change(change)).error, why);
  assert.equal(app.question(), undefined);
});

test('a change that changes nothing leaves nothing in the log, and one the plan refuses says why', async (t) => {
  const app = setUp(t);
  const { status } = await app.changed({ op: 'set_text', entry: 'logo', text: 'Choose the logo' });
  assert.deepEqual([status, app.changes.of('user:voice')], ['done', []]);
  const { applyOps } = app.plans;
  app.plans.applyOps = () => ({ ok: false, error: 'The plan is full.' });
  const refused = await app.changed({ op: 'add_todo', text: 'One more' });
  assert.deepEqual([refused.status, refused.message], ['failed', 'The plan is full.']);
  app.plans.applyOps = applyOps;
  await app.changed({ op: 'add_todo', text: 'One more' });
  app.plans.applyOps = () => ({ ok: false, error: 'The plan is full.' });
  assert.match((await app.undo()).error, /The plan is full/);
});

test('a plan that cannot be read says so', async (t) => {
  const { world } = worldOnDisk(t);
  const app = createToolsApp({ world, plans: { read: () => ({ error: 'This project is gone.' }), applyOps: () => ({ ok: true }) } });
  assert.equal((await app.call('read_plan')).error, 'This project is gone.');
  assert.throws(() => planOf(undefined, 'vela'), /The plans cannot be read now/);
  const gone = { read: () => ({ error: 'gone' }) };
  const change = { projectId: 'vela', ops: [], by: 'user:voice' };
  assert.deepEqual([changePlan(gone, change), undoPlan(gone, { ...change, before: {}, after: {} }), undoPlan(undefined, { ...change, before: {}, after: {} })], [{ error: 'gone' }, { error: 'gone' }, { error: 'The plan cannot be read now.' }]);
  // A log that a newer version wrote, or a plan that went while it was changed.
  const empty = { read: () => ({ ok: true, phases: [], todos: [] }), applyOps: () => ({ ok: true, changed: true, created: [] }) };
  assert.deepEqual(undoPlan(empty, { ...change, before: { ops: 'x' }, after: { ids: 'x', seal: changePlan(empty, change).after.seal } }), null);
  let reads = 0;
  assert.equal(changePlan({ ...empty, read: () => (reads++ ? { error: 'gone' } : { ok: true, phases: [], todos: [] }) }, change), null);
  assert.deepEqual(json(changePlan(empty, change).before), { ops: [] });
});

test('a plan of another version, with what it leaves out, is read all the same', () => {
  const at = { done: false, archivedAt: null };
  const entries = entriesOf({ phases: [{ id: 'p', ...at }], todos: [{ id: 't', text: 'Logo', ...at }] });
  assert.deepEqual(
    entries.map(({ kind, text }) => [kind, text]),
    [
      ['phase', ''],
      ['todo', 'Logo'],
    ],
  );
  const item = (id) => ({ ...entries[1], kind: 'item', id, text: 'Form', phase: 'gone' });
  const looking = { entries: [item('a'), item('b')], conversation: new VoiceConversation(() => {}), withChosen: () => ({}) };
  assert.throws(
    () => entryNamed('form', ['item'], looking),
    ({ candidates }) => candidates.every(({ where }) => where === 'Item of ') && candidates.length === 2,
  );
});

test('a phase that was in the archive goes back there', async (t) => {
  const app = setUp(t);
  const {
    phases: [phase],
  } = app.plans.read('vela');
  app.plans.applyOps('vela', [{ op: 'archive', id: phase.id }], null);
  // As a plan that says it again to one that is there already, and one that takes it out.
  const change = {
    projectId: 'vela',
    ops: [
      { op: 'archive', id: phase.id },
      { op: 'unarchive', id: phase.id },
    ],
    by: 'user:voice',
  };
  const { before } = changePlan(app.plans, change);
  assert.deepEqual(
    json(before).ops.map(({ op }) => op),
    ['archive'],
  );
});
