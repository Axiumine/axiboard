// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The hands on a Mac (src/main/hands/mac-hands.ts): what its program is asked,
// and what the app makes of the answers. What the program refuses by itself is
// tried in mac/screen/tests.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');
const { fakeMacProgram } = require('../testing/fake-mac-program');

const { MacHands } = require(srcPaths.file('src/main/hands/mac-hands'));
const { MacProgram } = require(srcPaths.file('src/main/screen/mac-program'));
const { Refusal } = require(srcPaths.file('src/main/session-control-messages'));

const PERMIT = { apps: ['Numbers'], seconds: 60 };
const ON = { id: '7', app: 'Numbers' };
const CLICK = { act: 'click', at: { x: 1, y: 2 }, button: 'left', times: 1 };

function world(answers = {}) {
  const mac = fakeMacProgram(({ do: asked }) => answers[asked] ?? {});
  const program = new MacProgram({ start: mac.start, stopped: () => {}, touched: () => {}, isDebugged: () => false });
  const names = () => mac.asked.map((command) => command.do);
  return { answers, mac, names, program, hands: new MacHands({ program, name: 'Axiboard Screen' }) };
}
const refusal = (words) => (err) => {
  assert.ok(err instanceof Refusal);
  assert.match(err.message, words);
  return true;
};

test('the program is told what it may use, what to do and where, in its own words', async () => {
  const { hands, mac } = world({ act: { act: { done: true } } });
  await hands.begin(PERMIT);
  const acts = [CLICK, { act: 'drag', from: { x: 1, y: 2 }, to: { x: 3, y: 4 } }, { act: 'scroll', at: { x: 1, y: 2 }, by: -2 }, { act: 'type', text: 'ciao' }, { act: 'keys', keys: { with: ['main'], key: 'c' } }];
  for (const act of acts) assert.deepEqual(await hands.act(act, { ...ON, title: 'Budget' }), { done: true });
  await hands.raise('7');
  assert.deepEqual(
    mac.asked.slice(1),
    [{ do: 'begin', ...PERMIT }, ...acts.map((act) => ({ do: 'act', act, on: ON })), { do: 'raise', window: '7' }].map((command, i) => ({ id: i + 2, ...command })),
  );
});

test('whose a window is comes without its title, and a menu is told as one', async () => {
  const { hands, answers, mac } = world({ under: { target: { id: '7', app: 'Numbers', bundle: 'com.apple.Numbers', pid: 50, isMenu: false } }, front: { target: { id: '9', app: 'Numbers', pid: 50, isMenu: true } } });
  assert.deepEqual(await hands.under({ x: 1, y: 2 }), { id: '7', app: 'Numbers', title: '', pid: 50, program: 'com.apple.Numbers' });
  assert.deepEqual(mac.asked.at(-1), { id: 2, do: 'under', at: { x: 1, y: 2 } });
  answers.under = { target: { id: '7', app: 'Numbers', bundle: 7, pid: 50, isMenu: false } };
  assert.equal('program' in (await hands.under({ x: 1, y: 2 })), false, 'an id that is none is not told');
  assert.deepEqual(await hands.front(), { id: '9', app: 'Numbers', title: '', pid: 50, isMenu: true });
  for (const target of [undefined, null, 'Numbers', { id: 7, app: 'Numbers', pid: 50, isMenu: false }, { id: '7', app: null, pid: 50, isMenu: false }, { id: '7', app: 'Numbers', isMenu: false }]) {
    answers.front = { target };
    assert.equal(await hands.front(), null);
  }
});

test('what is at a place, or has the keyboard, is what the program says, when it says all of it', async () => {
  const send = { name: 'Send', role: 'button', isPassword: false };
  const { hands, answers, mac } = world({ 'what-is': { thing: send } });
  assert.deepEqual(await hands.whatIs({ x: 1, y: 2 }), send);
  assert.deepEqual(mac.asked.at(-1), { id: 2, do: 'what-is', at: { x: 1, y: 2 } });
  answers['what-is'] = { thing: { ...send, isFolder: true } };
  assert.deepEqual(await hands.whatIs({ x: 1, y: 2 }), { ...send, isFolder: true });
  await hands.whatIs(null);
  assert.deepEqual(mac.asked.at(-1), { id: 4, do: 'what-is' });
  for (const thing of [undefined, { ...send, name: 4 }, { ...send, role: undefined }, { ...send, isPassword: 'no' }, { ...send, isFolder: 'yes' }, { ...send, isFolder: false }]) {
    answers['what-is'] = { thing };
    assert.equal(await hands.whatIs(null), null);
  }
});

test('how often something was copied is a number, or nobody knows', async () => {
  const { hands, answers } = world({ copies: { copies: 12 } });
  assert.equal(await hands.clipboardCount(), 12);
  answers.copies = {};
  assert.equal(await hands.clipboardCount(), null);
});

test('an act that ended early says why, how far it came and what was in the way, and nothing that is not known here', async () => {
  const { hands, answers } = world();
  const told = async (act) => {
    answers.act = { act };
    return hands.act(CLICK, ON);
  };
  assert.deepEqual(await told({ done: false, why: 'user', did: 3 }), { done: false, why: 'user', did: 3 });
  assert.deepEqual(await told({ done: false, why: 'never', did: 0, app: 'Terminal', never: 'commands' }), { done: false, why: 'never', did: 0, app: 'Terminal', never: 'commands' });
  for (const why of ['composing', 'silent']) assert.deepEqual(await told({ done: false, why, did: 0 }), { done: false, why, did: 0 });
  assert.deepEqual(await told({ done: false, why: 'something-new', did: 'some', app: 4, never: 'toString' }), { done: false, why: 'failed', did: null });
  for (const act of [undefined, { done: 'yes' }]) assert.deepEqual(await told(act), { done: false, why: 'failed', did: null });
});

test('an act has the time it may take, and one that does not come to an end is one that nobody knows of', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { hands, mac } = world();
  mac.answer = ({ do: asked }) => (asked === 'act' ? null : {});
  const failed = assert.rejects(hands.act(CLICK, ON));
  await new Promise((resolve) => {
    setImmediate(resolve);
  });
  t.mock.timers.tick(40_000);
  assert.equal(mac.started[0].isKilled, false);
  t.mock.timers.tick(20_000);
  assert.equal(mac.started[0].isKilled, true);
  await failed;
});

test('without the permission of macOS the system is asked for it, and the user told where it is', async () => {
  const { hands, names } = world({ begin: { why: 'no-accessibility' } });
  await assert.rejects(hands.begin(PERMIT), refusal(/^macOS does not let Axiboard use the mouse and the keyboard yet\. Turn on "Axiboard Screen" in System Settings › Privacy & Security › Accessibility/));
  assert.deepEqual(names(), ['hello', 'begin', 'ask-to-act']);
});

test('what the program refuses is told in words', async () => {
  for (const [why, words] of [
    ['screen-locked', /screen is locked.*has to be unlocked by hand/],
    ['not-unlocked', /locked again/],
    ['not-allowed', /never uses/],
    ['debugged', /started for debugging/],
    ['something-new', /could not use the mouse/],
  ]) {
    await assert.rejects(world({ begin: { why } }).hands.begin(PERMIT), refusal(words));
  }
  await assert.rejects(world({ raise: { why: 'not-allowed' } }).hands.raise('7'), refusal(/never uses/));
  // It is looked for right after, and is not found.
  await world({ raise: { why: 'gone' } }).hands.raise('7');
});

test('a stop and an end go at once, before what the program is doing is over, and only to one that runs', async () => {
  const { hands, mac, names } = world();
  hands.stop();
  hands.end();
  assert.equal(mac.started.length, 0);
  await hands.begin(PERMIT);
  mac.answer = ({ do: asked }) => (asked === 'act' ? null : {});
  const acting = hands.act(CLICK, ON);
  await new Promise((resolve) => {
    setImmediate(resolve);
  });
  hands.stop();
  assert.equal(names().at(-1), 'end');
  mac.started[0].say({ id: 3, ok: true, act: { done: false, why: 'stopped', did: 1 } });
  assert.deepEqual(await acting, { done: false, why: 'stopped', did: 1 });
  hands.end();
  assert.equal(names().at(-1), 'end');
});

test('when another could not let go of what one that died had down, the user is told what to do, and nothing begins', async () => {
  const { hands, answers, mac } = world();
  const stuck = refusal(/^A key or the mouse button may still be down\. Press and release it, then try again\.$/);
  await hands.begin(PERMIT);
  mac.answer = ({ do: asked }) => (asked === 'act' ? null : (answers[asked] ?? {}));
  answers['let-go'] = { why: 'failed' };
  const acting = assert.rejects(hands.act(CLICK, ON), stuck);
  await new Promise((resolve) => {
    setImmediate(resolve);
  });
  mac.started[0].emit('exit', null);
  await acting;
  await assert.rejects(hands.begin(PERMIT), stuck);
  answers['let-go'] = {};
  await hands.begin(PERMIT);
  // One that was let go of is only an act that failed.
  const failed = assert.rejects(hands.act(CLICK, ON), (err) => !(err instanceof Refusal));
  await new Promise((resolve) => {
    setImmediate(resolve);
  });
  mac.started.at(-1).emit('exit', null);
  await failed;
});

test('a permit that is asked for as it ends is taken back, also when the end was heard first', async () => {
  for (const end of ['stop', 'end']) {
    const { hands, names } = world();
    const begun = assert.rejects(hands.begin(PERMIT), refusal(/cancel/i));
    hands[end]();
    await begun;
    assert.equal(names().at(-1), 'end');
    assert.ok(names().lastIndexOf('end') > names().indexOf('begin'));
  }
});

test('the permission is asked for as the user turns it on, and nobody waits for that', async () => {
  const { hands, names } = world({ 'ask-to-act': { why: 'failed' } });
  hands.askToAct();
  await new Promise((resolve) => {
    setImmediate(resolve);
  });
  assert.deepEqual(names(), ['hello', 'ask-to-act']);
});
