// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// More of the tests of voice-spoken-control.test.js.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { takeOut } = require('../testing/reasoning');
const { createVoiceApp, settled } = require('../testing/voice-app');
const { speaking, PLAN, WORK } = require('./helpers/voice-spoken-control-world');

test('a list that came after the plan takes the yes and the no: neither is for the plan', async (t) => {
  const app = speaking(t);
  const { list } = app.voice.spoken;
  app.propose(PLAN);
  const { offer } = app;
  const state = () => app.voice.plans.current().state;
  offer(1);
  assert.deepEqual([await app.say('sì'), state()], [{ did: 'picked', place: 1 }, 'proposed']);
  offer(2);
  assert.deepEqual([await app.say('sì'), state()], [{ did: 'which-one' }, 'proposed']);
  assert.deepEqual([await app.say('no'), state(), list.count()], [{ did: 'withdrawn' }, 'proposed', 0]);
  offer(2);
  assert.deepEqual(await app.say('fallo tu'), { did: 'approved', mode: 'do-it' }, 'this is said of a plan');
});

test('a change that may be for the board or for the project is asked about', async (t) => {
  const app = speaking(t);
  assert.equal(await app.say('aggiungi al piano i test'), null, 'no plan is on the board');
  app.propose({ ...PLAN, questions: ['Quale framework di test?'] });
  assert.deepEqual(await app.say('aggiungi al piano i test'), { did: 'which-plan' });
  assert.equal(await app.say('aggiungi al piano di App i test'), null, 'a project by its name');
  assert.equal(app.voice.board.board.view().thinking, null);
  assert.deepEqual(await app.say('usa un framework di test leggero'), { did: 'thinking', at: 'change' }, 'it answers the board');
});

test('while the plan is written again a yes is for nothing, and nobody else can be asked to think', async (t) => {
  const app = speaking(t);
  const { board } = app.voice.board;
  assert.deepEqual(await app.say('ragionaci con Codex'), { did: 'nobody-thinks' }, 'there is no task on the board');
  app.propose(PLAN);
  t.mock.method(board, 'isRewriting', () => true);
  assert.deepEqual(await app.say('sì'), { did: 'rewriting' });
  assert.equal(app.voice.plans.current().state, 'proposed');
  t.mock.method(board, 'thinkWith', () => 'at-work');
  assert.deepEqual(await app.say('ragionaci con Codex'), { did: 'at-work' });
});

test('the sessions of an approved step start as they were approved, once the step before is done', async (t) => {
  const app = speaking(t);
  const plan = app.propose(PLAN);
  assert.throws(() => app.voice.plans.begin(plan, 'step-1'), /has not approved/);
  assert.equal(await app.say('fatto'), null, 'no step is being done');
  await app.say('sì');
  await settled();
  assert.deepEqual([app.launches.length, app.voice.board.board.view().plan.steps[0].isYours], [0, true]);
  app.wait(1000);
  assert.deepEqual(await app.say('fatto'), { did: 'step-done' });
  await settled();
  assert.deepEqual([app.launches[0].spec.initialPrompt, app.launches[0].trusted], ['Task:\nWrite it', { origin: 'voice' }]);
  const [{ sessionId, state }] = app.voice.board.board.view().plan.steps[1].sessions;
  assert.deepEqual([sessionId, state, app.launches.length], ['new-1', 'working', 1]);
});

test('a folder that changed after the approval, or a plan that was stopped: the session of the step does not start', async (t) => {
  const app = speaking(t);
  app.propose({
    goal: 'x',
    steps: [
      {
        text: 'Code',
        does: ['adds'],
        sessions: [
          { project: 'App', prompt: 'a' },
          { project: 'App', prompt: 'b' },
        ],
      },
    ],
  });
  app.world.settings.permissionMode = 'bypassPermissions';
  await app.say('sì');
  await settled();
  const [{ state, note }] = app.voice.board.board.view().plan.steps;
  assert.deepEqual([state, app.launches.length], ['failed', 0]);
  assert.match(note, /changed after the user was asked/);
  app.world.settings.permissionMode = null;
  assert.deepEqual(await app.say('riprova'), { did: 'began-again' });
  assert.deepEqual(await app.say('stop'), { did: 'stopped' });
  await settled();
  assert.ok(app.launches.length < 2);
  assert.equal(await app.say('riprova'), null);
});

test('a session of a step that did not start is started again, those that did are not', async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1_000_000 });
  const app = createVoiceApp({ answer: (nth) => (nth === 2 ? { error: 'No room.' } : null) });
  const {
    control,
    plans,
    board: { board },
  } = app.voice;
  const code = {
    text: 'Code',
    does: ['adds'],
    sessions: [
      { project: 'App', prompt: 'a' },
      { project: 'App', prompt: 'b' },
    ],
  };
  const click = async (plan) => {
    plans.inSight(plan, 1, true);
    plans.approve(plan, 'do-it');
    // Two sessions, one after the other.
    await settled();
    await settled();
  };
  await click(control.propose({ goal: 'x', steps: [code, { text: 'Look', does: ['adds'] }] }, control.startConversation()));
  assert.deepEqual([board.view().plan.steps[0].state, board.view().plan.steps[0].note], ['failed', 'The session did not start. No room.']);
  assert.equal(takeOut(plans, 2), 'removed', 'a new text to approve, with the step as it was');
  await click(plans.current());
  assert.deepEqual(
    board.view().plan.steps[0].sessions.map(({ sessionId }) => sessionId),
    ['new-1', 'new-3'],
  );
  assert.deepEqual(
    app.launches.map(({ spec }) => spec.initialPrompt),
    ['Task:\na', 'Task:\nb', 'Task:\nb'],
  );
  plans.stop();
});

test('where the user does the steps, the app starts no session', async (t) => {
  const app = speaking(t);
  const { plans, sessions } = app.voice;
  const plan = app.propose({ goal: 'x', steps: [{ text: 'Code', does: ['adds'], sessions: [WORK] }] });
  assert.deepEqual(await app.say('guidami'), { did: 'approved', mode: 'guide' });
  await assert.rejects(sessions.startThoseOf(plans.begin(plan, 'step-1')), /The user does the steps of this plan/);
  assert.deepEqual(app.launches, []);
});

test("the model's other text for a plan is to be approved again", async (t) => {
  const app = speaking(t);
  app.propose(PLAN);
  await app.say('sì');
  const next = app.voice.control.revise({ ...PLAN, goal: 'Another' }, app.conversation);
  assert.deepEqual([next.revision, next.state], [2, 'proposed']);
  assert.throws(() => app.voice.control.propose({ goal: 'x', steps: [{ text: 'x', does: ['adds'], sessions: [{ project: 'Nowhere', prompt: 'x' }] }] }, app.conversation), /No project named/);
});

test('tried again, a session of a step that was closed starts anew, and the others stay', async (t) => {
  const app = speaking(t);
  app.propose({
    goal: 'x',
    steps: [
      {
        text: 'Code',
        does: ['adds'],
        sessions: [
          { project: 'App', prompt: 'a' },
          { project: 'App', prompt: 'b' },
        ],
      },
    ],
  });
  await app.say('fallo tu');
  await settled();
  Object.assign(app.world.live.get('new-1'), { busy: false, exited: true });
  Object.assign(app.world.live.get('new-2'), { busy: false });
  app.control.shared.live.onEvent('process-exited', ['new-1', 1]);
  app.control.shared.live.onEvent('cli-busy-state', ['new-2', false]);
  for (let turn = 0; turn < 5; turn++) await settled();
  const { board } = app.voice.board;
  assert.deepEqual(board.view().plan.steps[0].state, 'failed');
  assert.deepEqual(await app.say('riprova'), { did: 'began-again' });
  await settled();
  assert.deepEqual(
    app.launches.map(({ spec }) => spec.initialPrompt),
    ['Task:\na', 'Task:\nb', 'Task:\na'],
  );
  assert.deepEqual(
    board.view().plan.steps[0].sessions.map(({ sessionId }) => sessionId),
    ['new-3', 'new-2'],
  );
});

test('a yes to a plan that waited too long is told so; once the board is cleared it is for the model', async (t) => {
  const app = speaking(t);
  app.propose(PLAN);
  app.voice.plans.inSight(app.voice.plans.current(), 1, false);
  t.mock.timers.tick(31 * 60_000);
  assert.deepEqual([await app.say('fallo tu'), await app.say('sì')], [{ did: 'expired' }, { did: 'expired' }]);
  app.voice.board.board.windowClosed();
  assert.equal(await app.say('fallo tu'), null);
});

test('a step is explained by its number, when the plan has it', async (t) => {
  const app = speaking(t);
  assert.equal(await app.say('spiega meglio il passo 2'), null, 'no plan');
  app.propose(PLAN);
  assert.deepEqual(
    [await app.say('spiega meglio il passo 2'), await app.say('explain step 9')],
    [
      { did: 'thinking', at: 'explanation' },
      { did: 'no-step-to-explain', step: 9 },
    ],
  );
  assert.deepEqual(await app.say('annulla'), { did: 'left-thinking' });
  assert.equal(app.voice.plans.current().state, 'proposed');
});

test('the effort of a session in a plan is part of what is approved, and a start that failed without a word is told all the same', async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1_000_000 });
  const app = createVoiceApp({ answer: () => ({}) });
  const {
    control,
    plans,
    board: { board },
  } = app.voice;
  control.propose({ goal: 'x', steps: [{ text: 'Code', does: ['adds'], sessions: [{ ...WORK, cli: 'claude', model: 'opus', effort: 'high' }] }] }, control.startConversation());
  plans.inSight(plans.current(), 1, true);
  plans.approve(plans.current(), 'do-it');
  await settled();
  const [
    {
      note,
      sessions: [{ details }],
    },
  ] = board.view().plan.steps;
  assert.match(details.map(({ value }) => value).join(' '), /high/i);
  assert.equal(note, 'The session did not start.');
  plans.stop();
});

test('"done" said of a step that failed does not go on: its work may not be there', async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1_000_000 });
  const app = createVoiceApp({ answer: () => ({ error: 'No room.' }) });
  const { control, plans, spoken } = app.voice;
  control.propose(
    {
      goal: 'x',
      steps: [
        { text: 'Code', does: ['adds'], sessions: [{ project: 'App', prompt: 'a' }] },
        { text: 'Look', does: ['adds'] },
      ],
    },
    control.startConversation(),
  );
  plans.inSight(plans.current(), 1, true);
  plans.approve(plans.current(), 'do-it');
  await settled();
  await settled();
  t.mock.timers.tick(5000);
  assert.deepEqual([await spoken.hear('fatto', Date.now(), 'hand'), plans.current().steps.map(({ state }) => state)], [{ did: 'step-failed' }, ['failed', 'waiting']]);
  plans.stop();
});
