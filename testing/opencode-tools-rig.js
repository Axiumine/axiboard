// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A world for createOpencodeTools (src/main/opencode-tools.ts): the service, the host, the code graph, the launch
// preparation and the timers are fakes, and what each was asked is kept. The tests that reach the corners of that
// module share it (test/opencode-tools.coverage-2.test.js, -3).
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const srcPaths = require('./paths');

const { createOpencodeTools } = require(srcPaths.file('opencode-tools'));

const HOME = '/Users/demo';
const APP = '/Users/demo/app';
/** A folder that realpath cannot resolve. */
const GONE = '/Users/demo/gone/app';
const settle = async () => { for (let i = 0; i < 30; i++) await new Promise((resolve) => setImmediate(resolve)); };

function fakeTimers() {
  let now = 0;
  const pending = new Set();
  return {
    pending,
    now: () => now,
    setTimeout(fn, ms) { const timer = { at: now + ms, fn }; pending.add(timer); return timer; },
    clearTimeout(timer) { pending.delete(timer); },
    async advance(ms) {
      await settle();
      const end = now + ms;
      for (;;) {
        const [next] = [...pending].filter((timer) => timer.at <= end).sort((a, b) => a.at - b.at);
        if (!next) break;
        pending.delete(next);
        now = next.at;
        next.fn();
        await settle();
      }
      now = end;
      await settle();
    },
  };
}

/** A session as open-terminal keeps it. */
const liveSession = (projectPath = APP, extra = {}) => ({ projectPath, runtime: 'opencode', exited: false, pty: { relabel() {} }, ...extra });

function serviceMaker(rig, { discovered, support, version, answer }) {
  return ({ stateHome }) => {
    const service = {
      stateHome,
      async discover() { return discovered() ? { ok: true, id: 'svc', version } : { ok: false, reason: 'missing' }; },
      async supportsClientMcp() { return support; },
      async request(method, apiPath, { directory, body } = {}) {
        rig.record.push([method, apiPath, directory, body?.value ?? null]);
        return answer?.(method, apiPath, { directory, body }) ?? { status: 204, body: null };
      },
    };
    rig.services.push(service);
    return service;
  };
}

function hostMaker(rig, { support, retained, serverNameOf }) {
  return ({ service, callerOf, name }) => {
    const host = {
      service, callerOf, name,
      retain(folder) { rig.record.push(['retain', folder]); return retained(folder); },
      release(folder) { rig.record.push(['release', folder]); },
      ready: (folder) => rig.isReady.get(folder) ?? Promise.resolve(support === 'yes'),
      serverName: (folder) => serverNameOf(folder, name),
      close() { rig.record.push(['close']); },
    };
    rig.hosts.push(host);
    return host;
  };
}

function graphMaker(rig) {
  return ({ service }) => {
    const graph = {
      service, calls: [],
      ensure(folder, server) { graph.calls.push(['ensure', folder, server]); return Promise.resolve('added'); },
      release(folder) { graph.calls.push(['release', folder]); },
      remove(folder) { graph.calls.push(['remove', folder]); return Promise.resolve(true); },
      close() { graph.calls.push(['close']); },
    };
    rig.graphs.push(graph);
    return graph;
  };
}

/**
 * `texts` has the OpenCode ids whose text the app wrote. `answer(method, path, { directory, body })` replaces the
 * service's reply; `retained(folder)` what the host connects (null: not there); `serverNameOf(folder, name)` what it calls
 * its connection; `realpath` resolves a folder or throws; `isReady` (a Map) holds the promise ready() waits on, by folder.
 */
function makeRig(t, options = {}) {
  const {
    env = {}, settings = {}, platform = 'darwin', support = 'yes', discovered = () => true, version = '2.4.3', answer = null,
    texts = new Set(), retained = (folder) => folder, serverNameOf = (folder, name) => name, folders = {},
    realpath = (folder) => {
      if (folder.includes('/gone/')) throw new Error('ENOENT');
      return folder;
    },
  } = options;
  const dataDir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'oc-tools-rig-')));
  t.after(() => fs.rmSync(dataDir, { recursive: true, force: true }));
  const rig = {
    dataDir, record: [], hosts: [], services: [], graphs: [], prepared: [], sessions: new Map(), texts, isReady: new Map(),
    events: [], log: { lines: [] }, timers: fakeTimers(), settings, moves: folders,
  };
  for (const level of ['info', 'warn', 'error', 'debug']) rig.log[level] = (...args) => rig.log.lines.push(args.map(String).join(' '));
  rig.tools = createOpencodeTools({
    dataDir, home: HOME, env, platform, timers: rig.timers, log: rig.log, realpath, sessions: rig.sessions,
    hasRegistration: () => discovered(),
    texts: { has: (id) => texts.has(id), set: (id, written) => (written ? texts.add(id) : texts.delete(id)) },
    harness: () => ({
      parentSessionId: () => null,
      sessionFolder: (id) => {
        const folder = folders[id] ?? APP;
        if (folder instanceof Error) throw folder;
        return folder;
      },
    }),
    handleRpc: async () => null,
    checkCaller: (id) => ({ ok: true, callerId: id }),
    settingsFor: (folder) => ({ agentSessions: rig.settings[folder] ?? true }),
    emit: (...event) => rig.events.push(event),
    makeService: serviceMaker(rig, { discovered, support, version, answer }),
    makeHost: hostMaker(rig, { support, retained, serverNameOf }),
    makeGraph: graphMaker(rig),
    prepare(input, deps) {
      const entry = { input, deps };
      entry.done = new Promise((resolve) => { entry.finish = resolve; });
      rig.prepared.push(entry);
      return entry.done;
    },
  });
  return rig;
}

/** What open-terminal does: plan, start, register. */
function launch(rig, { key = 'temp-1', launchId = 'ses_new', projectPath = APP, isNew = true, options = {}, shell = '/bin/zsh', graph, extra = {} } = {}) {
  const plan = rig.tools.plan({ launchId, projectPath, isNew, options, shell, graph });
  if (plan.error) return { plan };
  const session = liveSession(projectPath, { pendingLaunch: isNew ? { tag: launchId } : null, ...extra });
  rig.sessions.set(key, session);
  const waited = rig.tools.started(key, session, plan);
  return { plan, session, waited };
}

module.exports = { HOME, APP, GONE, settle, fakeTimers, liveSession, makeRig, launch };
