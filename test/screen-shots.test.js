// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the sessions looked at, and what the user let them look at
// (src/main/screen/shots.ts, consents.ts): both last a while, in memory only.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');

const { MOST_SHOTS, SHOT_MS, Shots } = require(srcPaths.file('src/main/screen/shots'));
const { CONSENT_MINUTES, Consents, REST_MS, WHOLE_SCREEN } = require(srcPaths.file('src/main/screen/consents'));

const CONSENT_MS = CONSENT_MINUTES * 60 * 1000;
const about = (sessionId) => ({ sessionId, picture: { size: { width: 1, height: 1 } }, part: null, image: null, area: null, window: null });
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
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  const wait = (ms) => {
    now += ms;
    t.mock.timers.tick(ms);
  };
  const shots = new Shots();
  const { id } = shots.add(about('s1'));
  wait(SHOT_MS - 1);
  assert.equal(shots.find(id, 's1').id, id);
  wait(1);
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
  const consents = new Consents({ changed: () => {}, now: () => now });
  assert.equal(consents.has('s1', 'firefox'), false);
  consents.give('s1', 'firefox');
  assert.deepEqual([consents.has('s1', 'firefox'), consents.has('s1', 'gimp'), consents.has('s2', 'firefox'), consents.has('s1', WHOLE_SCREEN)], [true, false, false, false]);
  now = CONSENT_MS - 1;
  assert.equal(consents.has('s1', 'firefox'), true);
  now = CONSENT_MS;
  assert.equal(consents.has('s1', 'firefox'), false);
});

test('a yes may last less, now or once it is given, and whether there is any is known', () => {
  let now = 5;
  const consents = new Consents({ changed: () => {}, now: () => now });
  assert.equal(consents.isAny, false);
  consents.give('s1', 'firefox');
  consents.give('s1', 'gimp', 3);
  now += 3 * 60 * 1000;
  assert.deepEqual([consents.has('s1', 'firefox'), consents.has('s1', 'gimp'), consents.isAny], [true, false, true]);
  consents.shorten(3);
  now += 60 * 1000;
  // Again and again makes it no longer.
  consents.shorten(3);
  now += 2 * 60 * 1000 - 1;
  assert.equal(consents.has('s1', 'firefox'), true);
  now += 1;
  assert.equal(consents.isAny, false);
  // Nor is a short one made longer.
  consents.give('s1', 'gimp', 1);
  consents.shorten(3);
  now += 60 * 1000;
  assert.equal(consents.isAny, false);
});

test('each change is told, with what is left by then: a question, a yes, the end of either', async () => {
  const told = [];
  const consents = new Consents({ changed: () => told.push(consents.isAny), now: () => 0 });
  const heard = () => told.splice(0);
  await consents.during('s1', (who) =>
    consents.whileAsking(who, () => {
      assert.deepEqual(heard(), [true]);
      return Promise.resolve();
    }),
  );
  assert.deepEqual(heard(), [false]);
  await assert.rejects(
    consents.during('s1', (who) => consents.whileAsking(who, () => Promise.reject(new Error('no')))),
    /no/,
  );
  assert.deepEqual([heard(), consents.isOpenTo('s1')], [[true, false], false]);
  for (const end of [() => consents.takeBack('s1', 'firefox'), () => consents.endThoseOf('s1'), () => consents.endAll()]) {
    consents.give('s1', 'firefox');
    end();
    assert.deepEqual(heard(), [true, false]);
  }
});

test('setting the clock of the computer back makes no yes longer', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
  const consents = new Consents({ changed: () => {} });
  t.mock.method(performance, 'now', () => 0);
  consents.give('s1', 'firefox');
  t.mock.timers.setTime(0);
  performance.now.mock.mockImplementation(() => CONSENT_MS);
  assert.equal(consents.has('s1', 'firefox'), false);
});

test('a no is remembered for a while, by the session that got it and under its new id', () => {
  let now = 0;
  const consents = new Consents({ changed: () => {}, now: () => now });
  consents.refuse('s1');
  consents.rekey('s1', 's9');
  assert.deepEqual([consents.rests('s1'), consents.rests('s9')], [false, true]);
  now = REST_MS;
  assert.equal(consents.rests('s9'), false);
});

test('a yes to the whole screen is one to each app on it', () => {
  const consents = new Consents({ changed: () => {}, now: () => 0 });
  consents.give('s1', WHOLE_SCREEN);
  assert.equal(consents.has('s1', 'firefox'), true);
  assert.equal(consents.has('s2', 'firefox'), false);
});

test('a yes ends with its session, or all of them at once, and follows a new id', () => {
  const consents = new Consents({ changed: () => {}, now: () => 0 });
  consents.give('s1', 'firefox');
  consents.give('s2', 'firefox');
  consents.rekey('s1', 's9');
  consents.rekey('unknown', 's2');
  consents.rekey('s9', 's9');
  assert.deepEqual([consents.has('s1', 'firefox'), consents.has('s9', 'firefox')], [false, true]);
  consents.endThoseOf('s9');
  assert.deepEqual([consents.has('s9', 'firefox'), consents.has('s2', 'firefox')], [false, true]);
  consents.endAll();
  assert.equal(consents.has('s2', 'firefox'), false);
});
