// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The app around opencode-tools.ts, faked, for test/opencode-tools*.test.js.
const srcPaths = require('../../testing/paths');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { createOpencodeTools } = require(srcPaths.file('opencode-tools'));

const HOME = '/Users/demo';
const APP = '/Users/demo/app';
const STATE_HOME = '/Users/demo/.local/state'; // the app's own idea of where the service is registered
const settle = async () => {
  for (let i = 0; i < 30; i++) await new Promise((resolve) => setImmediate(resolve));
};

function fakeTimers() {
  let now = 0;
  const pending = new Set();
  return {
    now: () => now,
    setTimeout(fn, ms) {
      const timer = { at: now + ms, fn };
      pending.add(timer);
      return timer;
    },
    clearTimeout(timer) {
      pending.delete(timer);
    },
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
const liveSession = (projectPath = APP, extra = {}) => ({
  projectPath,
  runtime: 'opencode',
  exited: false,
  pty: {
    relabel(labels) {
      this.labels = { ...this.labels, ...labels };
    },
  },
  ...extra,
});

/** `texts` has the OpenCode ids whose text the app wrote, as the database keeps them (db.js opencodeText). */
function makeTools(t, { settings = {}, platform = 'darwin', support = 'yes', folders = {}, discovered = () => true, texts = new Set(), answer = null, version = '2.4.3', reason = 'missing', registered = discovered, hangs = null, moreInstructions } = {}) {
  const dataDir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'oc-tools-')));
  t.after(() => fs.rmSync(dataDir, { recursive: true, force: true }));
  const events = [];
  const record = [];
  const hosts = [];
  const services = [];
  const sessions = new Map();
  const prepared = [];
  const log = { lines: [] };
  for (const level of ['info', 'warn', 'error', 'debug']) log[level] = (...args) => log.lines.push(args.map(String).join(' '));
  const timers = fakeTimers();
  const isReady = new Map(); // folder → a promise ready() resolves with, else true at once
  const graphs = []; // the code graph of each service (opencode-graph.js), with what it was asked
  const tools = createOpencodeTools({
    dataDir,
    home: HOME,
    env: {},
    platform,
    timers,
    log,
    hasRegistration: () => registered(),
    ...(moreInstructions && { moreInstructions }),
    texts: { has: (id) => texts.has(id), set: (id, written) => (written ? texts.add(id) : texts.delete(id)) },
    harness: () => ({
      parentSessionId: (id) => ({ ses_child: 'ses_a' })[id] ?? null,
      sessionFolder: (id) => folders[id] ?? APP,
    }),
    handleRpc: async () => null,
    checkCaller: (id) => ({ ok: true, callerId: id }),
    settingsFor: (folder) => ({ agentSessions: settings[folder] ?? true }),
    sessions,
    emit: (...event) => events.push(event),
    realpath: (folder) => (folder.endsWith('-link') ? folder.slice(0, -5) : folder),
    makeService({ stateHome }) {
      const service = {
        stateHome,
        discoveries: 0,
        async discover({ signal } = {}) {
          service.discoveries += 1;
          if (hangs?.discover)
            return new Promise((resolve) => {
              signal?.addEventListener('abort', () => resolve({ ok: false, reason: 'unreachable' }));
            });
          return discovered() ? { ok: true, id: 'svc', version } : { ok: false, reason };
        },
        async supportsClientMcp() {
          return support;
        },
        async request(method, apiPath, { directory, body, signal } = {}) {
          record.push([method, apiPath, directory, body?.value ?? null]);
          if (signal?.aborted) return { status: 0, body: null };
          return answer?.(method, apiPath, { directory, body, signal }) ?? { status: 204, body: null };
        },
      };
      services.push(service);
      return service;
    },
    makeHost({ service, callerOf, name }) {
      const host = {
        service,
        callerOf,
        name,
        held: new Map(),
        retain(folder, holder) {
          const real = folder.endsWith('-link') ? folder.slice(0, -5) : folder;
          record.push(['retain', real]);
          host.held.set(`${real} ${holder}`, true);
          return real;
        },
        release(folder, holder) {
          record.push(['release', folder]);
          host.held.delete(`${folder} ${holder}`);
        },
        ready: (folder) => isReady.get(folder) ?? Promise.resolve(support === 'yes'),
        serverName: () => name,
        close() {
          record.push(['close']);
        },
      };
      hosts.push(host);
      return host;
    },
    makeGraph({ service, registered }) {
      const graph = {
        service,
        registered,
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
      graphs.push(graph);
      return graph;
    },
    prepare(input, deps) {
      const entry = { input, deps, result: null };
      entry.done = new Promise((resolve) => {
        entry.finish = resolve;
      });
      prepared.push(entry);
      return entry.done;
    },
  });
  return { tools, dataDir, events, record, hosts, services, sessions, prepared, log, timers, isReady, texts, graphs };
}

/** What open-terminal does for an OpenCode session: plan, start, then register it. */
function launch(made, { key = 'temp-1', launchId = 'ses_new', projectPath = APP, isNew = true, options = {}, shell = '/bin/zsh', choice, graph } = {}) {
  const plan = made.tools.plan({ launchId, projectPath, isNew, options, shell, choice, graph });
  if (plan.error) return { plan };
  // As open-terminal has it: a new session waits for OpenCode's row.
  const session = liveSession(projectPath, { pendingLaunch: isNew ? { tag: launchId } : null });
  made.sessions.set(key, session);
  const waited = made.tools.started(key, session, plan);
  return { plan, session, waited };
}

// --- Model and effort, states and stops (design 5c) ---

const modelInfo = (providerID, id, variants = []) => ({
  id,
  modelID: id,
  providerID,
  name: id,
  variants: variants.map((variant) => ({ id: variant })),
  status: 'active',
  enabled: true,
});

/** The answer to what is asked of one session, or null for any other route. */
function sessionAnswer({ world, method, at, directory }) {
  let match = /^\/api\/session\/(ses_\w+)$/.exec(at);
  if (match && method === 'GET') {
    const parentID = world.parents[match[1]];
    return { status: 200, body: { data: { id: match[1], ...(parentID && { parentID }), projectID: 'prj_demo', location: { directory } } } };
  }
  match = /^\/api\/session\/(ses_\w+)\/interrupt$/.exec(at);
  if (match && method === 'POST') return { status: 200, body: { interrupted: world.active.delete(match[1]) } };
  return null;
}

/** OpenCode's answers, in the shapes of opencode-sessions.test.js, over `world`, which changes as OpenCode would. Every session is in one folder. */
function opencodeAnswers(world) {
  return (method, apiPath, { directory }) => {
    const url = new URL(apiPath, 'http://service');
    const at = url.pathname;
    if (world.down) return { status: 0, body: null };
    if (method === 'GET' && at === '/api/model') return { status: 200, body: { location: { directory }, data: world.models } };
    if (method === 'GET' && at === '/api/model/default') return { status: 200, body: { location: { directory }, data: world.models[0] ?? null } };
    if (method === 'GET' && at === '/api/session/active') {
      return { status: 200, body: { data: Object.fromEntries([...world.active].map((id) => [id, { type: 'running' }])) } };
    }
    const session = sessionAnswer({ world, method, at, directory });
    if (session) return session;
    if (method === 'GET' && (at === '/api/permission/request' || at === '/api/form')) return { status: 200, body: { location: { directory }, data: [] } };
    if (method === 'GET' && at === '/api/experimental/automation') return { status: 200, body: { data: world.automations } };
    return { status: 404, body: null };
  };
}

const openCodeWorld = (more = {}) => ({
  models: [modelInfo('fake', 'fake', ['low', 'high']), modelInfo('fake', 'fake2', ['deep'])],
  active: new Set(),
  parents: {},
  automations: [],
  ...more,
});

/** A promise's value, with the fake time moving meanwhile. */
async function meanwhile(made, promise, ms = 60_000) {
  await made.timers.advance(ms);
  return promise;
}

module.exports = { HOME, APP, STATE_HOME, settle, liveSession, makeTools, launch, opencodeAnswers, openCodeWorld, meanwhile };
