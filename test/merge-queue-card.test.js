// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A failure card as an agent gets it (src/main/merge-queue/git-mq-card.ts): no colour codes, 2 KB besides the name of
// the test that failed, which is looked for in the card's output and then in the check's log.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { readCard, readTail, TAIL_BYTES } = require('../src/main/merge-queue/git-mq-card');

const recorded = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'merge-queue', 'failures-colored.json'), 'utf8'))[0];
const bytes = (card) => Buffer.byteLength(JSON.stringify({ ...card, failedTest: null }));

function logFile(t, content) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ax-mq-card-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'batch.log');
  fs.writeFileSync(file, content);
  return file;
}

test("a recorded card loses its colours and the program's commands", () => {
  const card = readCard(recorded);
  assert.equal(card.entryId, recorded.item_id);
  assert.equal(card.reason, 'check-failed');
  assert.equal(card.gate, 'verify');
  assert.equal(card.exitCode, 1);
  assert.equal(card.ownerExpiresAt, 1797899041000);
  assert.ok(!card.log.includes('\x1b'));
  assert.ok(!card.log.startsWith('0m'));
  assert.match(card.log, /ERR_ASSERTION/);
  assert.doesNotMatch(JSON.stringify(card), /git[- ]mq/);
  assert.ok(bytes(card) <= 2048);
});

test('a commit that met a conflict has a card with no log', () => {
  const [conflict] = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'merge-queue', 'failure-conflict.json'), 'utf8'));
  const card = readCard(conflict);
  assert.deepEqual([card.reason, card.gate, card.exitCode, card.logPath, card.failedTest], ['conflict', 'rebase', null, null, null]);
});

test("the failed test is read in the log when the card's output does not name it", (t) => {
  const file = logFile(t, '✖ a passing part (1ms)\n\n✖ failing tests:\n\ntest at test/x.js:1:1\n\x1b[31m✖ adds numbers (0.3ms)\x1b[39m\r\n  stack\n');
  assert.equal(readCard({ item_id: 'a', tail: 'stack only', log_path: file }).failedTest, 'adds numbers');
});

test("each runner's way of naming a failed test", () => {
  /** @type {[string, string | null][]} */
  const named = [
    ['not ok 2 - tap test', 'tap test'],
    ['  ● suite › jest test', 'suite › jest test'],
    [' FAIL  src/a.test.ts > suite > vitest test', 'suite > vitest test'],
    ['FAILED tests/test_a.py::test_b - assert 1 == 2', 'tests/test_a.py::test_b'],
    ['test tests::cargo_test ... FAILED', 'tests::cargo_test'],
    ['  Failed Namespace.DotnetTest [12 ms]', 'Namespace.DotnetTest'],
    [`not ok 1 - ${'x'.repeat(300)}`, 'x'.repeat(200)],
    ['all good', null],
  ];
  for (const [tail, name] of named) assert.equal(readCard({ item_id: 'a', tail }).failedTest, name, tail);
});

test('a long card is cut to 2 KB: the log from its start, then the summary', () => {
  const card = readCard({ item_id: 'a', summary: 'short', tail: `${'é\n'.repeat(3000)}the end`, session: 's'.repeat(300) });
  assert.ok(bytes(card) <= 2048);
  assert.ok(card.log.endsWith('the end'));
  assert.ok(bytes(card) > 2000, 'no more is cut than needed');
  assert.ok(!card.log.includes('�'));
  assert.equal(card.summary, 'short');
  const huge = readCard({ item_id: 'a', summary: 'y'.repeat(5000), tail: 'gone' });
  assert.ok(bytes(huge) <= 2048);
  assert.equal(huge.log, '');
  assert.match(huge.summary, /^y+$/);
  const stuck = readCard({ item_id: 'a', branch: 'w'.repeat(3000) });
  assert.equal(stuck.summary, '');
});

test('what is not a card is none, and a card with nothing is empty', () => {
  assert.equal(readCard(null), null);
  assert.equal(readCard({ tail: 'x' }), null);
  assert.deepEqual(readCard({ item_id: 'a' }), {
    entryId: 'a',
    name: 'a',
    reason: 'unknown',
    gate: null,
    exitCode: null,
    summary: '',
    log: '',
    failedTest: null,
    logPath: null,
    commit: null,
    baseCommit: null,
    branch: null,
    session: null,
    owner: null,
    ownerExpiresAt: null,
    at: null,
  });
});

test('only the end of a file is read, and nothing of what is not a file', (t) => {
  const file = logFile(t, `${'a'.repeat(TAIL_BYTES)}end`);
  assert.equal(readTail(file).length, TAIL_BYTES);
  assert.ok(readTail(file).endsWith('end'));
  assert.equal(readTail(null), '');
  assert.equal(readTail(path.dirname(file)), '');
  assert.equal(readTail(`${file}.gone`), '');
});
