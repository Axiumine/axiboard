// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The words for a session that awaits something (shared/src/session-awaiting-text.ts).
const paths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { awaitedText, awaitingShort, awaitingText, backgroundShort, backgroundText } = require(paths.file('shared/src/session-awaiting-text.ts'));

const MINUTE = 60_000;
/** 14:10 of 5 January, by the computer's calendar. */
const SINCE = new Date(2027, 0, 5, 14, 10).getTime();
const NOW = SINCE + 12 * MINUTE;
const awaiting = (...things) => ({ since: SINCE, until: SINCE + 10 * MINUTE, for: things });
const session = (id, more) => ({ kind: 'session', sessionId: id, ...more });

test('a session that awaits something says what for, and for how long', () => {
  const cases = [
    [[session('a', { title: 'Fix the cart' })], 'Awaiting Fix the cart · 12m'],
    [[session('a')], 'Awaiting 1 session · 12m'],
    [[session('a', { title: 'Fix the cart', asks: true })], 'Awaiting Fix the cart, which needs you · 12m'],
    [[session('a'), session('b', { title: 'x' }), session('c')], 'Awaiting 3 sessions · 12m'],
    [[session('a'), session('b', { asks: true }), session('c')], 'Awaiting 3 sessions, 1 needs you · 12m'],
    [[session('a', { asks: true }), session('b', { asks: true })], 'Awaiting 2 sessions, 2 need you · 12m'],
    [[{ kind: 'ci', checks: 'pull request #204' }], 'Awaiting the checks of pull request #204 · 12m'],
    [[{ kind: 'file', name: 'report.json' }], 'Awaiting a change to report.json · 12m'],
    [[session('a'), { kind: 'file', name: 'report.json' }], 'Awaiting 1 session, a change to report.json · 12m'],
  ];
  for (const [things, text] of cases) assert.equal(awaitingShort(awaiting(...things), NOW), text);
});

test('a time says when by itself, with its day when it is not near', () => {
  const at = new Date(2027, 0, 5, 15, 30).getTime();
  assert.equal(awaitingShort(awaiting({ kind: 'time', at }), NOW), 'Awaiting 15:30');
  assert.equal(awaitedText(awaiting({ kind: 'time', at: at + 48 * 60 * MINUTE }), NOW), 'Jan 7, 15:30');
});

test('a kind this app does not know leaves no gap in the words', () => {
  assert.equal(awaitedText(awaiting({ kind: 'parcel' }), NOW), 'something');
  assert.equal(awaitedText(awaiting(session('a'), { kind: 'parcel' }), NOW), '1 session');
});

test('the names of the sessions are left out for who may not know them', () => {
  assert.equal(awaitedText(awaiting(session('a', { title: 'Fix the cart' })), NOW, false), '1 session');
});

test('the whole sentence says since when, until when, and that nothing is asked', () => {
  assert.equal(awaitingText(awaiting(session('a'), session('b'), session('c')), NOW), 'Awaiting 3 sessions since 14:10, until 14:20 at most. It goes on by itself: nothing is asked of you.');
});

test('what runs in the background is a note: the session has finished', () => {
  assert.equal(backgroundShort({ count: 1, since: SINCE }, NOW), 'Background task running · 12m');
  assert.equal(backgroundShort({ count: 2, since: SINCE }, NOW), '2 background tasks running · 12m');
  assert.equal(backgroundText({ count: 1, since: SINCE }, NOW), 'Background task running · 12m. The session itself has finished its turn.');
  assert.equal(backgroundText({ count: 2, since: SINCE, titles: ['npm run dev', 'npm test'] }, NOW), '2 background tasks running · 12m: npm run dev, npm test. The session itself has finished its turn.');
});
