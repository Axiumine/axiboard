// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The fixers of the merge queue for tests: the world of merge-queue-sessions.js with the app's side of a fixer, which
// makes real worktrees and starts made-up sessions.
const { fieldsOf } = require('../src/common/unknown-values');
const { git } = require('./merge-queue-repo');
const { world } = require('./merge-queue-sessions');
const { Fixers } = require('../src/main/merge-queue/fixers');
const { runGit } = require('../src/main/factory/git-run');
const path = require('node:path');

/** @typedef {import('./merge-queue-fakes').FakeHost} FakeHost */
/** @typedef {ConstructorParameters<typeof Fixers>[0]} FixerDeps */

/** The app as a fixer needs it: the sessions that run, their folder's settings, worktrees and the launcher. */
function fakeSessions(/** @type {string} */ base, /** @type {FakeHost} */ host) {
  /** @type {import('./merge-queue-fakes').FakeSessions} */
  const sessions = {
    open: new Map(),
    settings: { agentSessions: true, agentSessionsMaxRunning: 10 },
    disabled: new Set(),
    runtimes: new Map(),
    launched: [],
    made: [],
    carried: [],
    notices: [],
    failLaunch: null,
    ready: async () => {},
    running: () => [...sessions.open].map(([sessionId, folder]) => ({ sessionId, folder })),
    settingsFor: () => sessions.settings,
    isCliEnabled: (cli) => !sessions.disabled.has(cli),
    runtimeOf: (id) => sessions.runtimes.get(id) ?? null,
    async createWorktree(projectId, spec) {
      const [branch, mainPath] = [String(spec.branch), String(spec.repoPath)];
      const folder = path.join(base, branch.replaceAll('/', '-'));
      git(mainPath, 'worktree', 'add', '--quiet', '-b', branch, folder, String(spec.startPoint));
      sessions.made.push({ projectId, ...spec, folder });
      return { worktree: { path: folder, branch, mainPath } };
    },
    carryAnswers: async (from, to) => {
      sessions.carried.push([from, to]);
    },
    launcher: {
      async launch(request, extra) {
        if (sessions.failLaunch) return { error: sessions.failLaunch };
        const sessionId = `fix-session-${sessions.launched.length + 1}`;
        sessions.launched.push({ sessionId, request, extra });
        sessions.open.set(sessionId, String(request.projectPath));
        host.open(sessionId, String(request.projectPath), String(request.projectId));
        host.setSessionLaunch(sessionId, extra.launch);
        return { sessionId };
      },
    },
    notify: (sessionId, sent) => {
      sessions.notices.push({ sessionId, ...sent });
      return sessions.notifyError ? { error: sessions.notifyError } : { id: sessions.notices.length };
    },
  };
  return sessions;
}

/** A queue where the session s1 had a commit rejected. */
function fixerWorld(/** @type {Partial<FixerDeps>} */ extra = {}) {
  /** @type {string[]} */
  const emitted = [];
  /** @type {Fixers} */
  let fixers;
  const base = world({
    fixes: {
      assigned: (...args) => fixers.assigned(...args),
      replaced: (...args) => fixers.replaced(...args),
    },
  });
  const sessions = fakeSessions(base.repo.base, base.host);
  sessions.open.set('s1', base.one);
  /** @type {{ now: number, full: boolean, ids: number, status: ReturnType<FixerDeps['view']>['status'] }} */
  const state = { now: 1000, full: false, ids: 0, status: null };
  const make = () =>
    new Fixers({
      engine: base.engine,
      git: runGit,
      store: base.store,
      host: base.host,
      sessions,
      projects: () => [
        { id: 'p', root: base.repo.root },
        { id: 'off', root: base.repo.base },
      ],
      view: () => ({ status: state.status }),
      quotaFull: async () => state.full,
      emit: (/** @type {string} */ id) => emitted.push(id),
      warn: (/** @type {string} */ message) => base.warned.push(message),
      now: () => state.now,
      newId: () => `squad-${++state.ids}`,
      ...extra,
    });
  fixers = make();
  return {
    ...base,
    sessions,
    emitted,
    state,
    get fixers() {
      return fixers;
    },
    /** As after a restart of the app: nothing in memory. */
    restart() {
      fixers = make();
    },
    /** The queue as the service read it last, and one look of the fixers. */
    async look() {
      state.status = await base.engine.status(base.repo.root);
      await fixers.look();
    },
    close(/** @type {string} */ id) {
      sessions.open.delete(id);
      base.host.live.delete(id);
    },
    /** s1 sends a commit that the check rejects. */
    async rejected(name = 'broken', /** @type {import('../src/main/merge-queue/engine').RejectReason} */ reason = 'check-failed') {
      base.work(base.one, name);
      const sent = await base.call('s1', 'land');
      const id = String(fieldsOf(fieldsOf(sent).value).id);
      base.engine.reject(id, reason);
      state.status = await base.engine.status(base.repo.root);
      return id;
    },
  };
}

module.exports = { fixerWorld };
