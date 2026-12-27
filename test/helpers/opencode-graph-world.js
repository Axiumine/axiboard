// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What opencode-graph.test.js and opencode-graph-removal.test.js share.

const srcPaths = require('../../testing/paths');

const { createOpencodeGraph, CHECK_EVERY_MS, WATCH_EVERY_MS, FIRST_LOAD_MS } = require(srcPaths.file('opencode-graph'));

const APP = '/Users/demo/app';
const LINK = '/Users/demo/app-link'; // a link to APP
const NAME = 'codebase-memory-mcp';
const SERVER = { name: NAME, config: { type: 'local', command: ['/opt/cbm/codebase-memory-mcp', '--tool-profile=scout'] } };
const settle = async () => {
  for (let i = 0; i < 30; i++) await new Promise((resolve) => setImmediate(resolve));
};

function fakeTimers() {
  let now = 0;
  const pending = new Set();
  return {
    pending,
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

/** What GET /api/mcp answers: the folder's configured servers, but not on its first load, and those PUT added. */
function listServers(service, directory, { configured, runtime }) {
  const data = [];
  if (!service.late.has(directory)) for (const [name, status] of configured) data.push({ name, status: { status }, integrationID: `mcp_${name}` });
  for (const [name, entry] of runtime) if (!configured.has(name)) data.push({ name, status: { status: entry.status } });
  return { status: 200, body: { location: { directory }, data } };
}

/** What GET /api/config answers: the user's layers, and the folder's own when it names servers. */
function configLayers(directory, configured) {
  const layers = [
    { type: 'document', path: '/Users/demo/.config/opencode/opencode.json', info: { $schema: 'https://opencode.ai/config.json', model: { providerID: 'fake', model: 'fake' } } },
    { type: 'directory', path: '/Users/demo/.config/opencode' },
  ];
  if (configured.size) layers.push({ type: 'document', path: `${directory}/opencode.json`, info: { mcp: { servers: Object.fromEntries([...configured.keys()].map((name) => [name, { type: 'local', command: ['/x/theirs'] }])) } } });
  return { status: 200, body: layers };
}

/**
 * The shared service: `configured` are the servers of the user's own
 * configuration by folder (listed by /api/mcp, named by /api/config), `runtime`
 * what PUT added. A restart gives it a new id and loses `runtime`.
 */
function fakeService({ version = '2.4.3' } = {}) {
  let restarts = 0;
  const service = {
    id: 'svc-1',
    version,
    isUp: true,
    requests: [],
    configured: new Map(), // folder → Map(name → status)
    late: new Set(), // folders loaded for the first time: /api/mcp does not list their configured servers yet
    runtime: new Map(), // folder → Map(name → { config, status })
    statusAfterPut: 'connected',
    answer: null, // (method, path, directory) → an answer of its own, or undefined
    async discover() {
      return service.isUp ? { ok: true, id: service.id, version: service.version, url: 'http://127.0.0.1:4096' } : { ok: false, reason: 'missing' };
    },
    async request(method, apiPath, { directory, body } = {}) {
      service.requests.push([method, apiPath, directory, body ?? null]);
      if (!service.isUp) return { status: 0, body: null };
      const own = service.answer?.(method, apiPath, directory);
      if (own !== undefined) return own;
      const configured = service.configured.get(directory) ?? new Map();
      const runtime = service.runtime.get(directory) ?? new Map();
      if (method === 'GET' && apiPath === '/api/mcp') return listServers(service, directory, { configured, runtime });
      if (method === 'GET' && apiPath === '/api/config') return configLayers(directory, configured);
      if (apiPath === `/api/experimental/mcp/${NAME}` && method === 'PUT') {
        // OpenCode replaces a server of that name: this is what must never happen to the user's.
        if (!service.runtime.has(directory)) service.runtime.set(directory, new Map());
        service.runtime.get(directory).set(NAME, { config: body.config, status: service.statusAfterPut });
        return { status: 204, body: null };
      }
      if (apiPath === `/api/experimental/mcp/${NAME}` && method === 'DELETE') {
        runtime.delete(NAME);
        configured.delete(NAME); // DELETE hides a configured server of that name too, until a restart
        return { status: 204, body: null };
      }
      return { status: 404, body: null };
    },
    restart() {
      restarts += 1;
      service.id = `svc-${restarts + 1}`;
      service.runtime.clear();
    },
    of: (method) => service.requests.filter(([m, apiPath]) => m === method && apiPath.startsWith('/api/experimental/mcp/')),
  };
  return service;
}

function makeGraph({ service = fakeService(), registered = () => false } = {}) {
  const timers = fakeTimers();
  const log = { lines: [] };
  for (const level of ['info', 'warn', 'error', 'debug']) log[level] = (...args) => log.lines.push(args.map(String).join(' '));
  const isRegistered = { now: registered };
  const graph = createOpencodeGraph({
    service,
    timers,
    log,
    registered: (folder) => isRegistered.now(folder),
    realpath: (folder) => {
      if (folder === LINK) return APP;
      if (folder.includes('gone')) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
      return folder;
    },
  });
  return { graph, service, timers, log, isRegistered };
}

/** ensure() of a folder named for the first time in its service, which is asked again FIRST_LOAD_MS later. */
async function ensured({ graph, timers }, folder, server = SERVER) {
  const result = graph.ensure(folder, server);
  await timers.advance(FIRST_LOAD_MS);
  return result;
}

module.exports = { FIRST_LOAD_MS, WATCH_EVERY_MS, CHECK_EVERY_MS, APP, LINK, NAME, SERVER, settle, fakeService, makeGraph, ensured };
