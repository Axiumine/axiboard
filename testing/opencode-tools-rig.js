// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A world for createOpencodeTools (src/main/opencode-tools.ts): the service, the host, the code graph, the launch
// preparation and the timers are fakes, and what each was asked is kept. The tests that reach the corners of that
// module share it (test/opencode-tools.coverage-2.test.js, -3).
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const srcPaths = require('./paths');

/** @type {import('./opencode-fakes').ToolsModule} */
const { createOpencodeTools } = require(srcPaths.file('opencode-tools'));

/** @typedef {import('./opencode-fakes').RigState} RigState */
/** @typedef {import('./opencode-fakes').Rig} Rig */
/** @typedef {import('./opencode-fakes').RigOptions} RigOptions */

const HOME = '/Users/demo';
const APP = '/Users/demo/app';
/** A folder that realpath cannot resolve. */
const GONE = '/Users/demo/gone/app';
const settle = async () => {
  for (let i = 0; i < 30; i++) await new Promise((resolve) => setImmediate(resolve));
};

function fakeTimers() {
  let now = 0;
  /** @type {Set<import('./opencode-fakes').FakeTimer>} */
  const pending = new Set();
  return {
    pending,
    now: () => now,
    setTimeout(/** @type {() => void} */ fn, /** @type {number} */ ms) {
      const timer = { at: now + ms, fn };
      pending.add(timer);
      return timer;
    },
    clearTimeout(/** @type {import('./opencode-fakes').FakeTimer} */ timer) {
      pending.delete(timer);
    },
    async advance(/** @type {number} */ ms) {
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
const liveSession = (projectPath = APP, /** @type {Partial<import('./opencode-fakes').ToolsSession>} */ extra = {}) => ({ projectPath, runtime: 'opencode', exited: false, pty: { relabel() {} }, ...extra });

function serviceMaker(/** @type {RigState} */ rig, /** @type {{ discovered: () => boolean, support: string, version: string, answer: import('./opencode-fakes').Answer | null }} */ { discovered, support, version, answer }) {
  return (/** @type {{ stateHome: string }} */ { stateHome }) => {
    /** @type {import('./opencode-fakes').FakeService} */
    const service = {
      stateHome,
      async discover() {
        return discovered() ? { ok: true, id: 'svc', version } : { ok: false, reason: 'missing' };
      },
      async supportsClientMcp() {
        return support;
      },
      async request(method, apiPath, { directory, body } = {}) {
        rig.record.push([method, apiPath, directory, body?.value ?? null]);
        return answer?.(method, apiPath, { directory, body }) ?? { status: 204, body: null };
      },
    };
    rig.services.push(service);
    return service;
  };
}

function hostMaker(/** @type {RigState} */ rig, /** @type {{ support: string, retained: NonNullable<RigOptions['retained']>, serverNameOf: NonNullable<RigOptions['serverNameOf']> }} */ { support, retained, serverNameOf }) {
  return (/** @type {import('./opencode-fakes').HostInput} */ { service, callerOf, name }) => {
    /** @type {import('./opencode-fakes').FakeHost} */
    const host = {
      service,
      callerOf,
      name,
      retain(folder) {
        rig.record.push(['retain', folder]);
        return retained(folder);
      },
      release(folder) {
        rig.record.push(['release', folder]);
      },
      ready: (folder) => rig.isReady.get(folder) ?? Promise.resolve(support === 'yes'),
      serverName: (folder) => serverNameOf(folder, name),
      close() {
        rig.record.push(['close']);
      },
    };
    rig.hosts.push(host);
    return host;
  };
}

function graphMaker(/** @type {RigState} */ rig) {
  return (/** @type {{ service: unknown }} */ { service }) => {
    /** @type {import('./opencode-fakes').FakeGraph} */
    const graph = {
      service,
      calls: [],
      ensure(folder, server) {
        graph.calls.push(['ensure', folder, server]);
        return Promise.resolve('added');
      },
      release(folder) {
        graph.calls.push(['release', folder]);
      },
      remove(folder) {
        graph.calls.push(['remove', folder]);
        return Promise.resolve(true);
      },
      close() {
        graph.calls.push(['close']);
      },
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
function makeRig(/** @type {import('node:test').TestContext} */ t, /** @type {RigOptions} */ options = {}) {
  const {
    env = {},
    settings = {},
    platform = 'darwin',
    support = 'yes',
    discovered = () => true,
    version = '2.4.3',
    answer = null,
    texts = new Set(),
    retained = (folder) => folder,
    serverNameOf = (folder, name) => name,
    folders = {},
    realpath = (folder) => {
      if (folder.includes('/gone/')) throw new Error('ENOENT');
      return folder;
    },
  } = options;
  const dataDir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'oc-tools-rig-')));
  t.after(() => fs.rmSync(dataDir, { recursive: true, force: true }));
  /** @type {string[]} */
  const lines = [];
  const say = (/** @type {unknown[]} */ ...args) => {
    lines.push(args.map(String).join(' '));
  };
  /** @type {RigState} */
  const rig = {
    dataDir,
    record: [],
    hosts: [],
    services: [],
    graphs: [],
    prepared: [],
    sessions: new Map(),
    texts,
    isReady: new Map(),
    events: [],
    log: { lines, info: say, warn: say, error: say, debug: say },
    timers: fakeTimers(),
    settings,
    moves: folders,
  };
  const tools = createOpencodeTools({
    dataDir,
    home: HOME,
    env,
    platform,
    timers: rig.timers,
    log: rig.log,
    realpath,
    sessions: rig.sessions,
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
      /** @type {import('./opencode-fakes').Prepared} */
      const entry = { input, deps };
      /** @type {Promise<unknown>} */
      const done = new Promise((resolve) => {
        entry.finish = resolve;
      });
      entry.done = done;
      rig.prepared.push(entry);
      return done;
    },
  });
  return Object.assign(rig, { tools });
}

/** What open-terminal does: plan, start, register. */
function launch(/** @type {Rig} */ rig, /** @type {import('./opencode-fakes').LaunchSpec} */ { key = 'temp-1', launchId = 'ses_new', projectPath = APP, isNew = true, options = {}, shell = '/bin/zsh', graph, extra = {} } = {}) {
  const plan = rig.tools.plan({ launchId, projectPath, isNew, options, shell, graph });
  if ('error' in plan) return { plan };
  const session = liveSession(projectPath, { pendingLaunch: isNew ? { tag: launchId } : null, ...extra });
  rig.sessions.set(key, session);
  const waited = rig.tools.started(key, session, plan);
  return { plan, session, waited };
}

module.exports = { HOME, APP, GONE, settle, fakeTimers, liveSession, makeRig, launch };
