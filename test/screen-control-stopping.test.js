// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// More of the tests of screen-control.test.js.

'use strict';
// A step of an approved plan done with the mouse and the keyboard: one act for
// each picture, only in the apps of the step, for fifteen minutes, and nothing
// while it is paused.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { asksAbout, CLAUDE, knowing: controlled, sayDoIt, DONE, next, typed, until } = require('../testing/screen-control');
const { settled } = require('../testing/reasoning');
const { windowOf } = require('../testing/screen-fakes');
const srcPaths = require('../testing/paths');

const { Refusal } = require(srcPaths.file('src/main/session-control-messages'));
const { NotSeen } = require(srcPaths.file('src/main/screen/not-seen'));

test('a stop ends it wherever it is, and lets go of everything', async () => {
  for (const when of ['onThink', 'onAct', 'onSleep']) {
    const world = controlled({ answers: [next(), next()] });
    world[when] = () => {
      world.stop();
    };
    assert.match(await world.run(), /cancelled/, when);
    assert.deepEqual([world.did.slice(-2), world.control.now()], [[['stop'], ['end']], null], when);
  }
});

test('without its frame in sight nothing is done: it pauses', async () => {
  const world = controlled({ answers: [next(), next()] });
  world.isSeen = false;
  const ended = world.run();
  await until(() => world.control.now()?.doing === 'paused');
  assert.deepEqual([world.control.now().why, world.acts()], ['unseen', []]);
  world.isSeen = true;
  world.plans.resume();
  assert.equal(await ended, '');
  assert.equal(world.acts().length, 1);
});

test("a menu of the app is the app's, and one of another program is not", async () => {
  const menu = (more) => ({ ...windowOf({ app: 'Numbers' }), id: 'menu', isMenu: true, ...more });
  // One that says of which window it is, is that one's alone.
  for (const over of [menu(), menu({ of: '7' })]) {
    const its = controlled({ answers: [next()] });
    its.front = over;
    assert.equal(await its.run(), '');
    assert.deepEqual([its.acts().length, its.did.some(([what]) => what === 'raise')], [1, false]);
  }
  for (const over of [menu({ app: 'Mail' }), menu({ isMenu: false }), menu({ of: '9' })]) {
    const other = controlled({ answers: [next()] });
    other.front = over;
    other.raises = false;
    await other.run();
    assert.deepEqual(other.acts(), []);
  }
});

test('a picture of anything but the window that was asked for is not used', async () => {
  for (const more of [{ gives: null }, { gives: windowOf({ app: 'Numbers Pro' }) }, { wanted: { kind: 'screen' } }]) {
    const world = Object.assign(controlled({ answers: [next()] }), more);
    assert.match(await world.run(), /^refused: The step needs an app that is not open/);
    assert.deepEqual([world.asked, world.acts()], [[], []]);
  }
  const byProgram = Object.assign(controlled({ answers: [next()] }), { gives: windowOf({ app: 'Budget', program: 'Numbers' }) });
  assert.equal(await byProgram.run(), '');
});

test('what goes wrong with whoever thinks is no answer to ask for again', async () => {
  const world = controlled({ answers: [next()] });
  world.onThink = () => {
    throw new Error('no model');
  };
  await assert.rejects(world.run(), /no model/);
  assert.equal(world.asked.length, 1);
});

test('a plan paused before the control has begun waits for the user as well', async () => {
  const world = controlled({ answers: [next()] });
  const ended = world.run();
  world.plans.pause();
  await until(() => world.control.now() !== null);
  assert.deepEqual([world.control.now().why, world.looked], ['asked', []]);
  world.plans.resume();
  assert.equal(await ended, '');
});

test('the frame makes room for a click', async () => {
  const world = controlled({ answers: [next()] });
  await world.run();
  assert.equal(world.room.length, 1);
  assert.deepEqual(world.room[0], [world.acts()[0].at]);
});

test('an app that is never used, in the way of an act, ends it; another one is told to whoever thinks', async () => {
  const never = controlled({ answers: [next()] });
  never.act = () => ({ done: false, why: 'never', did: 0, app: 'Terminal', never: 'commands' });
  assert.equal(await never.run(), '"Terminal" came in the way, and Axiboard never uses it. It can run commands.');
  const nameless = controlled({ answers: [next()] });
  nameless.act = () => ({ done: false, why: 'never', did: 0 });
  assert.equal(await nameless.run(), '"Numbers" came in the way, and Axiboard never uses it.');
  const other = controlled({ answers: [next()] });
  other.act = () => ({ done: false, why: 'other', did: null });
  assert.equal(await other.run(), '');
  assert.match(other.asked[1].user, /interrupted, and some of it may be done already/);
  assert.equal(other.recorded.at(-1)[1].outcome, 'failed');
});

test('an act that a pause cut short is written down as such, and one that may have sent something is not done again on its own', async () => {
  const sends = next({ target: 'Invia' });
  for (const [what, first, again] of [
    ['a click', sends, sends],
    ['Enter', next({ act: 'keys', keys: 'enter', target: 'the field' }), next({ act: 'keys', keys: 'enter', target: 'the field' })],
  ]) {
    // Marked with it, so that the first is not asked about.
    const world = controlled({ does: ['publishes'], answers: [first, again] });
    world.onAct = () => {
      if (world.acts().length === 1) {
        world.plans.pause();
      }
      return new Promise((go) => {
        setImmediate(go);
      });
    };
    const ended = world.run();
    await until(() => world.control.now()?.doing === 'paused');
    world.plans.resume();
    await until(() => world.control.now()?.why === 'sure');
    assert.deepEqual([world.acts().length, world.recorded.at(-1)[1].outcome], [1, 'done'], what);
    assert.ok(
      world.recorded.some(([, { outcome }]) => outcome === 'stopped'),
      what,
    );
    assert.match(world.asked[1].user, /interrupted, and some of it may be done already/);
    sayDoIt(world);
    assert.deepEqual([await ended, world.acts().length], ['', 2], what);
  }
});

test('text that a pause cut short is not typed again without being told that it may be there', async () => {
  const world = controlled({ answers: [typed] });
  world.onAct = () => {
    world.plans.pause();
    return new Promise(() => {});
  };
  const ended = world.run();
  await until(() => world.control.now()?.doing === 'paused');
  world.plans.resume();
  assert.equal(await ended, '');
  assert.match(world.asked[1].user, /type "the cell B2": interrupted/);
});

test('hands that end on their own end the step: it does not go on with nobody watching the mouse', async () => {
  const world = controlled({ answers: [next(), next()] });
  world.act = () => {
    throw new Error('What moves the mouse here has ended');
  };
  assert.match(await world.run(), /^Something went wrong while Axiboard was using/);
  assert.deepEqual([world.acts().length, world.recorded.at(-1)[1].outcome], [1, 'failed']);
});

test('hands that end with a word for the user have it read: a key may still be down', async () => {
  for (const err of [new Refusal('A key may still be down.'), new NotSeen('Call look_at_screen again.', 'A key may still be down.')]) {
    const world = controlled({ answers: [next(), next()] });
    world.act = () => {
      throw err;
    };
    assert.equal(await world.run(), 'A key may still be down.');
    assert.deepEqual([world.acts().length, world.recorded.at(-1)[1].outcome], [1, 'failed']);
  }
});

test('tried again, the step knows what it did the time before', async () => {
  const sends = next({ target: 'Invia' });
  const world = controlled({ does: ['publishes'], answers: [sends, sends] });
  world.act = () => {
    throw new Error('ended');
  };
  await world.run();
  world.act = () => ({ done: true });
  const { ended } = await asksAbout(world);
  assert.match(world.asked[1].user, /click "Invia": interrupted[^\n]*\n2\. a new try:/);
  assert.equal(world.acts().length, 1);
  world.stop();
  await ended;
});

test('the time ends the step also when whoever thinks, or the picture, never comes', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  for (const what of ['thinker', 'picture', 'pause']) {
    const world = controlled({ answers: [next()] });
    world.isDeaf = true;
    if (what === 'thinker') world.onThink = () => new Promise(() => {});
    if (what === 'picture')
      world.onSleep = () => {
        world.isStuck = true;
      };
    if (what === 'pause')
      world.onThink = () => {
        world.plans.pause();
      };
    const ended = world.run();
    await until(() => ({ thinker: world.asked.length === 1, picture: world.isStuck, pause: world.control.now()?.doing === 'paused' })[what]);
    world.pass(15 * 60_000);
    t.mock.timers.tick(500);
    assert.match(await ended, /15 minutes for this step are over\. Try again gives it 15 more/, what);
    assert.deepEqual([world.control.now(), world.acts()], [null, []], what);
  }
});

test('a stop ends it also when nothing answers', async () => {
  const world = controlled({ answers: [next()] });
  Object.assign(world, { isDeaf: true, onThink: () => new Promise(() => {}) });
  const ended = world.run();
  await until(() => world.asked.length === 1);
  world.stop();
  assert.match(await ended, /cancelled/);
});

test('a stop that comes before it has begun leaves nothing to begin', async () => {
  const world = controlled({ answers: [next()] });
  const ended = world.run();
  world.stop();
  assert.equal(
    await Promise.race([
      ended,
      settled()
        .then(settled)
        .then(() => 'still there'),
    ]),
    'refused: The call was cancelled.',
  );
  assert.deepEqual([world.looked, world.running, world.control.key], [[], [], null]);
});

test('how many pictures left the computer for a step is still there to read after it, each time it was tried', async () => {
  const world = controlled({ who: CLAUDE, answers: [next(), DONE, DONE] });
  const { key } = world.approved;
  assert.equal(world.control.whatLeft(key), '');
  await world.run();
  assert.equal(world.control.whatLeft(key), '2 pictures of the window went to Claude Code.');
  await world.run();
  assert.equal(world.control.whatLeft(key), '3 pictures of the window went to Claude Code.');
  const once = controlled({ who: CLAUDE, answers: [DONE] });
  await once.run();
  assert.equal(once.control.whatLeft(once.approved.key), '1 picture of the window went to Claude Code.');
  const here = controlled({ answers: [next()] });
  await here.run();
  assert.equal(here.control.whatLeft(here.approved.key), '');
});

test('there is one control at a time, and the end of one leaves the other alone', async () => {
  const world = controlled({ answers: [next()] });
  let second = null;
  world.onThink = async () => {
    second ??= await world.control.carryOut(world.approved, new AbortController().signal);
  };
  assert.equal(await world.run(), '');
  assert.match(second, /Another step is using the mouse/);
  assert.equal(world.acts().length, 1);
});

test('a frame that goes out of sight pauses it, whatever it is at; in the middle of an act the act ends first', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const world = controlled({ answers: [next(), next(), next()] });
  const waits = [];
  world.onThink = () =>
    new Promise((go) => {
      waits.push(go);
    });
  const ended = world.run();
  await until(() => waits.length === 1);
  const told = world.told;
  t.mock.timers.tick(500);
  await settled();
  assert.deepEqual([world.control.now().doing, world.told], ['thinking', told + 1], 'the time that is left goes on');
  world.isSeen = false;
  t.mock.timers.tick(500);
  await until(() => world.control.now().doing === 'paused');
  assert.equal(world.control.now().why, 'unseen');
  world.isSeen = true;
  world.onAct = () => {
    world.isSeen = false;
    t.mock.timers.tick(500);
  };
  world.plans.resume();
  await until(() => waits.length === 2);
  waits[1]();
  await until(() => waits.length === 3 || world.control.now()?.doing === 'paused');
  assert.equal(world.acts().length, 1);
  world.stop();
  await ended;
});

test('what there is to see of it: the app, the step, the act, the time that is left and where the pictures go', async () => {
  const seen = [];
  const world = controlled({ who: CLAUDE, answers: [next()] });
  world.onThink = () => {
    seen.push(world.control.now());
  };
  world.onAct = () => {
    seen.push(world.control.now());
  };
  await world.run();
  assert.deepEqual([seen[0].app, seen[0].place, seen[0].doing, seen[0].act, seen[0].sent], ['Numbers', 1, 'thinking', null, { to: 'Claude Code', pictures: 1 }]);
  assert.deepEqual([seen[1].doing, seen[1].act, seen[1].leftMs > 0 && seen[1].leftMs < 15 * 60_000], ['acting', { name: 'click', target: 'Save' }, true]);
});
