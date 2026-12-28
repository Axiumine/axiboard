// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The shared modules (shared) give the same output for the same
// input, whatever form they take: the desktop's copies (public/*.js and
// remote-protocol.ts) required as CommonJS, the same copies run as classic
// scripts in a page (the globals each one sets), and the TypeScript sources.
// test/fixtures/shared-golden.json was written from the JavaScript modules
// before they became TypeScript. Write it again (only when a module's
// behaviour changes on purpose) with:
//
//   SHARED_GOLDEN_UPDATE=1 node --test test/shared-golden.test.js

process.env.TZ = 'UTC';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const GOLDEN = path.join(__dirname, 'fixtures', 'shared-golden.json');
const SHARED_SRC = path.join(__dirname, '../shared/src');
const paths = require('../testing/paths');

// The modules, in the order a page loads them (app-theme-data before
// app-themes, session-config, app-themes, settings-choices and settings-work
// before settings-model), with the desktop's copy of each.
const MODULES = [
  'app-theme-data',
  'app-themes',
  'session-config',
  'settings-choices',
  'settings-work',
  'settings-voice',
  'settings-model',
  'remote-protocol',
  'plan-parser',
  'snooze',
  'git-graph-layout',
  'git-diff-model',
  'text-search',
  'file-icons',
  'usage-chart',
  'file-selection',
  'git-change-actions',
  'star-tints',
  'donate',
  'knowledge-model',
  'actions-model',
  'repo-colors',
  'repo-selection',
  'action-icons',
  'pinned-order',
  'command-catalog-model',
  'env-files-model',
  'prompt-improver-model',
  'markdown-links',
  'terminal-links',
  'earlier-messages',
  'session-view-model',
];
const desktopCopy = (name) => (name === 'remote-protocol' ? paths.file('shared/src/remote-protocol.ts') : paths.file(`public/${name}.js`));

// Under Stryker (testing/stryker/) the code is rewritten: an anonymous function gets no name, and V8 quotes other source
// in the message of an error. Functions are then compared without their name, and errors by theirs alone.
const UNDER_STRYKER = Boolean(process.env.AXIBOARD_STRYKER_DIR);
const asRewritten = (key, value) => {
  if (key === 'throws' || key === 'rejects') return value.split(':')[0];
  return value?.$ === 'fn' ? { $: 'fn', length: value.length } : value;
};

// A context with a fixed clock and a seeded Math.random, so outputs that
// depend on them are the same on every run.
const FIXED_NOW = Date.UTC(2026, 0, 15, 10, 30, 0);
function makeContext(extra = {}) {
  const sandbox = {
    console,
    TextEncoder,
    TextDecoder,
    URL,
    URLSearchParams,
    structuredClone,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    queueMicrotask,
    ...extra,
  };
  const context = vm.createContext(sandbox);
  vm.runInContext(
    `
    (() => {
      const RealDate = Date;
      const NOW = ${FIXED_NOW};
      class FixedDate extends RealDate {
        constructor(...args) { if (args.length === 0) super(NOW); else super(...args); }
        static now() { return NOW; }
      }
      globalThis.Date = FixedDate;
      let seed = 42;
      Math.random = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
    })();
  `,
    context,
  );
  return context;
}

// Loads CommonJS files in a context: require('./x') finds its sibling x.js.
function cjsLoader(context, resolveFile) {
  const cache = new Map();
  function load(file) {
    if (cache.has(file)) return cache.get(file).exports;
    const module = { exports: {} };
    cache.set(file, module);
    const code = typeof resolveFile.code === 'function' ? resolveFile.code(file) : fs.readFileSync(file, 'utf8');
    // Not under `file`'s own name: for a TypeScript source, `code` is esbuild's output, which has no source map, so V8's
    // coverage of it would be laid over the lines of the TypeScript file and counted as its own.
    const fn = vm.runInContext(`(function (exports, require, module, __filename, __dirname) {${code}\n})`, context, { filename: `${file}#shared-golden` });
    const req = (spec) => {
      if (!spec.startsWith('./')) throw new Error(`unexpected require ${spec}`);
      return load(resolveFile(path.dirname(file), spec.slice(2)));
    };
    fn(module.exports, req, module, file, path.dirname(file));
    return module.exports;
  }
  return load;
}

// A JSON picture of any value (functions, regexps, typed arrays, -0, NaN,
// undefined and cycles included), objects in their own key order.
function picture(value, seen = new Set()) {
  if (value === undefined) return { $: 'undefined' };
  if (value === null) return null;
  const type = typeof value;
  if (type === 'function') return { $: 'fn', name: value.name, length: value.length };
  if (type === 'number') {
    if (Object.is(value, -0)) return { $: '-0' };
    if (!Number.isFinite(value)) return { $: 'num', v: String(value) };
    return value;
  }
  if (type === 'bigint') return { $: 'bigint', v: String(value) };
  if (type === 'symbol') return { $: 'symbol', v: String(value) };
  if (type !== 'object') return value;
  if (seen.has(value)) return { $: 'cycle' };
  const tag = Object.prototype.toString.call(value);
  if (tag === '[object RegExp]') return { $: 're', v: String(value), lastIndex: value.lastIndex };
  if (tag === '[object Date]') return { $: 'date', v: Number.isNaN(value.getTime()) ? 'invalid' : value.toISOString() };
  if (tag === '[object Uint8Array]') return { $: 'u8', v: Array.from(value) };
  if (tag === '[object Promise]') return { $: 'promise' };
  seen.add(value);
  let out;
  if (tag === '[object Map]') out = { $: 'map', v: [...value].map(([k, v]) => [picture(k, seen), picture(v, seen)]) };
  else if (tag === '[object Set]') out = { $: 'set', v: [...value].map((v) => picture(v, seen)) };
  else if (Array.isArray(value)) out = value.map((v) => picture(v, seen));
  else {
    out = {};
    for (const key of Object.keys(value)) out[key] = picture(value[key], seen);
    if (Object.isFrozen(value) && Object.keys(value).length) out.$frozen = true;
  }
  seen.delete(value);
  return out;
}

// Generic inputs every exported function is called with: the answers and the
// errors are what the module does at its edges.
const PROBES = [[], [null], [''], ['a/b.ts'], ['# Title\n- [ ] one\n- [x] two'], [0], [1], [-1], [[]], [{}], [['a', 'b']], [{ id: 'a', name: 'b' }], ['x', 'y'], [{}, {}], [[], {}], ['a', 1, true]];

async function describeModule(api) {
  const out = { keys: Object.keys(api), values: {}, probes: {} };
  for (const key of Object.keys(api)) {
    const value = api[key];
    out.values[key] = picture(value);
    if (typeof value !== 'function') continue;
    if (/^[A-Z]/.test(key) && value.prototype && Object.getOwnPropertyNames(value.prototype).length > 1) continue;
    out.probes[key] = [];
    for (const args of PROBES) {
      try {
        const result = value(...args.map((a) => structuredClone(a)));
        if (result && typeof result.then === 'function') {
          try {
            out.probes[key].push({ resolves: picture(await result) });
          } catch (err) {
            out.probes[key].push({ rejects: `${err && err.name}: ${err && err.message}` });
          }
        } else {
          out.probes[key].push({ ok: picture(result) });
        }
      } catch (err) {
        out.probes[key].push({ throws: `${err && err.name}: ${err && err.message}` });
      }
    }
  }
  return out;
}

async function describeAll(load) {
  const out = {};
  for (const name of MODULES) out[name] = await describeModule(load(name));
  return JSON.parse(JSON.stringify(out), UNDER_STRYKER ? asRewritten : undefined);
}

// The modules run as classic scripts, in page order, in one page: the
// globals each one adds (and the keys of each).
function describeClassic(codeOf) {
  const context = makeContext();
  vm.runInContext('var window = globalThis;', context);
  const out = {};
  // remote-protocol is CommonJS only: main requires it, no page loads it.
  for (const name of MODULES.filter((n) => n !== 'remote-protocol')) {
    const before = new Set(Object.getOwnPropertyNames(context));
    let error = null;
    try {
      vm.runInContext(codeOf(name), context, { filename: `${name}.js` });
    } catch (err) {
      error = `${err.name}: ${err.message}`;
    }
    const added = Object.getOwnPropertyNames(context).filter((k) => !before.has(k));
    out[name] = {
      error,
      globals: Object.fromEntries(
        added.map((k) => {
          const v = context[k];
          return [k, typeof v === 'object' && v !== null ? Object.keys(v) : typeof v];
        }),
      ),
    };
  }
  return JSON.parse(JSON.stringify(out));
}

// A TypeScript file as CommonJS, as esbuild builds the desktop.
function tsToCjs(file) {
  return require('esbuild').buildSync({
    entryPoints: [file],
    bundle: false,
    format: 'cjs',
    platform: 'neutral',
    write: false,
    logLevel: 'silent',
    // Not shared/tsconfig.json's strict mode: the desktop's copies are built without it.
    tsconfigRaw: '{}',
  }).outputFiles[0].text;
}

async function currentDesktop() {
  const context = makeContext();
  const resolve = (dir, base) => path.join(dir, `${base}.js`);
  // remote-protocol's copy is its TypeScript source (@axiboard/shared).
  resolve.code = (file) => (file.endsWith('.ts') ? tsToCjs(file) : fs.readFileSync(file, 'utf8'));
  const load = cjsLoader(context, resolve);
  return describeAll((name) => load(desktopCopy(name)));
}

function readGolden() {
  return JSON.parse(fs.readFileSync(GOLDEN, 'utf8'), UNDER_STRYKER ? asRewritten : undefined);
}

if (process.env.SHARED_GOLDEN_UPDATE) {
  test('write the golden', async () => {
    const golden = {
      cjs: await currentDesktop(),
      classic: describeClassic((name) => fs.readFileSync(desktopCopy(name), 'utf8')),
    };
    fs.mkdirSync(path.dirname(GOLDEN), { recursive: true });
    fs.writeFileSync(GOLDEN, JSON.stringify(golden, null, 1) + '\n');
  });
} else {
  test('the desktop copies, required, give the golden answers', async () => {
    const golden = readGolden();
    const now = await currentDesktop();
    // An ES module's exports have no order of their own: remote-protocol's copy is one.
    const byName = (d) => ({ ...d, keys: [...d.keys].sort() });
    for (const name of MODULES) {
      if (desktopCopy(name).endsWith('.ts')) assert.deepEqual(byName(now[name]), byName(golden.cjs[name]), name);
      else assert.deepEqual(now[name], golden.cjs[name], name);
    }
  });

  test('the desktop copies, run as classic scripts, set the same globals', () => {
    const golden = readGolden();
    const now = describeClassic((name) => fs.readFileSync(desktopCopy(name), 'utf8'));
    for (const name of Object.keys(golden.classic)) assert.deepEqual(now[name], golden.classic[name], name);
  });

  test('the TypeScript sources give the golden answers', { skip: !fs.existsSync(SHARED_SRC) }, async () => {
    const golden = readGolden();
    const context = makeContext();
    const resolve = (dir, base) => path.join(dir, `${base}.ts`);
    resolve.code = tsToCjs;
    const load = cjsLoader(context, resolve);
    const now = await describeAll((name) => load(path.join(SHARED_SRC, `${name}.ts`)));
    // An ES module's exports have no order of their own: compare them by name.
    const byName = (d) => ({ ...d, keys: [...d.keys].sort() });
    for (const name of MODULES) assert.deepEqual(byName(now[name]), byName(golden.cjs[name]), name);
  });
}
