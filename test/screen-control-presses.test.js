// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';
// What was pressed before in a step waits for the user's click: whoever thinks
// may not see in the picture that it was done.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');
const { asksAbout, controlled: blind, knowing, next, sayDoIt, until } = require('../testing/screen-control');
const { windowOf } = require('../testing/screen-fakes');

const { saysKeys } = require(srcPaths.file('src/main/screen-control/pending'));

const thing = (role, name = 'Budget') => ({ name, role, isPassword: false });
const FILE = next({ target: 'File', x: 100, y: 100 });
const EXPORT = next({ target: 'Esporta…', x: 100, y: 200 });
const NEXT = next({ target: 'Next' });
const WAIT = next({ act: 'wait' });
const press = (keys, target = 'the field Message') => next({ act: 'keys', keys, target });
const enter = press('enter');
const write = (text) => next({ act: 'type', target: 'the field Message', text });
const MARKED = ['adds', 'publishes'];
const ALL = ['deletes', 'moves', 'overwrites', 'publishes'];

/** The window shows something else after each act, as a page that follows another. */
const turning = (world) =>
  Object.assign(world, {
    onAct: () => {
      world.shows = `page ${world.acts().length}`;
    },
  });

/** What it asks about first, and how much was done by then; null when it comes to its end without. */
async function askedOf(world) {
  const { asks, ended } = await asksAbout(world);
  const acts = world.acts().length;
  world.stop();
  await ended;
  return asks && { target: asks.target, warns: asks.warns, may: asks.may, acts };
}
const askedIn = (options, is = thing('group')) => askedOf(turning(Object.assign(knowing(options), { thing: is })));
const again = (target, acts, may = []) => ({ target, warns: ['again'], may, acts });

test('a menu item that was pressed before in the step waits for a click, and is done once more only with it', async () => {
  const world = knowing({ answers: [FILE, EXPORT, FILE, EXPORT, FILE, EXPORT] });
  world.thing = (at) => (at && at.y < 140 ? thing('menubaritem', 'File') : thing('menuitem', 'Esporta…'));
  const { asks, ended } = await asksAbout(world);
  assert.deepEqual([asks.isCalled, asks.warns, asks.may, world.acts().length], ['Esporta…', ['again'], [], 3]);
  sayDoIt(world);
  await until(() => world.acts().length === 5 && world.control.now()?.why === 'sure');
  assert.deepEqual(world.control.now().asks.warns, ['again'], 'that yes was for once');
  world.stop();
  await ended;
});

test('one after the other it goes on while the window changes, up to the fourth, but not where it may not come back', async () => {
  assert.equal(await askedIn({ answers: [NEXT, NEXT, NEXT] }), null);
  assert.deepEqual(await askedIn({ answers: Array(8).fill(NEXT) }), again('Next', 3));
  assert.deepEqual(await askedIn({ answers: [NEXT, NEXT, next({ act: 'scroll', by: 2 }), NEXT] }), again('Next', 3));
  assert.deepEqual(await askedIn({ answers: Array(8).fill([NEXT, WAIT]).flat() }), again('Next', 3), 'a wait is nothing else');
  assert.deepEqual(await askedOf(Object.assign(knowing({ answers: [NEXT, WAIT, NEXT] }), { thing: thing('group') })), again('Next', 1), 'nothing came of it, nor of the wait');
  const windows = [windowOf({ app: 'Numbers' }), windowOf({ app: 'Notes', id: '8' })];
  const away = [next({ act: 'go-to', app: 'Notes' }), next({ act: 'go-to', app: 'Numbers' })];
  assert.deepEqual(await askedIn({ apps: ['Numbers', 'Notes'], windows, answers: [NEXT, ...away, NEXT] }), again('Next', 1), 'it was in another app');
  const send = next({ target: 'Send' });
  assert.deepEqual(await askedIn({ does: MARKED, answers: [send, send] }), again('Send', 1, ['publishes']));
});

test('a pause of the user ends what was going on, and one to ask them does not', async () => {
  const world = turning(Object.assign(knowing({ answers: Array(6).fill(NEXT) }), { thing: thing('button', 'Next') }));
  const done = world.onAct;
  world.onAct = (act) => {
    done(act);
    if (world.acts().length === 2) world.plans.pause();
  };
  const ended = world.run();
  await until(() => world.control.now()?.doing === 'paused');
  world.plans.resume();
  await until(() => world.control.now()?.why === 'sure');
  assert.deepEqual([world.acts().length, world.control.now().asks.warns], [2, ['again']]);
  sayDoIt(world);
  assert.equal(await ended, '', 'with that yes it goes on for three more');
  assert.equal(world.acts().length, 6);
});

test('the second time waits already when the first one changed nothing but the button itself, wherever on it the click goes', async () => {
  const exports = Array.from({ length: 8 }, (_, at) => next({ target: at % 2 ? 'Export' : 'the button Export', x: 500 + at }));
  const same = () => Object.assign(knowing({ answers: exports }), { thing: thing('button', 'Export') });
  assert.deepEqual(await askedOf(same()), again('Export', 1));
  const pressed = same();
  // The place of the click, in the picture, and no more than what is right around it.
  pressed.onAct = () => {
    pressed.shows = ({ x, y, width, height }) => (x < 800 && x + width > 800 && y < 600 && y + height > 600 ? `pressed ${pressed.acts().length}` : 'a');
  };
  assert.deepEqual(await askedOf(pressed), again('Export', 1));
  assert.deepEqual(await askedOf(turning(same())), again('Export', 3), 'after three that changed something');
});

test('it is the same by either name, in the same window; what may be sent, in any window of the app', async () => {
  const other = next({ target: 'the total', x: 800 });
  const exports = (at) => (at.x < 600 ? thing('button', 'Export') : thing('group'));
  assert.equal((await askedIn({ answers: [next({ target: 'the blue button' }), other, next({ target: 'Export' })] }, exports)).acts, 2);
  assert.equal(await askedIn({ answers: [next({ target: 'the first name' }), next({ target: 'the second name' }), next({ target: 'the third name' })] }, thing('group', 'Budget')), null, 'the name of what holds them all');
  for (const [target, does, isAsked] of [
    ['Next', ['adds'], false],
    ['Send', MARKED, true],
  ]) {
    const world = knowing({ does, answers: [next({ target }), other, next({ target })] });
    world.thing = thing('group');
    world.onAct = () => {
      world.windows = [windowOf({ app: 'Numbers', id: `${world.acts().length + 50}` })];
    };
    const { asks, ended } = await asksAbout(world);
    assert.equal(asks?.warns.includes('again') ?? false, isAsked, target);
    world.stop();
    await ended;
  }
});

test('what is sent in one app is not sent yet in another', async () => {
  const windows = [windowOf({ app: 'Numbers' }), windowOf({ app: 'Notes', id: '8' })];
  const send = next({ target: 'Send' });
  assert.equal(await askedIn({ apps: ['Numbers', 'Notes'], windows, does: MARKED, answers: [send, next({ act: 'go-to', app: 'Notes' }), send] }), null);
});

test('where the system gives it no name it is known by its place, whatever whoever thinks calls it', async () => {
  const answers = [next({ target: 'Export' }), next({ target: 'the total', x: 800 }), next({ target: 'the blue button', x: 510 })];
  assert.deepEqual(await askedOf(turning(blind({ does: ALL, answers }))), again('the blue button', 2));
  assert.equal(await askedOf(turning(blind({ does: ALL, answers: [answers[0], answers[1], next({ target: 'the red button', y: 540 })] }))), null, 'another row');
  assert.equal(await askedOf(turning(blind({ does: ALL, answers: [answers[0], answers[1], next({ target: 'the icon beside it', x: 532 })] }))), null, 'the button beside it');
  assert.equal(await askedIn({ answers }, (at) => thing('button', at.x < 600 ? `Button ${Math.round(at.x)}` : 'Total')), null, 'the system says that it is another one');
});

test('a shortcut is pressed as a button is, but for those that only change a text', async () => {
  const make = press('ctrl+n', 'a new note');
  const other = next({ target: 'the total', x: 800 });
  assert.deepEqual(await askedIn({ answers: [make, other, press('ctrl+n', 'one more')] }), again('one more', 2), 'whatever it is called');
  assert.deepEqual(await askedIn({ answers: Array(5).fill(make) }), again('a new note', 3));
  assert.deepEqual(await askedOf(knowing({ answers: [make, make] })), again('a new note', 1));
  assert.equal(await askedIn({ answers: [make, other, press('ctrl+t', 'a new note')] }), null, 'another one');
  for (const keys of ['ctrl+a', 'ctrl+c', 'ctrl+z', 'ctrl+shift+z', 'ctrl+b', 'ctrl+i', 'ctrl+u', 'ctrl+s', 'ctrl+right', 'ctrl+shift+down', 'ctrl+home', 'ctrl+end'])
    assert.equal(
      await askedIn({
        answers: Array(6)
          .fill([press(keys), press('tab')])
          .flat(),
      }),
      null,
      keys,
    );
  assert.equal(await askedIn({ does: ['deletes'], answers: [press('ctrl+backspace'), other, press('ctrl+backspace')] }), null);
  // Each new document has a window of its own.
  const world = knowing({ answers: Array(6).fill(make) });
  world.onAct = () => {
    world.windows = [windowOf({ app: 'Numbers', id: `${world.acts().length + 50}` })];
  };
  assert.deepEqual(await askedOf(world), again('a new note', 3));
});

test('the user reads the keys as their keyboard has them', async () => {
  const keys = { with: ['main', 'alt'], key: 'v' };
  assert.deepEqual(
    ['darwin', 'win32', 'linux'].map((platform) => saysKeys(keys, platform)),
    ['Cmd+Option+V', 'Ctrl+Alt+V', 'Ctrl+Alt+V'],
  );
  const world = knowing({ answers: [enter] });
  const { asks, ended } = await asksAbout(Object.assign(world, { thing: null }));
  assert.equal(asks.keys, 'enter');
  world.stop();
  await ended;
});

test('a double-click on a button or on a menu item always waits: it presses it twice', async () => {
  const twice = next({ act: 'double-click', target: 'Export' });
  for (const role of ['button', 'menuitem']) assert.deepEqual(await askedIn({ does: ALL, answers: [twice] }, thing(role)), { target: 'Export', warns: ['twice'], may: [], acts: 0 }, role);
  assert.equal(await askedIn({ answers: [twice] }, thing('cell')), null);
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
  for (const [what, between] of [
    ['nothing', []],
    ['a click', [next({ target: 'the total' })]],
  ])
    assert.deepEqual((await askedIn({ answers: [write('Uno'), enter, ...between, enter] }, field))?.warns, ['again'], what);
  // The same text asks for itself first.
  const world = turning(Object.assign(knowing({ answers: [write('Uno'), enter, write(' Uno '), enter] }), { thing: field }));
  const { asks, ended } = await asksAbout(world);
  assert.deepEqual([asks.name, asks.warns], ['type', ['again']]);
  sayDoIt(world);
  await until(() => world.control.now()?.asks?.name === 'keys');
  assert.deepEqual(world.control.now().asks.warns, ['again']);
  world.stop();
  await ended;
  const space = press('space');
  assert.equal(await askedIn({ answers: [space, enter, space] }, field), null, 'a letter');
  assert.deepEqual((await askedIn({ answers: [space, enter, space] }, thing('checkbox', 'Monthly'))).warns, ['again']);
});

test('what was cut short may have been done', async () => {
  const world = knowing({ answers: [NEXT, NEXT] });
  world.thing = thing('group');
  world.act = () => {
    world.act = () => ({ done: true });
    return { done: false, why: 'user', did: 1 };
  };
  const ended = world.run();
  await until(() => world.control.now()?.why === 'user');
  world.plans.resume();
  await until(() => world.control.now()?.why === 'sure');
  assert.deepEqual(world.control.now().asks.warns, ['again']);
  world.stop();
  await ended;
});
