// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// provider-status.ts: what this computer has of Codex, read in the background and kept for the engine.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { codexProblem, codexProblemKind, createCodexStatus } = require(srcPaths.file('src/main/factory/provider-status'));

const READY = { available: true, version: '0.177.4', auth: 'chatgpt', supported: true };

/** A status over a scripted probe; each probe waits for `release()` of its own. */
function setup({ answers = [READY] } = {}) {
  const log = { probes: 0, changes: 0, logged: [] };
  const clock = { t: 1_000_000 };
  const waiting = [];
  const status = createCodexStatus({
    probe: () => {
      const next = answers[Math.min(log.probes, answers.length - 1)];
      log.probes += 1;
      return new Promise((resolve, reject) => {
        waiting.push(() => (next instanceof Error ? reject(next) : resolve(next)));
      });
    },
    now: () => clock.t,
    onChange: () => {
      log.changes += 1;
    },
    log: (message) => log.logged.push(message),
  });
  const release = async () => {
    waiting.shift()();
    await new Promise((resolve) => setImmediate(resolve));
  };
  return { status, log, clock, release };
}

test('the first read starts the probe and says it is checking; when it answers the tab is told and the next read has the answer', async () => {
  const { status, log, release } = setup();
  const first = status.get();
  assert.deepEqual(first, { available: false, version: null, auth: null, supported: false, why: 'Checking Codex.' });
  assert.equal(status.get(), first);
  assert.equal(log.probes, 1, 'one probe at a time');
  await release();
  assert.deepEqual(status.get(), READY);
  assert.equal(log.changes, 1);
  assert.equal(log.probes, 1);
});

test('a read older than two minutes starts the probe again; an answer that is the same tells nobody', async () => {
  const { status, log, clock, release } = setup();
  status.get();
  await release();
  clock.t += 119_000;
  status.get();
  assert.equal(log.probes, 1);
  clock.t += 2_000;
  status.get();
  assert.equal(log.probes, 2);
  await release();
  assert.equal(log.changes, 1, 'nothing new');
});

test('a probe that fails is logged and the last answer stays; the next read tries again after the same time', async () => {
  const { status, log, clock, release } = setup({ answers: [READY, new Error('spawn failed'), 'junk'] });
  status.get();
  await release();
  clock.t += 200_000;
  status.get();
  await release();
  assert.deepEqual(log.logged, ['factory: codex: spawn failed']);
  assert.deepEqual(status.get(), READY);
  clock.t += 200_000;
  status.get();
  assert.equal(log.probes, 3);
});

test('a probe that fails with something that is not an error is logged all the same', async () => {
  const log = [];
  const status = createCodexStatus({ probe: () => Promise.reject('plain text'), now: () => 0, onChange: () => {}, log: (message) => log.push(message), maxAgeMs: 10 });
  status.get();
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(log, ['factory: codex: plain text']);
});

test('why Codex may not be given stages: not checked yet, what is missing, or nothing', () => {
  assert.equal(codexProblem(READY), null);
  assert.equal(codexProblem(undefined), 'Codex cannot run stages on this computer: it has not been checked yet.');
  assert.equal(codexProblem({ ...READY, supported: false, why: 'Codex is not installed.' }), 'Codex cannot run stages on this computer: Codex is not installed.');
  assert.equal(codexProblem({ ...READY, supported: false }), 'Codex cannot run stages on this computer: it is not ready.');
});

test('ready() waits for the first probe, so a stage that starts at once does not read the "checking" answer', async () => {
  const { status, log, release } = setup();
  let answer = null;
  const asked = status.ready().then((found) => {
    answer = found;
  });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(answer, null, 'still waiting for the probe');
  await release();
  await asked;
  assert.deepEqual(answer, READY);
  assert.equal(log.probes, 1);
  assert.deepEqual(await status.ready(), READY, 'later it answers at once');
});

test('ready() after a probe that failed gives the checking answer, and a stale one starts a new probe without waiting for it', async () => {
  const { status, log, clock, release } = setup({ answers: [new Error('spawn failed'), READY] });
  const first = status.ready();
  await release();
  assert.equal((await first).why, 'Checking Codex.');
  clock.t += 200_000;
  const again = await status.ready();
  assert.equal(log.probes, 2);
  assert.equal(again.why, 'Checking Codex.', 'the answer it had; the new probe tells the tab when it ends');
  await release();
});

test('the kind of a refusal: a missing login is an auth failure (the provider pauses), a probe not done yet is passing, the rest is not', async () => {
  assert.equal(codexProblemKind({ available: true, version: '0.177.4', auth: null, supported: false, why: 'Codex is not signed in: run codex login.' }), 'auth');
  assert.equal(codexProblemKind({ available: false, version: null, auth: null, supported: false, why: 'Codex is not installed.' }), 'other');
  assert.equal(codexProblemKind({ ...READY, supported: false, why: 'older' }), 'other');
  assert.equal(codexProblemKind(undefined), 'other');
  const { status } = setup();
  assert.equal(codexProblemKind(status.get()), 'transient');
});
