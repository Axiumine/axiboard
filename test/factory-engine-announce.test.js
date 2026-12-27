// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the engine posts on a job's pull request: the question of a job that needs a person, only as a short public excerpt
// or a fixed sentence, and nothing at all for a job a person stopped meanwhile.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createRig } = require('../testing/factory-engine-rig');

const PR = { number: 7, url: 'https://example.test/pull/7' };

/** A job at `intake` with a pull request, whose stage fails with `message`. */
function failing(message, over = {}) {
  const h = createRig(over);
  h.enable();
  h.deps.stages.impl.intake = async () => {
    throw new Error(message);
  };
  h.job({ stage: 'intake', pr: PR });
  return h;
}

test('a raw git error reaches the inbox in full and the pull request as a short excerpt without the paths of this computer', async () => {
  const raw = `fatal: cannot lock ref in /Users/someone/repo/.git: ${'x '.repeat(400)}`;
  const h = failing(raw);
  await h.settle();
  const job = h.get('001-job');
  assert.equal(job.question, raw, 'the inbox keeps the full text');
  const posted = h.names('commentIssue');
  assert.equal(posted.length, 1);
  assert.ok(posted[0][3].length <= 300);
  assert.ok(posted[0][3].startsWith('fatal: cannot lock ref in [path]'), posted[0][3]);
  h.cleanup();
});

test('a question that names an assistant, or says nothing, goes out as a fixed sentence', async () => {
  for (const message of ['Written by Claude.', '/Users/someone/repo/x']) {
    const h = failing(message);
    await h.settle();
    const [posted] = h.names('commentIssue');
    assert.ok(posted, message);
    assert.equal(posted[3], message.startsWith('/') ? '[path]' : 'This change needs a person to look at it.');
    h.cleanup();
  }
  const blank = failing(' \n ');
  await blank.settle();
  assert.equal(blank.names('commentIssue')[0][3], 'This change needs a person to look at it.');
  blank.cleanup();
});

test('a job stopped before the question is announced posts nothing', async () => {
  let h;
  h = failing('The build broke.', {
    notify: () => {
      void h.engine.act('p1', '001-job', { op: 'stop' });
    },
  });
  await h.settle();
  assert.equal(h.stage('001-job'), 'stopped');
  assert.deepEqual(h.names('commentIssue'), []);
  h.cleanup();
});

test('a job stopped while the repository is being looked up posts nothing either', async () => {
  let h;
  const repoOf = async () => {
    await h.engine.act('p1', '001-job', { op: 'stop' });
    return 'o/r';
  };
  h = failing('The build broke.', { repoOf });
  await h.settle();
  assert.equal(h.stage('001-job'), 'stopped');
  assert.deepEqual(h.names('commentIssue'), []);
  assert.deepEqual(h.names('markReady'), []);
  h.cleanup();
});
