// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';
// A step of an approved plan done with the mouse and the keyboard: one act for
// each picture, only in the apps of the step, for fifteen minutes, and nothing
// while it is paused.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { asksAbout, CLAUDE, LOCAL, knowing: controlled, sayDoIt, DONE, next, typed, until } = require('../testing/screen-control');
const { settled } = require('../testing/reasoning');
const { windowOf } = require('../testing/screen-fakes');
const srcPaths = require('../testing/paths');

const { Refusal } = require(srcPaths.file('src/main/session-control-messages'));
const { NotSeen } = require(srcPaths.file('src/main/screen/not-seen'));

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
  assert.deepEqual(world.recorded, [[1, { action: 'look', app: 'Numbers', outcome: 'done' }], [1, { action: 'click', app: 'Numbers', outcome: 'done' }], [1, { action: 'type', app: 'Numbers', outcome: 'done' }]]);
  assert.equal(world.control.now(), null);
});

test('with the local model and a step that is not marked, the yes to the plan is enough', async () => {
  const world = controlled();
  assert.equal(await world.run(), '');
  assert.deepEqual([world.allowed.length, world.asked[0].images.length], [0, 1]);
});

test('the user is asked each time for a model that is not here, for a marked step and for the Mac\'s own question', async () => {
  for (const [what, options, code] of [['a CLI', { who: CLAUDE }, null], ['a mark', { does: ['deletes'] }, null], ['the Mac', {}, '123']]) {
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
  for (const [provider, label] of [['codex', 'Codex'], ['opencode', 'OpenCode']]) {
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
  world.onThink = () => { world.isOn = false; };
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
  assert.deepEqual(world.did.filter(([what]) => what === 'begin').map(([, { apps }]) => apps), [['Numbers'], ['Numbers', 'Notes']]);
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
  moved.onThink = (time) => { if (time === 1) moved.windows = [windowOf({ app: 'Numbers', area: { x: 0, y: 0, width: 800, height: 600 } })]; };
  assert.equal(await moved.run(), '');
  assert.deepEqual([moved.acts().length, moved.asked.length], [1, 3]);
  assert.match(moved.asked[1].user, /click "Save": not done: the window had changed meanwhile/);
  const changed = controlled({ answers: [next(), next()] });
  changed.onThink = (time) => { if (time === 1) changed.shows = 'b'; };
  assert.equal(await changed.run(), '');
  assert.equal(changed.acts().length, 1);
});

test('text goes where the keyboard is, whatever else the window shows now; a click only where the picture had it', async () => {
  const world = controlled({ answers: [typed] });
  world.onThink = () => { world.shows = 'b'; };
  assert.equal(await world.run(), '');
  assert.equal(world.acts().length, 1);
});

test('a window that keeps changing ends it', async () => {
  const world = controlled({ answers: [next(), next({ target: 'A' }), next({ target: 'B' }), next()] });
  world.onThink = (time) => { world.shows = String(time); };
  assert.match(await world.run(), /window keeps changing/);
  assert.deepEqual(world.acts(), []);
});

test('a window that is behind comes to the front first; one that does not come is not touched', async () => {
  const world = controlled({ answers: [next()] });
  world.front = windowOf({ id: '99', app: 'Other' });
  assert.equal(await world.run(), '');
  assert.deepEqual(world.did.filter(([what]) => what === 'raise' || what === 'act').map(([what]) => what), ['raise', 'act']);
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
  works.onSleep = () => { works.shows = `${works.sleeps}%`; };
  assert.equal(await works.run(), '', 'the window is at work');
});

test('once the user has somebody else think, the step is over, and who thought gets no more pictures', async () => {
  const world = controlled({ who: CLAUDE, answers: [next(), next({ target: 'A' })] });
  world.onAct = () => { world.who = LOCAL; };
  assert.match(await world.run(), /Who thinks was changed in Settings › Agents, so this step stopped and Claude Code gets no more pictures\. Try again goes on with your new choice\./);
  assert.deepEqual([world.asked.length, world.acts().length], [1, 1]);
  const thinking = controlled({ who: CLAUDE, answers: [next()] });
  thinking.isDeaf = true;
  thinking.onThink = () => { thinking.who = LOCAL; return new Promise(() => {}); };
  assert.match(await thinking.run(), /^Who thinks was changed/, 'also while they think');
  const model = controlled({ who: CLAUDE, answers: [next()] });
  model.onAct = () => { model.who = { ...CLAUDE, model: 'another' }; };
  assert.equal(await model.run(), '', 'the pictures go where they went');
});

test('after fifteen minutes nothing more is done, by either clock, also when a pause took them', async () => {
  const world = controlled({ answers: [next(), next({ target: 'A' })] });
  world.onThink = (time) => { if (time === 2) world.pass(15 * 60_000); };
  assert.match(await world.run(), /15 minutes for this step are over\. Try again gives it 15 more/);
  assert.equal(world.acts().length, 1);
  // The computer slept: one clock stood still.
  const slept = controlled({ answers: [next()] });
  slept.onThink = () => { slept.wall += 16 * 60_000; };
  assert.match(await slept.run(), /15 minutes for this step are over\. Try again gives it 15 more/);
  assert.deepEqual(slept.acts(), []);
});

test('somebody at the mouse pauses the plan at once: what was proposed is thrown away, and a new picture comes first when it goes on', async () => {
  const world = controlled({ answers: [next(), next()] });
  world.onThink = (time) => { if (time === 1) world.control.touched(); };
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
  world.onAct = () => { world.plans.pause(); };
  world.act = () => ({ done: false, why: 'stopped' });
  const ended = world.run();
  await until(() => world.control.now()?.doing === 'paused');
  assert.equal(world.control.now().why, 'asked');
  const at = world.did.findIndex(([what]) => what === 'act');
  assert.deepEqual(world.did.slice(at + 1).map(([what]) => what), ['stop', 'end']);
  world.plans.resume();
  assert.equal(await ended, '');
  assert.deepEqual(world.recorded.at(-1)[1].outcome === 'stopped' || world.recorded.at(-2)[1].outcome === 'stopped', true);
});

test('what goes to the address of a window of files is not done, and whoever thinks is told: the user is not asked for it, and the step goes on', async () => {
  const world = controlled({ answers: [next(), next(), DONE] });
  world.files = 'address';
  world.onThink = () => { if (world.asked.length === 2) world.files = 'list'; };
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
  world.onSleep = () => { if (moves++ < 5) world.control.touched(); };
  assert.equal(await world.run(), '');
  assert.equal(world.plans.current().state, 'approved');
  const busy = controlled({ answers: [next()] });
  busy.onSleep = () => { busy.control.touched(); };
  const ended = busy.run();
  await until(() => busy.control.now()?.doing === 'paused');
  assert.deepEqual([busy.control.now().why, busy.asked], ['user', []]);
  busy.stop();
  await ended;
});

test('a stop ends it wherever it is, and lets go of everything', async () => {
  for (const when of ['onThink', 'onAct', 'onSleep']) {
    const world = controlled({ answers: [next(), next()] });
    world[when] = () => { world.stop(); };
    assert.match(await world.run(), /cancelled/, when);
    assert.deepEqual([world.did.slice(-2), world.control.now()], [[['stop'], ['end']], null], when);
  }
});

test('without its frame in sight nothing is done: it pauses', async () => {
  const world = controlled({ answers: [next(), next()] });
  world.isSeen = false;
  const ended = world.run();
  await until(() => world.control.now()?.doing === 'paused');
  assert.deepEqual([world.control.now().why, world.acts()], ['unseen', []]);
  world.isSeen = true;
  world.plans.resume();
  assert.equal(await ended, '');
  assert.equal(world.acts().length, 1);
});

test('a menu of the app is the app\'s, and one of another program is not', async () => {
  const menu = more => ({ ...windowOf({ app: 'Numbers' }), id: 'menu', isMenu: true, ...more });
  // One that says of which window it is, is that one's alone.
  for (const over of [menu(), menu({ of: '7' })]) {
    const its = controlled({ answers: [next()] });
    its.front = over;
    assert.equal(await its.run(), '');
    assert.deepEqual([its.acts().length, its.did.some(([what]) => what === 'raise')], [1, false]);
  }
  for (const over of [menu({ app: 'Mail' }), menu({ isMenu: false }), menu({ of: '9' })]) {
    const other = controlled({ answers: [next()] });
    other.front = over;
    other.raises = false;
    await other.run();
    assert.deepEqual(other.acts(), []);
  }
});

test('a picture of anything but the window that was asked for is not used', async () => {
  for (const more of [{ gives: null }, { gives: windowOf({ app: 'Numbers Pro' }) }, { wanted: { kind: 'screen' } }]) {
    const world = Object.assign(controlled({ answers: [next()] }), more);
    assert.match(await world.run(), /^refused: The step needs an app that is not open/);
    assert.deepEqual([world.asked, world.acts()], [[], []]);
  }
  const byProgram = Object.assign(controlled({ answers: [next()] }), { gives: windowOf({ app: 'Budget', program: 'Numbers' }) });
  assert.equal(await byProgram.run(), '');
});

test('what goes wrong with whoever thinks is no answer to ask for again', async () => {
  const world = controlled({ answers: [next()] });
  world.onThink = () => { throw new Error('no model'); };
  await assert.rejects(world.run(), /no model/);
  assert.equal(world.asked.length, 1);
});

test('a plan paused before the control has begun waits for the user as well', async () => {
  const world = controlled({ answers: [next()] });
  const ended = world.run();
  world.plans.pause();
  await until(() => world.control.now() !== null);
  assert.deepEqual([world.control.now().why, world.looked], ['asked', []]);
  world.plans.resume();
  assert.equal(await ended, '');
});

test('the frame makes room for a click', async () => {
  const world = controlled({ answers: [next()] });
  await world.run();
  assert.equal(world.room.length, 1);
  assert.deepEqual(world.room[0], [world.acts()[0].at]);
});

test('an app that is never used, in the way of an act, ends it; another one is told to whoever thinks', async () => {
  const never = controlled({ answers: [next()] });
  never.act = () => ({ done: false, why: 'never', did: 0, app: 'Terminal', never: 'commands' });
  assert.equal(await never.run(), '"Terminal" came in the way, and Axiboard never uses it. It can run commands.');
  const nameless = controlled({ answers: [next()] });
  nameless.act = () => ({ done: false, why: 'never', did: 0 });
  assert.equal(await nameless.run(), '"Numbers" came in the way, and Axiboard never uses it.');
  const other = controlled({ answers: [next()] });
  other.act = () => ({ done: false, why: 'other', did: null });
  assert.equal(await other.run(), '');
  assert.match(other.asked[1].user, /interrupted, and some of it may be done already/);
  assert.equal(other.recorded.at(-1)[1].outcome, 'failed');
});

test('an act that a pause cut short is written down as such, and one that may have sent something is not done again on its own', async () => {
  const sends = next({ target: 'Invia' });
  for (const [what, first, again] of [['a click', sends, sends], ['Enter', next({ act: 'keys', keys: 'enter', target: 'the field' }), next({ act: 'keys', keys: 'enter', target: 'the field' })]]) {
    // Marked with it, so that the first is not asked about.
    const world = controlled({ does: ['publishes'], answers: [first, again] });
    world.onAct = () => { if (world.acts().length === 1) { world.plans.pause(); } return new Promise((go) => { setImmediate(go); }); };
    const ended = world.run();
    await until(() => world.control.now()?.doing === 'paused');
    world.plans.resume();
    await until(() => world.control.now()?.why === 'sure');
    assert.deepEqual([world.acts().length, world.recorded.at(-1)[1].outcome], [1, 'done'], what);
    assert.ok(world.recorded.some(([, { outcome }]) => outcome === 'stopped'), what);
    assert.match(world.asked[1].user, /interrupted, and some of it may be done already/);
    sayDoIt(world);
    assert.deepEqual([await ended, world.acts().length], ['', 2], what);
  }
});

test('text that a pause cut short is not typed again without being told that it may be there', async () => {
  const world = controlled({ answers: [typed] });
  world.onAct = () => { world.plans.pause(); return new Promise(() => {}); };
  const ended = world.run();
  await until(() => world.control.now()?.doing === 'paused');
  world.plans.resume();
  assert.equal(await ended, '');
  assert.match(world.asked[1].user, /type "the cell B2": interrupted/);
});

test('hands that end on their own end the step: it does not go on with nobody watching the mouse', async () => {
  const world = controlled({ answers: [next(), next()] });
  world.act = () => { throw new Error('What moves the mouse here has ended'); };
  assert.match(await world.run(), /^Something went wrong while Axiboard was using/);
  assert.deepEqual([world.acts().length, world.recorded.at(-1)[1].outcome], [1, 'failed']);
});

test('hands that end with a word for the user have it read: a key may still be down', async () => {
  for (const err of [new Refusal('A key may still be down.'), new NotSeen('Call look_at_screen again.', 'A key may still be down.')]) {
    const world = controlled({ answers: [next(), next()] });
    world.act = () => { throw err; };
    assert.equal(await world.run(), 'A key may still be down.');
    assert.deepEqual([world.acts().length, world.recorded.at(-1)[1].outcome], [1, 'failed']);
  }
});

test('tried again, the step knows what it did the time before', async () => {
  const sends = next({ target: 'Invia' });
  const world = controlled({ does: ['publishes'], answers: [sends, sends] });
  world.act = () => { throw new Error('ended'); };
  await world.run();
  world.act = () => ({ done: true });
  const { ended } = await asksAbout(world);
  assert.match(world.asked[1].user, /click "Invia": interrupted[^\n]*\n2\. a new try:/);
  assert.equal(world.acts().length, 1);
  world.stop();
  await ended;
});

test('the time ends the step also when whoever thinks, or the picture, never comes', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  for (const what of ['thinker', 'picture', 'pause']) {
    const world = controlled({ answers: [next()] });
    world.isDeaf = true;
    if (what === 'thinker') world.onThink = () => new Promise(() => {});
    if (what === 'picture') world.onSleep = () => { world.isStuck = true; };
    if (what === 'pause') world.onThink = () => { world.plans.pause(); };
    const ended = world.run();
    await until(() => ({ thinker: world.asked.length === 1, picture: world.isStuck, pause: world.control.now()?.doing === 'paused' })[what]);
    world.pass(15 * 60_000);
    t.mock.timers.tick(500);
    assert.match(await ended, /15 minutes for this step are over\. Try again gives it 15 more/, what);
    assert.deepEqual([world.control.now(), world.acts()], [null, []], what);
  }
});

test('a stop ends it also when nothing answers', async () => {
  const world = controlled({ answers: [next()] });
  Object.assign(world, { isDeaf: true, onThink: () => new Promise(() => {}) });
  const ended = world.run();
  await until(() => world.asked.length === 1);
  world.stop();
  assert.match(await ended, /cancelled/);
});

test('a stop that comes before it has begun leaves nothing to begin', async () => {
  const world = controlled({ answers: [next()] });
  const ended = world.run();
  world.stop();
  assert.equal(await Promise.race([ended, settled().then(settled).then(() => 'still there')]), 'refused: The call was cancelled.');
  assert.deepEqual([world.looked, world.running, world.control.key], [[], [], null]);
});

test('how many pictures left the computer for a step is still there to read after it, each time it was tried', async () => {
  const world = controlled({ who: CLAUDE, answers: [next(), DONE, DONE] });
  const { key } = world.approved;
  assert.equal(world.control.whatLeft(key), '');
  await world.run();
  assert.equal(world.control.whatLeft(key), '2 pictures of the window went to Claude Code.');
  await world.run();
  assert.equal(world.control.whatLeft(key), '3 pictures of the window went to Claude Code.');
  const once = controlled({ who: CLAUDE, answers: [DONE] });
  await once.run();
  assert.equal(once.control.whatLeft(once.approved.key), '1 picture of the window went to Claude Code.');
  const here = controlled({ answers: [next()] });
  await here.run();
  assert.equal(here.control.whatLeft(here.approved.key), '');
});

test('there is one control at a time, and the end of one leaves the other alone', async () => {
  const world = controlled({ answers: [next()] });
  let second = null;
  world.onThink = async () => { second ??= await world.control.carryOut(world.approved, new AbortController().signal); };
  assert.equal(await world.run(), '');
  assert.match(second, /Another step is using the mouse/);
  assert.equal(world.acts().length, 1);
});

test('a frame that goes out of sight pauses it, whatever it is at; in the middle of an act the act ends first', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const world = controlled({ answers: [next(), next(), next()] });
  const waits = [];
  world.onThink = () => new Promise((go) => { waits.push(go); });
  const ended = world.run();
  await until(() => waits.length === 1);
  const told = world.told;
  t.mock.timers.tick(500);
  await settled();
  assert.deepEqual([world.control.now().doing, world.told], ['thinking', told + 1], 'the time that is left goes on');
  world.isSeen = false;
  t.mock.timers.tick(500);
  await until(() => world.control.now().doing === 'paused');
  assert.equal(world.control.now().why, 'unseen');
  world.isSeen = true;
  world.onAct = () => { world.isSeen = false; t.mock.timers.tick(500); };
  world.plans.resume();
  await until(() => waits.length === 2);
  waits[1]();
  await until(() => waits.length === 3 || world.control.now()?.doing === 'paused');
  assert.equal(world.acts().length, 1);
  world.stop();
  await ended;
});

test('what there is to see of it: the app, the step, the act, the time that is left and where the pictures go', async () => {
  const seen = [];
  const world = controlled({ who: CLAUDE, answers: [next()] });
  world.onThink = () => { seen.push(world.control.now()); };
  world.onAct = () => { seen.push(world.control.now()); };
  await world.run();
  assert.deepEqual([seen[0].app, seen[0].place, seen[0].doing, seen[0].act, seen[0].sent], ['Numbers', 1, 'thinking', null, { to: 'Claude Code', pictures: 1 }]);
  assert.deepEqual([seen[1].doing, seen[1].act, seen[1].leftMs > 0 && seen[1].leftMs < 15 * 60_000], ['acting', { name: 'click', target: 'Save' }, true]);
});
