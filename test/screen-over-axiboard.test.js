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
const ours = (place) => windowOf({ id: '1', app: 'Axiboard', title: 'Axiboard', isOurs: true, area: place });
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

test('a mark whose room is none, or cannot be told, counts as one over Axiboard', async () => {
  const app = lookingWorld({ windows: [windowOf(), ours(area(950, 700, 200, 200))] });
  const { shot } = await app.look();
  const annotate = () => app.looks.annotate(app.looker, { shot, marks: [TOP_LEFT] });
  for (const broken of [area(8, 300, -6, 30), area(8, 300, 30, 0), area(Number.NaN, 300, 30, 30), area(8, 300, Number.POSITIVE_INFINITY, 30)]) {
    app.state.covers = [area(200, 200, 10, 10), broken];
    await assert.rejects(annotate(), saying(OVER), JSON.stringify(broken));
  }
  app.state.covers = [area(200, 200, 10, 10)];
  assert.equal((await annotate()).drawn, 1);
});

test('where no display has room for it nothing is drawn, and it is told', async () => {
  const app = lookingWorld();
  const { shot } = await app.look();
  app.state.covers = [];
  await assert.rejects(app.looks.annotate(app.looker, { shot, marks: [TOP_LEFT] }), saying(/Too little of it is on the screen/));
  assert.deepEqual(app.state.drawn, []);
});

test('the drawing is told of every window of Axiboard that is over what it is about, to stay clear of them by itself', async () => {
  const [front, behind, focused] = [area(850, 600, 300, 200), area(0, 0, 1920, 1080), area(700, 610, 40, 40)];
  const app = lookingWorld({ windows: [ours(front), windowOf(), ours(behind)] });
  const { shot } = await app.look();
  app.state.front = focused;
  await app.looks.annotate(app.looker, { shot, marks: [TOP_LEFT] });
  assert.deepEqual(app.lastDrawn().clearOf, [front, focused]);
  // Of the whole screen, each of them.
  app.state.front = null;
  app.screen.picture = pictureOf(1920, 1080);
  app.screen.windows = [ours(front), windowOf(), ours(area(0, 900, 100, 100))];
  const whole = await app.look({ wholeScreen: true });
  await app.looks.annotate(app.looker, { shot: whole.shot, marks: [{ kind: 'pointer', x: 300, y: 300 }] });
  assert.deepEqual(app.lastDrawn().clearOf, [front, area(0, 900, 100, 100)]);
});

test("while anything waits for the user's answer nothing is drawn, but what is there may be taken away", async () => {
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
  app.eyes.open = () =>
    new Promise((resolve) => {
      unlocked = resolve;
    });
  const looking = app.look();
  for (let turn = 0; turn < 20 && !unlocked; turn += 1)
    await new Promise((resolve) => {
      setImmediate(resolve);
    });
  await assert.rejects(app.looks.annotate(app.looker, { shot, marks: [TOP_LEFT] }), saying(/question.*waits/));
  unlocked();
  await looking;
  assert.equal((await app.looks.annotate(app.looker, { shot, marks: [TOP_LEFT] })).drawn, 1);
});

test('a question that opens while the marks are being checked comes first', async () => {
  const app = lookingWorld();
  const { shot } = await app.look();
  const { windows } = app.eyes;
  app.eyes.windows = () => {
    app.state.isAsking = true;
    return windows();
  };
  await assert.rejects(app.looks.annotate(app.looker, { shot, marks: [TOP_LEFT] }), saying(/question.*waits/));
  assert.deepEqual(app.state.drawn, []);
});

test('what is drawn is looked after: it goes when Axiboard comes under it, or a password manager opens', async (t) => {
  for (const change of [
    (screen) => {
      screen.windows = [ours(area(100, 50, 300, 200)), windowOf()];
    },
    // The window that covered it was closed.
    (screen) => {
      screen.windows = [ours(area(0, 0, 1920, 1080))];
    },
    (screen) => {
      screen.windows = [windowOf(), windowOf({ id: '9', app: 'KeePassXC' })];
    },
  ]) {
    t.mock.timers.enable({ apis: ['setInterval'] });
    const app = lookingWorld({ windows: [windowOf(), ours(area(0, 0, 1920, 1080))] });
    const { shot } = await app.look();
    await app.looks.annotate(app.looker, { shot, marks: [TOP_LEFT] });
    const tick = async () => {
      t.mock.timers.tick(1000);
      for (let i = 0; i < 5; i += 1)
        await new Promise((resolve) => {
          setImmediate(resolve);
        });
    };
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
