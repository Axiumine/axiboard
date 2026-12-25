// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// An approved plan, carried out: the sessions of a step together, the next step
// when they are done, what is the user's to do, and what happens when a session
// does not start, ends too soon, or the plan is paused, changed or stopped.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');
const { resolve, settled, step } = require('../testing/reasoning');

const { PlanWork } = require(srcPaths.file('src/main/reasoning/plan-work'));
const { PlanProposals } = require(srcPaths.file('src/main/manage/plan-proposals'));
const { planContent } = require(srcPaths.file('src/main/manage/plan-content'));
const { NotStarted } = require(srcPaths.file('src/main/voice/voice-sessions'));
const { Refusal } = require(srcPaths.file('session-control-messages'));

const contentOf = (...steps) => planContent({ goal: 'x', steps }, resolve);
const withSessions = (...prompts) => step({ sessions: prompts.map(prompt => ({ project: 'App', prompt })) });

/** A plan in the hands of PlanWork. `end(id, state)` ends the work of a session; `refuses` is thrown by the next start. */
function working(...steps) {
  const world = { startedFor: [], waits: new Map(), refuses: null, told: 0, errors: [], isScreenReady: false, hasScreen: true, onScreen: [], screen: '' };
  const ofStep = new Map();
  const plans = new PlanProposals({ changed: plan => work.follow(plan) });
  const screen = { isReady: () => world.isScreenReady, carryOut: async (approved, signal) => { world.onScreen.push([approved.step.text, signal.aborted]); return world.screen; } };
  const work = new PlanWork({
    plans, get screen() { return world.hasScreen ? screen : undefined; }, changed: () => { world.told++; }, log: { error: (...args) => world.errors.push(args) },
    sessions: {
      startThoseOf: async (approved) => {
        plans.check(approved);
        world.startedFor.push(approved.step.text);
        const started = ofStep.get(approved.key) ?? [];
        ofStep.set(approved.key, started);
        for (const { prompt } of approved.step.sessions.slice(started.length)) {
          const err = world.refuses;
          world.refuses = null;
          if (err) throw err;
          started.push({ sessionId: prompt });
        }
        return started;
      },
    },
    live: {
      waitFor: ([id], { signal, until }) => new Promise((resolveWait) => {
        assert.equal(until, 'idle');
        signal.addEventListener('abort', () => { resolveWait(null); });
        world.waits.set(id, resolveWait);
      }),
    },
  });
  const plan = plans.propose(contentOf(...steps), 'click');
  const approve = (mode = 'do-it') => { const now = plans.current(); plans.inSight(now, 1, true); assert.equal(plans.approve(now, mode), 'approved'); return settled(); };
  const states = () => plans.current().steps.map(({ state }) => state);
  const end = async (id, state) => { world.waits.get(id)({ done: state ? [{ state }] : [] }); await settled(); };
  const note = (at = 0) => work.noteOf(plans.current().steps[at].key);
  return Object.assign(world, { plans, work, plan, approve, states, end, note });
}

test('nothing begins before the yes; then a step\'s sessions work together, and the next waits for all of them', async () => {
  const world = working(withSessions('a', 'b'), withSessions('c'));
  await settled();
  assert.deepEqual([world.startedFor.length, world.work.stepDone(), world.work.tryAgain()], [0, false, false]);
  await world.approve();
  assert.deepEqual([[...world.waits.keys()], world.states(), world.work.stepDone()], [['a', 'b'], ['running', 'waiting'], false]);
  await world.end('a', 'idle');
  assert.deepEqual([world.states(), world.waits.has('c')], [['running', 'waiting'], false]);
  await world.end('b', 'idle');
  assert.deepEqual([world.states(), world.waits.has('c')], [['done', 'running'], true]);
  await world.end('c', 'idle');
  assert.equal(world.plans.current().state, 'done');
});

test('a session that waits for the user has not finished, nor one that takes long', async (t) => {
  const world = working(withSessions('a'));
  await world.approve();
  await world.end('a', null);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  await world.end('a', 'waiting');
  assert.deepEqual(world.states(), ['running']);
});

test('a step with no session, and one that uses the screen, are the user\'s; a guided plan is theirs from end to end', async () => {
  const world = working(step(), step({ apps: ['Figma'] }), withSessions('a'));
  await world.approve();
  const yours = () => world.plans.current().steps.map(({ id }) => world.work.isYours(world.plans.current(), id));
  assert.deepEqual([yours(), world.work.tryAgain()], [[true, false, false], false]);
  assert.equal(world.work.stepDone(), true);
  assert.deepEqual([yours(), world.states()], [[false, true, false], ['done', 'waiting', 'waiting']]);
  world.work.stepDone();
  await settled();
  assert.deepEqual([yours(), world.waits.has('a')], [[false, false, false], true]);
  const guided = working(withSessions('a'), withSessions('b'));
  await guided.approve('guide');
  assert.equal(guided.startedFor.length, 0);
  guided.work.stepDone();
  guided.work.stepDone();
  assert.deepEqual([guided.plans.current().state, guided.startedFor.length, guided.work.stepDone()], ['done', 0, false]);
});

test('a session that does not start fails the step, with why; tried again, only what did not start is started', async () => {
  const world = working(withSessions('a', 'b'), withSessions('c'));
  world.refuses = new NotStarted('The folder is gone.');
  await world.approve();
  assert.deepEqual([world.states(), world.note()], [['failed', 'waiting'], 'The session did not start. The folder is gone.']);
  assert.equal(world.work.tryAgain(), true);
  await settled();
  assert.deepEqual([world.states(), world.note(), [...world.waits.keys()]], [['running', 'waiting'], '', ['a', 'b']]);
});

test('why a step failed: a refusal in its words, a bug in none of its own', async () => {
  for (const [err, note, logged] of [[new Refusal('Too many sessions.'), 'Too many sessions.', 0], [new TypeError('secret'), 'Something went wrong, and it was not done.', 1]]) {
    const world = working(withSessions('a'));
    world.refuses = err;
    await world.approve();
    assert.deepEqual([world.note(), world.errors.length], [note, logged]);
  }
});

test('a session closed before it had finished fails the step, which the user may call done', async () => {
  const world = working(withSessions('a'), step());
  await world.approve();
  await world.end('a', 'exited');
  assert.deepEqual([world.states(), world.note()], [['failed', 'waiting'], 'One of its sessions was closed before it had finished. Try again starts another in its place. If its work is done, press Done.']);
  assert.equal(world.work.stepDone(), true);
  assert.deepEqual([world.states(), world.note()], [['done', 'waiting'], '']);
});

test('while it is paused the step at work ends, and the next does not begin; a stop leaves the sessions alone', async () => {
  const world = working(withSessions('a'), withSessions('b'), withSessions('c'));
  await world.approve();
  world.plans.pause();
  await world.end('a', 'idle');
  assert.deepEqual([world.states(), world.waits.has('b')], [['done', 'waiting', 'waiting'], false]);
  world.plans.resume();
  await settled();
  assert.equal(world.waits.has('b'), true);
  world.plans.stop();
  await settled();
  assert.deepEqual([world.states(), world.waits.has('c')], [['done', 'stopped', 'waiting'], false]);
});

test('a step taken out while one is at work: after the new yes it goes on with the sessions it had', async () => {
  const world = working(withSessions('a'), withSessions('b'), step());
  await world.approve();
  assert.equal(world.plans.removeStep(3), 'removed');
  await settled();
  assert.deepEqual([world.plans.current().state, world.states()], ['proposed', ['stopped', 'waiting']]);
  await world.approve();
  assert.deepEqual([world.states(), [...world.waits.keys()]], [['running', 'waiting'], ['a']]);
});

test('where the app can use the screen, such a step is its own: after its sessions, and with why it was not done', async () => {
  const world = working(step({ text: 'disegna', apps: ['Figma'], sessions: [{ project: 'App', prompt: 'a' }] }), step({ text: 'apri', apps: ['Figma'] }));
  world.isScreenReady = true;
  await world.approve();
  assert.deepEqual([world.work.canUseScreen(), world.onScreen, world.states()], [true, [], ['running', 'waiting']]);
  world.screen = 'The app was closed.';
  await world.end('a', 'idle');
  assert.deepEqual([world.onScreen, world.states(), world.note()], [[['disegna', false]], ['failed', 'waiting'], 'The app was closed.']);
  world.screen = '';
  world.work.tryAgain();
  await settled();
  await world.end('a', 'idle');
  assert.deepEqual([world.onScreen.length, world.plans.current().state], [3, 'done']);
});

test('an app that is never used leaves its step to the user, also where the app can use the screen', async () => {
  const world = working(step({ text: 'apri', apps: ['Figma', 'Terminal'] }));
  world.isScreenReady = true;
  await world.approve();
  assert.deepEqual([world.onScreen, world.states()], [[], ['waiting']]);
  assert.equal(world.work.stepDone(), true);
  assert.equal(world.plans.current().state, 'done');
});

test('where the app can no longer use the screen when the sessions of a step are done, the step fails with why', async () => {
  const world = working(step({ text: 'disegna', apps: ['Figma'], sessions: [{ project: 'App', prompt: 'a' }] }));
  world.isScreenReady = true;
  await world.approve();
  world.hasScreen = false;
  await world.end('a', 'idle');
  assert.deepEqual([world.states(), world.note()], [['failed'], 'Axiboard cannot use the screen now.']);
});
