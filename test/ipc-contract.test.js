// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The preload's behaviour, before and after its port to TypeScript: the
// legacy preload (frozen in fixtures/preload-legacy.js) and the current one
// (src/preload, bundled as the app bundles it) run in node:vm with a fake
// electron. Every member is called with the same arguments and every event
// fired with the same payloads: the ipcRenderer calls, what the callbacks
// receive and the members' names and kinds must be the same. The one change
// allowed: every on* now returns a function that removes exactly the
// listener it added (5 did before).
// The channels and members are also kept as goldens
// (fixtures/ipc-channels.json, fixtures/preload-members.json).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const paths = require('../testing/paths');

const LEGACY = path.join(__dirname, 'fixtures', 'preload-legacy.js');
const CHANNELS_GOLDEN = path.join(__dirname, 'fixtures', 'ipc-channels.json');
const MEMBERS_GOLDEN = path.join(__dirname, 'fixtures', 'preload-members.json');

/** The current preload as one CommonJS file, the way build-main.mjs bundles it. */
function currentPreloadCode() {
  const entry = paths.file('src/preload/index.ts');
  if (/\.js$/.test(entry) || !fs.existsSync(entry)) return fs.readFileSync(paths.file('preload.js'), 'utf8');
  const esbuild = require('esbuild');
  const out = esbuild.buildSync({
    entryPoints: [entry],
    bundle: true,
    format: 'cjs',
    platform: 'node',
    target: 'node24',
    external: ['electron'],
    write: false,
    logLevel: 'silent',
  });
  return out.outputFiles[0].text;
}

const describe = (value) => {
  if (value === undefined) return 'undefined';
  if (typeof value === 'function') return '[fn]';
  if (value && value.__sentinel) return value.__sentinel;
  return JSON.stringify(value);
};

/** Runs a preload with a fake electron; returns the exposed api and the recorder. */
function load(code) {
  const log = [];
  const handlers = []; // { channel, handler }
  const indexOf = (handler) => handlers.findIndex((h) => h.handler === handler);
  const exposed = {};
  const ipcRenderer = {
    invoke: (channel, ...args) => {
      log.push(['invoke', channel, args.length, ...args.map(describe)]);
      return { __sentinel: `promise:${channel}` };
    },
    send: (channel, ...args) => {
      log.push(['send', channel, args.length, ...args.map(describe)]);
    },
    sendSync: (channel, ...args) => {
      log.push(['sendSync', channel, args.length, ...args.map(describe)]);
      return { __sentinel: `sync:${channel}` };
    },
    on: (channel, handler) => {
      handlers.push({ channel, handler });
      log.push(['on', channel, handlers.length - 1]);
      return ipcRenderer;
    },
    removeListener: (channel, handler) => {
      log.push(['removeListener', channel, indexOf(handler)]);
      return ipcRenderer;
    },
  };
  const electron = {
    contextBridge: {
      exposeInMainWorld: (key, api) => {
        exposed[key] = api;
      },
    },
    ipcRenderer,
    webUtils: {
      getPathForFile: (file) => {
        log.push(['getPathForFile', describe(file)]);
        return `path-of:${describe(file)}`;
      },
    },
  };
  const module = { exports: {} };
  const context = vm.createContext({
    require: (name) => {
      if (name === 'electron') return electron;
      throw new Error(`the preload may load only electron, not ${name}`);
    },
    module,
    exports: module.exports,
    process: { platform: 'test-platform' },
    console,
  });
  vm.runInContext(code, context, { filename: 'preload.js' });
  return { api: exposed.api, log, handlers, keys: Object.keys(exposed) };
}

/** Every callable member, by dotted name (licenseDocuments.list ...), sorted. */
function members(api, prefix = '') {
  const out = [];
  for (const key of Object.keys(api).sort()) {
    const value = api[key];
    if (typeof value === 'function') out.push([prefix + key, value]);
    else if (value && typeof value === 'object') out.push(...members(value, `${prefix}${key}.`));
  }
  return out;
}

function shape(api) {
  const out = {};
  for (const key of Object.keys(api).sort()) {
    const value = api[key];
    out[key] = value && typeof value === 'object' ? shape(value) : typeof value;
  }
  return out;
}

/**
 * Drives a preload: every member called with three argument lists, then every
 * listener fired twice; returns what main would have seen and what the
 * callbacks got, plus each member's returned value.
 */
function drive(preload) {
  const { api, log, handlers } = preload;
  const received = [];
  const returned = {};
  for (const [name, fn] of members(api)) {
    const callback = (...args) => {
      received.push([name, args.length, ...args.map(describe)]);
    };
    const calls = [[callback, 'a1', { k: 'a2' }, 3, true, null, 'a6', 'a7'], [], ['x0', 'x1']];
    returned[name] = [];
    for (const args of calls) {
      const before = log.length;
      let result;
      try {
        result = fn(...args);
      } catch (error) {
        result = { __sentinel: `throws:${error.message}` };
      }
      returned[name].push({ result, calls: log.slice(before) });
    }
  }
  const fired = [];
  handlers.forEach(({ channel, handler }, index) => {
    for (const payload of [['p1', { k: 'p2' }, 'p3'], []]) {
      const before = received.length;
      try {
        handler({ sender: 'event' }, ...payload);
      } catch (error) {
        received.push(['throws', error.message]);
      }
      fired.push([index, channel, payload.length, received.slice(before)]);
    }
  });
  return { log, fired, returned };
}

test('the preload exposes only api, with the same members, kinds and platform', () => {
  const legacy = load(fs.readFileSync(LEGACY, 'utf8'));
  const current = load(currentPreloadCode());
  assert.deepEqual(current.keys, ['api']);
  assert.deepEqual(shape(current.api), shape(legacy.api));
  assert.equal(current.api.platform, 'test-platform');
  assert.equal(legacy.api.platform, 'test-platform');
});

test('every member makes the same ipcRenderer calls, and every listener hands its callback the same arguments', () => {
  const legacy = drive(load(fs.readFileSync(LEGACY, 'utf8')));
  const current = drive(load(currentPreloadCode()));
  const strip = (returned) => Object.fromEntries(Object.entries(returned).map(([name, runs]) => [name, runs.map(({ calls }) => calls)]));
  assert.deepEqual(strip(current.returned), strip(legacy.returned));
  assert.deepEqual(current.fired, legacy.fired);
  // What each call gave back: the same, except an on* that gave nothing now gives its unsubscribe.
  for (const [name, runs] of Object.entries(legacy.returned)) {
    runs.forEach(({ result }, i) => {
      const now = current.returned[name][i].result;
      if (result === undefined && typeof now === 'function') assert.match(name, /(^|\.)on[A-Z]/, `${name} returns a function only as an on* unsubscribe`);
      else assert.equal(describe(now), describe(result), `${name} call ${i}`);
    });
  }
});

test('every on* returns an unsubscribe that removes exactly the listener it added', () => {
  const preload = load(currentPreloadCode());
  const subscribers = members(preload.api).filter(([name]) => /(^|\.)on[A-Z]/.test(name));
  assert.ok(subscribers.length >= 45, `${subscribers.length} on* members`);
  for (const [name, on] of subscribers) {
    const added = preload.handlers.length;
    const off = on(() => {});
    assert.equal(typeof off, 'function', `${name} returns an unsubscribe`);
    assert.equal(preload.handlers.length, added + 1, `${name} adds one listener`);
    const before = preload.log.length;
    off();
    assert.deepEqual(preload.log.slice(before), [['removeListener', preload.handlers[added].channel, added]], name);
  }
});

test('goldens: the channels by member and the members by kind', () => {
  const { returned } = drive(load(currentPreloadCode()));
  const channels = {};
  for (const [name, runs] of Object.entries(returned)) {
    const call = runs[0].calls.find(([kind]) => kind !== 'removeListener');
    channels[name] = call ? `${call[0]} ${call[1]}` : 'none';
  }
  const current = load(currentPreloadCode());
  const membersShape = shape(current.api);
  if (process.env.UPDATE_GOLDENS === '1' || !fs.existsSync(CHANNELS_GOLDEN)) fs.writeFileSync(CHANNELS_GOLDEN, JSON.stringify(channels, null, 2) + '\n');
  if (process.env.UPDATE_GOLDENS === '1' || !fs.existsSync(MEMBERS_GOLDEN)) fs.writeFileSync(MEMBERS_GOLDEN, JSON.stringify(membersShape, null, 2) + '\n');
  assert.deepEqual(channels, JSON.parse(fs.readFileSync(CHANNELS_GOLDEN, 'utf8')));
  assert.deepEqual(membersShape, JSON.parse(fs.readFileSync(MEMBERS_GOLDEN, 'utf8')));
});

test("handle() registers an invoke member's handler on its channel", () => {
  const { handle } = require(paths.file('src/common/ipc/handle.ts'));
  const { API_TABLE } = require(paths.file('src/common/ipc/api-table.ts'));
  const registered = [];
  const ipcMain = { handle: (channel, listener) => registered.push([channel, listener]) };
  const listener = (_event, filename) => `read ${filename}`;
  handle(ipcMain, 'readPlan', listener);
  assert.deepEqual(registered, [['read-plan', listener]]);
  assert.equal(API_TABLE.readPlan.channel, 'read-plan');
});
