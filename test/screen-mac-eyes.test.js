// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The eyes on a Mac (src/main/screen/mac-eyes.ts): what its program tells and
// shows, and what the user has to do the first time.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');
const { fakeMacProgram } = require('../testing/fake-mac-program');
const { fakeScreenElectron } = require('../testing/fake-screen-electron');

const { MacEyes } = require(srcPaths.file('src/main/screen/mac-eyes'));
const { MacProgram } = require(srcPaths.file('src/main/screen/mac-program'));
const { Refusal } = require(srcPaths.file('src/main/session-control-messages'));

const AREA = { x: 10, y: 20, width: 4, height: 3 };
const SAFARI = { id: '7', app: 'Safari', bundle: 'com.apple.Safari', title: 'News', area: AREA, isPlain: true, isOurs: false };
const { electron: { nativeImage } } = fakeScreenElectron();

function world(answers = {}) {
  const mac = fakeMacProgram(({ do: asked }) => answers[asked] ?? {});
  const program = new MacProgram({ start: mac.start, stopped: () => {} });
  const names = () => mac.asked.map(command => command.do);
  return { answers, mac, names, eyes: new MacEyes({ program, nativeImage, name: 'Axiboard Screen' }) };
}
const refusal = words => (err) => { assert.ok(err instanceof Refusal); assert.match(err.message, words); return true; };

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
  assert.deepEqual((await eyes.windows()).map(({ title }) => title), ['Safari', '']);
});

test('windows that cannot be read are an error, never an empty screen', async () => {
  for (const windows of [undefined, 'none', [{ id: 7 }], [{ ...SAFARI, area: null }], [{ ...SAFARI, app: 4 }], [{ ...SAFARI, area: { x: 1 } }]]) {
    await assert.rejects(world({ windows: { windows } }).eyes.windows(), /could not be read/);
  }
});

test('a picture is the program\'s, dot by dot', async () => {
  const body = Buffer.alloc(4 * 3 * 4, 7);
  const { eyes, mac } = world({ 'look': { width: 4, height: 3, body }, 'look-at-display': { width: 4, height: 3, area: { x: 0, y: 0, width: 2, height: 1.5 }, body } });
  assert.deepEqual((await eyes.lookAt({ id: '7' })).size, { width: 4, height: 3 });
  assert.equal(mac.asked.at(-1).window, '7');
  const { picture, area } = await eyes.lookAtDisplay();
  assert.deepEqual([picture.size, area], [{ width: 4, height: 3 }, { x: 0, y: 0, width: 2, height: 1.5 }]);
  assert.equal(await eyes.lookAtPicked(), null);
});

test('a picture that is not whole, or has no place, is none', async () => {
  for (const said of [{}, { width: 4, height: 3, body: Buffer.alloc(5) }, { width: 0, height: 0 }, { width: '4', height: 3, body: Buffer.alloc(48) }]) {
    const { eyes } = world({ 'look': said, 'look-at-display': { ...said, area: AREA } });
    assert.equal(await eyes.lookAt({ id: '7' }), null);
    assert.equal(await eyes.lookAtDisplay(), null);
  }
  assert.equal(await world({ 'look-at-display': { width: 1, height: 1, body: Buffer.alloc(4) } }).eyes.lookAtDisplay(), null);
  assert.equal(await world({ look: { why: 'gone' } }).eyes.lookAt({ id: '7' }), null);
});

test('after the yes of the user the program is unlocked, and told what may be looked at', async () => {
  const { eyes, mac } = world();
  await eyes.open({ kind: 'app', app: 'Safari' });
  await eyes.open({ kind: 'screen' });
  assert.deepEqual(mac.asked.slice(1), [{ id: 2, do: 'unlock' }, { id: 3, do: 'allow', app: 'Safari' }, { id: 4, do: 'unlock' }, { id: 5, do: 'allow', display: true }]);
});

test('without the permission of macOS the program is started again, as it counts from there, then has macOS ask', async () => {
  const { eyes, mac, names } = world({ unlock: { why: 'no-permission' } });
  await assert.rejects(eyes.open({ kind: 'screen' }), refusal(/"Axiboard Screen" in System Settings › Privacy & Security/));
  assert.deepEqual(names(), ['hello', 'unlock', 'hello', 'unlock', 'ask-permission']);
  assert.deepEqual(mac.started.map(({ isKilled }) => isKilled), [true, false]);
  // Given meanwhile, it is there at the start after the next question.
  mac.answer = ({ do: asked }) => (asked === 'unlock' && mac.started.length === 2 ? { why: 'no-permission' } : {});
  await eyes.open({ kind: 'screen' });
  assert.deepEqual(names().slice(5), ['unlock', 'hello', 'unlock', 'allow']);
});

test('what the program refuses is told to the agent in words', async () => {
  const open = why => world({ unlock: { why } }).eyes.open({ kind: 'screen' });
  await assert.rejects(open('not-unlocked'), refusal(/did not unlock it with Touch ID or the password/));
  await assert.rejects(open('often'), refusal(/Wait a minute/));
  const look = why => world({ look: { why } }).eyes.lookAt({ id: '7' });
  await assert.rejects(look('private'), refusal(/password manager/));
  await assert.rejects(look('screen-locked'), refusal(/locked/));
  await assert.rejects(look('not-allowed'), refusal(/yes of the user has ended/));
  await assert.rejects(look('something-new'), refusal(/could not look/));
  await assert.rejects(world({ hello: { why: 'version' } }).eyes.windows(), refusal(/could not look/));
});

test('to close is to stop what runs', async () => {
  const { eyes, names } = world();
  eyes.close();
  assert.deepEqual(names(), []);
  await eyes.open({ kind: 'screen' });
  eyes.close();
  assert.equal(names().at(-1), 'stop');
});
