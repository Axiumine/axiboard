// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';
// Whoever draws on the screen is told that it is there once it is, and not
// before (src/main/screen/marking.ts): the page of a drawing takes a moment.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { lookingWorld, saying } = require('../testing/screen-looks');

const MARKS = [{ kind: 'pointer', x: 5, y: 5 }];
const settled = () =>
  new Promise((resolve) => {
    setImmediate(resolve);
  });

/** A world whose drawings are on the screen when the test says so. */
async function slow() {
  const app = lookingWorld();
  const page = { loads: () => {}, fails: () => {} };
  app.state.showing = () =>
    new Promise((resolve, reject) => {
      page.loads = resolve;
      page.fails = reject;
    });
  const { shot } = await app.look();
  let said = null;
  const drawing = app.looks.annotate(app.looker, { shot, marks: MARKS }).then((answer) => {
    said = answer;
    return answer;
  });
  drawing.catch(() => {
    /* Each test looks at it. */
  });
  await settled();
  return { ...app, page, drawing, shot, said: () => said };
}

test('it is said to be drawn once it can be seen', async () => {
  const { page, drawing, said } = await slow();
  assert.equal(said(), null);
  page.loads();
  assert.deepEqual(await drawing, { drawn: 1, seconds: 30 });
});

test('one that cannot be seen is taken away, and said to be none', async () => {
  const { page, drawing, state } = await slow();
  page.fails(new Error('no page'));
  await assert.rejects(drawing, saying(/could not be drawn/));
  assert.equal(state.drawn.at(-1), 'cleared');
});

test('a stop while it loads is why there is none', async () => {
  const { page, drawing, looks } = await slow();
  looks.stop();
  page.fails(new Error('its window is gone'));
  await assert.rejects(drawing, saying(/cancelled/i));
});

test('one that took its place meanwhile stays', async () => {
  const { page, drawing, looks, looker, shot, state, lastDrawn } = await slow();
  const { fails } = page;
  state.showing = () => Promise.resolve();
  await looks.annotate(looker, { shot, marks: [{ kind: 'pointer', x: 9, y: 9 }] });
  const second = lastDrawn();
  fails(new Error('its window is gone'));
  await assert.rejects(drawing, saying(/could not be drawn/));
  assert.equal(lastDrawn(), second);
});

test('what is under it is looked after from the start, also while it loads', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const { state } = await slow();
  state.isAsking = true;
  t.mock.timers.tick(200);
  assert.equal(state.drawn.at(-1), 'cleared');
});

test('while Axiboard is at the mouse nothing is drawn: it would be over what it clicks', async () => {
  const app = lookingWorld();
  const { shot } = await app.look();
  app.state.isActing = true;
  await assert.rejects(app.looks.annotate(app.looker, { shot, marks: MARKS }), saying(/using the mouse/));
  assert.deepEqual(await app.looks.annotate(app.looker, { shot, marks: [] }), { drawn: 0 });
  app.state.isActing = false;
  assert.equal((await app.looks.annotate(app.looker, { shot, marks: MARKS })).drawn, 1);
});
