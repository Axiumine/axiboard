// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';
// A text that is to go somewhere is a click there and then the text, two acts
// with a look in between; and a scroll that moves nothing ends the step.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { asksAbout, controlled: blind, knowing: controlled, next, sayDoIt, until } = require('../testing/screen-control');

const FIELD = { name: 'Note', role: 'textarea', isPassword: false };
const write = (more = {}) => next({ act: 'type', target: 'the field Note', text: 'Riunione', x: 500, y: 500, ...more });
const named = world => world.acts().map(({ act, text, at }) => text ?? `${act} ${Math.round(at?.x ?? 0)}`);
/** A step in which the system says what is there. */
function writing(answers, thing = FIELD, more = {}) {
  return Object.assign(controlled({ answers, ...more }), { thing });
}

test('a text that says where it goes is a click there and then the text, with a look at the window in between', async () => {
  const world = writing([write()]);
  assert.equal(await world.run(), '');
  assert.deepEqual(named(world), ['click 500', 'Riunione']);
  assert.deepEqual([world.asked.length, world.recorded.map(([, { action }]) => action)], [2, ['look', 'click', 'type']], 'nobody is asked again for the text');
  assert.match(world.asked[1].user, /1\. click "the field Note": done\n2\. type "the field Note": done/);
});

/** What it asks about first, and what was done by then; null when it comes to its end without. */
async function askedIn(world) {
  const { asks, ended } = await asksAbout(world);
  const did = named(world);
  world.stop();
  await ended;
  return asks && { name: asks.name, warns: asks.warns, did };
}
const press = keys => next({ act: 'keys', keys, target: 'the window' });

test('where the keyboard was just put, the text is typed at once, though the place is not said twice to the point', async () => {
  const anew = press('ctrl+a');
  for (const target of ['the field Note', 'what is under Importo']) {
    const same = writing([next({ target }), anew, write({ x: 520, y: 510 })]);
    assert.equal(await same.run(), '');
    assert.deepEqual(named(same), ['click 500', 'keys 0', 'Riunione'], 'a click would take away what was chosen');
  }
  const word = writing([next({ act: 'double-click', target: 'the field Note' }), write()]);
  assert.equal(await word.run(), '');
  assert.deepEqual(named(word), ['click 500', 'Riunione']);
  const far = writing([next({ target: 'the field Note' }), write({ y: 700 }), write({ x: 700, y: 700, text: 'Altro' })]);
  assert.equal(await far.run(), '');
  assert.deepEqual(named(far), ['click 500', 'click 500', 'Riunione', 'click 660', 'Altro']);
  const row = writing([next({ target: 'Quantity' }), write({ target: 'Quantity', y: 530 })]);
  assert.equal(await row.run(), '');
  assert.deepEqual(named(row), ['click 500', 'click 500', 'Riunione'], 'the next row, under the same name');
});

test('what may take the keyboard elsewhere has the field clicked again', async () => {
  for (const between of [...['tab', 'enter', 'escape', 'down', 'home'].map(press), next({ act: 'scroll', by: 1 }), next({ act: 'wait' })]) {
    const world = writing([write(), between, write({ text: 'Altro' })]);
    assert.equal(await world.run(), '');
    assert.deepEqual([named(world).filter(what => what === 'click 500').length, named(world).at(-1)], [2, 'Altro'], between);
  }
  for (const stays of [['backspace'], ['ctrl+c', 'ctrl+v'], ['ctrl+z', 'ctrl+b']]) {
    const world = writing([write(), ...stays.map(press), write({ text: 'Altro' })]);
    assert.equal(await world.run(), '');
    assert.equal(named(world).filter(what => what === 'click 500').length, 1, stays.join());
  }
  const cursor = writing([write(), press('end'), write({ text: 'Altro', x: 0, y: 0 })]);
  assert.equal(await cursor.run(), '');
  assert.deepEqual(named(cursor), ['click 500', 'Riunione', 'keys 0', 'Altro'], 'the text goes on where the cursor was put');
});

test('a text waits for a click where the system says that nothing is written, with its place or without, and nothing goes in one for a password', async () => {
  assert.deepEqual(await askedIn(writing([write()], { name: 'Fatture', role: 'list', isPassword: false })), { name: 'type', warns: ['no-field'], did: ['click 500'] });
  // A space would press what has the keyboard.
  const button = { name: 'Esporta', role: 'button', isPassword: false };
  assert.deepEqual(await askedIn(writing([next({ target: 'Esporta' }), write({ text: ' x', x: 0, y: 0 })], button, { does: ['deletes', 'moves', 'overwrites', 'publishes'] })), { name: 'type', warns: ['no-field'], did: ['click 500'] });
  const cell = writing([write({ target: 'the cell B2', text: '42' })], { name: 'B2', role: 'cell', isPassword: false });
  assert.equal(await cell.run(), '');
  assert.deepEqual(named(cell), ['click 500', '42']);
  const secret = writing([write()]);
  secret.thing = at => (at ? FIELD : { name: 'Password', role: 'textfield', isPassword: true });
  assert.match(await secret.run(), /field for a password/);
  assert.deepEqual(named(secret), ['click 500']);
  const hidden = writing([write()], { name: 'Password', role: 'textfield', isPassword: true });
  assert.match(await hidden.run(), /field for a password/);
  assert.deepEqual(named(hidden), []);
});

test('where the system does not say what is there, each of the two asks by itself', async () => {
  const world = blind({ answers: [write()] });
  const { ended, asks } = await asksAbout(world);
  assert.deepEqual([asks.name, asks.target, asks.text], ['click', 'the field Note', '']);
  sayDoIt(world);
  await until(() => world.control.now()?.asks?.name === 'type');
  assert.deepEqual([named(world), world.control.now().asks.text], [['click 500'], 'Riunione']);
  sayDoIt(world);
  assert.equal(await ended, '');
  assert.deepEqual([named(world), world.asked.length], [['click 500', 'Riunione'], 2]);
});

test('a text that was typed there before waits for a click, and without one whoever thinks is told', async () => {
  const again = write({ text: ' Riunione ', x: 510 });
  const world = writing([write(), again]);
  const { asks, ended } = await asksAbout(world);
  assert.deepEqual([asks.name, asks.text, asks.warns, named(world)], ['type', ' Riunione ', ['again'], ['click 500', 'Riunione']]);
  world.plans.resume();
  assert.equal(await ended, '');
  assert.deepEqual(named(world), ['click 500', 'Riunione']);
  assert.match(world.asked[2].user, /3\. type "the field Note": not done: the person was asked about it and did not say yes, as this text was typed there before\./);
  const yes = writing([write(), again]);
  const said = await asksAbout(yes);
  sayDoIt(yes);
  assert.equal(await said.ended, '');
  assert.deepEqual(named(yes), ['click 500', 'Riunione', ' Riunione ']);
});

test('a field is known by its place, whatever it is called, and by its name where there is no place to tell', async () => {
  const other = next({ target: 'the total', x: 900 });
  const save = next({ target: 'Save as it is', x: 900, y: 900 });
  for (const [what, second] of [['another name in the same place', write({ target: 'the big box', y: 510 })], ['no place', write({ x: 0, y: 0 })]]) {
    assert.deepEqual((await askedIn(writing([write(), other, save, second])))?.warns, ['again'], what);
  }
  for (const [what, more] of [['the next row, under the same name', { y: 530 }], ['another field', { target: 'the field Importo', x: 0, y: 0 }], ['another text', { text: 'Altro' }]]) assert.equal(await askedIn(writing([write(), other, write(more)])), null, what);
  // After a scroll the same place is another one.
  const scrolled = writing([write(), next({ act: 'scroll', by: 2 }), write({ target: 'the field Importo' }), write({ y: 800 })]);
  assert.deepEqual(await askedIn(scrolled), { name: 'type', warns: ['again'], did: ['click 500', 'Riunione', 'scroll 500', 'click 500', 'Riunione', 'click 500'] });
  const moved = writing([write(), write()]);
  moved.onAct = ({ act }) => { if (act === 'type') moved.windows = moved.windows.map(window => ({ ...window, area: { ...window.area, x: 300 } })); };
  assert.deepEqual((await askedIn(moved))?.warns, ['again'], 'the window was moved, and the field with it');
  const another = writing([write(), write()]);
  another.onAct = ({ act }) => { if (act === 'type') another.windows = another.windows.map(window => ({ ...window, id: '8' })); };
  assert.equal(await askedIn(another), null, 'the same place in another window');
});

test('once all that the field holds was chosen, the text takes its place', async () => {
  for (const [what, between] of [['chosen', [press('ctrl+a')]], ['and taken away', [press('ctrl+a'), press('backspace')]]]) {
    const world = writing([write(), ...between, write(), write()], FIELD, { does: ['deletes'] });
    const { did, warns } = await askedIn(world);
    assert.deepEqual([did.filter(each => each === 'Riunione').length, warns], [2, ['again']], what);
  }
  assert.deepEqual((await askedIn(writing([write(), press('backspace'), write()])))?.warns, ['again'], 'one letter less');
  assert.deepEqual((await askedIn(writing([write(), press('ctrl+a'), next({ act: 'wait' }), write()])))?.warns, ['again'], 'it may not be chosen any more');
});

test('a text that was cut short is known as well, and so is every one when the step is tried again', async () => {
  const cut = writing([write(), write()]);
  cut.act = act => (act.act === 'type' && !cut.isCut ? Object.assign({ done: false, why: 'user', did: 3 }, void Object.assign(cut, { isCut: true })) : { done: true });
  const ended = cut.run();
  await until(() => cut.control.now()?.why === 'user');
  cut.plans.resume();
  await until(() => cut.control.now()?.why === 'sure');
  assert.deepEqual([cut.control.now().asks.name, cut.control.now().asks.warns], ['type', ['again']]);
  cut.stop();
  await ended;
  const world = writing([write(), next({ found: false }), write()]);
  assert.match(await world.run(), /did not find what comes next/);
  assert.deepEqual(await askedIn(world), { name: 'type', warns: ['again'], did: ['click 500', 'Riunione', 'click 500'] });
});

test('a pause between the two leaves the text to whoever thinks, with a new picture', async () => {
  const world = writing([write()]);
  world.onAct = () => { world.plans.pause(); };
  const ended = world.run();
  await until(() => world.control.now()?.doing === 'paused');
  world.onAct = () => {};
  world.plans.resume();
  assert.equal(await ended, '');
  assert.deepEqual([named(world), world.asked.length], [['click 500'], 2]);
});

test('the picture after an act is taken once the window shows what was done', async () => {
  const world = writing([write()]);
  world.onAct = () => { world.shows = 'Riunion'; };
  world.onSleep = () => { if (world.shows === 'Riunion') world.shows = 'Riunione'; };
  assert.equal(await world.run(), '');
  assert.deepEqual(world.asked.map(({ images: [image] }) => image.toString().split('}').at(-1)), ['a', 'Riunione']);
});

const scroll = (more = {}) => next({ act: 'scroll', by: 5, target: 'the list', ...more });

test('a long list is scrolled as often as it takes, while it moves', async () => {
  const world = writing(Array.from({ length: 7 }, () => scroll()));
  let shown = 0;
  world.onAct = () => { shown += 1; world.shows = `row ${shown}`; };
  assert.equal(await world.run(), '');
  assert.equal(world.acts().length, 7);
  assert.match(world.asked[7].user, /7\. scroll "the list": done\n/);
});

test('after three scrolls in a row that move nothing the next one waits for a click, and whoever thinks is told of each', async () => {
  const world = writing([scroll(), scroll({ by: 9 }), scroll({ by: -2 }), scroll()]);
  assert.deepEqual(await askedIn(world), { name: 'scroll', warns: ['still'], did: ['scroll 500', 'scroll 500', 'scroll 500'] });
  assert.match(world.asked[1].user, /1\. scroll "the list": done, and nothing moved: it goes no further that way/);
  const between = writing([scroll(), scroll(), next({ target: 'the total' }), scroll(), scroll()]);
  assert.equal(await between.run(), '', 'something else was done in between');
});

test('what was done three times in a row, and changed nothing, waits for a click the fourth time; with a change it goes on', async () => {
  const back = press('pagedown');
  const world = writing(Array(6).fill(back));
  assert.deepEqual(await askedIn(world), { name: 'keys', warns: ['same'], did: ['keys 0', 'keys 0', 'keys 0'] });
  const changing = writing(Array(6).fill(back));
  changing.onAct = () => { changing.shows = `${changing.acts().length}`; };
  assert.equal(await changing.run(), '');
  // A menu that is open is in no picture, and closes when the user answers.
  for (const keys of ['down', 'tab', 'shift+tab']) {
    const menu = writing(Array(8).fill(press(keys)));
    assert.equal(await menu.run(), '');
    assert.equal(menu.acts().length, 8, keys);
  }
});
