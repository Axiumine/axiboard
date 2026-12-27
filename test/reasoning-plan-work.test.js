// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// An approved plan, carried out: the sessions of a step together, the next step
// when they are done, what is the user's to do, and what happens when a session
// does not start, ends too soon, or the plan is paused, changed or stopped.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');
const { resolve, settled, step, takeOut } = require('../testing/reasoning');

const { PlanWork } = require(srcPaths.file('src/main/reasoning/plan-work'));
const { ReasoningProblem } = require(srcPaths.file('src/main/reasoning/problem'));
const { PlanProposals } = require(srcPaths.file('src/main/manage/plan-proposals'));
const { planContent } = require(srcPaths.file('src/main/manage/plan-content'));
const { NotStarted } = require(srcPaths.file('src/main/voice/voice-sessions'));
const { Refusal } = require(srcPaths.file('session-control-messages'));
const { NotSeen } = require(srcPaths.file('src/main/screen/not-seen'));

const contentOf = (...steps) => planContent({ goal: 'x', steps }, resolve);
const withSessions = (...prompts) => step({ sessions: prompts.map((prompt) => ({ project: 'App', prompt })) });

/** A plan in the hands of PlanWork. `end(id, state)` ends the work of a session; `refuses` is thrown by the next start. */
function working(...steps) {
  const world = { startedFor: [], waits: new Map(), refuses: null, told: 0, errors: [], whyNoScreen: 'It is turned off.', left: '', followed: 0, onScreen: [], screen: '', beforeScreenEnds: () => {}, holdsAfter: 0, release: () => {} };
  const ofStep = new Map();
  const plans = new PlanProposals({ changed: (plan) => work.follow(plan) });
  const screen = {
    whyNot: () => world.whyNoScreen,
    whatLeft: () => world.left,
    follow: () => {
      world.followed++;
    },
    carryOut: async (approved, signal) => {
      world.onScreen.push([approved.step.text, signal.aborted]);
      world.beforeScreenEnds();
      return world.screen;
    },
  };
  const work = new PlanWork({
    plans,
    changed: () => {
      world.told++;
    },
    log: { error: (...args) => world.errors.push(args) },
    sessions: {
      startThoseOf: async (approved) => {
        plans.check(approved);
        world.startedFor.push(approved.step.text);
        const started = ofStep.get(approved.key) ?? [];
        ofStep.set(approved.key, started);
        for (const { prompt } of approved.step.sessions.slice(started.length)) {
          plans.check(approved);
          const err = world.refuses;
          world.refuses = null;
          if (err) throw err;
          started.push({ sessionId: prompt });
          if (started.length === world.holdsAfter)
            await new Promise((go) => {
              world.release = go;
            });
        }
        return started;
      },
    },
    live: {
      waitFor: ([id], { signal, until }) =>
        new Promise((resolveWait) => {
          assert.equal(until, 'idle');
          signal.addEventListener('abort', () => {
            resolveWait(null);
          });
          world.waits.set(id, resolveWait);
        }),
    },
  });
  work.useScreen(screen);
  const plan = plans.propose(contentOf(...steps), 'click');
  const approve = (mode = 'do-it') => {
    const now = plans.current();
    plans.inSight(now, 1, true);
    assert.equal(plans.approve(now, mode), 'approved');
    return settled();
  };
  const states = () => plans.current().steps.map(({ state }) => state);
  const end = async (id, state) => {
    world.waits.get(id)({ done: state ? [{ state }] : [] });
    await settled();
  };
  /** The click on "Done" of the step at this place, from 0, in the text there is; the one to do now if none is given. */
  const done = (at = states().findIndex((state) => state !== 'done')) => {
    const now = plans.current();
    return work.stepDone(now, now.steps[at]?.id ?? '');
  };
  const note = (at = 0) => work.noteOf(plans.current().steps[at].key);
  return Object.assign(world, { plans, work, plan, approve, states, end, note, done });
}

test("nothing begins before the yes; then a step's sessions work together, and the next waits for all of them", async () => {
  const world = working(withSessions('a', 'b'), withSessions('c'));
  await settled();
  assert.deepEqual([world.startedFor.length, world.done(), world.work.tryAgain()], [0, false, false]);
  await world.approve();
  assert.deepEqual([[...world.waits.keys()], world.states(), world.done()], [['a', 'b'], ['running', 'waiting'], false]);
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

test("a step with no session, and one that uses the screen, are the user's; a guided plan is theirs from end to end", async () => {
  const world = working(step(), step({ apps: ['Figma'] }), withSessions('a'));
  await world.approve();
  const yours = () => world.plans.current().steps.map(({ id }) => world.work.isYours(world.plans.current(), id));
  assert.deepEqual([yours(), world.work.tryAgain()], [[true, false, false], false]);
  assert.equal(world.done(), true);
  assert.deepEqual(
    [yours(), world.states()],
    [
      [false, true, false],
      ['done', 'waiting', 'waiting'],
    ],
  );
  world.done();
  await settled();
  assert.deepEqual([yours(), world.waits.has('a')], [[false, false, false], true]);
  const guided = working(withSessions('a'), withSessions('b'));
  await guided.approve('guide');
  assert.equal(guided.startedFor.length, 0);
  guided.done();
  guided.done();
  assert.deepEqual([guided.plans.current().state, guided.startedFor.length, guided.done()], ['done', 0, false]);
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
  for (const [err, note, logged] of [
    [new Refusal('Too many sessions.'), 'Too many sessions.', 0],
    [new NotSeen('Call look_at_screen again.', 'The window was closed.'), 'The window was closed.', 0],
    [new ReasoningProblem('Ollama is not running.', new Error('what it printed')), 'Ollama is not running.', 0],
    [new TypeError('secret'), 'Something went wrong, and it was not done.', 1],
  ]) {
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
  assert.equal(world.done(), true);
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
  assert.equal(takeOut(world.plans, 3), 'removed');
  await settled();
  assert.deepEqual([world.plans.current().state, world.states()], ['proposed', ['stopped', 'waiting']]);
  await world.approve();
  assert.deepEqual([world.states(), [...world.waits.keys()]], [['running', 'waiting'], ['a']]);
});

test('where the app can use the screen, such a step is its own: after its sessions, and with why it was not done', async () => {
  const world = working(step({ text: 'disegna', apps: ['Figma'], sessions: [{ project: 'App', prompt: 'a' }] }), step({ text: 'apri', apps: ['Figma'] }));
  world.whyNoScreen = '';
  await world.approve();
  assert.deepEqual([world.work.whyNoScreen(), world.onScreen, world.states()], ['', [], ['running', 'waiting']]);
  assert.ok(world.followed > 0);
  world.screen = 'The app was closed.';
  await world.end('a', 'idle');
  assert.deepEqual([world.onScreen, world.states(), world.note()], [[['disegna', false]], ['failed', 'waiting'], 'The app was closed.']);
  world.left = '2 pictures of the window went to Claude Code.';
  assert.equal(world.note(), 'The app was closed. 2 pictures of the window went to Claude Code.');
  world.screen = '';
  world.work.tryAgain();
  await settled();
  await world.end('a', 'idle');
  assert.deepEqual([world.onScreen.length, world.plans.current().state], [3, 'done']);
});

test('what a step on the screen ends with while the plan is paused stays: its time may be over', async () => {
  const world = working(step({ text: 'apri', apps: ['Figma'] }));
  world.whyNoScreen = '';
  world.screen = 'Its time is over.';
  world.beforeScreenEnds = () => {
    world.plans.pause();
  };
  await world.approve();
  assert.deepEqual([world.states(), world.note(), world.plans.current().state], [['failed'], 'Its time is over.', 'paused']);
});

test('an app that is never used leaves its step to the user, also where the app can use the screen', async () => {
  const world = working(step({ text: 'apri', apps: ['Figma', 'Terminal'] }));
  world.whyNoScreen = '';
  await world.approve();
  assert.deepEqual([world.onScreen, world.states()], [[], ['waiting']]);
  assert.equal(world.done(), true);
  assert.equal(world.plans.current().state, 'done');
});

test('where the app can no longer use the screen when the sessions of a step are done, the step fails with why', async () => {
  const world = working(step({ text: 'disegna', apps: ['Figma'], sessions: [{ project: 'App', prompt: 'a' }] }));
  world.whyNoScreen = '';
  await world.approve();
  world.work.useScreen(null);
  await world.end('a', 'idle');
  assert.deepEqual([world.states(), world.note()], [['failed'], 'Axiboard cannot use the screen now.']);
});

test('"Done" is for the step it was pressed on: the second press of a double click does not do the next one too', async () => {
  const world = working(step({ text: 'copia' }), step({ text: 'controlla la copia' }), withSessions('cancella'));
  await world.approve();
  const pressed = world.plans.current();
  assert.deepEqual([world.work.stepDone(pressed, 'step-1'), world.work.stepDone(pressed, 'step-1'), world.states()], [true, false, ['done', 'waiting', 'waiting']]);
  assert.deepEqual([world.work.stepDone(pressed, 'step-3'), world.startedFor], [false, []], 'nor one whose turn has not come');
  takeOut(world.plans, 3);
  await world.approve();
  assert.equal(world.work.stepDone(pressed, 'step-2'), false, 'the text is another');
  assert.equal(world.done(), true);
});

test('"done", said, is for the step that was in front as it was said, and never for one that failed', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
  const world = working(step({ text: 'copia' }), step({ text: 'controlla' }), withSessions('a'));
  assert.equal(world.work.stepDoneByVoice(Date.now()), 'none');
  await world.approve();
  const saidAt = Date.now() + 5000;
  t.mock.timers.tick(5000);
  assert.equal(world.done(), true);
  t.mock.timers.tick(900);
  assert.deepEqual([world.work.stepDoneByVoice(saidAt), world.work.stepDoneByVoice(Date.now()), world.states()], ['too-soon', 'too-soon', ['done', 'waiting', 'waiting']], 'it was of the one before');
  t.mock.timers.tick(100);
  assert.equal(world.work.stepDoneByVoice(Date.now()), 'done');
  await settled();
  t.mock.timers.tick(5000);
  assert.equal(world.work.stepDoneByVoice(Date.now()), 'none', 'the app is doing it');
  await world.end('a', 'closed');
  t.mock.timers.tick(5000);
  assert.deepEqual([world.work.stepDoneByVoice(Date.now()), world.states()[2]], ['failed', 'failed']);
});

test('paused while its sessions start, a step waits as it is; going on starts only what is missing', async () => {
  const world = working(withSessions('a', 'b'));
  world.holdsAfter = 1;
  await world.approve();
  world.plans.pause();
  world.release();
  await settled();
  assert.deepEqual([world.states(), world.note(), world.startedFor.length], [['stopped'], '', 1]);
  world.plans.resume();
  await settled();
  assert.deepEqual([world.states(), [...world.waits.keys()]], [['running'], ['a', 'b']]);
  await world.end('a', 'idle');
  await world.end('b', 'idle');
  assert.equal(world.plans.current().state, 'done');
});

test('a step on the screen that a pause cuts short waits too, and is not one that failed', async () => {
  const world = working(step({ text: 'apri', apps: ['Figma'] }));
  world.whyNoScreen = '';
  world.beforeScreenEnds = () => {
    world.plans.pause();
    throw new Refusal('This call was cancelled.');
  };
  await world.approve();
  assert.deepEqual([world.states(), world.note()], [['stopped'], '']);
  world.beforeScreenEnds = () => {};
  world.plans.resume();
  await settled();
  assert.equal(world.plans.current().state, 'done');
});
