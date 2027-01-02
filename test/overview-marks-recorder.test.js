// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the app hears of the sessions, as marks (src/main/overview/marks-recorder.ts, question-heard.ts): a turn is over when
// nothing follows, a question is a new one only when it is, and what is heard while the database is compacted is written
// after, with its time (src/main/maintenance/held-writes.ts).
const { afterEach, mock, test } = require('node:test');
const assert = require('node:assert/strict');
const { memoryDatabase } = require('../testing/memory-sqlite');
const paths = require('../testing/paths');

const main = (name) => require(paths.file(`src/main/${name}`));
const { createMarksRecorder } = main('overview/marks-recorder');
const { SessionMarks } = main('overview/visits');
const { FINISHED_DELAY_MS } = main('session-alerts');
const { confirmWords } = main('alert-words');
const { holdWrite, startHolding, takeHeld } = main('maintenance/held-writes');

const START = Date.UTC(2026, 11, 24, 12);
afterEach(() => {
  mock.timers.reset();
  takeHeld();
});

/** A recorder over marks in a database; `s` is a live session to change, `mark` what is kept of one. */
function record({ listed = [] } = {}) {
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: START });
  const marks = new SessionMarks(memoryDatabase());
  const s = { _openedAt: START - 1000 };
  const live = new Map([
    ['s', s],
    ['shell', { isPlainTerminal: true }],
  ]);
  const [changed, warned] = [[], []];
  const recorder = createMarksRecorder({ marks, live, isListed: (id) => listed.includes(id), changed: (id) => changed.push(id), hold: holdWrite, now: () => Date.now(), warn: (line) => warned.push(line) });
  const mark = (id = 's') => {
    const found = marks.of(new Set([id])).get(id);
    if (!found) return null;
    const minutesOf = (at) => (at === null ? null : Date.parse(at) - START);
    return { finished: minutesOf(found.finishedAt), asked: minutesOf(found.askedAt), kind: found.askedKind, isAsking: found.isAsking };
  };
  const hear = (channel, ...args) => recorder.hear(channel, args);
  /** The CLI says that it asks, by its title. */
  const ask = (words = '') => {
    s._titleAttention = true;
    hear('terminal-notification', 's', words, 'attention');
  };
  const answer = () => {
    s._titleAttention = false;
    hear('terminal-notification', 's', '', 'answered');
  };
  return { recorder, marks, live, s, changed, warned, mark, hear, ask, answer, pass: (ms) => mock.timers.tick(ms) };
}

test('a turn is over when the session stops working and nothing follows, with the time it stopped', () => {
  const { hear, pass, mark, changed, recorder, s } = record();
  hear('cli-busy-state', 's', true);
  assert.equal(mark(), null);
  hear('cli-busy-state', 's', false);
  assert.deepEqual(recorder.unwritten(), ['s']);
  pass(FINISHED_DELAY_MS - 1);
  assert.equal(mark(), null);
  hear('cli-busy-state', 's', true); // between two steps
  pass(FINISHED_DELAY_MS);
  assert.equal(mark(), null);
  hear('cli-busy-state', 's', false);
  const stopped = Date.now() - START;
  pass(FINISHED_DELAY_MS);
  assert.deepEqual([mark().finished, changed, recorder.unwritten()], [stopped, ['s'], []]);
  s.stopRequested = true;
  hear('cli-busy-state', 's', false);
  pass(FINISHED_DELAY_MS);
  assert.equal(mark().finished, stopped, 'one the user stops is no end of a turn');
});

test('what is not about a session of a CLI is passed over', () => {
  const { hear, pass, changed, mark, recorder } = record();
  for (const args of [
    ['shell', false],
    ['nobody', false],
    [null, false],
    ['', false],
  ])
    hear('cli-busy-state', ...args);
  for (const id of ['shell', 'nobody']) hear('terminal-notification', id, 'approve plan', 'attention');
  hear('something-else', 's');
  hear('session-detected', 's', null);
  hear('session-forked', 's', '');
  for (const where of [undefined, 'computer', 'signed']) hear('terminal-notification', 's', confirmWords('Delete it?', where), 'attention');
  pass(FINISHED_DELAY_MS);
  assert.deepEqual([changed, mark(), recorder.unwritten()], [[], null, []]);
});

test('a session that asks did not finish; its question has its kind and its time until it is answered', () => {
  const { hear, pass, mark, ask, answer, s } = record();
  hear('cli-busy-state', 's', false);
  pass(100);
  ask('approve Bash: ls');
  pass(FINISHED_DELAY_MS);
  assert.deepEqual(mark(), { finished: null, asked: 100, kind: 'permission', isAsking: true });
  hear('cli-busy-state', 's', false);
  hear('cli-busy-state', 's', true);
  assert.equal(mark().isAsking, true, 'while it asks, what it says of its work is no answer');
  hear('terminal-notification', 's', '', 'answered');
  assert.equal(mark().isAsking, true, 'nor is a notice, as long as the title says that it asks');
  answer();
  assert.deepEqual(mark(), { finished: null, asked: 100, kind: 'permission', isAsking: false });
  s._needsAttention = true;
  hear('terminal-notification', 's', 5, 'other');
  assert.deepEqual([mark().isAsking, mark().kind], [true, null]);
  s._needsAttention = false;
  hear('cli-busy-state', 's', true);
  assert.equal(mark().isAsking, false, 'it works again');
});

test('a question told again is the same; told the same way it is another one', () => {
  const { hear, pass, mark, ask, s } = record();
  ask();
  pass(50);
  hear('terminal-notification', 's', 'approve plan', 'other');
  assert.deepEqual([mark().asked, mark().kind], [0, 'plan'], 'the words come after the sign');
  pass(50);
  hear('terminal-notification', 's', 'Needs your input', 'other');
  assert.equal(mark().asked, 0, 'words that say too little are a repetition');
  hear('terminal-notification', 's', 'approve plan', 'other');
  assert.equal(mark().asked, 100, 'a second notice is about another one');
  s._statusAttention = true;
  pass(50);
  hear('terminal-notification', 's', 'approve plan', 'attention');
  assert.equal(mark().asked, 100);
  pass(50);
  hear('terminal-notification', 's', 'approve plan', 'attention');
  assert.equal(mark().asked, 200);
  delete s._openedAt; // one that nobody knows when it was opened
  hear('terminal-notification', 's', 'approve Bash: ls', 'attention');
  assert.deepEqual([mark().asked, mark().kind], [200, 'permission']);
});

test('the words a CLI says a moment before it asks are of that question; those of long before are not', () => {
  const { hear, pass, mark, ask, answer } = record();
  hear('terminal-notification', 's', 'Approval requested: rm', 'finished');
  assert.equal(mark(), null);
  pass(200);
  ask();
  assert.deepEqual([mark().asked, mark().kind], [200, 'permission']);
  answer();
  hear('terminal-notification', 's', 'Approval requested: rm', 'finished');
  pass(FINISHED_DELAY_MS + 1);
  ask();
  assert.equal(mark().kind, null);
  answer();
  hear('terminal-notification', 's', 'Approval requested: rm', 'finished');
  hear('process-exited', 's');
  ask();
  assert.equal(mark().kind, null, 'nor those of a CLI that is gone');
});

test('a session that has another id keeps its marks and the turn that is ending', () => {
  const { hear, pass, mark, live, s, recorder } = record();
  hear('terminal-notification', 's', 'Approval requested: rm', 'finished');
  hear('cli-busy-state', 's', false);
  s.realSessionId = 'n';
  hear('session-detected', 's', 'n');
  assert.deepEqual(recorder.unwritten(), ['n']);
  pass(FINISHED_DELAY_MS);
  assert.deepEqual([mark('s'), mark('n').finished], [null, 0]);
  s._titleAttention = true;
  hear('terminal-notification', 'n', '', 'attention');
  assert.equal(mark('n').isAsking, true, 'an event with its id now is about it too');
  live.set('m', { ...s, realSessionId: undefined });
  hear('session-forked', 'n', 'm');
  assert.deepEqual([mark('n'), mark('m').isAsking], [null, true]);
  hear('terminal-notification', 'm', '', 'attention');
  assert.equal(mark('m').asked, FINISHED_DELAY_MS);
});

test('one that stays in the lists as a conversation of its own keeps the end of its turn', () => {
  const { hear, pass, mark, ask, live } = record({ listed: ['s'] });
  hear('cli-busy-state', 's', false);
  live.set('n', {});
  hear('session-forked', 's', 'n');
  pass(FINISHED_DELAY_MS);
  assert.deepEqual([mark('s').finished, mark('n')], [0, null]);
  ask('approve plan');
  hear('session-forked', 's', 'n');
  assert.deepEqual([mark('s').isAsking, mark('n').isAsking, mark('n').finished], [false, true, null]);
});

test('during a compaction the marks wait, and are written after with their times, under the id the session has by then', () => {
  const { hear, pass, mark, ask, answer, changed, recorder, s } = record();
  assert.equal(
    holdWrite(() => assert.fail('nobody holds')),
    false,
  );
  startHolding();
  hear('cli-busy-state', 's', false);
  pass(FINISHED_DELAY_MS);
  ask('approve plan');
  startHolding(); // once more changes nothing
  s.realSessionId = 'n';
  hear('session-detected', 's', 'n');
  assert.deepEqual([mark('s'), mark('n'), changed, recorder.unwritten()], [null, null, [], ['n']]);
  pass(60_000);
  for (const write of takeHeld()) write();
  assert.deepEqual([mark('s'), mark('n')], [null, { finished: 0, asked: FINISHED_DELAY_MS, kind: 'plan', isAsking: true }]);
  assert.deepEqual([changed.length, recorder.unwritten()], [3, []]);
  answer();
  assert.deepEqual(takeHeld(), []);
});

test('what was heard of a project that is deleted leaves no mark, held or not', () => {
  const { hear, pass, mark, live, recorder } = record();
  live.set('other', {});
  startHolding();
  for (const id of ['s', 'other']) {
    hear('cli-busy-state', id, false);
    pass(FINISHED_DELAY_MS);
  }
  hear('cli-busy-state', 's', false);
  assert.deepEqual(recorder.unwritten().sort(), ['other', 's']);
  recorder.drop(['s', 'nobody']);
  pass(FINISHED_DELAY_MS);
  for (const write of takeHeld()) write();
  assert.deepEqual([mark('s'), mark('other').finished], [null, FINISHED_DELAY_MS]);
});

test('a database that cannot be written: the end of a turn is told in the log, and the app goes on', () => {
  const { hear, pass, marks, warned, recorder } = record();
  marks.finished = () => {
    throw new Error('the disk is full');
  };
  hear('cli-busy-state', 's', false);
  pass(FINISHED_DELAY_MS);
  assert.deepEqual(warned, ['the end of a turn of session s was not recorded: the disk is full']);
  assert.deepEqual(recorder.unwritten(), []);
});
