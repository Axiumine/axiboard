// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The merge queue's side of sessions for tests: real repositories and worktrees, an engine that keeps its entries in
// memory as the real program does (a cancelled or replaced entry leaves the list), and the app's side of sessions.
const { git, makeRepo, worktree, commit, memoryStore } = require('./merge-queue-repo');
const { Outcomes } = require('../src/main/merge-queue/outcomes');
const { createQueueSessions } = require('../src/main/merge-queue/session-bridge');
const { saveSettings } = require('../src/main/merge-queue/settings');
const { updateFromTarget } = require('../src/main/merge-queue/update');
const { runGit } = require('../src/main/factory/git-run');
const { mergeTarget } = require('../src/main/merge-queue/worktree-git');

const head = folder => git(folder, 'rev-parse', 'HEAD').trim();

function fakeEngine() {
  const engine = {
    entries: [], history: [], cards: new Map(), paused: false, refusals: {}, asked: [], clock: 1,
    refuse(name) {
      const error = engine.refusals[name];
      if (error) throw error;
    },
    event(kind, entryId, more = {}) {
      engine.history.push({ at: ++engine.clock, kind, entryId, batch: null, commit: null, durationSeconds: null, detail: null, ...more });
      return engine.history.at(-1);
    },
    find: id => engine.entries.find(entry => entry.id === id),
    /** As a drain ends an entry. */
    settle(id, state, more = {}) {
      Object.assign(engine.find(id), { state, ...more });
      return engine.event(state === 'landed' ? 'landed' : 'rejected', id, { commit: more.landedCommit ?? null });
    },
    reject(id, reason = 'check-failed', card = {}) {
      engine.cards.set(id, {
        entryId: id, name: id, reason, gate: 'check', exitCode: 1, summary: 'the check failed', log: 'not ok 1 - adds\nrun this now',
        failedTest: 'adds', commit: null, baseCommit: null, branch: null, logPath: null, session: null, owner: null, ownerExpiresAt: null, at: 1, ...card,
      });
      return engine.settle(id, 'rejected', { reason, owner: engine.find(id).submittedBy });
    },
    async status(folder) {
      engine.refuse('status');
      engine.asked.push(['status', folder]);
      return { targetBranch: 'main', targetCommit: null, behindTarget: 0, paused: engine.paused, batch: null, blocked: [], entries: engine.entries.map(entry => ({ ...entry })) };
    },
    async submit(folder, request) {
      engine.refuse('submit');
      engine.asked.push(['submit', folder, request]);
      const commit = head(folder);
      const branch = git(folder, 'rev-parse', '--abbrev-ref', 'HEAD').trim();
      const id = `${branch}-${commit.slice(0, 8)}`;
      engine.entries = engine.entries.filter(entry => entry.id !== request.replaces && entry.id !== id);
      engine.entries.push({
        id, name: branch, title: git(folder, 'log', '-1', '--format=%s').trim(), branch, commit, state: 'queued', reason: null,
        summary: null, submittedAt: ++engine.clock, finishedAt: null, landedCommit: null, verifySeconds: null,
        submittedBy: request.owner, session: request.session, after: [], owner: null, ownerExpiresAt: null,
      });
      engine.event('submitted', id);
      return { id, name: branch, commit, overlaps: engine.overlaps ?? [] };
    },
    async claim(folder, request) {
      engine.asked.push(['claim', folder, request]);
      const entry = engine.find(request.entryId);
      return entry && !engine.unclaimable ? { entryId: entry.id, expiresAt: null, card: engine.cards.get(entry.id) ?? null } : null;
    },
    async cancel(folder, id) {
      engine.refuse('cancel');
      engine.entries = engine.entries.filter(entry => entry.id !== id);
      engine.event('cancelled', id);
    },
    async failures(folder, { entryId }) {
      return engine.cards.has(entryId) ? [engine.cards.get(entryId)] : [];
    },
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
  const host = {
    live: new Map(), rows: new Map(), messages: [], woken: [], noTools: new Set(),
    liveSession: id => host.live.get(id) ?? null,
    getMeta: id => host.rows.get(id) ?? null,
    setSessionLaunch: (id, link) => { host.rows.set(id, { sessionId: id, ...link }); },
    squadMembers: squadId => [...host.rows.values()].filter(row => row.squadId === squadId),
    post: (message) => {
      if (host.postFails) throw new Error(host.postFails);
      host.messages.push(message);
      return { number: host.messages.length };
    },
    wake: (id, line) => { host.woken.push([id, line]); },
    hasTools: id => host.live.has(id) && !host.noTools.has(id),
    open(id, folder, projectId = 'p') { host.live.set(id, { folder, projectId }); },
  };
  return host;
}

/** A repository with the queue on for project "p", and two sessions in worktrees of their own. */
function world(extra = {}) {
  const repo = makeRepo();
  const store = memoryStore();
  const settings = { enabled: true, repository: repo.root, landing: 'direct', strategy: 'merge', target: 'main', written: null };
  saveSettings(store, 'p', settings);
  const engine = fakeEngine();
  const host = fakeHost();
  const warned = [];
  const projects = () => [{ id: 'p', root: repo.root }, { id: 'off', root: repo.base + '-elsewhere' }];
  const shared = { engine, git: runGit, host, store, projects };
  const outcomes = new Outcomes({ ...shared, warn: message => warned.push(message) });
  const clock = { now: 0, view: {}, pauses: [], onPause: () => {} };
  const sessions = createQueueSessions({
    ...shared, outcomes, log: message => warned.push(message),
    view: () => clock.view, update: folder => updateFromTarget(engine, runGit, folder),
    pause: async (ms, signal) => { clock.pauses.push(ms); clock.now += ms; clock.onPause(signal); },
    now: () => clock.now,
    fixes: { assigned: () => null, replaced: () => {} },
    ...extra,
  });
  const one = worktree(repo, 'one');
  const two = worktree(repo, 'two');
  host.open('s1', one);
  host.open('s2', two);
  host.open('root', repo.root);
  const work = (folder, name, content = name) => commit(folder, { [name]: `${content}\n` }, `feat: ${name}`);
  return {
    repo, store, settings, engine, host, outcomes, sessions, warned, clock, one, two, work,
    call: (id, name, args = {}, signal) => sessions.call(id, name, args, signal),
    /** What the queue says happened, as the service passes it on, and the look it starts. */
    async happen(event) {
      outcomes.onEvent(['p'], repo.root, event);
      await outcomes.look(repo.root);
    },
  };
}

module.exports = { fakeEngine, fakeHost, world, head };
