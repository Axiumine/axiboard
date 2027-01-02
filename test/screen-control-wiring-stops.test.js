// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// More of the tests of screen-control-wiring.test.js.

'use strict';
// The mouse and the keyboard for a step of the voice's plan, put together with
// the app (src/main/app/screen-control-wiring.ts): the voice is the real one,
// and the windows, the hands and the microphone are made up.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { appPageEvent } = require('../testing/app-page-event');
const { next } = require('../testing/screen-control');
const { using, turns } = require('./helpers/screen-control-wiring-world');

test('where nobody can tell that the screen was locked, a yes is a short one', async (t) => {
  const world = using(t, { canTellLock: false });
  await world.start();
  assert.equal(world.question().title, 'Let Axiboard use "Numbers" for 3 minutes?');
});

test('while it goes on a word stops it or pauses it, and none has it go on: a sound of the computer could say that too', async (t) => {
  const world = using(t);
  await world.allowed();
  const say = (text) => {
    world.hear({ text });
    return world.plans.current().state;
  };
  assert.deepEqual([say('che bel tempo'), say('sì'), say('pausa')], ['approved', 'approved', 'paused']);
  assert.deepEqual([say('riprendi'), say('resume'), say('go on'), say('fallo tu')], ['paused', 'paused', 'paused', 'paused']);
  assert.equal(say('stop'), 'stopped');
  await turns();
  assert.deepEqual([world.hear, world.acts()], [null, 0]);
});

test('so do the keys, the lock and the user at the mouse, and "never mind" is a stop', async (t) => {
  const world = using(t, { holdsCli: true });
  await world.allowed();
  world.stopped();
  assert.deepEqual([world.plans.current().state, world.made.control.now().why], ['paused', 'screen']);
  world.plans.resume();
  await world.until(() => world.made.control.now().doing === 'thinking');
  world.touched();
  assert.deepEqual([world.plans.current().state, world.made.control.now().why], ['paused', 'user']);
  world.hear({ text: 'annulla tutto' });
  await turns();
  assert.equal(world.plans.current().state, 'stopped');
  world.touched();
  world.stopped();
});

test('a switch that is turned off ends the step, and turning it on again does not bring it back', async (t) => {
  for (const [turnOff, why] of [
    [
      (world) => {
        world.saved.axiboardUsesScreen = false;
        world.stopped(true);
        world.saved.axiboardUsesScreen = true;
      },
      /^Using the mouse and the keyboard was turned off in Settings, so this step stopped\.$/,
    ],
    [(world) => world.stopped(true), /^Looking at the screen was turned off in Settings, so this step stopped too\.$/],
  ]) {
    t.mock.timers.reset();
    t.mock.restoreAll();
    const world = using(t);
    const forget = t.mock.method(world.app.voice.model, 'forgetPictures', async () => {});
    await world.allowed();
    forget.mock.resetCalls();
    world.stopped(false);
    world.plans.resume();
    assert.equal(forget.mock.callCount(), 0, 'a pause keeps what was seen');
    turnOff(world);
    await world.until(() => world.made.control.now() === null);
    const [{ state, key }] = world.plans.current().steps;
    assert.deepEqual([state, world.hear, world.acts()], ['failed', null, 0]);
    assert.match(world.app.voice.board.work.noteOf(key), why);
    forget.mock.resetCalls();
    world.stopped(true);
    assert.equal(forget.mock.callCount(), 1, 'also with no step that goes on');
    world.plans.stop();
  }
});

test('a CLI that may no longer be asked gets no other picture: the step that asks it ends', async (t) => {
  const world = using(t, { holdsCli: true });
  await world.allowed();
  await world.until(() => world.made.control.now().doing === 'thinking');
  world.app.voice.board.thinkers.disallow('codex');
  assert.notEqual(world.made.control.now(), null);
  world.app.voice.board.thinkers.disallow('claude');
  await world.until(() => world.made.control.now() === null);
  const { asked } = world;
  let steps = 0;
  await world.until(() => {
    steps += 1;
    return steps > 40;
  });
  const [{ state, key }] = world.plans.current().steps;
  assert.deepEqual([state, world.acts(), world.asked], ['failed', 0, asked]);
  assert.match(world.app.voice.board.work.noteOf(key), /^You no longer allow Claude Code, so it gets no more pictures\./);
});

test('"Show me where" in a plan with "Guide me" looks once and marks the place: the hands are never asked for, nor their switch', async (t) => {
  const world = using(t, { settings: { axiboardUsesScreen: false, agentsSeeScreen: true }, answers: [JSON.stringify({ see: '', target: '', found: true, x: 5, y: 5 })] });
  const board = () => world.app.handlers.get('get-voice-board')(appPageEvent());
  const show = () => {
    const { id, revision, hash } = board().plan;
    return world.app.handlers.get('act-on-voice-plan')(appPageEvent(), { act: 'show-where', plan: { id, revision, hash }, stepId: 'step-1', app: 'Numbers', goesTo: 'Claude Code' });
  };
  await world.start('guide');
  assert.deepEqual(board().plan.steps[0].where, { apps: ['Numbers'], goesTo: 'Claude Code', whyNot: '', looking: null, waits: '', note: '' });
  assert.equal(await show(), '');
  assert.deepEqual([world.isUsed(), world.keysFor], [true, [true]], 'the keys that end it are held');
  await turns();
  assert.match(world.question().title, /Claude Code/);
  await world.yes();
  await world.until(() => board().plan.steps[0].where.looking === null);
  assert.deepEqual(
    world.drawn.map((marks) => marks.map(({ kind, text }) => [kind, text])),
    [
      [
        ['pointer', null],
        ['step', null],
      ],
    ],
  );
  assert.match(board().plan.steps[0].where.note, /^It is marked in the window of "Numbers"\./);
  assert.deepEqual([world.did, world.windows, world.isUsed(), world.keysFor], [[], [], false, [true, false]]);
  assert.deepEqual(
    world.app.changes
      .of('user:voice')
      .filter(({ tool }) => tool === 'screen')
      .map(({ op, targetId }) => [op, targetId]),
    [['look', 'Numbers']],
  );
  await show();
  world.stopped(false);
  assert.match(board().plan.steps[0].where.note, /^It was stopped/);
  await show();
  world.app.voice.board.thinkers.disallow('claude');
  assert.match(board().plan.steps[0].where.note, /^You no longer allow Claude Code/);
  assert.equal(world.acts(), 0);
});

test("the buttons of the frame are its page's alone", async (t) => {
  const world = using(t, { answers: [next({ target: 'Elimina tutto' })] });
  await world.allowed();
  const page = world.page();
  const ask = (what, event = page) => {
    world.handlers.get('ask-screen-control')(event, what);
    return world.plans.current().state;
  };
  assert.equal(world.handlers.get('get-screen-control')(page).app, 'Numbers');
  assert.equal(world.handlers.get('get-screen-control')(appPageEvent()), null);
  assert.deepEqual([ask('pause', appPageEvent()), ask('pause'), ask('resume')], ['approved', 'paused', 'approved']);
  await world.until(() => world.made.control.now().why === 'sure');
  assert.equal(ask('do-it'), 'paused', 'a click this soon was on its way to something else');
  let asked = 0;
  await world.until(() => {
    asked += 1;
    return asked > 40;
  });
  assert.equal(ask('do-it'), 'approved');
  assert.equal(ask('stop'), 'stopped');
});

test("the board says before the yes why such a step is the user's", async (t) => {
  for (const [options, why] of [
    [{ settings: { axiboardUsesScreen: false } }, /turned off/],
    [{ settings: { workReasoningProvider: 'codex' } }, /^Codex can read a picture only from a file/],
    [{ settings: { workReasoningProvider: 'local' } }, /^The local model is not reliable enough to use the screen\. Choose Claude Code in Settings › CLIs, or choose Guide me and do it yourself\.$/],
    [{ hasHands: false }, /on this system/],
  ]) {
    t.mock.timers.reset();
    t.mock.restoreAll();
    const world = using(t, options);
    await world.start();
    const { whyNoScreen, steps } = world.app.handlers.get('get-voice-board')(appPageEvent()).plan;
    assert.match(whyNoScreen, why);
    assert.deepEqual([steps[0].isYours, world.windows], [true, []]);
    world.plans.stop();
  }
});

test('on Windows it asks the system whether the frame is on another desktop', async (t) => {
  const world = using(t, { platform: 'win32' });
  await world.allowed();
  // What answers that is not on this computer: it counts as in sight, as for the sign of the microphone.
  await world.doIt();
  await world.until(() => world.plans.current().state === 'done');
  assert.equal(world.acts(), 1);
});

test('the screen is used without a question when the user lets it, and one of the Mac is still told of before', async (t) => {
  for (const [settings, code, asks] of [
    [{ voiceMayUseScreen: true }, null, false],
    [{ voiceMayUseScreen: true }, '1234', true],
    [{}, null, true],
  ]) {
    const world = using(t, { settings, code });
    await world.start();
    assert.equal(world.question() !== undefined, asks, JSON.stringify([settings, code]));
    if (!asks) {
      await world.until(() => world.plans.current().state === 'done' || world.made.control.now()?.why === 'sure');
      assert.equal(world.made.control.now()?.why, 'sure', 'a click with no name waits for the user');
    }
    world.plans.stop();
    await turns();
    t.mock.reset();
    t.mock.timers.reset();
  }
});

test('a plan that a device approved takes a yes for the screen, and a click for what may not come back, whatever is allowed', async (t) => {
  const world = using(t, { settings: { voiceMayUseScreen: true, voiceMayDoLasting: true, voiceMayWhenUnsure: true } });
  await world.start('do-it', { fromDevice: true });
  assert.notEqual(world.question(), undefined);
  assert.equal(world.acts(), 0);
  await world.yes();
  await world.until(() => world.plans.current().state === 'done' || world.made.control.now()?.why === 'sure');
  assert.equal(world.made.control.now()?.why, 'sure');
});

test('a step that was paused at the mouse goes on at the computer, and not from a device', async (t) => {
  const world = using(t);
  await world.allowed();
  const { acts } = world.app.voice.board;
  assert.equal(await acts.actFromDevice({ act: 'pause' }), '');
  await turns();
  assert.equal(world.plans.current().state, 'paused');
  assert.match(await acts.actFromDevice({ act: 'resume' }), /go on at the computer/);
  assert.deepEqual([world.plans.current().state, world.plans.current().isFromDevice], ['paused', false]);
  assert.equal(await acts.actFromDevice({ act: 'stop' }), '');
});

test('with what cannot be undone allowed as well, nothing is asked at all', async (t) => {
  const world = using(t, { settings: { voiceMayUseScreen: true, voiceMayDoLasting: true } });
  await world.start();
  await world.until(() => world.plans.current().state === 'done');
  assert.deepEqual([world.question(), world.acts()], [undefined, 1]);
});
