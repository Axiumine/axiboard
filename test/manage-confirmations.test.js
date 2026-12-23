// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The questions Axiboard asks the user before a tool does what cannot be
// taken back: only a yes is a yes.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');

const { Confirmations, ANSWER_MS } = require(srcPaths.file('src/main/manage/confirmations'));

const question = (sessionId = 's1') => ({ sessionId, from: 'Parser', tool: 'run_task', title: 'Start the task "dev"', details: [{ label: 'Command', value: 'npm run dev' }] });

function make() {
  const told = [];
  return { told, confirmations: new Confirmations({ changed: list => told.push(list), now: () => 1000 }) };
}

test('a yes is a yes, and the question is listed until it is answered', async () => {
  const { confirmations, told } = make();
  const { id, answer } = confirmations.request(question());
  assert.deepEqual(confirmations.list(), [{ ...question(), id, askedAt: 1000, expiresAt: 1000 + ANSWER_MS }]);
  assert.equal(confirmations.answer(id, true), true);
  assert.equal(await answer, 'yes');
  assert.deepEqual(confirmations.list(), []);
  assert.deepEqual(told.map(list => list.length), [1, 0]);
});

test('the first answer wins', async () => {
  const { confirmations } = make();
  const { id, answer } = confirmations.request(question());
  assert.equal(confirmations.answer(id, false), true);
  assert.equal(confirmations.answer(id, true), false);
  assert.equal(await answer, 'no');
});

test('an answer to a question there is not does nothing', () => {
  assert.equal(make().confirmations.answer('none', true), false);
});

test('no answer in time is a no: 9.5 minutes, or the time the caller gives', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { confirmations } = make();
  assert.equal(ANSWER_MS, 570_000);
  const long = confirmations.request(question('a'));
  const short = confirmations.request(question('b'), { timeoutMs: 60_000 });
  t.mock.timers.tick(60_000);
  assert.equal(await short.answer, 'timeout');
  assert.equal(confirmations.list().length, 1);
  t.mock.timers.tick(ANSWER_MS);
  assert.equal(await long.answer, 'timeout');
});

test('a cancelled call is a no, also one that was cancelled before it asked', async () => {
  const { confirmations, told } = make();
  const controller = new AbortController();
  const asked = confirmations.request(question(), { signal: controller.signal });
  controller.abort();
  assert.equal(await asked.answer, 'cancelled');
  const late = confirmations.request(question(), { signal: controller.signal });
  assert.equal(await late.answer, 'cancelled');
  assert.deepEqual(confirmations.list(), []);
  assert.equal(told.length, 2);
});

test('a session that closes, and the app that quits, are a no', async () => {
  const { confirmations } = make();
  const one = confirmations.request(question('a'));
  const two = confirmations.request(question('b'));
  confirmations.sessionClosed('a');
  assert.equal(await one.answer, 'closed');
  assert.equal(confirmations.list().length, 1);
  confirmations.closeAll();
  assert.equal(await two.answer, 'closed');
  confirmations.sessionClosed('nobody');
});

test('one question waits for each session, under whatever id it has', async () => {
  const { confirmations, told } = make();
  const first = confirmations.request(question('a'));
  assert.equal(confirmations.request(question('a')), null);
  confirmations.rekey('a', 'b');
  confirmations.rekey('nobody', 'c');
  assert.equal(confirmations.list()[0].sessionId, 'b');
  assert.equal(confirmations.request(question('b')), null);
  confirmations.sessionClosed('b');
  assert.equal(await first.answer, 'closed');
  assert.equal(told.length, 3);
});
