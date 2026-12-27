// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Show me where", in a plan the user is guided through: one look at the window
// of the step's app for each click, a mark at the place that was found, and
// nothing drawn when it was not, or when the window is no longer as it was.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { settled } = require('../testing/reasoning');
const { CHECKED, CLAUDE, FOUND, NOT_THERE, WRONG, guiding, otherPicture, windowOf } = require('../testing/show-where');

const MARKED = 'It is marked in the window of "Firefox". The mark goes after 30 seconds.';
const NOT_NOW = 'It cannot be done now: the plan is not as it was.';
const drawings = ({ screen }) => screen.state.drawn.filter((drawn) => drawn !== 'cleared');
const area = (x, y, width, height) => ({ x, y, width, height });

test('a click looks once at the window of the app and marks the place with the number of the step', async () => {
  const world = guiding();
  world.approve();
  assert.deepEqual(world.shown(), { apps: ['Firefox'], goesTo: null, whyNot: '', looking: null, waits: '', note: '' });
  assert.equal(world.click(), '');
  assert.equal(world.shown().looking, 'Firefox');
  await world.over();
  assert.equal(world.shown().note, MARKED);
  const [drawn, ...others] = drawings(world);
  // The place 500, 500 of 1001 is the middle of the window.
  const at = { x: 100 + (500.5 * 800) / 1001, y: 50 + (500.5 * 600) / 1001 };
  assert.deepEqual([drawn.by, drawn.near, others], ['Voice', area(100, 50, 800, 600), []]);
  assert.deepEqual(drawn.marks, [
    { kind: 'pointer', at, text: null },
    { kind: 'step', at: { x: at.x - 24, y: at.y - 24 }, number: 1, text: null },
  ]);
  const [[question], [check]] = world.asked;
  assert.deepEqual([world.asked.length, question.images.length, world.recorded, world.keys], [2, 1, [[1, 'Firefox', 'done']], [true, false]]);
  assert.match(question.user, /^The step: Save the page\n\nIt is part of a plan whose goal is: The page is saved\n\nThe picture is of "Firefox"\./);
  assert.match(check.user, /^The step: Save the page\n\nThe place is 500, 500: from 0 to 1000 on both axes/);
  // It is not the look of hands that act, which a Mac unlocks apart.
  assert.ok(world.screen.acts.every((acts) => acts === false));
});

test('only for a step of a plan that was approved with "Guide me", and only for the one to do now', async () => {
  const world = guiding();
  assert.deepEqual([world.shown(), world.click()], [null, NOT_NOW], 'nobody approved it yet');
  world.approve();
  assert.equal(world.shown(2), null);
  for (const more of [{ stepId: 'step-2' }, { app: 'Notes' }, { plan: { ...world.plan(), hash: 'x' } }]) assert.equal(world.click(more), NOT_NOW);
  world.plans.pause();
  assert.deepEqual([world.shown(), world.click()], [null, NOT_NOW]);
  world.plans.resume();
  world.done();
  assert.deepEqual([world.shown(1), world.shown(2)], [null, null], 'the second names no app');
  const does = guiding();
  does.approve('do-it');
  assert.deepEqual([does.shown(), does.click(), does.where.showByVoice(Date.now() + 5000).did], [null, NOT_NOW, 'none']);
  assert.deepEqual([world.screen.looked, does.screen.looked], [[], []]);
});

test('what was not found is said, and nothing is drawn; an answer that cannot be used is asked for once more', async () => {
  const world = guiding({ answers: [NOT_THERE, JSON.stringify({ found: true, x: 5000, y: 1 }), FOUND, CHECKED, 'Certainly!', 'Certainly!', FOUND, WRONG, FOUND, '{}', WRONG] });
  world.approve();
  assert.match(await world.look(), /^The place for this step is not in what the window of "Firefox" shows now, and it is never guessed\./);
  assert.deepEqual([drawings(world), world.recorded], [[], [[1, 'Firefox', 'failed']]]);
  assert.equal(await world.look(), MARKED);
  assert.match(world.asked[2][0].user, /could not be used: The place 5000, 1 is outside the picture\./);
  assert.match(await world.look(), /^Local model answered twice with something that cannot be used/);
  // A place where something else is, looked at by itself, is none.
  assert.match(await world.look(), /^The place for this step is not in what/);
  assert.match(await world.look(), /^The place for this step is not in what/);
  assert.match(world.asked.at(-1)[0].user, /"is" has to be there, true or false\./);
  assert.equal(drawings(world).length, 1);
});

test('nothing is drawn when the window moved, changed there, closed, or has another one over that place by then', async () => {
  const cases = [
    [
      ({ screen }) => {
        screen.windows = [windowOf({ area: area(120, 50, 800, 600) })];
      },
      /changed while it was looked at/,
    ],
    [
      ({ screen }) => {
        screen.picture = otherPicture();
      },
      /changed while it was looked at/,
    ],
    [
      ({ screen }) => {
        screen.windows = [windowOf({ title: 'Another page' })];
      },
      /changed while it was looked at/,
    ],
    [
      ({ screen }) => {
        screen.windows = [];
      },
      /^The window of "Firefox" did not come to the front in 20 seconds, so nothing was drawn\. Ask again\.$/,
    ],
    [
      ({ screen }) => {
        screen.windows = [windowOf({ id: '9', app: 'Notes', area: area(400, 300, 200, 200) }), windowOf({ isActive: true })];
      },
      /^Another window is over that place/,
    ],
    [
      ({ screen }) => {
        screen.windows = [windowOf({ id: '1', app: 'Axiboard', isOurs: true, area: area(400, 300, 200, 200) }), windowOf({ isActive: true })];
      },
      /^A window of Axiboard stayed over "Firefox", so nothing was drawn\. Move it aside, then ask again\.$/,
    ],
    [
      ({ state }) => {
        state.isAsking = true;
      },
      /^A question of Axiboard waits for you/,
    ],
    [
      ({ state }) => {
        state.covers = [];
      },
      /^Too little of the window is on the screen/,
    ],
    [
      ({ state }) => {
        state.locked = true;
      },
      /^The screen is locked/,
    ],
  ];
  for (const [change, why] of cases) {
    const world = guiding();
    world.approve();
    world.onThink = () => {
      change(world.screen);
    };
    assert.match(await world.look(), why);
    assert.deepEqual([drawings(world), world.recorded], [[], [[1, 'Firefox', 'failed']]]);
  }
});

test('a window that comes over the place takes the mark away, one elsewhere does not', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const world = guiding();
  world.approve();
  await world.look();
  const { screen } = world.screen;
  const later = async () => {
    t.mock.timers.tick(1000);
    await settled();
    return world.screen.state.drawn.at(-1) === 'cleared';
  };
  screen.windows = [windowOf({ id: '9', app: 'Notes', area: area(110, 60, 50, 50) }), windowOf()];
  assert.equal(await later(), false);
  screen.windows = [windowOf({ id: '9', app: 'Notes', area: area(400, 300, 200, 200) }), windowOf()];
  assert.equal(await later(), true);
});

test('the mark goes with its step, and never the drawing of somebody else that took its place', async () => {
  const world = guiding({ answers: [FOUND, CHECKED, FOUND, CHECKED] });
  world.approve();
  await world.look();
  world.plans.pause();
  assert.equal(world.screen.state.drawn.at(-1), 'cleared');
  world.plans.resume();
  await world.look();
  const { shot } = await world.screen.look();
  await world.screen.looks.annotate(world.screen.looker, { shot, marks: [{ kind: 'pointer', x: 9, y: 9 }] });
  world.done();
  assert.equal(world.screen.lastDrawn().by, 'Fix the parser');
});

test('nothing is drawn on a picture whose place is not known, nor once whoever looks may no longer', async () => {
  const {
    screen: { looks, looker, state },
  } = guiding();
  const own = { ...looker, isOn: () => true };
  const shot = await looks.shoot(own, 'Firefox');
  const drawOn = (/** @type {object} */ more) => looks.drawOn(own, { shot: { ...shot, ...more }, marks: [], bare: [] });
  await assert.rejects(drawOn({ window: null, area: null }), /does not say where/);
  state.hasEnded = true;
  await assert.rejects(drawOn({}), /The yes of the user has ended/);
  assert.deepEqual(state.drawn, []);
});

test('a click while it looks begins nothing, and another one after it takes the mark there was away first', async () => {
  const world = guiding({ answers: [FOUND, CHECKED, FOUND, CHECKED] });
  world.approve();
  world.click();
  assert.equal(world.click(), 'It is looking already.');
  await world.over();
  world.click();
  assert.equal(world.screen.state.drawn.at(-1), 'cleared');
  assert.equal(world.shown().note, '');
  await world.over();
  assert.deepEqual([drawings(world).length, world.asked.length], [2, 4]);
});

test('what ends a look ends it at once, whoever thinks: the step is done, a stop, or the yes that is taken back', async () => {
  const cases = [
    [
      (world) => {
        world.done();
      },
      undefined,
    ],
    [
      (world) => {
        world.where.stop();
      },
      'It was stopped, and nothing was drawn. 1 picture of the window went to Claude Code.',
    ],
    [
      (world) => {
        world.where.disallowed('codex');
        world.where.disallowed('claude');
      },
      'You no longer allow Claude Code, so nothing was drawn. “Show me where” asks you for a new yes. 1 picture of the window went to Claude Code.',
    ],
  ];
  for (const [end, note] of cases) {
    const world = guiding({ who: CLAUDE });
    world.approve();
    let answer = () => {};
    world.onThink = () =>
      new Promise((resolve) => {
        answer = resolve;
      });
    world.click();
    for (let turn = 0; turn < 50 && !world.asked.length; turn += 1) await settled();
    end(world);
    assert.deepEqual([world.where.isLooking, world.asked[0][1].signal.aborted, world.shown()?.note], [false, true, note]);
    answer();
    await settled();
    await settled();
    assert.deepEqual([drawings(world), world.recorded, world.errors], [[], [[1, 'Firefox', 'stopped']], []]);
    world.where.stop();
    world.where.disallowed('claude');
    assert.equal(world.recorded.length, 1);
  }
});

test('a drawing that comes as the look ends is taken away', async () => {
  const world = guiding();
  world.approve();
  const { looks } = world.screen;
  let taken = 0;
  world.where.seeWith({
    sees: 'windows',
    looking: () => {},
    looks: {
      shoot: (...args) => looks.shoot(...args),
      unlock: async () => {},
      findInFront: (...args) => looks.findInFront(...args),
      firstBare: async () => 0,
      drawOn: async () => {
        world.where.stop();
        return () => {
          taken += 1;
        };
      },
    },
  });
  await world.look();
  assert.deepEqual([taken, world.recorded], [1, [[1, 'Firefox', 'stopped']]]);
});

test('with Claude Code the board says who gets the picture, and it goes only to the one the user read, once they let it', async () => {
  const world = guiding({ who: CLAUDE });
  world.approve();
  assert.equal(world.shown().goesTo, 'Claude Code');
  assert.match(world.click({ goesTo: null }), /^Who looks is another one now\./);
  world.isLetOut = false;
  assert.equal(await world.look(), 'You said no, so nothing was looked at.');
  assert.deepEqual([world.screen.looked, world.asked], [[], []]);
  world.isLetOut = true;
  assert.equal(await world.look(), `${MARKED} 1 picture of the window went to Claude Code.`);
  assert.equal(world.asked.length, 1, 'no second question, and no second picture');
  const twice = guiding({ who: CLAUDE, answers: ['?', FOUND] });
  twice.approve();
  assert.equal(await twice.look(), `${MARKED} 2 pictures of the window went to Claude Code.`);
});

test('where it cannot be done the board says why, and the click does nothing', async () => {
  const cases = [
    [{ sees: 'user-picks' }, () => {}, /^With Wayland a program sees only what you pick/],
    [{ sees: 'nothing' }, () => {}, /on this system/],
    [{ sees: null }, () => {}, /on this system/],
    [
      {},
      (world) => {
        world.isOn = false;
      },
      /^To be shown where, turn on .* in Settings › Features › Screen\.$/,
    ],
    [{ who: { provider: 'local', model: '', effort: '' } }, () => {}, /no local model/],
    [{ who: { provider: 'codex', model: '', effort: '' } }, () => {}, /^Codex can read a picture only from a file/],
    [{ who: { provider: 'opencode', model: '', effort: '' } }, () => {}, /^OpenCode can read/],
  ];
  for (const [options, change, why] of cases) {
    const world = guiding(options);
    change(world);
    world.approve();
    assert.match(world.shown().whyNot, why);
    assert.match(world.click(), why);
    assert.deepEqual([world.screen.looked, world.where.isLooking], [[], false]);
    world.where.disallowed('claude');
  }
});
