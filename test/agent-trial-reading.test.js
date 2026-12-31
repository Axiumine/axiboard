// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a window sends of a trial case, as the main process reads it, and the scores (shared/src/agent-trials.ts).
const test = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');

const Trials = require(paths.file('shared/src/agent-trials.ts'));

const { readTrialCase, passedOf, trialScore, calibrationScore } = Trials;
const draft = (more = {}) => ({ name: ' Cart total ', request: 'Fix the total.', projectId: 'p1', folder: '/tmp/fernwood-shop', commit: 'abc123', expectations: [{ kind: 'command', command: 'npm test' }], ...more });
const expecting = (expectation) => draft({ expectations: [expectation] });

test('a case is taken trimmed, a command with its default minutes, and its id only when it has one', () => {
  const read = readTrialCase(draft({ extra: 'dropped' }));
  assert.deepEqual(read, { name: 'Cart total', request: 'Fix the total.', projectId: 'p1', folder: '/tmp/fernwood-shop', commit: 'abc123', expectations: [{ kind: 'command', command: 'npm test', minutes: 5 }] });
  assert.equal(readTrialCase(draft({ id: 'c1' })).id, 'c1');
  assert.equal('id' in readTrialCase(draft({ id: 7 })), false);
  assert.equal('id' in readTrialCase(draft({ id: '' })), false);
});

test('each kind of expectation keeps its own fields', () => {
  const read = (expectation) => readTrialCase(expecting(expectation)).expectations[0];
  assert.deepEqual(read({ kind: 'command', command: 'make', minutes: 20 }), { kind: 'command', command: 'make', minutes: 20 });
  assert.deepEqual(read({ kind: 'present', text: 'total', file: 'src/cart.js' }), { kind: 'present', text: 'total', file: 'src/cart.js' });
  assert.deepEqual(read({ kind: 'absent', text: 'TODO' }), { kind: 'absent', text: 'TODO', file: '' });
  assert.deepEqual(read({ kind: 'review', criteria: 'Clear.' }), { kind: 'review', criteria: 'Clear.', reviewerId: '' });
  assert.deepEqual(read({ kind: 'review', criteria: 'Clear.', reviewerId: 'a1' }), { kind: 'review', criteria: 'Clear.', reviewerId: 'a1' });
});

test('a file to look into cannot leave the repository', () => {
  for (const file of ['/etc/passwd', '\\\\server\\share', 'C:\\Windows', 'c:x', '../secret', 'a/../../b', 'a\\..\\b']) assert.throws(() => readTrialCase(expecting({ kind: 'present', text: 't', file })), /inside the repository/, file);
});

test('a commit that would be an option or two arguments is refused', () => {
  for (const commit of ['--upload-pack=x', '-n', 'abc def', 'a\tb']) assert.throws(() => readTrialCase(draft({ commit })), /not a commit/, commit);
});

test('what is missing, too long or not text is refused', () => {
  const wrong = [
    [null, /The name is not a text/],
    [draft({ name: ' ' }), /The name is empty/],
    [draft({ name: 'x'.repeat(81) }), /longer than 80/],
    [draft({ request: 'a\u0000b' }), /The request is not a text/],
    [draft({ request: 'x'.repeat(8001) }), /longer than 8000/],
    [draft({ projectId: undefined }), /The project/],
    [draft({ folder: '' }), /The repository is empty/],
    [draft({ commit: 4 }), /The commit is not a text/],
    [draft({ expectations: 'npm test' }), /at least one/],
    [draft({ expectations: [] }), /at least one/],
    [draft({ expectations: Array.from({ length: 6 }, () => ({ kind: 'command', command: 'x' })) }), /at most 5/],
    [expecting(null), /not a kind/],
    [expecting({ kind: 'shell' }), /not a kind/],
    [expecting({ kind: 'command', command: '' }), /The command is empty/],
    [expecting({ kind: 'present', text: '' }), /text to look for is empty/],
    [expecting({ kind: 'review', criteria: '' }), /reviewer judges is empty/],
    [expecting({ kind: 'review', criteria: 'c', reviewerId: 'x'.repeat(201) }), /The reviewer is longer/],
    ...[0, 21, 1.5, '5', null].map((minutes) => [expecting({ kind: 'command', command: 'x', minutes }), /from 1 to 20 minutes/]),
  ];
  for (const [value, message] of wrong) assert.throws(() => readTrialCase(value), message, JSON.stringify(value)?.slice(0, 120));
});

test('the score counts the cases each version passed', () => {
  const results = [
    { version: 'before', pass: true },
    { version: 'before', pass: false },
    { version: 'after', pass: true },
    { version: 'after', pass: true },
  ];
  assert.equal(passedOf(results, 'after'), 2);
  assert.equal(trialScore({ results, cases: 2 }), 'from 1/2 to 2/2');
});

test('a calibration tells the planted errors found, the false alarms and what was not read', () => {
  const planted = { file: 'a', line: 1, what: 'w' };
  const rows = [
    { planted, verdict: 'issues', found: true },
    { planted, verdict: 'pass', found: false },
    { planted: null, verdict: 'issues', found: false },
    { planted: null, verdict: 'cannot check', found: false },
  ];
  assert.deepEqual(calibrationScore(rows), { found: 1, planted: 2, alarms: 1, clean: 2, unread: 1 });
});
