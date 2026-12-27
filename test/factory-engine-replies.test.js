// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The answer to the question of an issue, given as a comment on GitHub (src/main/factory/engine-replies.ts).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createRig } = require('../testing/factory-engine-rig');

const QUESTION = 'Which file?';
const ASKED = `More information is needed before this can be built:\n\n${QUESTION}`;
const WAITING_SINCE = '2026-12-18T09:00:00.000Z';
const comment = (author, body, createdAt = '2026-12-18T09:30:00.000Z') => ({ author, body, createdAt });

/** A job on issue 5 that waits for an answer since 09:00; `h.state.comments` is what the issue holds. */
function waiting(over = {}, extra = {}) {
  const h = createRig(over);
  h.enable();
  h.job({ item: h.item('issue:5'), stage: 'needs-info', question: QUESTION, stages: [{ stage: 'needs-info', startedAt: WAITING_SINCE }], ...extra });
  return h;
}

test('a comment of a writer after the question is the answer: the job goes back to intake and nothing is posted back', async () => {
  const h = waiting();
  h.state.comments = [comment('bot', ASKED, '2026-12-18T09:00:05.000Z'), comment('maya', 'The file is src/a.ts'), comment('maya', 'And keep it small'), comment('', 'ghost')];
  await h.engine.tick();
  assert.deepEqual(h.events('001-job').slice(0, 2), ['human', 'intake']);
  assert.equal(h.deps.files.read(h.P, '001-job', 'answer-1.md'), 'The file is src/a.ts\n\nAnd keep it small\n');
  assert.deepEqual(
    h.names('canWrite').map((call) => call[2]),
    ['maya'],
  );
  assert.deepEqual(h.names('commentIssue'), []);
  await h.settle();
  h.cleanup();
});

test('nothing answers while only the question, older comments, empty ones or comments of people who cannot write are there', async () => {
  const h = waiting({}, { updatedAt: '2026-12-18T09:00:01.000Z' });
  h.github.canWrite = async () => false;
  h.deps.github.canWrite = h.github.canWrite;
  h.state.comments = [comment('maya', 'before the question', '2026-12-18T08:59:59.000Z'), comment('bot', ASKED), comment('maya', '   '), comment('stranger', 'Use Rust')];
  await h.engine.tick();
  assert.equal(h.stage('001-job'), 'needs-info');
  assert.deepEqual(h.names('commentIssue'), []);
  h.cleanup();
});

test('the issue is read at most once a minute for a job, and only for a job of an issue that waits for an answer', async () => {
  const h = waiting();
  h.job({ item: h.item('todo:t2'), stage: 'needs-info', question: 'q' });
  h.job({ item: h.item('issue:6'), stage: 'needs-human', humanReason: 'gate', question: 'q' });
  await h.engine.tick();
  await h.engine.tick();
  assert.equal(h.names('issueComments').length, 1);
  h.clock.t += 61_000;
  await h.engine.tick();
  assert.equal(h.names('issueComments').length, 2);
  h.cleanup();
});

test('a job without a folder repository, or whose issue cannot be read, goes on waiting', async () => {
  const h = waiting();
  h.state.repo = null;
  await h.engine.tick();
  assert.equal(h.names('issueComments').length, 0);
  h.state.repo = 'o/r';
  h.deps.github.issueComments = async () => {
    throw new Error('offline');
  };
  h.clock.t += 61_000;
  await h.engine.tick();
  assert.equal(h.stage('001-job'), 'needs-info');
  assert.ok(h.logs().some((line) => line.includes('offline')));
  h.cleanup();
});

test('a job that had no stage spans waits since it was last saved; a long reply is cut to the limit of an answer', async () => {
  const h = waiting({}, { stages: undefined, updatedAt: WAITING_SINCE });
  h.state.comments = [comment('maya', 'x'.repeat(12000))];
  await h.engine.tick();
  assert.equal(h.deps.files.read(h.P, '001-job', 'answer-1.md'), `${'x'.repeat(10000)}\n`);
  await h.settle();
  h.cleanup();
});

test('a reply that comes after the person answered in the tab is dropped and logged', async () => {
  const h = waiting();
  h.state.comments = [comment('maya', 'The file is src/a.ts')];
  h.deps.github.canWrite = async () => {
    await h.engine.act(h.P, '001-job', { op: 'reject', reason: 'no' });
    return true;
  };
  await h.engine.tick();
  assert.equal(h.stage('001-job'), 'rejected');
  assert.ok(h.logs().some((line) => line.includes('was not taken')));
  h.cleanup();
});
