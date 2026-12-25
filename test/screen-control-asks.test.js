// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';
// What a step on the screen does not do on its own: what may not come back waits
// for a click on that one act, and a field for a password ends the step.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { asksAbout, controlled, DONE, next, typed, until } = require('../testing/screen-control');

test('what may not come back, and the step was not marked with, waits for a click on that act', async () => {
  for (const [target, answer] of [
    ['Elimina tutto', next({ target: 'Elimina tutto' })], ['Send', next({ act: 'keys', keys: 'enter', target: 'Send' })], ['the row', next({ act: 'keys', keys: 'delete', target: 'the row' })],
    ['Clear history', next({ target: 'Clear history' })], ['the file', next({ act: 'drag', toX: 600, toY: 600, target: 'the file' })],
    // What it leads to is at the end of a long one.
    ['the red button', next({ target: `the red button at the bottom right corner of the window, ${'right '.repeat(12)}under the list: Delete` })],
  ]) {
    const world = controlled({ answers: [answer] });
    const { asks, ended } = await asksAbout(world);
    assert.ok(asks?.target.startsWith(target), target);
    assert.deepEqual([world.acts(), world.plans.current().state, world.control.now().doing], [[], 'paused', 'paused'], target);
    world.stop();
    await ended;
  }
});

test('the user says yes with a click: the same act on the same thing is done once, after a new picture', async () => {
  const deletes = next({ target: 'Elimina tutto' });
  const world = controlled({ answers: [deletes, deletes, next({ target: 'Elimina tutto', x: 520 })] });
  const { ended } = await asksAbout(world);
  const looked = world.looked.length;
  world.control.doIt();
  assert.equal(world.control.now().why, 'sure', 'a click as the question appears was for something else');
  world.pass(600);
  world.control.doIt();
  assert.equal(world.plans.current().state, 'approved');
  // The next one is another act, and is asked about as well.
  await until(() => world.control.now()?.why === 'sure');
  assert.deepEqual([world.acts().length, world.asked[1].user.includes('said yes, so do it now')], [1, true]);
  assert.ok(world.looked.length > looked + 1);
  world.stop();
  await ended;
});

test('that yes is not for another thing, nor for what looks different by then, nor after a pause', async () => {
  const deletes = next({ target: 'Elimina tutto' });
  for (const [what, second, change] of [
    ['another place', next({ target: 'Elimina tutto', x: 800 }), () => {}],
    ['another act', next({ target: 'Elimina tutto', act: 'double-click' }), () => {}],
    ['another look', deletes, (world) => { world.shows = 'b'; }],
    ['another name', deletes, (world) => { world.thing = { name: 'Elimina account', isPassword: false }; }],
    ['a pause', deletes, (world) => { world.onThink = (time) => { if (time === 2) { world.plans.pause(); world.plans.resume(); } }; }],
  ]) {
    const world = controlled({ answers: [deletes, second, deletes, deletes] });
    const { ended } = await asksAbout(world);
    change(world);
    world.pass(600);
    world.control.doIt();
    await until(() => world.control.now()?.why === 'sure');
    assert.deepEqual(world.acts(), [], what);
    world.stop();
    await ended;
  }
});

test('to go on without that yes is a no to it, and whoever thinks is told', async () => {
  const world = controlled({ answers: [next({ target: 'Elimina tutto' })] });
  const { ended } = await asksAbout(world);
  world.plans.resume();
  assert.equal(await ended, '');
  assert.deepEqual(world.acts(), []);
  assert.match(world.asked[1].user, /click "Elimina tutto": not done: the person was asked about it and did not say yes/);
  world.control.doIt();
});

test('a key is asked about by its words, as there is no place to compare', async () => {
  const sends = next({ act: 'keys', keys: 'enter', target: 'Send the message' });
  const world = controlled({ answers: [sends, sends, DONE] });
  const { ended, asks } = await asksAbout(world);
  assert.deepEqual(asks, { name: 'keys', target: 'Send the message', isCalled: '', keys: 'enter' });
  world.pass(600);
  world.control.doIt();
  assert.equal(await ended, '');
  assert.equal(world.acts().length, 1);
});

test('a step that was marked with it is not asked, nor are the folders and tabs with such a name', async () => {
  for (const [does, target] of [['deletes', 'Elimina tutto'], ['adds', 'Posta in arrivo'], ['adds', 'Sent (12)'], ['adds', 'the Inbox tab'], ['adds', 'Format menu'], ['adds', 'the cell B2']]) {
    const world = controlled({ does: [does], answers: [next({ target })] });
    assert.equal(await world.run(), '', target);
    assert.equal(world.acts().length, 1, target);
  }
});

test('Backspace takes back what was just typed, and is asked about once anything came in between', async () => {
  const back = next({ act: 'keys', keys: 'backspace', target: 'the last letter' });
  const afterTyping = controlled({ answers: [typed, back] });
  assert.equal(await afterTyping.run(), '');
  assert.equal(afterTyping.acts().length, 2);
  const waited = controlled({ answers: [typed, next({ act: 'wait' }), back] });
  const failed = controlled({ answers: [typed, back] });
  failed.act = act => (act.act === 'type' ? { done: false, why: 'other' } : { done: true });
  const paused = controlled({ answers: [typed, next(), back] });
  paused.onThink = (time) => { if (time === 2) { paused.plans.pause(); paused.plans.resume(); } };
  for (const world of [waited, failed, paused]) {
    const { asks, ended } = await asksAbout(world);
    assert.equal(asks?.keys, 'backspace');
    world.stop();
    await ended;
  }
});

test('text that was all typed as a pause came is not taken back on its own: the user may have written since', async () => {
  const world = controlled({ answers: [typed, next({ act: 'keys', target: 'the cell B2', keys: 'Backspace' })] });
  world.act = ({ act }) => {
    if (act !== 'type') return { done: true };
    // The hands were done before they were told to end.
    world.isEnded = null;
    world.plans.pause();
    return { done: true };
  };
  const asking = asksAbout(world);
  await until(() => world.control.now()?.why === 'asked');
  world.plans.resume();
  const { asks } = await asking;
  world.stop();
  assert.equal(asks?.keys, 'backspace');
});

test('only what was copied here right before is pasted: what the user copied is theirs, and would be in the next picture', async () => {
  const [copy, paste] = ['ctrl+c', 'ctrl+v'].map(keys => next({ act: 'keys', keys, target: 'the field' }));
  const pressed = world => world.acts().map(({ keys }) => keys?.key);
  const never = controlled({ answers: [paste, next({ target: 'Incolla' })] });
  assert.equal(await never.run(), '');
  assert.deepEqual(never.acts(), []);
  assert.match(never.asked[1].user, /nothing was copied in this app right before/);
  const copied = controlled({ answers: [copy, next(), paste] });
  assert.equal(await copied.run(), '');
  assert.deepEqual(pressed(copied), ['c', undefined, 'v']);
  const paused = controlled({ answers: [copy, next(), paste] });
  paused.onThink = (time) => { if (time === 2) { paused.plans.pause(); paused.plans.resume(); } };
  assert.equal(await paused.run(), '');
  assert.ok(!pressed(paused).includes('v'));
  const failed = controlled({ answers: [copy, paste] });
  failed.act = ({ keys }) => (keys.key === 'c' ? { done: false, why: 'failed' } : { done: true });
  assert.equal(await failed.run(), '');
  assert.deepEqual(pressed(failed), ['c']);
});

test('the name the system gives to what is there counts too, whatever whoever thinks calls it', async () => {
  const world = controlled({ answers: [next({ target: 'OK' })] });
  world.thing = { name: 'Elimina tutto', isPassword: false };
  const { asks, ended } = await asksAbout(world);
  assert.deepEqual([asks, world.acts()], [{ name: 'click', target: 'OK', isCalled: 'Elimina tutto', keys: '' }, []]);
  // Nobody else hears of it.
  assert.ok(!JSON.stringify([world.recorded, world.asked]).includes('Elimina'));
  world.stop();
  await ended;
  const scrolls = controlled({ answers: [next({ act: 'scroll', by: 3 })] });
  scrolls.thing = { name: 'Delete', isPassword: false };
  assert.equal(await scrolls.run(), '');
  assert.equal(scrolls.acts().length, 1);
});

test('a field for a password ends it, under the mouse or with the keyboard, also in a marked step', async () => {
  for (const answer of [next(), typed, next({ act: 'drag', toX: 600, toY: 600 })]) {
    const world = controlled({ does: ['deletes', 'publishes'], answers: [answer] });
    // Of a drag it is the end that counts here.
    world.thing = at => ({ name: '', isPassword: at === null || Math.round(at.x) !== 500 || !answer.includes('"drag"') });
    assert.match(await world.run(), /never touches one/, answer);
    assert.deepEqual(world.acts(), []);
  }
});

test('where the system cannot tell, the words of whoever thinks are what there is', async () => {
  const world = controlled({ answers: [next(), typed] });
  assert.equal(await world.run(), '');
  assert.deepEqual([world.acts().length, world.wondered.at(-1)], [2, null]);
});
