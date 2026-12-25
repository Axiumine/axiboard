// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';
// What was pressed before in a step waits for the user's click: whoever thinks
// may not see in the picture that it was done.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { asksAbout, knowing, next, sayDoIt, until } = require('../testing/screen-control');
const { windowOf } = require('../testing/screen-fakes');

const thing = (role, name = 'Budget') => ({ name, role, isPassword: false });
const FILE = next({ target: 'File', x: 100, y: 100 });
const EXPORT = next({ target: 'Esporta…', x: 100, y: 200 });
const NEXT = next({ target: 'Next' });
const enter = next({ act: 'keys', keys: 'enter', target: 'the field Message' });
const write = text => next({ act: 'type', target: 'the field Message', text });
const MARKED = ['adds', 'publishes'];

/** What it asks about first, and how much was done by then; null when it comes to its end without. */
async function askedIn(options, is = thing('group')) {
  const world = knowing(options);
  world.thing = is;
  const { asks, ended } = await asksAbout(world);
  const acts = world.acts().length;
  world.stop();
  await ended;
  return asks && { target: asks.target, again: asks.again, may: asks.may, acts };
}

test('a menu item that was pressed before in the step waits for a click, and is done once more only with it', async () => {
  const world = knowing({ answers: [FILE, EXPORT, FILE, EXPORT, FILE, EXPORT] });
  world.thing = at => (at && at.y < 140 ? thing('menubaritem', 'File') : thing('menuitem', 'Esporta…'));
  const { asks, ended } = await asksAbout(world);
  assert.deepEqual([asks.isCalled, asks.again, asks.may, world.acts().length], ['Esporta…', true, [], 3]);
  sayDoIt(world);
  await until(() => world.acts().length === 5 && world.control.now()?.why === 'sure');
  assert.equal(world.control.now().asks.again, true, 'that yes was for once');
  world.stop();
  await ended;
});

test('one after the other it may be what the step asks for, but not where it may not come back', async () => {
  assert.equal(await askedIn({ answers: [NEXT, NEXT, NEXT] }), null);
  assert.deepEqual(await askedIn({ answers: [NEXT, NEXT, next({ act: 'scroll', by: 2 }), NEXT] }), { target: 'Next', again: true, may: [], acts: 3 });
  assert.deepEqual(await askedIn({ answers: [NEXT, next({ act: 'wait' }), NEXT] }), { target: 'Next', again: true, may: [], acts: 1 }, 'a wait comes in between');
  const send = next({ target: 'Send' });
  assert.deepEqual(await askedIn({ does: MARKED, answers: [send, send] }), { target: 'Send', again: true, may: ['publishes'], acts: 1 });
});

test('it is the same by either name, in the same window; what may be sent, in any window of the app', async () => {
  const other = next({ target: 'the total', x: 800 });
  const exports = at => (at.x < 600 ? thing('button', 'Export') : thing('group'));
  assert.equal((await askedIn({ answers: [next({ target: 'the blue button' }), other, next({ target: 'Export' })] }, exports)).acts, 2);
  assert.equal(await askedIn({ answers: [next({ target: 'the first name' }), next({ target: 'the second name' }), next({ target: 'the third name' })] }, thing('group', 'Budget')), null, 'the name of what holds them all');
  for (const [target, does, isAsked] of [['Next', ['adds'], false], ['Send', MARKED, true]]) {
    const world = knowing({ does, answers: [next({ target }), other, next({ target })] });
    world.thing = thing('group');
    world.onAct = () => { world.windows = [windowOf({ app: 'Numbers', id: `${world.acts().length + 50}` })]; };
    const { asks, ended } = await asksAbout(world);
    assert.equal(asks?.again ?? false, isAsked, target);
    world.stop();
    await ended;
  }
});

test('one more click on a row, in a field or for its menu does nothing to it', async () => {
  const row = next({ target: 'Bianchi' });
  const other = next({ target: 'Rossi' });
  for (const role of ['row', 'cell', 'textfield', 'menubaritem']) assert.equal(await askedIn({ answers: [row, other, row] }, thing(role)), null, role);
  const menu = next({ act: 'right-click', target: 'Bianchi' });
  assert.equal(await askedIn({ answers: [menu, other, menu] }), null);
  assert.equal((await askedIn({ answers: [next({ act: 'double-click', target: 'Bianchi' }), other, next({ act: 'double-click', target: 'Bianchi' })] }, thing('row'))).acts, 2);
});

test('Enter does again what it did when no other text was typed since', async () => {
  const field = thing('textarea', 'Message');
  assert.equal(await askedIn({ answers: [write('Uno'), enter, write('Due'), enter] }, field), null, 'the next message, or the next row');
  for (const [what, between] of [['nothing', []], ['a click', [next({ target: 'the total' })]], ['the same text', [write(' Uno ')]]]) {
    const asked = await askedIn({ answers: [write('Uno'), enter, ...between, enter] }, field);
    assert.equal(asked?.again, true, what);
  }
  const space = next({ act: 'keys', keys: 'space', target: 'the field Message' });
  assert.equal(await askedIn({ answers: [space, enter, space] }, field), null, 'a letter');
  assert.equal((await askedIn({ answers: [space, enter, space] }, thing('checkbox', 'Monthly'))).again, true);
});

test('what was cut short may have been done', async () => {
  const world = knowing({ answers: [NEXT, NEXT] });
  world.thing = thing('group');
  world.act = () => { world.act = () => ({ done: true }); return { done: false, why: 'user', did: 1 }; };
  const ended = world.run();
  await until(() => world.control.now()?.why === 'user');
  world.plans.resume();
  await until(() => world.control.now()?.why === 'sure');
  assert.equal(world.control.now().asks.again, true);
  world.stop();
  await ended;
});
