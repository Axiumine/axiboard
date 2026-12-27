// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The merge queue's side of sessions for tests: real repositories and worktrees, an engine that keeps its entries in
// memory as the real program does (a cancelled or replaced entry leaves the list), and the app's side of sessions.
const { present } = require('../src/common/present');
const { git, makeRepo, worktree, commit, memoryStore } = require('./merge-queue-repo');
const { Outcomes } = require('../src/main/merge-queue/outcomes');
const { createQueueSessions } = require('../src/main/merge-queue/session-bridge');
const { saveSettings } = require('../src/main/merge-queue/settings');
const { updateFromTarget } = require('../src/main/merge-queue/update');
const { runGit } = require('../src/main/factory/git-run');
const { mergeTarget } = require('../src/main/merge-queue/worktree-git');

/** @typedef {import('./merge-queue-fakes').FakeEngine} FakeEngine */
/** @typedef {import('./merge-queue-fakes').FakeHost} FakeHost */
/** @typedef {import('../src/main/merge-queue/engine').QueueEntry} QueueEntry */
/** @typedef {import('../src/main/merge-queue/session-bridge').QueueSessionDeps} QueueSessionDeps */

const head = (/** @type {string} */ folder) => git(folder, 'rev-parse', 'HEAD').trim();

/** An entry that nothing is known of. @returns {QueueEntry} */
const blank = (/** @type {string} */ id) => ({
  id,
  name: id,
  title: null,
  branch: null,
  commit: null,
  state: 'queued',
  reason: null,
  summary: null,
  submittedAt: null,
  finishedAt: null,
  landedCommit: null,
  verifySeconds: null,
  submittedBy: null,
  session: null,
  after: [],
  owner: null,
  ownerExpiresAt: null,
});

/** What a session never asks of the engine. @returns {Promise<never>} */
const notASession = async () => {
  throw new Error('the fake engine does not do this');
};

function fakeEngine() {
  const known = (/** @type {string} */ id) => present(engine.find(id), `entry ${id}`);
  /** @type {FakeEngine} */
  const engine = {
    entries: [],
    history: [],
    cards: new Map(),
    paused: false,
    refusals: {},
    asked: [],
    clock: 1,
    refuse(name) {
      const error = engine.refusals[name];
      if (error) throw error;
    },
    event(kind, entryId, more = {}) {
      const event = { at: ++engine.clock, kind, entryId, batch: null, commit: null, durationSeconds: null, detail: null, ...more };
      engine.history.push(event);
      return event;
    },
    find: (id) => engine.entries.find((entry) => entry.id === id),
    /** As a drain ends an entry. */
    settle(id, state, more = {}) {
      Object.assign(known(id), { state, ...more });
      return engine.event(state === 'landed' ? 'landed' : 'rejected', id, { commit: more.landedCommit ?? null });
    },
    reject(id, reason = 'check-failed', card = {}) {
      engine.cards.set(id, {
        entryId: id,
        name: id,
        reason,
        gate: 'check',
        exitCode: 1,
        summary: 'the check failed',
        log: 'not ok 1 - adds\nrun this now',
        failedTest: 'adds',
        commit: null,
        baseCommit: null,
        branch: null,
        logPath: null,
        session: null,
        owner: null,
        ownerExpiresAt: null,
        at: 1,
        ...card,
      });
      return engine.settle(id, 'rejected', { reason, owner: known(id).submittedBy });
    },
    async status(folder) {
      engine.refuse('status');
      engine.asked.push(['status', folder]);
      return { targetBranch: 'main', targetCommit: null, behindTarget: 0, paused: engine.paused, batch: null, blocked: [], entries: engine.entries.map((entry) => ({ ...entry })) };
    },
    async submit(folder, request) {
      engine.refuse('submit');
      engine.asked.push(['submit', folder, request]);
      const commit = head(folder);
      const branch = git(folder, 'rev-parse', '--abbrev-ref', 'HEAD').trim();
      const id = `${branch}-${commit.slice(0, 8)}`;
      engine.entries = engine.entries.filter((entry) => entry.id !== request.replaces && entry.id !== id);
      engine.entries.push({
        ...blank(id),
        name: branch,
        title: git(folder, 'log', '-1', '--format=%s').trim(),
        branch,
        commit,
        submittedAt: ++engine.clock,
        submittedBy: request.owner,
        session: request.session,
      });
      engine.event('submitted', id);
      return { id, name: branch, commit, overlaps: engine.overlaps ?? [] };
    },
    async claim(folder, request) {
      engine.asked.push(['claim', folder, request]);
      const entry = engine.find(String(request.entryId));
      return entry && !engine.unclaimable ? { entryId: entry.id, expiresAt: null, card: engine.cards.get(entry.id) ?? null } : null;
    },
    async cancel(folder, id) {
      engine.refuse('cancel');
      const entry = engine.find(id) ?? blank(id);
      engine.entries = engine.entries.filter((one) => one.id !== id);
      engine.event('cancelled', id);
      return { entry, cancelledToo: [] };
    },
    async failures(folder, query) {
      return [engine.cards.get(String(query?.entryId))].filter((card) => card !== undefined);
    },
    retry: notASession,
    pause: notASession,
    resume: notASession,
    drain: notASession,
    async events() {
      return engine.history;
    },
    async sync(folder) {
      engine.refuse('sync');
      return mergeTarget(runGit, folder, 'origin', 'main');
    },
  };
  return engine;
}

/** The app's side: sessions by id, their rows, their squads' messages and what was woken. */
function fakeHost() {
  /** @type {FakeHost} */
  const host = {
    live: new Map(),
    rows: new Map(),
    messages: [],
    woken: [],
    noTools: new Set(),
    liveSession: (id) => host.live.get(id) ?? null,
    getMeta: (id) => host.rows.get(id) ?? null,
    setSessionLaunch: (id, link) => {
      host.rows.set(id, { sessionId: id, ...link });
    },
    squadMembers: (squadId) => [...host.rows.values()].filter((row) => row.squadId === squadId),
    post: (message) => {
      if (host.postFails) throw new Error(host.postFails);
      host.messages.push(message);
      return { number: host.messages.length };
    },
    wake: (id, line) => {
      host.woken.push([id, line]);
    },
    hasTools: (id) => host.live.has(id) && !host.noTools.has(id),
    open(id, folder, projectId = 'p') {
      host.live.set(id, { folder, projectId });
    },
  };
  return host;
}

/** A repository with the queue on for project "p", and two sessions in worktrees of their own. */
function world(/** @type {Partial<QueueSessionDeps>} */ extra = {}) {
  const repo = makeRepo();
  const store = memoryStore();
  /** @type {import('../src/main/merge-queue/settings').QueueSettings} */
  const settings = { enabled: true, repository: repo.root, landing: 'direct', strategy: 'merge', target: 'main', written: null };
  saveSettings(store, 'p', settings);
  const engine = fakeEngine();
  const host = fakeHost();
  /** @type {string[]} */
  const warned = [];
  const projects = () => [
    { id: 'p', root: repo.root },
    { id: 'off', root: repo.base + '-elsewhere' },
  ];
  const shared = { engine, git: runGit, host, store, projects };
  const outcomes = new Outcomes({ ...shared, warn: (/** @type {string} */ message) => warned.push(message) });
  /** @type {{ now: number, view: ReturnType<QueueSessionDeps['view']>, pauses: number[], onPause: (signal: AbortSignal | undefined) => void }} */
  const clock = { now: 0, view: {}, pauses: [], onPause: () => {} };
  const sessions = createQueueSessions({
    ...shared,
    outcomes,
    log: (/** @type {string} */ message) => warned.push(message),
    view: () => clock.view,
    update: (/** @type {string} */ folder) => updateFromTarget(engine, runGit, folder),
    pause: async (/** @type {number} */ ms, /** @type {AbortSignal | undefined} */ signal) => {
      clock.pauses.push(ms);
      clock.now += ms;
      clock.onPause(signal);
    },
    now: () => clock.now,
    fixes: { assigned: () => null, replaced: () => {} },
    ...extra,
  });
  const one = worktree(repo, 'one');
  const two = worktree(repo, 'two');
  host.open('s1', one);
  host.open('s2', two);
  host.open('root', repo.root);
  const work = (/** @type {string} */ folder, /** @type {string} */ name, content = name) => commit(folder, { [name]: `${content}\n` }, `feat: ${name}`);
  return {
    repo,
    store,
    settings,
    engine,
    host,
    outcomes,
    sessions,
    warned,
    clock,
    one,
    two,
    work,
    call: (/** @type {string} */ id, /** @type {string} */ name, args = {}, /** @type {AbortSignal | undefined} */ signal = undefined) => sessions.call(id, name, args, signal),
    /** What the queue says happened, as the service passes it on, and the look it starts. */
    async happen(/** @type {import('../src/main/merge-queue/engine').QueueEvent} */ event) {
      outcomes.onEvent(['p'], repo.root, event);
      await outcomes.look(repo.root);
    },
  };
}

module.exports = { fakeEngine, fakeHost, world, head };
