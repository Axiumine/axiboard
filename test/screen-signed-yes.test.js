// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';
// The yes to the screen that a phone signs, as the app carries it: which phones
// may, what the program that sees is asked, and what opens after it. That the
// program takes no other signature is tried by mac/screen/tests/PhonesTests.swift.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');
const { fakeMacProgram } = require('../testing/fake-mac-program');

const { MacProgram } = require(srcPaths.file('src/main/screen/mac-program'));
const { MacEyes } = require(srcPaths.file('src/main/screen/mac-eyes'));
const { SignedFor } = require(srcPaths.file('src/main/screen/signed-for'));
const { SignedYes } = require(srcPaths.file('src/main/screen/signed-yes'));

const PIXEL = { id: 'ab12', name: 'Pixel' };
const SAFARI = { app: 'Safari', hands: false, minutes: 10 };
const ACTS = { ...SAFARI, hands: true };
const SIGNED = { text: 'dGV4dA==', signature: 'c2lnbmVk' };

/** The app's side with a program that is made up; `says` is what it answers, by command. */
function world(t, says = {}, { isHere = true, settings = { screenPhones: { phone: PIXEL.id } } } = {}) {
  const answers = { hello: { version: 1 }, phones: { phones: [PIXEL] }, 'add-phone': { phones: [PIXEL] }, 'text-to-sign': { text: SIGNED.text }, ...says };
  const mac = fakeMacProgram(({ do: does }) => answers[does] ?? {});
  const state = { isDebugged: false, stopped: 0 };
  const program = new MacProgram({ start: mac.start, stopped: () => (state.stopped += 1), touched: () => {}, isDebugged: () => state.isDebugged });
  t.after(() => {
    program.leave();
  });
  const signedYes = new SignedYes({ program: isHere ? program : null, settings: { getSetting: (key) => settings[key], setSetting: (key, value) => (settings[key] = value) } });
  const eyes = new MacEyes({ program, nativeImage: {}, name: 'Axiboard Screen' });
  return { answers, mac, program, signedYes, eyes, settings, state, asked: (does) => mac.asked.filter((command) => command.do === does).map((command) => Object.fromEntries(Object.entries(command).filter(([name]) => name !== 'id' && name !== 'do'))), names: () => mac.asked.map((command) => command.do) };
}

test('the phones that may say yes are asked for once, and a device is one of them by its key', async (t) => {
  const { signedYes, names } = world(t);
  assert.equal(signedYes.isHere, true);
  assert.deepEqual(await signedYes.phones(), [PIXEL]);
  assert.deepEqual(await signedYes.phoneOf('phone'), PIXEL);
  assert.equal(await signedYes.phoneOf('another'), null);
  assert.deepEqual(names(), ['hello', 'phones']);
});

test('there are none without a program, or when it cannot tell, or tells what is none', async (t) => {
  const none = world(t, {}, { isHere: false }).signedYes;
  assert.deepEqual([none.isHere, await none.phones()], [false, []]);
  await assert.rejects(none.textFor(SAFARI), /could not do it/);
  assert.deepEqual(await world(t, { phones: { why: 'failed' } }).signedYes.phones(), []);
  assert.deepEqual(await world(t, { phones: {} }).signedYes.phones(), []);
  assert.deepEqual(await world(t, { phones: { phones: [{ id: 4 }, 'x', PIXEL] } }).signedYes.phones(), [PIXEL]);
});

test('a phone is let in, and the key that the administrator took is the one of that device', async (t) => {
  const { signedYes, settings, asked, names } = world(t, {}, { settings: { screenPhones: { old: 'cd34', broken: 7 } } });
  await signedYes.add({ id: 'phone', name: 'Pixel' }, 'a2V5');
  assert.deepEqual(settings.screenPhones, { old: 'cd34', phone: PIXEL.id });
  assert.deepEqual(asked('add-phone'), [{ name: 'Pixel', key: 'a2V5' }]);
  await signedYes.phones();
  assert.equal(names().filter((name) => name === 'phones').length, 1, 'the list is read again after it');
});

test('a phone that was not let in is none, and says why', async (t) => {
  const { signedYes, settings, answers } = world(t, { 'add-phone': { why: 'not-unlocked' } }, { settings: {} });
  const phone = { id: 'phone', name: 'Pixel' };
  await assert.rejects(signedYes.add(phone, 'a2V5'), /cancelled on the Mac/);
  answers['add-phone'] = {};
  await signedYes.add(phone, 'a2V5');
  assert.equal(settings.screenPhones, undefined);
});

test('a phone is taken away with the yes of the administrator, and a device that is no longer paired takes its key along', async (t) => {
  const { signedYes, settings, answers, asked } = world(t);
  answers['remove-phone'] = { why: 'not-unlocked' };
  assert.deepEqual(await signedYes.remove(PIXEL.id), { ok: false, why: 'It was cancelled on the Mac, so nothing changed.' });
  assert.deepEqual(settings.screenPhones, { phone: PIXEL.id });
  await signedYes.deviceIsGone('another');
  assert.equal(asked('remove-phone').length, 1);
  answers['remove-phone'] = {};
  await signedYes.deviceIsGone('phone');
  assert.deepEqual([settings.screenPhones, asked('remove-phone').at(-1)], [{}, { phone: PIXEL.id }]);
  assert.deepEqual(await signedYes.remove(PIXEL.id), { ok: true });
});

test('what was signed opens that app and nothing else, with no Touch ID', async (t) => {
  const { signedYes, eyes, asked, names } = world(t);
  assert.equal(await signedYes.textFor(SAFARI), SIGNED.text);
  await signedYes.take('phone', SIGNED, SAFARI);
  assert.deepEqual([asked('text-to-sign'), asked('signed')], [[SAFARI], [{ phone: PIXEL.id, ...SIGNED }]]);
  const safari = { kind: 'app', app: 'Safari' };
  assert.equal(eyes.unlockCode(safari, false), null);
  await eyes.open(safari, null, false);
  assert.match(eyes.unlockCode(safari, true), /^\d{3}$/, 'the mouse and the keyboard take a yes that names them');
  for (const other of [{ kind: 'app', app: 'Notes' }, { kind: 'screen' }]) assert.match(eyes.unlockCode(other, false), /^\d{3}$/);
  assert.equal(names().includes('unlock') || names().includes('allow'), false);
});

test('a yes for the mouse and the keyboard is one to look too, and one for the display is for no app', async (t) => {
  const { signedYes, eyes, asked } = world(t);
  await signedYes.take('phone', SIGNED, ACTS);
  for (const isToAct of [false, true]) assert.equal(eyes.unlockCode({ kind: 'app', app: 'Safari' }, isToAct), null);
  const display = { app: null, hands: false, minutes: 5 };
  await signedYes.textFor(display);
  assert.deepEqual(asked('text-to-sign'), [{ display: true, hands: false, minutes: 5 }]);
  await signedYes.take('phone', SIGNED, display);
  assert.equal(eyes.unlockCode({ kind: 'screen' }, false), null);
  await signedYes.takeBack(display);
  assert.match(eyes.unlockCode({ kind: 'screen' }, false), /^\d{3}$/, 'here it counts no more either');
  assert.equal(eyes.unlockCode({ kind: 'app', app: 'Safari' }, true), null);
  await signedYes.takeBack(SAFARI);
  assert.deepEqual(asked('unsign'), [{ display: true }, { app: 'Safari' }]);
});

test('a signature that is refused opens nothing, and the phone is told why', async (t) => {
  const { signedYes, eyes, answers, asked, state } = world(t, { signed: { why: 'not-signed' } });
  await assert.rejects(signedYes.take('phone', SIGNED, SAFARI), /did not take this signature/);
  await assert.rejects(signedYes.take('another', SIGNED, SAFARI), /did not take this signature/);
  assert.deepEqual(
    asked('signed').map(({ phone }) => phone),
    [PIXEL.id, ''],
  );
  assert.match(eyes.unlockCode({ kind: 'app', app: 'Safari' }, false), /^\d{3}$/);
  answers['text-to-sign'] = { why: 'screen-locked' };
  await assert.rejects(signedYes.textFor(SAFARI), /no phone can/);
  answers['text-to-sign'] = { why: 'something new' };
  await assert.rejects(signedYes.textFor(SAFARI), /could not do it/);
  state.isDebugged = true;
  const before = asked('signed').length;
  await assert.rejects(signedYes.take('phone', SIGNED, SAFARI), /inspector open/);
  assert.equal(asked('signed').length, before);
});

test('what was signed ends with a stop, with the lock of the screen and with the program', async (t) => {
  const { signedYes, eyes, program, mac } = world(t);
  const isOpen = () => program.signedFor.has({ kind: 'app', app: 'Safari' }, false);
  for (const end of [() => eyes.close(), () => mac.started.at(-1).say({ id: 0, event: 'stopped' }), () => eyes.lock()]) {
    await signedYes.take('phone', SIGNED, SAFARI);
    assert.equal(isOpen(), true);
    end();
    assert.equal(isOpen(), false);
  }
});

test('what was signed lasts a little less here than in the program, and the dialog of the system is never in it', () => {
  let now = 0;
  const signed = new SignedFor(() => now);
  signed.add(SAFARI);
  const safari = { kind: 'app', app: 'Safari' };
  now = 10 * 60_000 - 2001;
  assert.deepEqual([signed.has(safari, false), signed.has({ kind: 'picked' }, false)], [true, false]);
  now += 1;
  assert.equal(signed.has(safari, false), false);
});

test('a program that gives no text to sign gives none for a device to sign', async (t) => {
  const { signedYes } = world(t, { 'text-to-sign': {} });
  assert.equal(await signedYes.textFor(SAFARI), '');
});
