// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What merge-queue-service.test.js and merge-queue-service-turning-off.test.js share.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { ownGitConfig, memoryStore, fakeProgram } = require('../../testing/merge-queue-repo');
ownGitConfig();

const { runGit } = require('../../src/main/factory/git-run');
const { QueueError } = require('../../src/main/merge-queue/engine');
const { MergeQueueService } = require('../../src/main/merge-queue/service');

const PACKAGE = { 'package.json': JSON.stringify({ scripts: { test: 'node check.js' } }) };
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(what) {
  for (const end = performance.now() + 60_000; performance.now() < end;) {
    if (what()) return;
    await wait(10);
  }
  assert.fail(`never: ${what}`);
}
const entry = (id, state = 'queued') => ({ id, state });
const drained = (extra = {}) => ({ landed: [], rejected: [], paused: false, awaitingApproval: false, ...extra });
const event = (at, kind, entryId) => ({ at, kind, entryId });

/** An engine whose queue is what the test says; `bump` changes the queue's file as the program would. */
function fakeEngine() {
  const state = { entries: [], events: [], paused: false, target: 'main', asked: [], drains: [], status: null };
  const engine = {
    status: async () => {
      if (state.status) throw state.status;
      return { targetBranch: state.target, entries: state.entries, paused: state.paused };
    },
    events: async () => state.events,
    drain: (_folder, request) =>
      new Promise((resolve, reject) => {
        state.drains.push({ request, resolve, reject });
        request.signal.addEventListener('abort', () => reject(new QueueError('stopped', 'stopped')));
      }),
    sync: async () => ({ targetBranch: 'main', behindBefore: 0 }),
    submit: async (_folder, request) => ({ id: 'sent', ...request }),
  };
  for (const name of ['pause', 'resume', 'cancel', 'retry'])
    engine[name] = async (_folder, id) => {
      state.asked.push(id ? `${name} ${id}` : name);
    };
  return { engine, state };
}

function serviceOf(projects, extra = {}) {
  const fake = fakeEngine();
  const emitted = [];
  const warned = [];
  const events = [];
  let ended = 0;
  const service = new MergeQueueService({
    engine: fake.engine,
    git: runGit,
    run: fakeProgram(),
    program: () => 'git-mq',
    store: memoryStore(),
    projects: () => projects,
    checkCommand: () => '',
    platform: 'linux',
    intervalMs: 10,
    delays: [10, 10],
    emit: (id) => emitted.push(id),
    warn: (message) => warned.push(message),
    endPrograms: () => {
      ended += 1;
    },
    ...extra,
  });
  service.onEvent((ids, repository, happened) => events.push({ ids, repository, happened }));
  const bump = (repo, text = 'x') => {
    fs.mkdirSync(path.join(repo.root, '.git', 'mq'), { recursive: true });
    fs.appendFileSync(path.join(repo.root, '.git', 'mq', 'state.json'), text);
  };
  return { service, ...fake, emitted, warned, events, bump, ended: () => ended };
}

module.exports = { PACKAGE, wait, until, entry, drained, event, serviceOf };
