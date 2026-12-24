// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the sessions looked at, and what the user let them look at
// (src/main/screen/shots.ts, consents.ts): both last a while, in memory only.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');

const { MOST_SHOTS, SHOT_MS, Shots } = require(srcPaths.file('src/main/screen/shots'));
const { CONSENT_MS, Consents, WHOLE_SCREEN } = require(srcPaths.file('src/main/screen/consents'));

const about = sessionId => ({ sessionId, picture: { size: { width: 1, height: 1 } }, part: null, image: null, area: null, window: null });
const refusal = /To look again, call look_at_screen/;

test('a session finds what it looked at by its reference, and nobody else does', () => {
  const shots = new Shots({ now: () => 0 });
  const mine = shots.add(about('s1'));
  assert.match(mine.id, /^shot-[0-9a-f]{8}$/);
  assert.equal(shots.find(mine.id, 's1'), mine);
  assert.throws(() => shots.find(mine.id, 's2'), refusal);
  assert.throws(() => shots.find('shot-00000000', 's1'), refusal);
});

test('it is forgotten after a while, with its picture', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const shots = new Shots();
  const { id } = shots.add(about('s1'));
  t.mock.timers.tick(SHOT_MS - 1);
  assert.equal(shots.find(id, 's1').id, id);
  t.mock.timers.tick(1);
  assert.equal(shots.count, 0);
  assert.throws(() => shots.find(id, 's1'), refusal);
});

test('a computer that slept forgets it too, though its timer is late', () => {
  let now = 0;
  const shots = new Shots({ now: () => now });
  const { id } = shots.add(about('s1'));
  now = SHOT_MS;
  assert.throws(() => shots.find(id, 's1'), refusal);
});

test('only the last few pictures are kept', () => {
  const shots = new Shots({ now: () => 0 });
  const all = Array.from({ length: MOST_SHOTS + 1 }, () => shots.add(about('s1')));
  assert.equal(shots.count, MOST_SHOTS);
  assert.throws(() => shots.find(all[0].id, 's1'), refusal);
  assert.equal(shots.find(all[1].id, 's1'), all[1]);
});

test('what a session looked at goes with it, or follows its new id', () => {
  const shots = new Shots({ now: () => 0 });
  const one = shots.add(about('s1'));
  const two = shots.add(about('s2'));
  shots.rekey('s1', 's9');
  assert.equal(shots.find(one.id, 's9'), one);
  shots.forgetThoseOf('s9');
  assert.throws(() => shots.find(one.id, 's9'), refusal);
  assert.equal(shots.find(two.id, 's2'), two);
  shots.clear();
  assert.equal(shots.count, 0);
});

test('a yes is for one session, one app and a while', () => {
  let now = 0;
  const consents = new Consents({ given: () => {}, now: () => now });
  assert.equal(consents.has('s1', 'firefox'), false);
  consents.give('s1', 'firefox');
  assert.deepEqual([consents.has('s1', 'firefox'), consents.has('s1', 'gimp'), consents.has('s2', 'firefox'), consents.has('s1', WHOLE_SCREEN)], [true, false, false, false]);
  now = CONSENT_MS - 1;
  assert.equal(consents.has('s1', 'firefox'), true);
  now = CONSENT_MS;
  assert.equal(consents.has('s1', 'firefox'), false);
});

test('a yes says until when it lasts', () => {
  const told = [];
  new Consents({ given: until => told.push(until), now: () => 5 }).give('s1', 'firefox');
  assert.deepEqual(told, [5 + CONSENT_MS]);
});

test('a yes to the whole screen is one to each app on it', () => {
  const consents = new Consents({ given: () => {}, now: () => 0 });
  consents.give('s1', WHOLE_SCREEN);
  assert.equal(consents.has('s1', 'firefox'), true);
  assert.equal(consents.has('s2', 'firefox'), false);
});

test('a yes ends with its session, or all of them at once, and follows a new id', () => {
  const consents = new Consents({ given: () => {}, now: () => 0 });
  consents.give('s1', 'firefox');
  consents.give('s2', 'firefox');
  consents.rekey('s1', 's9');
  consents.rekey('unknown', 's2');
  assert.deepEqual([consents.has('s1', 'firefox'), consents.has('s9', 'firefox')], [false, true]);
  consents.endThoseOf('s9');
  assert.deepEqual([consents.has('s9', 'firefox'), consents.has('s2', 'firefox')], [false, true]);
  consents.endAll();
  assert.equal(consents.has('s2', 'firefox'), false);
});
