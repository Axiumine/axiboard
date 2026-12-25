// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Nothing a session draws is ever over Axiboard: over its questions, or over
// what a CLI asks in one of its terminals (src/main/screen/marking.ts).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { lookingWorld, saying } = require('../testing/screen-looks');
const { pictureOf, windowOf } = require('../testing/screen-fakes');

const OVER = /over a window of Axiboard/;
const area = (x, y, width, height) => ({ x, y, width, height });
const ours = place => windowOf({ id: '1', app: 'Axiboard', title: 'Axiboard', isOurs: true, area: place });
/** Firefox is at 100,50 and 800 by 600; its image is 1270 by 952. */
const TOP_LEFT = { kind: 'box', x: 0, y: 0, width: 127, height: 95 };

test('a mark that touches a window of Axiboard is refused, and those there were stay away', async () => {
  const app = lookingWorld({ windows: [ours(area(150, 80, 300, 200)), windowOf()] });
  const { shot } = await app.look();
  await assert.rejects(app.looks.annotate(app.looker, { shot, marks: [TOP_LEFT] }), saying(OVER));
  assert.deepEqual(app.state.drawn, []);
  assert.equal((await app.looks.annotate(app.looker, { shot, marks: [{ ...TOP_LEFT, x: 1100, y: 800 }] })).drawn, 1);
});

test('Axiboard behind the window that was looked at is not seen, and is not in the way', async () => {
  const app = lookingWorld({ windows: [windowOf(), ours(area(0, 0, 1920, 1080))] });
  const { shot } = await app.look();
  assert.equal((await app.looks.annotate(app.looker, { shot, marks: [TOP_LEFT] })).drawn, 1);
});

test('but behind any other window it is taken as seen: nobody knows what that one lets through', async () => {
  const app = lookingWorld({ windows: [windowOf({ id: '8', app: 'Overlay', area: area(0, 0, 1920, 1080) }), ours(area(0, 0, 1920, 1080)), windowOf()] });
  const { shot } = await app.look({ app: 'Firefox' });
  await assert.rejects(app.looks.annotate(app.looker, { shot, marks: [TOP_LEFT] }), saying(OVER));
});

test('on an image of the whole screen every window of Axiboard counts, but not the drawing itself', async () => {
  const app = lookingWorld({ windows: [windowOf({ id: 'drawn', app: 'Axiboard', isOurs: true, area: area(0, 0, 1920, 1080) }), windowOf(), ours(area(100, 50, 300, 200))] });
  app.screen.picture = pictureOf(1920, 1080);
  const { shot } = await app.look({ wholeScreen: true });
  await assert.rejects(app.looks.annotate(app.looker, { shot, marks: [{ kind: 'pointer', x: 120, y: 80 }] }), saying(OVER));
  assert.equal((await app.looks.annotate(app.looker, { shot, marks: [{ kind: 'pointer', x: 1200, y: 700 }] })).drawn, 1);
});

test('while anything waits for the user\'s answer nothing is drawn, but what is there may be taken away', async () => {
  const app = lookingWorld();
  const { shot } = await app.look();
  app.state.isAsking = true;
  await assert.rejects(app.looks.annotate(app.looker, { shot, marks: [TOP_LEFT] }), saying(/question.*waits/));
  assert.deepEqual(await app.looks.annotate(app.looker, { shot, marks: [] }), { drawn: 0 });
});

test('nor while the user is being asked by the system to unlock it', async () => {
  const app = lookingWorld();
  const { shot } = await app.look();
  let unlocked;
  app.eyes.open = () => new Promise((resolve) => { unlocked = resolve; });
  const looking = app.look();
  for (let turn = 0; turn < 20 && !unlocked; turn += 1) await new Promise((resolve) => { setImmediate(resolve); });
  await assert.rejects(app.looks.annotate(app.looker, { shot, marks: [TOP_LEFT] }), saying(/question.*waits/));
  unlocked();
  await looking;
  assert.equal((await app.looks.annotate(app.looker, { shot, marks: [TOP_LEFT] })).drawn, 1);
});

test('a question that opens while the marks are being checked comes first', async () => {
  const app = lookingWorld();
  const { shot } = await app.look();
  const { windows } = app.eyes;
  app.eyes.windows = () => { app.state.isAsking = true; return windows(); };
  await assert.rejects(app.looks.annotate(app.looker, { shot, marks: [TOP_LEFT] }), saying(/question.*waits/));
  assert.deepEqual(app.state.drawn, []);
});

test('what is drawn is looked after: it goes when Axiboard comes under it, or a password manager opens', async (t) => {
  for (const change of [
    screen => { screen.windows = [ours(area(100, 50, 300, 200)), windowOf()]; },
    // The window that covered it was closed.
    screen => { screen.windows = [ours(area(0, 0, 1920, 1080))]; },
    screen => { screen.windows = [windowOf(), windowOf({ id: '9', app: 'KeePassXC' })]; },
  ]) {
    t.mock.timers.enable({ apis: ['setInterval'] });
    const app = lookingWorld({ windows: [windowOf(), ours(area(0, 0, 1920, 1080))] });
    const { shot } = await app.look();
    await app.looks.annotate(app.looker, { shot, marks: [TOP_LEFT] });
    const tick = async () => { t.mock.timers.tick(1000); for (let i = 0; i < 5; i += 1) await new Promise((resolve) => { setImmediate(resolve); }); };
    await tick();
    assert.equal(app.state.drawn.length, 1);
    change(app.screen);
    await tick();
    assert.equal(app.state.drawn.at(-1), 'cleared');
    // And then nobody looks any more.
    app.state.drawn.length = 0;
    await tick();
    assert.deepEqual(app.state.drawn, []);
    t.mock.timers.reset();
  }
});
