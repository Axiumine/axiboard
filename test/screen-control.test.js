// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';
// A step of an approved plan done with the mouse and the keyboard: one act for
// each picture, only in the apps of the step, for fifteen minutes, and nothing
// while it is paused.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { CLAUDE, LOCAL, knowing: controlled, DONE, next, typed, until } = require('../testing/screen-control');
const { settled } = require('../testing/reasoning');
const { windowOf } = require('../testing/screen-fakes');

test('a picture, one act, another picture, until whoever thinks says that the step is done', async () => {
  const world = controlled({ answers: [next(), typed] });
  assert.equal(await world.run(), '');
  // The middle of the window, which is at 100,50 and 800 by 600.
  const [click, type] = world.acts();
  assert.deepEqual([click.act, Math.round(click.at.x), Math.round(click.at.y), type], ['click', 500, 350, { act: 'type', text: '42' }]);
  assert.deepEqual(world.did.find(([what]) => what === 'act')[2], { id: '7', app: 'Numbers' });
  assert.deepEqual(world.running, [world.approved.key, 'allowed', null]);
  assert.deepEqual(world.did.at(-1), ['end']);
  assert.equal(world.asked.length, 3);
  assert.match(world.asked[2].user, /1\. click "Save": done\n2\. type "the cell B2": done/);
  assert.deepEqual(world.recorded, [
    [1, { action: 'look', app: 'Numbers', outcome: 'done' }],
    [1, { action: 'click', app: 'Numbers', outcome: 'done' }],
    [1, { action: 'type', app: 'Numbers', outcome: 'done' }],
  ]);
  assert.equal(world.control.now(), null);
});

test('with the local model and a step that is not marked, the yes to the plan is enough', async () => {
  const world = controlled();
  assert.equal(await world.run(), '');
  assert.deepEqual([world.allowed.length, world.asked[0].images.length], [0, 1]);
});

test("the user is asked each time for a model that is not here, for a marked step and for the Mac's own question", async () => {
  for (const [what, options, code] of [
    ['a CLI', { who: CLAUDE }, null],
    ['a mark', { does: ['deletes'] }, null],
    ['the Mac', {}, '123'],
  ]) {
    const world = controlled(options);
    world.code = code;
    await world.run();
    assert.ok(world.allowed.length > 0, what);
    assert.deepEqual([world.allowed[0].app, world.allowed[0].code], ['Numbers', code], what);
  }
});

test('without that yes nothing is looked at, nor done', async () => {
  const world = controlled({ who: CLAUDE, answers: [next()] });
  const { Refusal } = require(require('../testing/paths').file('session-control-messages'));
  world.say = () => Promise.reject(new Refusal('You said no, so nothing was done.'));
  assert.equal(await world.run(), 'refused: You said no, so nothing was done.');
  assert.deepEqual([world.asked, world.acts(), world.did.some(([what]) => what === 'begin')], [[], [], false]);
});

test('Codex and OpenCode take a picture only as a file: such a step never begins, and that is known before the yes', async () => {
  for (const [provider, label] of [
    ['codex', 'Codex'],
    ['opencode', 'OpenCode'],
  ]) {
    const world = controlled({ who: { provider, model: '', effort: '' } });
    assert.match(world.control.whyNot(), /^\w+ can read a picture only from a file/);
    assert.ok(world.control.whyNot().startsWith(label));
    assert.match(await world.run(), /never saves what your screen shows/);
    assert.deepEqual([world.looked, world.asked], [[], []]);
  }
});

test('turned off, or where there are no hands, nothing begins; turned off meanwhile, it ends', async () => {
  const off = controlled();
  off.isOn = false;
  assert.match(await off.run(), /turned off/);
  assert.match(await controlled({ hands: false }).run(), /on this system/);
  const world = controlled({ answers: [next()] });
  world.onThink = () => {
    world.isOn = false;
  };
  assert.match(await world.run(), /turned off in Settings/);
  assert.deepEqual(world.acts(), []);
});

test('what is not in the picture is never guessed: it stops and says what is missing', async () => {
  const world = controlled({ answers: [next({ found: false, target: 'the button Save' })] });
  assert.match(await world.run(), /did not find what comes next in "Numbers": "the button Save"/);
  assert.deepEqual(world.acts(), []);
});

test('only the apps of the step: another one goes back to the board, and one that is never used is not even looked at', async () => {
  const world = controlled({ answers: [next({ act: 'other-app', target: 'Mail' })] });
  assert.match(await world.run(), /an app that the plan does not name: "Mail"/);
  const made = controlled({ answers: [next({ act: 'go-to', app: 'Mail' }), next({ act: 'go-to', app: 'Mail' })] });
  assert.match(await made.run(), /"app" has to be one of these: Numbers/);
  const never = controlled({ apps: ['Terminal'], windows: [windowOf({ app: 'Terminal' })] });
  assert.match(await never.run(), /never uses "Terminal"/);
  assert.deepEqual([made.acts(), never.asked, never.allowed], [[], [], []]);
});

test('it goes from one app of the step to the other, and the hands are let at each only then', async () => {
  const world = controlled({ apps: ['Numbers', 'Notes'], windows: [windowOf({ app: 'Numbers' }), windowOf({ id: '8', app: 'Notes', area: { x: 900, y: 50, width: 800, height: 600 } })], answers: [next({ act: 'go-to', app: 'Notes' }), next()] });
  assert.equal(await world.run(), '');
  assert.deepEqual(
    world.did.filter(([what]) => what === 'begin').map(([, { apps }]) => apps),
    [['Numbers'], ['Numbers', 'Notes']],
  );
  assert.equal(world.did.find(([what]) => what === 'act')[2].app, 'Notes');
});

test('an answer that cannot be used is asked for once more, with what is wrong with it; then it stops', async () => {
  const world = controlled({ answers: ['I would click Save.', next({ x: 5000 }), DONE] });
  assert.match(await world.run(), /answered twice with something that cannot be used, so it stopped\..*outside the image/);
  assert.match(world.asked[1].user, /could not be used: The answer is not one JSON object/);
  assert.deepEqual([world.asked.length, world.acts()], [2, []]);
});

test('a second answer that can be used is as good as a first one; one that is no text at all is a fault', async () => {
  const world = controlled({ answers: ['What a nice sheet', next()] });
  assert.equal(await world.run(), '');
  assert.deepEqual([world.acts().length, world.asked.length], [1, 3]);
  await assert.rejects(controlled({ answers: [{}] }).run(), TypeError);
});

test('when the window moved, or shows something else where the act goes, there is another picture and another proposal', async () => {
  const moved = controlled({ answers: [next(), next()] });
  moved.onThink = (time) => {
    if (time === 1) moved.windows = [windowOf({ app: 'Numbers', area: { x: 0, y: 0, width: 800, height: 600 } })];
  };
  assert.equal(await moved.run(), '');
  assert.deepEqual([moved.acts().length, moved.asked.length], [1, 3]);
  assert.match(moved.asked[1].user, /click "Save": not done: the window had changed meanwhile/);
  const changed = controlled({ answers: [next(), next()] });
  changed.onThink = (time) => {
    if (time === 1) changed.shows = 'b';
  };
  assert.equal(await changed.run(), '');
  assert.equal(changed.acts().length, 1);
});

test('text goes where the keyboard is, whatever else the window shows now; a click only where the picture had it', async () => {
  const world = controlled({ answers: [typed] });
  world.onThink = () => {
    world.shows = 'b';
  };
  assert.equal(await world.run(), '');
  assert.equal(world.acts().length, 1);
});

test('a window that keeps changing ends it', async () => {
  const world = controlled({ answers: [next(), next({ target: 'A' }), next({ target: 'B' }), next()] });
  world.onThink = (time) => {
    world.shows = String(time);
  };
  assert.match(await world.run(), /window keeps changing/);
  assert.deepEqual(world.acts(), []);
});

test('a window that is behind comes to the front first; one that does not come is not touched', async () => {
  const world = controlled({ answers: [next()] });
  world.front = windowOf({ id: '99', app: 'Other' });
  assert.equal(await world.run(), '');
  assert.deepEqual(
    world.did.filter(([what]) => what === 'raise' || what === 'act').map(([what]) => what),
    ['raise', 'act'],
  );
  const stays = controlled({ answers: [next(), next({ target: 'A' }), next({ target: 'B' })] });
  Object.assign(stays, { front: windowOf({ id: '99', app: 'Other' }), raises: false });
  assert.match(await stays.run(), /another one is in the way/);
  assert.deepEqual(stays.acts(), []);
});
test('forty things are the most, and after three waits that change nothing the user says whether it waits longer', async () => {
  const many = controlled({ answers: Array.from({ length: 60 }, (_, at) => next({ target: `Cell ${at}`, x: at })) });
  assert.match(await many.run(), /not done after 40 actions/);
  assert.equal(many.acts().length, 40);
  const waits = controlled({ answers: Array.from({ length: 9 }, () => next({ act: 'wait' })) });
  const ended = waits.run();
  for (const asked of [4, 8]) {
    await until(() => waits.control.now()?.why === 'still');
    assert.equal(waits.asked.length, asked);
    waits.plans.resume();
  }
  assert.equal(await ended, '');
  const works = controlled({ answers: Array.from({ length: 9 }, () => next({ act: 'wait' })) });
  works.onSleep = () => {
    works.shows = `${works.sleeps}%`;
  };
  assert.equal(await works.run(), '', 'the window is at work');
});

test('once the user has somebody else think, the step is over, and who thought gets no more pictures', async () => {
  const world = controlled({ who: CLAUDE, answers: [next(), next({ target: 'A' })] });
  world.onAct = () => {
    world.who = LOCAL;
  };
  assert.match(await world.run(), /Who thinks was changed in Settings › CLIs & sessions, so this step stopped and Claude Code gets no more pictures\. Try again goes on with your new choice\./);
  assert.deepEqual([world.asked.length, world.acts().length], [1, 1]);
  const thinking = controlled({ who: CLAUDE, answers: [next()] });
  thinking.isDeaf = true;
  thinking.onThink = () => {
    thinking.who = LOCAL;
    return new Promise(() => {});
  };
  assert.match(await thinking.run(), /^Who thinks was changed/, 'also while they think');
  const model = controlled({ who: CLAUDE, answers: [next()] });
  model.onAct = () => {
    model.who = { ...CLAUDE, model: 'another' };
  };
  assert.equal(await model.run(), '', 'the pictures go where they went');
});

test('after fifteen minutes nothing more is done, by either clock, also when a pause took them', async () => {
  const world = controlled({ answers: [next(), next({ target: 'A' })] });
  world.onThink = (time) => {
    if (time === 2) world.pass(15 * 60_000);
  };
  assert.match(await world.run(), /15 minutes for this step are over\. Try again gives it 15 more/);
  assert.equal(world.acts().length, 1);
  // The computer slept: one clock stood still.
  const slept = controlled({ answers: [next()] });
  slept.onThink = () => {
    slept.wall += 16 * 60_000;
  };
  assert.match(await slept.run(), /15 minutes for this step are over\. Try again gives it 15 more/);
  assert.deepEqual(slept.acts(), []);
});

test('somebody at the mouse pauses the plan at once: what was proposed is thrown away, and a new picture comes first when it goes on', async () => {
  const world = controlled({ answers: [next(), next()] });
  world.onThink = (time) => {
    if (time === 1) world.control.touched();
  };
  const ended = world.run();
  await until(() => world.control.now()?.doing === 'paused');
  assert.deepEqual([world.plans.current().state, world.control.now().why, world.acts(), world.did.at(-1)], ['paused', 'user', [], ['end']]);
  const looked = world.looked.length;
  await settled();
  assert.deepEqual([world.looked.length, world.asked.length], [looked, 1]);
  world.plans.resume();
  assert.equal(await ended, '');
  assert.ok(world.looked.length > looked);
  assert.deepEqual([world.acts().length, world.did.filter(([what]) => what === 'begin').length], [1, 2]);
});

test('a pause that comes during an act stops the hands, and the act counts for nothing', async () => {
  const world = controlled({ answers: [next()] });
  world.onAct = () => {
    world.plans.pause();
  };
  world.act = () => ({ done: false, why: 'stopped' });
  const ended = world.run();
  await until(() => world.control.now()?.doing === 'paused');
  assert.equal(world.control.now().why, 'asked');
  const at = world.did.findIndex(([what]) => what === 'act');
  assert.deepEqual(
    world.did.slice(at + 1).map(([what]) => what),
    ['stop', 'end'],
  );
  world.plans.resume();
  assert.equal(await ended, '');
  assert.deepEqual(world.recorded.at(-1)[1].outcome === 'stopped' || world.recorded.at(-2)[1].outcome === 'stopped', true);
});

test('what goes to the address of a window of files is not done, and whoever thinks is told: the user is not asked for it, and the step goes on', async () => {
  const world = controlled({ answers: [next(), next(), DONE] });
  world.files = 'address';
  world.onThink = () => {
    if (world.asked.length === 2) world.files = 'list';
  };
  assert.equal(await world.run(), '');
  assert.match(JSON.stringify(world.asked[1]), /only the files are used/);
  assert.equal(world.did.filter(([what]) => what === 'act').length, 1);
  // Also when only the hands find out, right as they do it.
  const late = controlled({ answers: [next(), DONE] });
  late.act = () => ({ done: false, why: 'never', did: 0, app: 'explorer', never: 'address' });
  assert.equal(await late.run(), '');
  assert.match(JSON.stringify(late.asked[1]), /only the files are used/);
});

test('hands that find somebody there, or Caps Lock on, pause it and say why', async () => {
  for (const why of ['user', 'caps', 'composing']) {
    const world = controlled({ answers: [next()] });
    world.act = () => ({ done: false, why, did: 0 });
    const ended = world.run();
    await until(() => world.control.now()?.doing === 'paused');
    assert.equal(world.control.now().why, why);
    world.stop();
    assert.match(await ended, /cancelled/);
  }
});

test('as it begins the user may still have a hand on the mouse: it waits for them, and pauses when they go on', async () => {
  const world = controlled({ answers: [next()] });
  let moves = 0;
  world.onSleep = () => {
    if (moves++ < 5) world.control.touched();
  };
  assert.equal(await world.run(), '');
  assert.equal(world.plans.current().state, 'approved');
  const busy = controlled({ answers: [next()] });
  busy.onSleep = () => {
    busy.control.touched();
  };
  const ended = busy.run();
  await until(() => busy.control.now()?.doing === 'paused');
  assert.deepEqual([busy.control.now().why, busy.asked], ['user', []]);
  busy.stop();
  await ended;
});
