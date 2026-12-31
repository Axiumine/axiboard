// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Tidy up (src/main/agents/learn-tidy.ts): what may be merged or removed, and a change made only on what was shown.
const test = require('node:test');
const assert = require('node:assert/strict');
const { learnWorld, TOKEN } = require('./helpers/agent-learn-world');

const TIDY = { kind: 'tidy', profileId: 'a' };
const texts = (world) =>
  world.memories
    .list('a')
    .map((entry) => entry.text)
    .sort();

/** Entries in the order the question numbers them: the latest first. */
function world() {
  const made = learnWorld();
  const add = (text, more = {}) => made.memories.add('a', { text, ...more });
  add('pinned stays', { pinned: true });
  made.memories.offer('a', { text: 'still waiting' });
  made.entries = [add('five of repo', { repository: 'repo' }), add('four of p1', { projectId: 'p1' }), add('three everywhere'), add('two everywhere'), add('one everywhere')].reverse();
  return made;
}

const merge = (entries, text = 'merged', reason = 'same') => ({ type: 'merge', entries, text, reason });
const remove = (entries, reason = 'old') => ({ type: 'remove', entries, text: 'ignored', reason });

test('pinned and waiting entries are not sent, places are numbers, and no id or repository goes with the text', async () => {
  const made = world();
  await made.learning.prepare(TIDY);
  const { jobId } = await made.learning.prepare(TIDY);
  made.said({ changes: [] });
  await made.learning.send(jobId);
  const { user, askedFor } = made.questions[0].question;
  assert.match(user, /\n1\. \[place 1, fact\] one everywhere\n2\. \[place 1, fact\] two everywhere\n3\. \[place 1, fact\] three everywhere\n4\. \[place 2, fact\] four of p1\n5\. \[place 3, fact\] five of repo\n/);
  for (const hidden of ['pinned stays', 'still waiting', ' p1,', '-id', '"repo"']) assert.ok(!user.includes(hidden), hidden);
  assert.equal(askedFor, undefined);
});

test('only changes that hold are shown: entries that exist, each once, a merge within one place', async () => {
  const made = world();
  const { result } = await made.ask(TIDY, {
    changes: [{ type: 'rewrite', entries: [1], text: 'x', reason: '' }, merge([1]), merge([1, 4]), merge([1, 5]), merge([1, 99]), merge([1, 2], ''), remove([]), merge([1, 1, 2], `merged with ${TOKEN}`), remove([2]), remove(['3'])],
  });
  assert.deepEqual(
    result.changes.map((change) => [change.type, change.before.map((entry) => entry.text), change.text === '']),
    [
      ['merge', ['one everywhere', 'two everywhere'], false],
      ['remove', ['three everywhere'], true],
    ],
  );
  assert.ok(!result.changes[0].text.includes(TOKEN));
});

test('a merge and a removal are made one at a time, each once', async () => {
  const made = world();
  const { jobId } = await made.ask(TIDY, { changes: [merge([1, 2], 'one and two'), remove([3, 4])] });
  assert.deepEqual(made.learning.apply(jobId, { kind: 'change', index: 0 }), { profileId: 'a' });
  assert.deepEqual(texts(made), ['five of repo', 'four of p1', 'one and two', 'pinned stays', 'still waiting', 'three everywhere']);
  assert.throws(() => made.learning.apply(jobId, { kind: 'change', index: 0 }), /made already/);
  assert.throws(() => made.learning.apply(jobId, { kind: 'change', index: -1 }), /made already/);
  assert.throws(() => made.learning.apply(jobId, { kind: 'create', name: '', role: '', commands: [], memories: [] }), /made already/);
  made.learning.apply(jobId, { kind: 'change', index: 1 });
  assert.deepEqual(texts(made), ['five of repo', 'one and two', 'pinned stays', 'still waiting']);
  assert.deepEqual(made.changed, ['a', 'a']);
});

test('a change is refused when one of its entries was edited, pinned or removed after it was shown', async () => {
  for (const touch of [(made, id) => made.memories.change(id, { text: 'edited by the user' }), (made, id) => made.memories.change(id, { pinned: true }), (made, id) => made.memories.remove(id)]) {
    const made = world();
    const { jobId } = await made.ask(TIDY, { changes: [merge([1, 2])] });
    touch(made, made.entries[1].id);
    const before = texts(made);
    assert.throws(() => made.learning.apply(jobId, { kind: 'change', index: 0 }), /changed since you asked/);
    assert.deepEqual(texts(made), before);
  }
});

test('fewer than two entries that are not pinned are nothing to tidy', async () => {
  const made = learnWorld();
  made.memories.add('a', { text: 'alone' });
  made.memories.add('a', { text: 'pinned', pinned: true });
  await assert.rejects(made.learning.prepare(TIDY), /nothing to tidy/);
});
