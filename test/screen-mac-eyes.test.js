// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The eyes on a Mac (src/main/screen/mac-eyes.ts): what its program tells and
// shows, and what the user has to do the first time.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');
const { fakeMacProgram } = require('../testing/fake-mac-program');
const { fakeScreenElectron } = require('../testing/fake-screen-electron');

const { MacEyes, REST_AFTER_NO_MS } = require(srcPaths.file('src/main/screen/mac-eyes'));
const { MacProgram } = require(srcPaths.file('src/main/screen/mac-program'));
const { NotUnlocked } = require(srcPaths.file('src/main/screen/unlock'));
const { NotSeen } = require(srcPaths.file('src/main/screen/not-seen'));
const { Refusal } = require(srcPaths.file('src/main/session-control-messages'));

const AREA = { x: 10, y: 20, width: 4, height: 3 };
const SCREEN = { kind: 'screen' };
const SAFARI = { id: '7', app: 'Safari', bundle: 'com.apple.Safari', title: 'News', area: AREA, isPlain: true, isOurs: false };
const {
  electron: { nativeImage },
} = fakeScreenElectron();

function world(answers = {}) {
  const mac = fakeMacProgram(({ do: asked }) => answers[asked] ?? {});
  const state = { isDebugged: false };
  const program = new MacProgram({ start: mac.start, stopped: () => {}, touched: () => {}, isDebugged: () => state.isDebugged });
  const names = () => mac.asked.map((command) => command.do);
  const clock = { now: 0 };
  return { answers, mac, names, clock, state, eyes: new MacEyes({ program, nativeImage, name: 'Axiboard Screen', now: () => clock.now }) };
}
const refusal = (words) => (err) => {
  assert.ok(err instanceof Refusal);
  assert.match(err.message, words);
  return true;
};

test('the windows are those the program tells, each with the id of its program', async () => {
  const { eyes } = world({ windows: { windows: [SAFARI, { ...SAFARI, id: '8', app: 'Axiboard', bundle: undefined, isOurs: true }] } });
  assert.equal(eyes.sees, 'windows');
  assert.deepEqual(await eyes.windows(), [
    { id: '7', app: 'Safari', program: 'com.apple.Safari', title: 'News', area: AREA, isOurs: false },
    { id: '8', app: 'Axiboard', title: 'News', area: AREA, isOurs: true },
  ]);
  assert.equal((await eyes.windowAt({ x: 10, y: 20 })).id, '7');
  assert.equal(await eyes.windowAt({ x: 0, y: 0 }), null);
});

test('a title that is not told yet is the name of the program, but for the bars of the system', async () => {
  const untold = { ...SAFARI, title: undefined };
  const { eyes } = world({ windows: { windows: [untold, { ...untold, isPlain: false }] } });
  assert.deepEqual(
    (await eyes.windows()).map(({ title }) => title),
    ['Safari', ''],
  );
});

test('a window that keeps passwords is told as one, without its title', async () => {
  const { eyes } = world({
    windows: {
      windows: [
        { ...SAFARI, title: undefined, isPrivate: true },
        { ...SAFARI, isPrivate: false },
      ],
    },
  });
  assert.deepEqual(
    (await eyes.windows()).map(({ title, isPrivate }) => [title, isPrivate]),
    [
      ['Safari', true],
      ['News', undefined],
    ],
  );
});

test('windows that cannot be read are an error, never an empty screen', async () => {
  for (const windows of [undefined, 'none', [{ id: 7 }], [{ ...SAFARI, area: null }], [{ ...SAFARI, app: 4 }], [{ ...SAFARI, isPrivate: 'no' }], [{ ...SAFARI, area: { x: 1 } }]]) {
    await assert.rejects(world({ windows: { windows } }).eyes.windows(), /could not be read/);
  }
});

test('of an app that is being debugged the user is asked for no yes: it says at once what to do', async () => {
  const { eyes, state, names } = world();
  await eyes.open({ kind: 'screen' }, eyes.unlockCode(SCREEN, true), true);
  state.isDebugged = true;
  const words = refusal(/^Axiboard was started for debugging, so it cannot use the screen, the mouse or the keyboard\. Quit it and open it again\.$/);
  for (const isToAct of [false, true]) assert.throws(() => eyes.unlockCode(SCREEN, isToAct), words);
  eyes.lock();
  await assert.rejects(eyes.open({ kind: 'screen' }, '417', false), words);
  assert.equal(names().filter((name) => name.startsWith('unlock')).length, 1);
});

test("a picture is the program's, dot by dot", async () => {
  const body = Buffer.alloc(4 * 3 * 4, 7);
  const { eyes, mac } = world({ look: { width: 4, height: 3, body }, 'look-at-display': { width: 4, height: 3, area: { x: 0, y: 0, width: 2, height: 1.5 }, body } });
  assert.deepEqual((await eyes.lookAt({ id: '7' })).size, { width: 4, height: 3 });
  assert.equal(mac.asked.at(-1).window, '7');
  const { picture, area } = await eyes.lookAtDisplay();
  assert.deepEqual(
    [picture.size, area],
    [
      { width: 4, height: 3 },
      { x: 0, y: 0, width: 2, height: 1.5 },
    ],
  );
  assert.equal(await eyes.lookAtPicked(), null);
});

test('a picture that is not whole, or has no place, is none', async () => {
  for (const said of [{}, { width: 4, height: 3, body: Buffer.alloc(5) }, { width: 0, height: 0 }, { width: '4', height: 3, body: Buffer.alloc(48) }]) {
    const { eyes } = world({ look: said, 'look-at-display': { ...said, area: AREA } });
    assert.equal(await eyes.lookAt({ id: '7' }), null);
    assert.equal(await eyes.lookAtDisplay(), null);
  }
  assert.equal(await world({ 'look-at-display': { width: 1, height: 1, body: Buffer.alloc(4) } }).eyes.lookAtDisplay(), null);
  assert.equal(await world({ look: { why: 'gone' } }).eyes.lookAt({ id: '7' }), null);
});

test('after the yes of the user the program is unlocked with the code they read, once, and told what may be looked at', async () => {
  const { eyes, mac } = world();
  const code = eyes.unlockCode(SCREEN, false);
  assert.match(code, /^\d{3}$/);
  await eyes.open({ kind: 'app', app: 'Safari' }, code, false);
  assert.equal(eyes.unlockCode(SCREEN, false), null);
  await eyes.open({ kind: 'screen' }, null, false);
  assert.deepEqual(mac.asked.slice(1), [
    { id: 2, do: 'unlock', code },
    { id: 3, do: 'allow', app: 'Safari' },
    { id: 4, do: 'allow', display: true },
  ]);
});

test('each question of the system has a code of its own', () => {
  const { eyes } = world();
  assert.ok(new Set(Array.from({ length: 40 }, () => eyes.unlockCode(SCREEN, false))).size > 20);
});

test('one that was locked again, or started again, needs another code, and is never unlocked without one', async () => {
  for (const lock of [(child) => child.say({ id: 0, ok: true, event: 'stopped' }), (child) => child.emit('exit', 0)]) {
    const { eyes, mac, names } = world();
    await eyes.open({ kind: 'screen' }, '417', false);
    lock(mac.started[0]);
    await assert.rejects(eyes.open({ kind: 'screen' }, null, false), refusal(/locked again meanwhile/));
    assert.equal(names().filter((name) => name === 'unlock').length, 1);
    assert.match(eyes.unlockCode(SCREEN, false), /^\d{3}$/);
  }
});

test('after the user cancelled it the system does not ask again for a while, also when the program started anew', async () => {
  const { eyes, answers, clock, mac } = world({ unlock: { why: 'not-unlocked' } });
  await assert.rejects(eyes.open({ kind: 'screen' }, '417', false), (err) => err instanceof NotUnlocked && /did not unlock it with Touch ID or the password/.test(err.message));
  mac.started[0].emit('exit', 0);
  clock.now = REST_AFTER_NO_MS - 1;
  assert.throws(() => eyes.unlockCode(SCREEN, false), refusal(/cancelled the unlocking of the screen a moment ago/));
  clock.now += 1;
  answers.unlock = {};
  await eyes.open({ kind: 'screen' }, eyes.unlockCode(SCREEN, false), false);
});

test('one that the user leaves open until its time is over counts as cancelled', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { eyes, mac } = world();
  mac.answer = ({ do: asked }) => (asked === 'unlock' ? null : {});
  const opened = assert.rejects(eyes.open({ kind: 'screen' }, '417', false), (err) => err instanceof NotUnlocked);
  await new Promise((resolve) => {
    setImmediate(resolve);
  });
  t.mock.timers.tick(2 * 60 * 1000);
  await opened;
  assert.throws(() => eyes.unlockCode(SCREEN, false), refusal(/cancelled the unlocking of the screen a moment ago/));
});

test('to lock is to end the program: the next look needs a code again', async () => {
  const { eyes, mac } = world();
  await eyes.open({ kind: 'screen' }, '417', false);
  eyes.lock();
  assert.equal(mac.started[0].isKilled, true);
  assert.match(eyes.unlockCode(SCREEN, false), /^\d{3}$/);
  eyes.lock();
});

test('without the permission of macOS the program is started again, as it counts from there, then has macOS ask', async () => {
  const { eyes, mac, names } = world({ unlock: { why: 'no-permission' } });
  await assert.rejects(eyes.open({ kind: 'screen' }, '417', false), refusal(/"Axiboard Screen" in System Settings › Privacy & Security/));
  assert.deepEqual(names(), ['hello', 'unlock', 'hello', 'unlock', 'ask-permission']);
  assert.deepEqual(
    mac.started.map(({ isKilled }) => isKilled),
    [true, false],
  );
  // Given meanwhile, it is there at the start after the next question.
  mac.answer = ({ do: asked }) => (asked === 'unlock' && mac.started.length === 2 ? { why: 'no-permission' } : {});
  await eyes.open({ kind: 'screen' }, '902', false);
  assert.deepEqual(names().slice(5), ['unlock', 'hello', 'unlock', 'allow']);
});

test('to act the program is unlocked for the hands, by another question than to see', async () => {
  const { eyes, names } = world();
  await eyes.open({ kind: 'app', app: 'Safari' }, eyes.unlockCode(SCREEN, false), false);
  assert.equal(eyes.unlockCode(SCREEN, false), null);
  const code = eyes.unlockCode(SCREEN, true);
  assert.match(code, /^\d{3}$/);
  await assert.rejects(eyes.open({ kind: 'app', app: 'Safari' }, null, true), refusal(/locked again meanwhile.*press Try again/));
  await eyes.open({ kind: 'app', app: 'Safari' }, code, true);
  assert.equal(eyes.unlockCode(SCREEN, true), null);
  await eyes.open({ kind: 'app', app: 'Safari' }, null, true);
  assert.deepEqual(names(), ['hello', 'unlock', 'allow', 'unlock-hands', 'allow', 'allow']);
});

test('without the permission of macOS for the mouse the user is told where that one is, or the one for the screen', async () => {
  for (const [why, asked, place] of [
    ['no-accessibility', 'ask-to-act', /use the mouse and the keyboard yet\. Turn on "Axiboard Screen" in .*› Accessibility, then press Try again/],
    ['no-permission', 'ask-permission', /look at the screen yet\. Turn on .*Recording, then press Try again/],
  ]) {
    const { eyes, names } = world({ 'unlock-hands': { why } });
    await assert.rejects(eyes.open({ kind: 'app', app: 'Safari' }, '417', true), refusal(place));
    assert.deepEqual(names(), ['hello', 'unlock-hands', 'hello', 'unlock-hands', asked]);
  }
});

test('what the program refuses is told to the agent in words', async () => {
  const open = (why) => world({ unlock: { why } }).eyes.open({ kind: 'screen' }, '417', false);
  await assert.rejects(open('often'), refusal(/Wait a minute/));
  const look = (why) => world({ look: { why } }).eyes.lookAt({ id: '7' });
  await assert.rejects(look('private'), refusal(/password manager/));
  await assert.rejects(look('screen-locked'), refusal(/locked.*no phone can unlock it: the computer has to be unlocked by hand/));
  await assert.rejects(look('not-allowed'), refusal(/yes of the user has ended/));
  await assert.rejects(look('something-new'), refusal(/could not look/));
  await assert.rejects(world({ hello: { why: 'version' } }).eyes.windows(), refusal(/could not look/));
});

test('each of them has words for the user too, who reads them where Axiboard looked for them', async () => {
  const forUser = async (/** @type {Promise<unknown>} */ asked) => {
    const err = await asked.then(
      () => assert.fail('it was not refused'),
      (/** @type {unknown} */ reason) => reason,
    );
    assert.ok(err instanceof NotSeen);
    assert.doesNotMatch(err.forUser, /look_at_screen|the user/i);
    return err.forUser;
  };
  const open = (/** @type {string} */ why, code = '417') => world({ unlock: { why } }).eyes.open({ kind: 'app', app: 'Safari' }, code, false);
  const look = (/** @type {string} */ why) => world({ look: { why } }).eyes.lookAt({ id: '7' });
  assert.match(await forUser(open('often')), /too often\. Wait a minute/);
  assert.match(await forUser(open('no-permission')), /Turn on "Axiboard Screen" in System Settings › Privacy & Security › Screen & System Audio Recording, then ask again\./);
  assert.match(await forUser(open('', null)), /locked again meanwhile, so nothing was looked at\. Ask again\./);
  assert.match(await forUser(look('private')), /A password manager is on the screen.*Close or hide it/);
  assert.match(await forUser(look('not-allowed')), /The look had ended/);
  assert.match(await forUser(look('debugged')), /Quit it and open it again/);
  assert.match(await forUser(look('something-new')), /could not look/);
  const { eyes } = world({ unlock: { why: 'not-unlocked' } });
  assert.match(await forUser(eyes.open({ kind: 'screen' }, '417', false)), /^You did not unlock it with Touch ID or the password/);
  assert.match(await forUser(Promise.resolve().then(() => eyes.unlockCode(SCREEN, false))), /^You cancelled the unlocking of the screen a moment ago\. Wait a minute/);
});

test('to close is to stop what runs', async () => {
  const { eyes, names } = world();
  eyes.close();
  assert.deepEqual(names(), []);
  await eyes.open({ kind: 'screen' }, '417', false);
  eyes.close();
  assert.equal(names().at(-1), 'stop');
});
