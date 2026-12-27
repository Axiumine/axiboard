// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';
// Starts src/main/main.ts the way the app does, under Electron run as Node (the
// database is built for Electron's ABI), with a fake `electron` and fakes for
// what would reach outside the test: the log file, node-pty, the updater, the
// code-graph program, herdr-core, the phone server, the MCP servers. Every other
// module is the real one, over a data folder and a home folder made for the
// run. Timers are captured, not started: a test fires the one it wants.
//
// What main hands to the modules it wires (their create*/register/init/on*
// calls, with the options) is recorded in `calls`, so a test calls the
// callbacks main wrote and reads what they do.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createElectron } = require('./electron-fake');
const { createFakes } = require('./module-fakes');

const ROOT = path.resolve(__dirname, '..', '..');
const SRC_MAIN = path.join(ROOT, 'src', 'main');
const MAIN = path.join(SRC_MAIN, 'main.ts');
/** @returns {value is Record<string, unknown>} an object or a function, whose properties can be read. @param {unknown} value */
function isRecord(value) {
  return (typeof value === 'object' && value !== null) || typeof value === 'function';
}

/** @returns {value is unknown[]} @param {unknown} value */
function isList(value) {
  return Array.isArray(value);
}

/** @returns {value is (...args: unknown[]) => unknown} @param {unknown} value */
function isFunction(value) {
  return typeof value === 'function';
}

/** @returns {value is import('./types').ModuleLoader} @param {unknown} value */
function isLoader(value) {
  return isRecord(value) && isFunction(value._load) && isFunction(value._resolveFilename) && isRecord(value._extensions);
}

/** Node's module loader, with the internals this hooks. */
function moduleLoader() {
  /** @type {unknown} */
  const loader = require('module');
  if (!isLoader(loader)) throw new Error('this Node has no module loader to hook');
  return loader;
}
const Module = moduleLoader();

/**
 * `value`, which a test expects to be there.
 * @template T
 * @param {T} value
 * @param {string} [what]
 */
function need(value, what = 'a value') {
  if (value === undefined || value === null) throw new Error(`expected ${what}`);
  return value;
}

/**
 * The last item of a list that has one.
 * @template T
 * @param {readonly T[]} list
 * @returns {T}
 */
function last(list) {
  return need(list.at(-1), 'a last item');
}

/** `value` as an object whose properties can be read. */
function record(/** @type {unknown} */ value) {
  if (!isRecord(value)) throw new Error(`expected an object, not ${String(value)}`);
  return value;
}

/** `value` as a list. */
function list(/** @type {unknown} */ value) {
  if (!isList(value)) throw new Error(`expected a list, not ${String(value)}`);
  return value;
}

/**
 * @returns {value is T & { [P in K]-?: NonNullable<T[P]> }} true when every one of `keys` is there
 * @template {object} T
 * @template {keyof T} K
 * @param {T} value
 * @param {K[]} keys
 */
function isHaving(value, keys) {
  return keys.every((key) => value[key] !== undefined && value[key] !== null);
}

/**
 * `value`, with the parts a test expects to be there.
 * @template {object} T
 * @template {keyof T} K
 * @param {T} value
 * @param {K[]} keys
 */
function having(value, ...keys) {
  if (!isHaving(value, keys)) throw new Error(`expected ${keys.map(String).join(', ')}`);
  return value;
}

// What of the modules main wires is recorded: factories, registrations and the hooks it adds.
const SPIED_NAMES = new Set(['register', 'init']);
const SPIED_PREFIX = /^(?:create|register|add|on|apply)[A-Z]\w*$/;
const isSpied = (/** @type {string} */ name) => SPIED_NAMES.has(name) || SPIED_PREFIX.test(name);

// The modules main.ts requires that create other modules' parts themselves (main.ts passes them its state).
const REWIRED = [
  'app/session-alert-wiring',
  'app/session-control-wiring',
  'app/session-tools-server',
  'ipc/attachments',
  'app/main-window',
  'app/app-menu',
  'app/lsp-wiring',
  'app/app-ipc-wiring',
  'app/files-wiring',
  'app/opened-files-state',
  'app/own-windows',
  'app/page-tools-wiring',
  'app/window-keeping',
  'app/phone-files',
  'app/phone-methods',
  'app/cli-tools-wiring',
  'app/data-boot',
  'app/folder-trust',
  'app/guarded',
  'app/projects-ipc-wiring',
  'app/repo-wiring',
  'app/knowledge-wiring',
  'app/process-usage-wiring',
  'app/claude-accounts-wiring',
  'app/settings-wiring',
  'app/window-boot',
  'app/activity-sweeps',
  'app/alerts-boot',
  'app/session-pty-boot',
  'app/launch-boot',
  'app/session-boot',
  'app/watch-boot',
  'app/lifecycle-boot',
  'app/voice-boot',
  'app/remote-boot',
  'app/files-boot',
  'app/owned-session',
];

/** @type {import('./types').World} */
const world = { prepared: false, current: null, load: null, root: '', timers: [] };

/** The folders of the run, the loader of the sources and the timers: once per process. */
function prepare() {
  if (world.prepared) return;
  world.prepared = true;
  const esbuild = require('esbuild');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-main-'));
  world.root = root;
  process.env.AXIBOARD_DATA_DIR = path.join(root, 'data');
  process.env.HOME = path.join(root, 'home');
  process.env.USERPROFILE = process.env.HOME;
  delete process.env.CLAUDE_CONFIG_DIR;
  fs.mkdirSync(process.env.HOME, { recursive: true });
  fs.mkdirSync(path.join(root, 'tmp'), { recursive: true });
  process.on('exit', () => {
    try {
      fs.rmSync(root, { recursive: true, force: true });
    } catch {
      /* the folder is gone already */
    }
  });
  // tsx would read some of the sources as ES modules and break a require cycle: every source is compiled to CommonJS, as the build does.
  /** @type {import('./types').ModuleLoader['_extensions'][string]} */
  const compile = (mod, filename) => {
    const { code } = esbuild.transformSync(fs.readFileSync(filename, 'utf8'), {
      loader: filename.endsWith('x') ? 'tsx' : 'ts',
      format: 'cjs',
      sourcefile: filename,
      sourcemap: 'inline',
      target: 'node24',
      jsx: 'automatic',
    });
    mod._compile(code, filename);
  };
  Module._extensions['.ts'] = compile;
  Module._extensions['.tsx'] = compile;
  installLoadHook();
  installTimers();
}

/** Timers main and its modules ask for are kept: nothing runs until a test fires it. */
function installTimers() {
  const handle = (/** @type {import('./types').TimerEntry} */ entry) => ({
    unref() {
      entry.unref = true;
      return this;
    },
    ref() {
      return this;
    },
    hasRef() {
      return !entry.unref;
    },
    refresh() {},
    [Symbol.toPrimitive]() {
      return entry.id;
    },
  });
  const add =
    (/** @type {boolean} */ repeat) =>
    (/** @type {(...args: unknown[]) => unknown} */ fn, ms = 0, /** @type {unknown[]} */ ...args) => {
      const entry = { id: world.timers.length + 1, fn: () => fn(...args), ms, repeat, cleared: false, unref: false };
      world.timers.push(entry);
      return handle(entry);
    };
  const clear = (/** @type {unknown} */ timer) => {
    const entry = world.timers.find((t) => t.id === Number(timer));
    if (entry) entry.cleared = true;
  };
  world.timers = [];
  Object.assign(globalThis, { setTimeout: add(false), setInterval: add(true), clearTimeout: clear, clearInterval: clear });
}

function keyOf(/** @type {string} */ filename) {
  if (!filename.startsWith(SRC_MAIN + path.sep) || filename === MAIN) return null;
  return path.relative(SRC_MAIN, filename).replace(/\.tsx?$/, '');
}

/** Hands back what a module exports, patched and recorded where the test asks. */
function installLoadHook() {
  const original = Module._load;
  world.load = original;
  Module._load = function load(request, parent, isMain) {
    const ctx = world.current;
    if (ctx && Object.hasOwn(ctx.leaf, request)) return ctx.leaf[request];
    const exports = original.call(this, request, parent, isMain);
    if (!ctx || !parent || !request.startsWith('.')) return exports;
    const key = keyOf(Module._resolveFilename(request, parent));
    if (!key || !isRecord(exports)) return exports;
    const { wrapped, functions } = ctx.cache;
    if (!wrapped.has(exports)) wrapped.set(exports, spy(ctx, key, ctx.patches[key] ? ctx.patches[key](exports) : exports, functions));
    return wrapped.get(exports);
  };
}

/**
 * The exports of a module, with its create, register, init and on calls recorded and the test's stubs in place.
 * @param {import('./types').Ctx} ctx
 * @param {string} key
 * @param {object} exports
 * @param {import('./types').Ctx['cache']['functions']} functions
 */
function spy(ctx, key, exports, functions) {
  return new Proxy(exports, {
    get(target, name) {
      const stubbed = `${key}.${String(name)}`;
      if (Object.hasOwn(ctx.stubs, stubbed)) return ctx.stubs[stubbed];
      /** @type {unknown} */
      const value = Reflect.get(target, name);
      if (typeof name !== 'string' || !isFunction(value) || !isSpied(name)) return value;
      if (!functions.has(value)) {
        /** @this {unknown} */
        const recording = function recorded(/** @type {unknown[]} */ ...args) {
          /** @type {import('./types').WiredCall} */
          const entry = { key, name, args, result: undefined };
          ctx.calls.push(entry);
          entry.result = Reflect.apply(value, this, args);
          return entry.result;
        };
        functions.set(value, recording);
      }
      return functions.get(value);
    },
  });
}

/**
 * @returns {call is import('./types').WiredAs<N, K>} a recorded call of `name` (of the module `key`, when given)
 * @template {string} N
 * @template {string} K
 * @param {unknown[] | import('./types').WiredCall} call
 * @param {N} name
 * @param {K} [key]
 */
function isWired(call, name, key) {
  return !Array.isArray(call) && call.name === name && (!key || call.key === key);
}

/**
 * @template {string} N
 * @template {string} K
 * @param {import('./types').Calls} calls
 * @param {N} name
 * @param {K} [key]
 */
function wiredCalls(calls, name, key) {
  /** @type {import('./types').WiredAs<N, K>[]} */
  const found = [];
  for (const call of calls) if (isWired(call, name, key)) found.push(call);
  return found;
}

/**
 * Start main.ts. `platform` and `packaged` are what the app runs on; `stubs` replace `<module>.<export>` (read
 * when main loads and at each call); `patches` change a module's exports;
 * `env` is set for the load; `before(ctx)` runs just before main.ts loads.
 * @param {import('./types').BootOptions} [options]
 */
async function bootMain(options = {}) {
  prepare();
  const { platform = process.platform, packaged = false, stubs = {}, patches = {}, env = {}, before, argv = [process.execPath] } = options;
  world.timers.length = 0;
  /** @type {import('./types').Calls} */
  const calls = [];
  const fake = createElectron({ platform, packaged, userData: path.join(String(process.env.AXIBOARD_DATA_DIR), 'electron'), appPath: ROOT, calls });
  /** @type {import('./types').FakeHost} */
  const host = { electron: fake.electron, calls, logCalls: [], spawned: [] };
  const made = createFakes(host);
  /** @type {import('./types').Ctx} */
  const ctx = {
    ...fake,
    ...host,
    stubs: { 'session-cache.populateCacheViaWorker': () => {}, ...stubs },
    timers: world.timers,
    root: world.root,
    cache: { wrapped: new WeakMap(), functions: new WeakMap() },
    fakes: made.fakes,
    leaf: { ...made.leaf, ...(options.leaf || {}) },
    patches: { ...made.patches, ...patches },
    flush: async () => {
      await Promise.all(fake.readyRuns);
      for (let i = 0; i < 5; i++) await new Promise((resolve) => setImmediate(resolve));
    },
    until: async (done, what = 'the awaited change') => {
      const limit = Date.now() + 20000;
      while (!(await done())) {
        if (Date.now() > limit) throw new Error(`timed out waiting for ${what}`);
        await new Promise((resolve) => setImmediate(resolve));
      }
    },
    platformAs: async (name, run) => {
      const had = need(Object.getOwnPropertyDescriptor(process, 'platform'));
      Object.defineProperty(process, 'platform', { value: name, configurable: true });
      try {
        return await run();
      } finally {
        Object.defineProperty(process, 'platform', had);
      }
    },
    recorded: (name, key) => wiredCalls(ctx.calls, name, key),
    first: (name, key) => {
      const entry = ctx.recorded(name, key)[0];
      if (!entry) throw new Error(`main did not call ${[key, name].filter(Boolean).join('.')}`);
      return entry;
    },
    handler: (channel) => {
      /** @type {typeof import('../../src/main/ipc-registry')} */
      const registry = require(path.join(SRC_MAIN, 'ipc-registry.ts'));
      return need(registry.getHandler(channel), `a handler of ${channel}`);
    },
    invoke: (channel, ...args) => ctx.handler(channel).fn(null, ...args),
    fire: async (match) => {
      const timer = ctx.timers.filter((t) => !t.cleared && (typeof match === 'function' ? match(t) : t.ms === match)).at(-1);
      if (!timer) throw new Error(`no timer for ${String(match)}`);
      if (!timer.repeat) timer.cleared = true;
      return timer.fn();
    },
  };
  world.current = ctx;
  /** @type {(() => unknown)[]} */
  const restore = [];
  const setProcess = (/** @type {string} */ name, /** @type {unknown} */ value) => {
    const had = Object.getOwnPropertyDescriptor(process, name);
    Object.defineProperty(process, name, { value, configurable: true, writable: true, enumerable: true });
    restore.push(() => (had ? Object.defineProperty(process, name, had) : Reflect.deleteProperty(process, name)));
  };
  for (const [name, value] of Object.entries(env)) {
    const old = process.env[name];
    process.env[name] = value;
    restore.push(() => {
      if (old === undefined) delete process.env[name];
      else process.env[name] = old;
    });
  }
  setProcess('platform', platform);
  setProcess('argv', argv);
  if (packaged) setProcess('resourcesPath', path.join(world.root, 'resources'));
  if (before) before(ctx);
  delete require.cache[MAIN];
  // A module of main's own that calls what other modules export holds the recording of the run it was loaded in: loaded again, it records into this one.
  for (const key of REWIRED) delete require.cache[path.join(SRC_MAIN, `${key}.ts`)];
  try {
    require(MAIN);
    // The ready callback reads the platform too (the window is made there).
    await Promise.all(fake.readyRuns);
  } finally {
    for (const undo of restore.reverse()) undo();
  }
  await ctx.flush();
  return ctx;
}

/** A function each module `real()` is asked for exports: what tells it was loaded. */
const EXPORTED = { broadcast: 'emit', db: 'getSetting', 'harnesses/index': 'getHarness' };

/**
 * @returns {exports is import('./types').RealModules[K]} the exports of the module of `key`
 * @template {keyof import('./types').RealModules} K
 * @param {unknown} exports
 * @param {K} key
 */
function isReal(exports, key) {
  return isRecord(exports) && typeof exports[EXPORTED[key]] === 'function';
}

/**
 * The real exports of a module of src/main (by its path under it, without the extension), past the stubs and the recording.
 * @template {keyof import('./types').RealModules} K
 * @param {K} key
 */
function real(key) {
  const loaded = need(world.load, 'the loader').call(Module, path.join(SRC_MAIN, `${key}.ts`), module);
  if (!isReal(loaded, key)) throw new Error(`src/main/${key} does not export ${EXPORTED[key]}`);
  return loaded;
}

/** A new folder inside the run's own one, which goes with it when the run ends. */
function tmp(/** @type {string} */ name) {
  prepare();
  return fs.mkdtempSync(path.join(world.root, `${name}-`));
}

module.exports = { bootMain, prepare, real, tmp, need, last, record, list, having, isRecord, ROOT, SRC_MAIN, src: (/** @type {string[]} */ ...parts) => path.join(SRC_MAIN, ...parts), world };
