// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// git-mq's JSON as Axiboard's types (src/main/merge-queue/git-mq-read.ts), on the answers recorded in
// test/fixtures/merge-queue and on answers with fields that are missing, odd or new.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = require('../src/main/merge-queue/git-mq-read');

const text = (name) => fs.readFileSync(path.join(__dirname, 'fixtures', 'merge-queue', name), 'utf8');
const fixture = (name) => JSON.parse(text(name));

test('a status has its entries in the states and reasons of Axiboard', () => {
  const status = read.readStatus(fixture('status.json'));
  assert.equal(status.targetBranch, 'main');
  assert.equal(status.behindTarget, 6);
  assert.equal(status.paused, false);
  assert.equal(status.batch, null);
  assert.deepEqual(
    status.entries.map((entry) => entry.state),
    ['landed', 'landed', 'landed', 'rejected'],
  );
  const rejected = status.entries[3];
  assert.equal(rejected.reason, 'check-failed');
  assert.equal(rejected.name, 'work-bad');
  assert.equal(rejected.session, 'axiboard://session/s2');
  assert.equal(rejected.submittedBy, 'agent');
  assert.equal(rejected.ownerExpiresAt, fixture('status.json').items[3].owner_expires_at * 1000);
  assert.equal(status.entries[0].reason, null);
});

test('a status with a batch under verification has its checks and its bisection', () => {
  const { batch, entries } = read.readStatus(fixture('status-batch.json'));
  assert.equal(entries.at(-1).state, 'verifying');
  assert.equal(batch.number, fixture('status-batch.json').active_batch.batch_number);
  assert.equal(batch.currentGate, null);
  assert.deepEqual(batch.gates, [{ name: 'verify', status: 'pending', elapsedSeconds: 0 }]);
  assert.deepEqual(batch.bisection, { entries: batch.entries, outcome: 'testing', children: [] });
});

test('missing, odd and unknown fields break nothing', () => {
  const empty = { targetBranch: '', targetCommit: null, behindTarget: 0, paused: false, entries: [], batch: null, blocked: [] };
  for (const value of [undefined, null, 7, 'x', [], {}, { items: 'no', active_batch: {}, blocked: [3, {}] }]) assert.deepEqual(read.readStatus(value), empty);
  const status = read.readStatus({
    new_field: 1,
    blocked: [{ item_id: 'b' }],
    items: [{ id: 'a', state: { state: 'hovering', reason: 'x' }, after: [1, 'z'] }, { id: 'c', state: { state: 'quarantined', reason: 'constructor' } }, {}],
    active_batch: { batch_number: 2, gates: [{}], bisect_tree: { items: [], outcome: 'new', children: [{ outcome: 'landed' }, { items: ['a'], outcome: 'bisected' }] } },
  });
  assert.deepEqual(
    status.entries.map(({ id, name, state, reason }) => [id, name, state, reason]),
    [
      ['a', 'a', 'unknown', null],
      ['c', 'c', 'rejected', 'unknown'],
    ],
  );
  assert.deepEqual(status.entries[0].after, ['z']);
  assert.deepEqual(status.blocked, [{ id: 'b', blockedBy: '' }]);
  assert.deepEqual(status.batch.gates, [{ name: '', status: '', elapsedSeconds: 0 }]);
  assert.deepEqual(status.batch.bisection, { entries: [], outcome: 'other', children: [{ entries: ['a'], outcome: 'split', children: [] }] });
});

test('a bisection deeper than any batch is cut', () => {
  let tree = { items: [] };
  for (let i = 0; i < 40; i++) tree = { items: [], children: [tree] };
  let node = read.readStatus({ active_batch: { batch_number: 1, bisect_tree: tree } }).batch.bisection;
  let depth = 0;
  while (node.children.length) {
    node = node.children[0];
    depth++;
  }
  assert.equal(depth, 16);
});

test('two commits of one worktree wait together', () => {
  const { entries } = read.readStatus(fixture('status-queued.json'));
  assert.deepEqual(
    entries.map((entry) => [entry.branch, entry.state]),
    [
      ['work/one', 'queued'],
      ['work/one', 'queued'],
    ],
  );
});

test('submissions and drains', () => {
  const overlap = read.readSubmission(fixture('submit-overlap.json'));
  assert.deepEqual(
    overlap.overlaps.map((row) => row.files),
    [['a.txt']],
  );
  assert.deepEqual(read.readSubmission(fixture('submit.json')).overlaps, []);
  assert.equal(read.readSubmission({}), null);
  assert.deepEqual(read.readSubmission({ id: 'a', overlaps: [{}] }).overlaps, [{ entryId: '', files: [] }]);
  assert.deepEqual(read.readDrain(fixture('drain.json')).landed, fixture('drain.json').landed);
  assert.equal(read.readDrain(fixture('drain-approve.json')).awaitingApproval, true);
  assert.deepEqual(read.readDrain({}), { batch: null, targetCommit: null, landed: [], rejected: [], gateRuns: 0, paused: false, awaitingApproval: false });
});

test('the events, without the lines that cannot be read', () => {
  const events = read.readEvents(text('events.jsonl'));
  assert.ok(events.length > 10);
  assert.deepEqual([...new Set(events.map((event) => event.kind))].sort(), ['cancelled', 'claimed', 'landed', 'rejected', 'retried', 'submitted']);
  assert.deepEqual(read.readEvents('half a line"}\n{"kind":"teleported"}\n{}\n'), [{ at: null, kind: 'other', entryId: null, batch: null, commit: null, durationSeconds: null, detail: null }]);
});
