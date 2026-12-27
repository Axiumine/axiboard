// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The times the Overview counts from (src/main/overview/visits.ts): when a visit to a project starts, by any window or phone,
// and when each session last finished a turn or asked something. Both hold when the computer's clock is set right.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { memoryDatabase } = require('../testing/memory-sqlite');
const paths = require('../testing/paths');

const { SessionMarks, Visits } = require(paths.file('src/main/overview/visits'));

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const START = Date.UTC(2026, 11, 24, 12);
const text = (at) => new Date(at).toISOString();

/** Visits with a clock to move; `started` is the projects a visit started of, `writes` how many times the row was written. */
function visitsAt() {
  const database = memoryDatabase();
  const world = { now: START, started: [], writes: 0 };
  const prepare = (sql) => {
    if (sql.startsWith('INSERT')) world.writes += 1;
    return database.prepare(sql);
  };
  const counted = { ...database, prepare };
  const visits = new Visits(counted, { now: () => world.now, started: (id) => world.started.push(id) });
  /** In view (or left) after so many minutes: the minute the last visit ended, counted from the start; null for the first. */
  const see = (minutes, inView = true) => {
    world.now += minutes * MINUTE;
    const { sinceAt } = visits.see('p1', inView);
    return sinceAt === null ? null : (Date.parse(sinceAt) - START) / MINUTE;
  };
  return { world, visits, see, database };
}

test('a visit starts when the user is back after more than thirty minutes, and counts from the end of the last one', () => {
  const { world, visits, see } = visitsAt();
  assert.deepEqual([see(0), see(5), see(30)], [null, null, null], 'the first one has nothing before it');
  assert.equal(visits.of('p1'), null);
  assert.equal(see(31), 35);
  assert.deepEqual([see(1), see(25), see(10)], [35, 35, 35], 'and lasts while the project is looked at');
  assert.deepEqual([see(45, false), world.started], [35, ['p1']], 'to leave starts none, however long it was in view');
  assert.equal(see(40), 147);
  assert.equal(visits.of('p1'), START + 147 * MINUTE);
  assert.equal(visits.of('p2'), null);
  assert.deepEqual(world.started, ['p1', 'p1']);
});

test('while a project is in view it is written once a minute at most, and when it is left at once', () => {
  const { world, see } = visitsAt();
  see(0);
  for (let i = 0; i < 9; i += 1) see(0.1);
  assert.equal(world.writes, 1);
  see(0.1);
  assert.equal(world.writes, 2);
  see(0.1, false);
  assert.equal(world.writes, 3);
  see(0, false);
  assert.equal(world.writes, 3, 'nothing is written when nothing changed');
});

test('a clock that is set back: by a minute nothing changes, by a day the visit goes on from now', () => {
  const small = visitsAt();
  assert.deepEqual([small.see(0), small.see(40), small.see(-4), small.see(5)], [null, 0, 0, 0]);
  assert.deepEqual(small.world.started, ['p1']);
  const { world, see, visits } = visitsAt();
  see(0);
  see(24 * 60);
  assert.equal(see(-24 * 60 - 10), -10, 'the visit before cannot have ended in the time to come');
  assert.equal(see(10), -10);
  assert.equal(see(40), 0, 'and visits start again');
  assert.deepEqual(world.started, ['p1', 'p1', 'p1']);
  see(-20);
  assert.equal(visits.of('p1'), START, 'an end that is past stays');
});

test("a project that is deleted takes its visits with it, and by itself the clock is the computer's", () => {
  const { visits, see, database } = visitsAt();
  see(0);
  see(40);
  visits.forget('p1');
  assert.equal(visits.of('p1'), null);
  const own = new Visits(database);
  const before = Date.now();
  own.see('p1', true, before - 2 * 60 * MINUTE);
  assert.equal(own.see('p1', true).sinceAt, text(before - 2 * 60 * MINUTE));
});

/** Marks with a clock to move. */
function marksAt() {
  const database = memoryDatabase();
  database.exec('CREATE TABLE session_cache (sessionId TEXT PRIMARY KEY)');
  const world = { now: START };
  const marks = new SessionMarks(database, { now: () => world.now });
  const of = (id) => marks.of(new Set([id])).get(id);
  return { database, world, marks, of };
}

test('the end of a turn and the question of a session keep their times, and each write says whether it was one', () => {
  const { world, marks, of } = marksAt();
  assert.equal(of('s'), undefined);
  assert.deepEqual([marks.finished('s'), marks.finished('s'), marks.finished('s', START - 5)], [true, false, true]);
  assert.deepEqual(of('s'), { finishedAt: text(START - 5), askedAt: null, askedKind: null, isAsking: false });
  assert.deepEqual([marks.answered('s'), marks.answered('nobody')], [false, false]);
  assert.equal(marks.asked('s'), true);
  world.now += MINUTE;
  assert.equal(marks.asked('s'), false, 'the same question once more');
  assert.deepEqual([marks.asked('s', { kind: 'permission' }), marks.asked('s', { kind: 'permission' }), marks.asked('s')], [true, false, false], 'it takes its kind when that comes later');
  assert.deepEqual(of('s'), { finishedAt: text(START - 5), askedAt: text(START), askedKind: 'permission', isAsking: true });
  assert.equal(marks.asked('s', { kind: 'plan' }), true, 'two kinds are two questions');
  assert.equal(of('s').askedAt, text(START + MINUTE));
  assert.equal(marks.asked('s', { kind: 'plan', isAnother: true, at: START + 5 }), true);
  assert.equal(of('s').askedAt, text(START + 5));
  assert.equal(marks.asked('s', { kind: 'plan', openedAt: START + 6 }), true, 'one from before its terminal was opened is another');
  assert.deepEqual([marks.answered('s'), marks.answered('s'), of('s').isAsking, of('s').askedAt], [true, false, false, text(START + MINUTE)]);
  world.now += MINUTE;
  assert.deepEqual([marks.asked('s', { kind: 'plan' }), of('s').askedAt], [true, text(START + 2 * MINUTE)], 'after an answer the same words are a new question');
});

test('the marks follow a session that has another id; one that stays in the lists gives only its open question', () => {
  const { marks, of } = marksAt();
  marks.finished('a');
  assert.deepEqual([marks.rekey('none', 'b', false), marks.rekey('a', 'a', false), marks.rekey('a', 'b', true)], [false, false, false]);
  assert.equal(marks.rekey('a', 'b', false), true);
  assert.deepEqual([of('a'), of('b').finishedAt], [undefined, text(START)]);
  marks.asked('b', { kind: 'question' });
  marks.finished('c', 5);
  assert.equal(marks.rekey('b', 'c', true), true);
  assert.deepEqual([of('b').isAsking, of('b').finishedAt], [false, text(START)]);
  assert.deepEqual(of('c'), { finishedAt: text(5), askedAt: text(START), askedKind: 'question', isAsking: true });
  marks.forget(['b', 'c']);
  assert.equal(marks.of(new Set(['a', 'b', 'c'])).size, 0);
});

test('the marks of the sessions in no list go after thirty days, and none while the lists are empty', () => {
  const { database, world, marks } = marksAt();
  for (const [id, at] of [
    ['listed', 0],
    ['old', 0],
    ['recent', DAY],
  ])
    marks.finished(id, START + at);
  marks.finished('asked-late', START);
  marks.asked('asked-late', { at: START + 2 * DAY });
  const left = () => [...marks.of(new Set(['listed', 'old', 'recent', 'asked-late'])).keys()].sort();
  world.now = START + 30 * DAY + 1;
  marks.sweep();
  assert.equal(left().length, 4, 'an update empties the lists, and makes them again');
  database.exec("INSERT INTO session_cache VALUES ('listed')");
  marks.sweep();
  assert.deepEqual(left(), ['asked-late', 'listed', 'recent']);
  new SessionMarks(database).sweep();
});
