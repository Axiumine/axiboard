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

test('where the keyboard was just put, the text is typed at once, though the place is not said twice to the point', async () => {
  const click = next({ target: 'what is under Importo' });
  const world = writing([click, next({ act: 'keys', keys: 'ctrl+a', target: 'the field Note' }), write({ x: 520, y: 510, target: 'the field Note' })]);
  const same = writing([next({ target: 'the field Note' }), next({ act: 'keys', keys: 'ctrl+a', target: 'its text' }), write({ x: 520, y: 510 })]);
  assert.equal(await same.run(), '');
  assert.deepEqual(named(same), ['click 500', 'keys 0', 'Riunione']);
  assert.equal(await world.run(), '');
  assert.deepEqual(named(world), ['click 500', 'keys 0', 'click 516', 'Riunione'], 'under another name it may be another field');
  for (const between of [next({ act: 'scroll', by: 1 }), next({ act: 'wait' })]) {
    const moved = writing([next({ target: 'the field Note' }), between, write()]);
    assert.equal(await moved.run(), '');
    assert.equal(named(moved).filter(what => what === 'click 500').length, 2);
  }
  const far = writing([next({ target: 'the field Note' }), write({ y: 700 }), write({ x: 700, y: 700, text: 'Altro' })]);
  assert.equal(await far.run(), '');
  assert.deepEqual(named(far), ['click 500', 'click 500', 'Riunione', 'click 660', 'Altro']);
});

test('nothing is written when the click put the keyboard in no field, or in one for a password', async () => {
  const list = writing([write()], { name: 'Fatture', role: 'list', isPassword: false });
  assert.match(await list.run(), /^Axiboard clicked in "the field Note" to write there, and it is not a place to write in\./);
  assert.deepEqual(named(list), ['click 500']);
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

test('a text that was just typed there is not typed a second time, and whoever thinks is told; after ctrl+a it is', async () => {
  const again = write({ text: ' Riunione ', x: 510 });
  const world = writing([write(), again]);
  assert.equal(await world.run(), '');
  assert.deepEqual(named(world), ['click 500', 'Riunione']);
  assert.match(world.asked[2].user, /3\. type "the field Note": not done: this text was typed there right before/);
  const stubborn = writing([write(), again, again, again, write()]);
  assert.match(await stubborn.run(), /same thing three times/);
  assert.deepEqual(named(stubborn), ['click 500', 'Riunione']);
  const anew = writing([write(), next({ act: 'keys', keys: 'ctrl+a', target: 'the field Note' }), again]);
  assert.equal(await anew.run(), '');
  assert.deepEqual(named(anew), ['click 500', 'Riunione', 'keys 0', ' Riunione ']);
  // Another click in that field takes nothing away; one elsewhere may.
  const clicked = writing([write(), next({ target: 'the field Note' }), again, next({ target: 'the total' }), again]);
  assert.equal(await clicked.run(), '');
  assert.deepEqual(named(clicked), ['click 500', 'Riunione', 'click 500', 'click 500', 'click 508', ' Riunione ']);
  const other = writing([write(), write({ target: 'the field Importo' })]);
  assert.equal(await other.run(), '');
  assert.equal(named(other).filter(what => what === 'Riunione').length, 2, 'the same text in another field');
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

test('three scrolls in a row that move nothing end the step, and whoever thinks is told of each', async () => {
  const world = writing([scroll(), scroll({ by: 9 }), scroll({ by: -2 }), scroll()]);
  assert.match(await world.run(), /^Axiboard scrolled three times and nothing moved/);
  assert.equal(world.acts().length, 3);
  assert.match(world.asked[1].user, /1\. scroll "the list": done, and nothing moved: it goes no further that way/);
  const between = writing([scroll(), scroll(), next(), scroll(), scroll()]);
  assert.equal(await between.run(), '', 'something else was done in between');
});
