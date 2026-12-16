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
const Module = require('module');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createElectron } = require('./electron-fake');
const { createFakes } = require('./module-fakes');

const ROOT = path.resolve(__dirname, '..', '..');
const SRC_MAIN = path.join(ROOT, 'src', 'main');
const MAIN = path.join(SRC_MAIN, 'main.ts');
// What of the modules main wires is recorded: factories, registrations and the hooks it adds.
const SPIED_NAMES = new Set(['register', 'init']);
const SPIED_PREFIX = /^(?:create|register|add|on|apply)[A-Z]\w*$/;
const isSpied = (name) => SPIED_NAMES.has(name) || SPIED_PREFIX.test(name);

// The modules main.ts requires that create other modules' parts themselves (main.ts passes them its state).
const REWIRED = ['app/session-alert-wiring'];

const world = { prepared: false, current: null, load: null };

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
  process.on('exit', () => { try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* the folder is gone already */ } });
  // tsx would read some of the sources as ES modules and break a require cycle: every source is compiled to CommonJS, as the build does.
  const compile = (mod, filename) => {
    const { code } = esbuild.transformSync(fs.readFileSync(filename, 'utf8'), {
      loader: filename.endsWith('x') ? 'tsx' : 'ts', format: 'cjs', sourcefile: filename, sourcemap: 'inline', target: 'node24', jsx: 'automatic',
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
  const handle = (entry) => ({
    unref() { entry.unref = true; return this; }, ref() { return this; }, hasRef() { return !entry.unref; }, refresh() {}, [Symbol.toPrimitive]() { return entry.id; },
  });
  const add = (repeat) => (fn, ms = 0, ...args) => {
    const entry = { id: world.timers.length + 1, fn: () => fn(...args), ms, repeat, cleared: false, unref: false };
    world.timers.push(entry);
    return handle(entry);
  };
  const clear = (timer) => {
    const entry = world.timers.find((t) => t.id === Number(timer));
    if (entry) entry.cleared = true;
  };
  world.timers = [];
  globalThis.setTimeout = add(false);
  globalThis.setInterval = add(true);
  globalThis.clearTimeout = clear;
  globalThis.clearInterval = clear;
}

function keyOf(filename) {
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
    if (!key) return exports;
    const { wrapped, functions } = ctx.cache;
    if (!wrapped.has(exports)) wrapped.set(exports, spy(ctx, key, ctx.patches[key] ? ctx.patches[key](exports) : exports, functions));
    return wrapped.get(exports);
  };
}

/** The exports of a module, with its create, register, init and on calls recorded and the test's stubs in place. */
function spy(ctx, key, exports, functions) {
  return new Proxy(exports, {
    get(target, name) {
      const stubbed = `${key}.${String(name)}`;
      if (Object.hasOwn(ctx.stubs, stubbed)) return ctx.stubs[stubbed];
      const value = Reflect.get(target, name);
      if (typeof name !== 'string' || typeof value !== 'function' || !isSpied(name)) return value;
      if (!functions.has(value)) {
        functions.set(value, function recorded(...args) {
          const entry = { key, name, args, result: undefined };
          ctx.calls.push(entry);
          entry.result = Reflect.apply(value, this, args);
          return entry.result;
        });
      }
      return functions.get(value);
    },
  });
}

/**
 * Start main.ts. `platform` and `packaged` are what the app runs on; `lock` is
 * the single-instance lock's answer; `stubs` replace `<module>.<export>` (read
 * when main loads and at each call); `patches` change a module's exports;
 * `env` is set for the load; `before(ctx)` runs just before main.ts loads.
 */
async function bootMain(options = {}) {
  prepare();
  const { platform = process.platform, packaged = false, lock = true, stubs = {}, patches = {}, env = {}, before, argv = [process.execPath] } = options;
  world.timers.length = 0;
  const calls = [];
  const fake = createElectron({ platform, packaged, lock, userData: path.join(process.env.AXIBOARD_DATA_DIR, 'electron'), appPath: ROOT, calls });
  const ctx = { ...fake, stubs: { 'session-cache.populateCacheViaWorker': () => {}, ...stubs }, calls, timers: world.timers, root: world.root, logCalls: [], spawned: [], leaf: {}, patches: {}, cache: { wrapped: new WeakMap(), functions: new WeakMap() } };
  const made = createFakes(ctx);
  ctx.fakes = made.fakes;
  ctx.leaf = { ...made.leaf, ...(options.leaf || {}) };
  ctx.patches = { ...made.patches, ...patches };
  world.current = ctx;
  const restore = [];
  const setProcess = (name, value) => {
    const had = Object.getOwnPropertyDescriptor(process, name);
    Object.defineProperty(process, name, { value, configurable: true, writable: true, enumerable: true });
    restore.push(() => (had ? Object.defineProperty(process, name, had) : delete process[name]));
  };
  for (const [name, value] of Object.entries(env)) { const old = process.env[name]; process.env[name] = value; restore.push(() => { if (old === undefined) delete process.env[name]; else process.env[name] = old; }); }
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
  ctx.flush = async () => { await Promise.all(fake.readyRuns); for (let i = 0; i < 5; i++) await new Promise((resolve) => setImmediate(resolve)); };
  ctx.until = async (done, what = 'the awaited change') => {
    const limit = Date.now() + 20000;
    while (!(await done())) {
      if (Date.now() > limit) throw new Error(`timed out waiting for ${what}`);
      await new Promise((resolve) => setImmediate(resolve));
    }
  };
  ctx.platformAs = async (name, run) => {
    const had = Object.getOwnPropertyDescriptor(process, 'platform');
    Object.defineProperty(process, 'platform', { value: name, configurable: true });
    try { return await run(); } finally { Object.defineProperty(process, 'platform', had); }
  };
  ctx.recorded = (name, key) => ctx.calls.filter((c) => c.name === name && (!key || c.key === key));
  ctx.first = (name, key) => {
    const entry = ctx.recorded(name, key)[0];
    if (!entry) throw new Error(`main did not call ${[key, name].filter(Boolean).join('.')}`);
    return entry;
  };
  ctx.handler = (channel) => require(path.join(SRC_MAIN, 'ipc-registry.ts')).getHandler(channel);
  ctx.invoke = (channel, ...args) => ctx.handler(channel).fn(null, ...args);
  ctx.fire = async (match) => {
    const timer = ctx.timers.filter((t) => !t.cleared && (typeof match === 'function' ? match(t) : t.ms === match)).at(-1);
    if (!timer) throw new Error(`no timer for ${String(match)}`);
    if (!timer.repeat) timer.cleared = true;
    return timer.fn();
  };
  await ctx.flush();
  return ctx;
}

/** The real exports of a module of src/main (by its path under it, without the extension), past the stubs and the recording. */
function real(key) {
  return world.load.call(Module, path.join(SRC_MAIN, `${key}.ts`), module);
}

/** A new folder inside the run's own one, which goes with it when the run ends. */
function tmp(name) {
  prepare();
  return fs.mkdtempSync(path.join(world.root, `${name}-`));
}

module.exports = { bootMain, prepare, real, tmp, ROOT, SRC_MAIN, src: (...parts) => path.join(SRC_MAIN, ...parts), world };
