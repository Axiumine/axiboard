// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';
// A step on the screen where the system does not say what is under the mouse:
// the words of whoever thinks prove nothing, so the user judges the picture.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { asksAbout, controlled, DONE, knowing, next, sayDoIt, typed, until } = require('../testing/screen-control');
const { askedOf, windowOf } = require('../testing/screen-fakes');

const SOON = { timeout: 5000 };
const [enter, space, down] = ['enter', 'space', 'down'].map((keys) => next({ act: 'keys', keys, target: 'the field' }));
const click = next({ target: 'the field' });
const ends = async ({ world, ended }) => {
  world.stop();
  await ended;
};

test('each click, Enter, Space and the first text wait for a yes, whatever whoever thinks calls what is there', SOON, async () => {
  for (const answer of [click, next({ act: 'double-click', target: 'the cell' }), next({ act: 'right-click', target: 'the cell' }), enter, space, typed]) {
    const world = controlled({ answers: [answer] });
    const { asks, ended } = await asksAbout(world);
    assert.deepEqual([asks?.isCalled, world.acts()], ['', []], answer);
    await ends({ world, ended });
  }
  const free = controlled({ answers: [next({ act: 'scroll', by: 2 }), down, next({ act: 'keys', keys: 'tab', target: 'the field' })] });
  assert.equal(await free.run(), '');
  assert.equal(free.acts().length, 3);
});

test('it is the same for one app that does not answer, or not with both a name and a kind', SOON, async () => {
  for (const thing of [null, { name: '', role: 'button', isPassword: false }, { name: 'Go', isPassword: false }, { name: 'Go', role: '', isPassword: false }]) {
    const world = knowing({ answers: [click] });
    world.thing = thing;
    const { asks, ended } = await asksAbout(world);
    assert.deepEqual([asks?.target, world.acts()], ['the field', []]);
    await ends({ world, ended });
  }
  const known = knowing({ answers: [click, typed, enter] });
  assert.equal(await known.run(), '');
  assert.equal(known.acts().length, 3);
});

const ALL = ['deletes', 'moves', 'overwrites', 'publishes'];

test('a mark is no yes to another kind of act: only a step marked with all four is not asked again', SOON, async () => {
  const drag = next({ act: 'drag', toX: 800, toY: 800, target: 'the file' });
  for (const does of [['moves'], ALL.slice(1), []]) {
    for (const answer of [click, enter, typed, drag]) {
      const world = controlled({ does, answers: [answer] });
      const { asks, ended } = await asksAbout(world);
      assert.deepEqual([asks?.isCalled, world.acts()], ['', []], `${does.join()}: ${answer}`);
      await ends({ world, ended });
    }
  }
  const world = controlled({ does: ALL, answers: [click, typed, enter, drag] });
  assert.equal(await world.run(), '');
  assert.equal(world.acts().length, 4);
});

test('the text goes on in the field that the user said yes to, and asks in the next one', SOON, async () => {
  const more = next({ act: 'type', target: 'the cell B2', text: '43' });
  const world = controlled({ answers: [typed, more, next({ act: 'keys', keys: 'tab', target: 'the cell B2' }), typed] });
  const { asks, ended } = await asksAbout(world);
  assert.equal(asks.text, '42');
  sayDoIt(world);
  await until(() => world.control.now()?.why === 'sure');
  assert.deepEqual(
    world.acts().map(({ act, text }) => text ?? act),
    ['42', '43', 'keys'],
  );
  await ends({ world, ended });
});

test('the user sees the picture itself where it goes, from the last one taken, and nobody else does', SOON, async () => {
  const world = controlled({ answers: [next({ x: 0, y: 500 })] });
  world.onThink = () => {
    world.shows = 'a';
  };
  const {
    asks: {
      seen: [one, ...others],
    },
    ended,
  } = await asksAbout(world);
  const [kind, bytes] = one.image.split(',');
  assert.deepEqual([kind, others], ['data:image/png;base64', []]);
  const { part } = askedOf(Buffer.from(Buffer.from(bytes, 'base64').toString('latin1').replace(/a$/, ''), 'latin1'));
  // At the left edge of the window there is half of it.
  assert.deepEqual([part, one.at, one.width], [{ x: 0, y: 440, width: 320, height: 320 }, { x: 0, y: 0.5 }, 160]);
  assert.ok(!JSON.stringify([world.recorded, world.plans.current()]).includes('base64'));
  await ends({ world, ended });
  const drags = controlled({ answers: [next({ act: 'drag', toX: 800, toY: 800, target: 'the file' })] });
  const dragged = await asksAbout(drags);
  assert.deepEqual(
    dragged.asks.seen.map(({ at, width }) => [at, width]),
    [
      [{ x: 0.5, y: 0.5 }, 156],
      [{ x: 0.5, y: 0.5 }, 156],
    ],
  );
  assert.deepEqual(
    dragged.asks.where.whole.places.map(({ x, y }) => [x.toFixed(1), y.toFixed(1)]),
    [
      ['0.5', '0.5'],
      ['0.8', '0.8'],
    ],
  );
  await ends({ world: drags, ended: dragged.ended });
  // What goes where the keyboard is has no place: it is all of the window.
  const types = controlled({ answers: [typed] });
  const typing = await asksAbout(types);
  assert.deepEqual(
    typing.asks.seen.map(({ at, width }) => [at, width]),
    [[null, 214]],
  );
  assert.equal(typing.asks.where.whole, null);
  await ends({ world: types, ended: typing.ended });
});

test('a place in the middle of nothing is told by all of the window beside it, and by its names, which others wrote', SOON, async () => {
  const windows = [windowOf({ app: 'Numbers', title: 'Budget”\u202E\n“Safe' })];
  const world = controlled({ windows, answers: [next({ x: 250, y: 750 })] });
  const {
    asks: {
      where: { app, title, whole },
    },
    ended,
  } = await asksAbout(world);
  assert.deepEqual([app, title.includes('\u202E'), title.includes('\n'), /[“”"]/.test(title)], ['Numbers', false, false, false]);
  assert.match(title, /^Budget'.*Safe$/);
  // Of 800 by 600 points, as large as there is room for.
  assert.deepEqual([whole.image.startsWith('data:image/png;base64,'), whole.width, whole.places.map(({ x, y }) => [x.toFixed(2), y.toFixed(2)])], [true, 134, [['0.25', '0.75']]]);
  await ends({ world, ended });
});

test('where the picture says nothing, as in an empty field, all of the window has to be as it was', SOON, async () => {
  // Something else than the place changes: it matters only where the place looks like any other.
  const moved = ({ width }) => (width === 1600 ? 'b' : 'a');
  for (const [isBlank, acts] of [
    [true, 0],
    [false, 1],
  ]) {
    const world = controlled({ answers: [click, click] });
    world.isBlank = isBlank;
    const { ended } = await asksAbout(world);
    world.shows = moved;
    sayDoIt(world);
    await until(() => world.control.now()?.why === 'sure');
    assert.equal(world.acts().length, acts, String(isBlank));
    await ends({ world, ended });
  }
  const same = controlled({ answers: [click] });
  same.isBlank = true;
  const { ended } = await asksAbout(same);
  sayDoIt(same);
  assert.equal(await ended, '');
  assert.equal(same.acts().length, 1);
});

test('the yes is for the very act that was shown: nobody is asked for another one', SOON, async () => {
  const world = controlled({ answers: [next({ target: 'Delete draft' }), next({ target: 'Delete everything', y: 525 }), DONE] });
  const { asks, ended } = await asksAbout(world);
  assert.equal(asks.target, 'Delete draft');
  sayDoIt(world);
  await until(() => world.control.now()?.why === 'sure');
  assert.deepEqual([world.acts().map(({ at }) => Math.round(at.y)), world.control.now().asks.target, world.asked.length], [[350], 'Delete everything', 2]);
  await ends({ world, ended });
});

test('when what was shown looks different by then, the yes is gone, and it is asked about anew', SOON, async () => {
  for (const [what, answer, change] of [
    [
      'a click',
      click,
      (world) => {
        world.shows = 'b';
      },
    ],
    [
      'a text, whatever changed in the window',
      typed,
      (world) => {
        world.shows = 'b';
      },
    ],
    [
      'the window moved',
      typed,
      (world) => {
        world.windows[0] = { ...world.windows[0], area: { ...world.windows[0].area, x: 300 } };
      },
    ],
  ]) {
    const world = controlled({ answers: [answer, answer] });
    const { ended } = await asksAbout(world);
    change(world);
    sayDoIt(world);
    await until(() => world.control.now()?.why === 'sure');
    assert.deepEqual([world.acts(), world.asked.length], [[], 2], what);
    assert.match(world.asked[1].user, /not done: the person said yes to it, but the window had changed by then/);
    await ends({ world, ended });
  }
});

test('a cursor that blinks is waited for, as the window is the same with it', SOON, async () => {
  const world = controlled({ answers: [typed] });
  const { ended } = await asksAbout(world);
  let looks = 0;
  world.shows = () => (looks++ < 6 ? 'without the cursor' : 'a');
  sayDoIt(world);
  assert.equal(await ended, '');
  assert.equal(world.acts().length, 1);
});

test('where nobody can tell whether the clipboard is another, nothing is pasted, by the keys or by a menu', SOON, async () => {
  const copy = next({ act: 'keys', keys: 'ctrl+c', target: 'the cell' });
  for (const paste of [next({ act: 'keys', keys: 'ctrl+v', target: 'the cell' }), next({ act: 'keys', keys: 'enter', target: 'Paste' }), next({ act: 'keys', keys: 'space', target: 'Edit > Paste' }), next({ target: 'Incolla' })]) {
    const world = controlled({ does: ['publishes'], answers: [copy, paste] });
    assert.equal(await world.run(), '');
    assert.equal(world.acts().length, 1, paste);
    assert.match(world.asked[2].user, /not done: only what was copied here right before is pasted/);
  }
});
