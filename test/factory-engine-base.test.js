// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A base branch that fails its own checks (engine-base.ts) holds the jobs that would build on it, until it moves or a person starts one.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createRig, HEAD } = require('../testing/factory-engine-rig');

const MINUTE = 60_000;
const TREE = { worktree: '/wt/job', branch: 'job/001-job', round: 1, roundLimit: 3 };

/** Lets `minutes` go by, a look of the engine each. */
async function pass(h, minutes) {
  for (let i = 0; i < minutes; i += 1) {
    h.clock.t += MINUTE;
    await h.settle();
  }
}

/** A rig whose worktrees start with no commit of their own, over a base branch whose checks answer `state.pass`. */
function baseRig(over = {}) {
  const h = createRig();
  h.enable(over);
  const base = { pass: false, runs: 0, head: 'r1' };
  const good = h.state.gate;
  h.state.gate = ({ purpose }) => {
    if (purpose !== 'base') return good();
    base.runs += 1;
    return { report: { ...good().report, pass: base.pass }, log: 'base log\n' };
  };
  const built = new Set();
  const { build } = h.deps.stages.impl;
  h.deps.stages.impl.build = async (job, input) => {
    built.add(job.worktree);
    return build(job, input);
  };
  h.deps.gitOps.commitMessages = async (dir) => (built.has(dir) ? ['feat(x): do it'] : []);
  h.deps.gitOps.remoteHead = async () => base.head;
  h.deps.gitOps.head = async () => (base.head === 'r1' ? 'r1' : HEAD);
  h.deps.gitOps.resolveRef = async (dir, ref) => (ref.startsWith('refs/heads/job/') ? h.deps.gitOps.head(dir) : base.head);
  return { h, base };
}

test('jobs wait for a base branch whose own checks fail, with one notice, and go on when it moves', async () => {
  const { h, base } = baseRig({ concurrency: 1 });
  h.job({ seq: 1 });
  h.job({ seq: 2 });
  await h.settle();
  for (const id of ['001-job', '002-job']) {
    const job = h.get(id);
    assert.deepEqual([job.stage, job.resumeStage, job.waitsFor, job.recovery.redBase], ['queued', 'build', 'base', 'r1'], id);
    assert.match(job.question, /The checks fail on main itself \(r1\)/);
  }
  assert.equal(base.runs, 2, 'twice for the first job, and known for the second');
  assert.equal(h.names('notifyProject').length, 1);
  assert.equal(h.names('stage:build').length, 0);
  await pass(h, 2);
  assert.equal(h.stage('001-job'), 'queued', 'the branch did not move');
  base.head = 'r2';
  base.pass = true;
  await pass(h, 2);
  assert.deepEqual([h.stage('001-job'), h.stage('002-job')], ['pr-ready', 'pr-ready']);
  assert.ok(h.names('merge').length >= 2, 'the worktrees follow the branch');
  h.cleanup();
});

test('a job that waits for its base branch goes on when the check command is another one', async () => {
  const { h, base } = baseRig();
  h.job();
  await h.settle();
  assert.equal(h.get('001-job').waitsFor, 'base');
  base.pass = true;
  const settings = h.store.settings(h.P);
  h.store.saveSettings(h.P, { ...settings, folders: { [h.FOLDER]: { ...settings.folders[h.FOLDER], checkCommand: 'make ci' } } });
  await pass(h, 1);
  assert.equal(h.stage('001-job'), 'pr-ready');
  h.cleanup();
});

test('jobs that wait for the base branch go on once nobody asks for its checks', async () => {
  const { h, base } = baseRig();
  h.job();
  await h.settle();
  assert.equal(h.get('001-job').waitsFor, 'base');
  h.store.saveSettings(h.P, { ...h.store.settings(h.P), rules: { checkBase: false } });
  await pass(h, 1);
  assert.deepEqual([h.stage('001-job'), base.runs], ['pr-ready', 2]);
  h.cleanup();
});

test('a person starts a job although the base branch fails its checks, and it does not wait again', async () => {
  const { h, base } = baseRig();
  h.job();
  await h.settle();
  assert.equal(h.get('001-job').waitsFor, 'base');
  assert.deepEqual(await h.engine.act(h.P, '001-job', { op: 'retry' }), { ok: true });
  await h.settle();
  assert.deepEqual([h.stage('001-job'), h.get('001-job').recovery.anyway], ['pr-ready', true]);
  assert.equal(base.runs, 2);
  h.cleanup();
});

test('the base branch is not checked for a spec only, a job with commits or changes of its own, a stacked job, a folder with no command, or when the rules say no', async () => {
  const cases = [
    ['a spec only', {}, { level: 'spec' }],
    ['no command', { folders: {} }, {}],
    ['the rule is off', { rules: { checkBase: false } }, {}],
  ];
  for (const [name, settings, extra] of cases) {
    const { h, base } = baseRig(settings);
    h.job(extra);
    await h.settle();
    assert.equal(base.runs, 0, name);
    h.cleanup();
  }
  const dirty = baseRig();
  dirty.h.deps.gitOps.isClean = async () => false;
  dirty.h.job({ ...TREE, stage: 'build', roundLimit: 1 });
  await dirty.h.settle();
  assert.equal(dirty.base.runs, 0, 'a builder left changes');
  dirty.h.cleanup();
});

test('a base branch of a folder without GitHub is read where it is, and a stopped job leaves no answer for the others', async () => {
  const { h, base } = baseRig();
  h.state.repo = null;
  h.job();
  await h.settle();
  assert.equal(h.get('001-job').waitsFor, 'base');
  base.head = 'r2';
  base.pass = true;
  await pass(h, 2);
  assert.equal(h.stage('001-job'), 'pr-ready');
  assert.equal(h.names('fetch').length, 0);
  h.cleanup();
});

test('two jobs that start together run the checks of the base branch once; when the first is stopped the second runs its own', async () => {
  for (const stopFirst of [false, true]) {
    const { h, base } = baseRig();
    base.pass = true;
    const wait = h.gate();
    const gate = h.deps.runGate;
    let first = true;
    h.deps.runGate = async (job, purpose, opts) => {
      if (purpose === 'base' && first) {
        first = false;
        await wait.promise;
      }
      return gate(job, purpose, opts);
    };
    h.job({ seq: 1 });
    h.job({ seq: 2 });
    for (let i = 0; i < 6; i += 1) {
      await h.engine.tick();
      await new Promise((resolve) => {
        setImmediate(resolve);
      });
    }
    if (stopFirst) await h.engine.act(h.P, '001-job', { op: 'stop' });
    wait.release();
    await h.settle();
    assert.equal(h.stage('002-job'), 'pr-ready');
    assert.equal(base.runs, stopFirst ? 2 : 1);
    h.cleanup();
  }
});

test('a job stopped while it waits for the run of another one runs nothing of its own', async () => {
  const { h, base } = baseRig();
  base.pass = true;
  const wait = h.gate();
  const gate = h.deps.runGate;
  h.deps.runGate = async (job, purpose, opts) => {
    if (purpose === 'base') await wait.promise;
    return gate(job, purpose, opts);
  };
  h.job({ seq: 1 });
  h.job({ seq: 2 });
  for (let i = 0; i < 6; i += 1) {
    await h.engine.tick();
    await new Promise((resolve) => {
      setImmediate(resolve);
    });
  }
  await h.engine.act(h.P, '001-job', { op: 'stop' });
  await h.engine.act(h.P, '002-job', { op: 'stop' });
  wait.release();
  await h.settle();
  assert.deepEqual([h.stage('001-job'), h.stage('002-job'), base.runs], ['stopped', 'stopped', 1]);
  h.cleanup();
});
