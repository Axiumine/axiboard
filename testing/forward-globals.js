// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// For the tests that run renderer modules as classic scripts (a vm context or a jsdom page with
// stubs as globals: testing/renderer-classic.js, r21-sessions-classic.js...). Since R23 the modules
// import what they used to read by bare name (the app shell's state and functions, the project
// helpers, the terminals...). In those test bundles, an import of one of the page modules listed in
// FORWARDED resolves to a stand-in that reaches the page's global of the same name when it is used
// (the test's stub, or what another classic script published), as the bare name did; the module's
// other exports are the real ones. The real page bundles nothing of this.
//
// `buildClassic(options)` runs esbuild in a child process (a plugin needs the async API; esbuild
// cannot run inside vitest's jsdom) and returns the bundle's text.
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const RENDERER = path.resolve(__dirname, '../src/renderer');

/** The page modules (under src/renderer, without extension) whose exports stand for page globals. */
const FORWARDED = [
  'app/shell/state',
  'app/shell/core',
  'app/shell/activity',
  'app/shell/ipc',
  'app/shell/sidebar-controls',
  'app/shell/running',
  'app/shell/projects',
  'app/shell/open-session',
  'app/shell/tabs',
  'app/shell/terminal-area',
  'app/shell/init',
  'app/shell/status-bar',
  'views/projects/helpers-island',
  'terminal/terminal-manager',
  'views/session-window/session-window',
  'ui/context-menu',
  'views/schedules/schedules-model',
  'views/schedules/schedule-menus',
  'views/task-runner/task-runner',
  'views/dialogs/dialogs',
  'views/dialogs/new-session-popover',
  'views/dialogs/session-launch',
  'views/transcript/viewer',
  'views/stopped-session/stopped-session',
  'views/project-page/move-popover',
  'views/sessions-tab/sessions-tab',
  'views/files/files-view',
];

/**
 * Page modules whose wrapX hooks alone stand for page globals (R23g: a chain whose owner the page's
 * other code imports; a session or project window wraps it, as the classic scripts replaced the
 * global): wrapX wraps the page's global X when there is one (a test's stub), else the real chain.
 * Their other exports stay real.
 */
const WRAPS_FORWARDED = ['views/grid/grid-view'];

/**
 * Owners' accessors of what an island makes (R23g): in these bundles each returns an object whose properties are
 * the page's global functions of those names (a test's stubs), as the bare names were read. Their other exports
 * stay real. (renderer-classic.js marks the same with `name(object)` in page-global-imports.json.)
 * @type {Record<string, string[]>}
 */
const ACCESSORS_FORWARDED = { 'views/settings/SettingsPanel': ['settingsMain'] };

/**
 * Page boundaries replaced whole in the test bundles (module under src/renderer → test double under
 * testing/): the double is the module as it was before R23, looking the page's functions up on
 * window by their names.
 */
const REPLACED = {
  'views/project-page/shell-page': 'page-doubles/project-page-shell-page.ts',
  'views/project-page/tabs-page': 'page-doubles/project-page-tabs-page.ts',
  'views/project-page/shell-calls': 'page-doubles/project-page-shell-calls.ts',
  'views/project-page/tabs-calls': 'page-doubles/project-page-tabs-calls.ts',
  'views/files/file-panel-page': 'page-doubles/files-file-panel-page.ts',
};

// An export of a function declaration, and of a const up to its value; what of that value is an arrow function.
// `(?:x|)` is an optional part with no repetition around another.
const FUNCTION_EXPORT = /^export\s+(?:async\s+|)function(?:\s*\*|)\s*([A-Za-z_$][\w$]*)/gm;
const CONST_EXPORT = /^export\s+const\s+([A-Za-z_$][\w$]*)\s*(?::[^=\n]+|)=\s*/gm;
const ARROW_VALUE = /^(?:async\s*|)(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*(?::[^=\n]+|)=>/;

/** The names a module exports as functions (declarations, arrow consts and what terminal-manager hands on from its terminal-* modules). @param {string} source */
function exportedFunctions(source) {
  /** @type {Set<string>} */
  const names = new Set();
  for (const m of source.matchAll(FUNCTION_EXPORT)) names.add(m[1] ?? '');
  for (const m of source.matchAll(CONST_EXPORT)) if (ARROW_VALUE.test(source.slice(m.index + m[0].length))) names.add(m[1] ?? '');
  // A list may span lines; its constants (UPPER_CASE) are not functions and stay the module's own.
  for (const m of source.matchAll(/^export \{([^}]+)} from '\.\/terminal-[\w-]+';$/gm)) {
    for (const name of (m[1] ?? '').split(',').map((part) => part.trim())) if (/^[a-z]/.test(name)) names.add(name);
  }
  return [...names];
}

/** The stand-in of app/shell/state.ts: `app.x`, the consts and sessionMap() are the page's globals. */
/** @param {string} real */
function stateStandIn(real) {
  return `export * from ${JSON.stringify(real)};
import * as REAL from ${JSON.stringify(real)};
const G = globalThis;
export const app = new Proxy({}, {
  get: (_t, name) => G[name],
  set: (_t, name, value) => { G[name] = value; return true; },
});
const live = (name) => new Proxy(REAL[name], {
  get(target, key) {
    const object = G[name] ?? target;
    const value = Reflect.get(object, key, object);
    return typeof value === 'function' ? value.bind(object) : value;
  },
});
${['openSessions', 'pendingSessions', 'searchExcluded', 'attentionSessions', 'responseReadySessions', 'sessionBusyState', 'sessionSubagentState', 'sessionEventTimes', 'ideLostSessions'].map((name) => `export const ${name} = live(${JSON.stringify(name)});`).join('\n')}
export function sessionMap() { return G.sessionMap ?? REAL.sessionMap(); }
/** The window's mode: the page's PROJECT_WINDOW and SESSION_WINDOW (a test's stubs, or what the page's publishers made) when there are any. */
export function projectWindow() { return G.PROJECT_WINDOW ?? REAL.projectWindow(); }
export function sessionWindow() { return G.SESSION_WINDOW ?? REAL.sessionWindow(); }
/** app.js's element constants: the page's global of that name (a test's stub) when there is one. */
export function el(name) { return G[name] ?? REAL.el(name); }
`;
}

/** The stand-in of views/projects/helpers-island.ts: projectHelpers() gives the page's global functions. */
/** @param {string} real */
function helpersStandIn(real) {
  return `export * from ${JSON.stringify(real)};
import * as REAL from ${JSON.stringify(real)};
const G = globalThis;
export function projectHelpers() {
  return new Proxy({}, { get: (_t, name) => (typeof name === 'string' ? G[name] : undefined) });
}
/** The Projects view's state: the page's global projectsUi (a test's stub) when there is one. */
export function projectsUi() { return G.projectsUi ?? REAL.projectsUi(); }
`;
}

/** The accessors `names` of `real` (see ACCESSORS_FORWARDED), as objects of the page's global functions. @param {string} real @param {string[]} names */
function accessorsStandIn(real, names) {
  return `export * from ${JSON.stringify(real)};
const G = globalThis;
const pageFunctions = new Proxy({}, { get: (_t, name) => (typeof name === 'string' && typeof G[name] === 'function' ? G[name] : undefined) });
${names.map((name) => `export function ${name}() { return pageFunctions; }`).join('\n')}
`;
}

/**
 * The wrapX hooks of `real` (see WRAPS_FORWARDED), through the page's global when there is one.
 * @param {string} real
 * @param {string} source
 */
function wrapsStandIn(real, source) {
  return `export * from ${JSON.stringify(real)};
import * as REAL from ${JSON.stringify(real)};
const G = globalThis;
${wrapForwards(exportedFunctions(source))}
`;
}

/** wrapX(wrap): the page's chain of X, through its global (an accessor over the chain: an assignment wraps it). @param {string[]} names */
function wrapForwards(names) {
  return names
    .filter((name) => /^wrap[A-Z]/.test(name))
    .map((name) => {
      const target = name.charAt(4).toLowerCase() + name.slice(5);
      return `export function ${name}(wrap) {
  if (typeof G[${JSON.stringify(target)}] === 'function') { G[${JSON.stringify(target)}] = wrap(G[${JSON.stringify(target)}]); return; }
  return REAL.${name}(wrap);
}`;
    })
    .join('\n');
}

/**
 * Any other page module: each exported function calls the page's global of that name when there is one.
 * @param {string} real
 * @param {string} source
 * @param {string[]} [optional]
 */
function functionsStandIn(real, source, optional = []) {
  const names = exportedFunctions(source);
  return `export * from ${JSON.stringify(real)};
import * as REAL from ${JSON.stringify(real)};
const G = globalThis;
${wrapForwards(names)}
${names
  .filter((name) => !/^wrap[A-Z]/.test(name))
  .map(
    (name) => `let in_${name} = false;
export function ${name}(...args) {
  const page = G[${JSON.stringify(name)}];
  // The page's global (a test's stub, or what another script published); the real one when there is
  // none, when it is this very function, or when the global (a wrapper of this one) calls back here.
  ${
    optional.includes(name)
      ? `if (typeof page !== 'function' && !in_${name}) return undefined; // a page without it: the call was guarded away
  `
      : ''
  }if (in_${name} || typeof page !== 'function' || page === ${name}) return REAL.${name}.apply(this, args);
  in_${name} = true;
  try { return page.apply(this, args); } finally { in_${name} = false; }
}`,
  )
  .join('\n')}
`;
}

/**
 * Exports that are objects or classes (ICONS, a viewer class...) stand for page globals too: each
 * name in `names` becomes a stand-in that reaches the page's global of that name when there is one
 * (reads, calls and `new`), else the real export. Appended to the module's stand-in.
 * @param {string} real
 * @param {string[]} names
 */
function valuesStandIn(real, names) {
  return `import * as REAL_VALUES from ${JSON.stringify(real)};
const GV = globalThis;
const liveValue = (name) => {
  const proxy = new Proxy(REAL_VALUES[name], {
    get(target, key) {
      const object = GV[name] && GV[name] !== proxy ? GV[name] : target;
      const value = Reflect.get(object, key, object);
      return typeof value === 'function' && !/^class\\b/.test(Function.prototype.toString.call(value)) ? value.bind(object) : value;
    },
    construct(target, args) { return Reflect.construct(GV[name] && GV[name] !== proxy ? GV[name] : target, args); },
    apply(target, self, args) { return Reflect.apply(GV[name] && GV[name] !== proxy ? GV[name] : target, self, args); },
  });
  return proxy;
};
${names.map((name) => `export const ${name} = liveValue(${JSON.stringify(name)});`).join('\n')}
`;
}

/** @param {string} base */
function resolveSource(base) {
  for (const ext of ['.ts', '.tsx', '/index.ts', '/index.tsx']) if (fs.existsSync(base + ext)) return base + ext;
  return null;
}

/** The doubles of REPLACED, by the file each stands for. @param {string[]} keep */
function replacedFiles(keep) {
  /** @type {Map<string, string>} */
  const replaced = new Map();
  for (const [rel, double] of Object.entries(REPLACED)) {
    if (keep.includes(rel)) continue;
    const file = resolveSource(path.join(RENDERER, rel));
    if (file) replaced.set(file, path.join(__dirname, double));
  }
  return replaced;
}

/**
 * The files that get a stand-in, each with what says which one: the module, or `accessors:` or `wraps:` before it.
 * @param {string[]} keep
 * @param {string[]} forwarded
 */
function standInTargets(keep, forwarded) {
  /** @type {Map<string, string>} */
  const targets = new Map();
  /**
   * @param {string[]} rels
   * @param {string} kind
   * @param {string[]} [taken]
   */
  const add = (rels, kind, taken = []) => {
    for (const rel of rels) {
      if (keep.includes(rel) || taken.includes(rel)) continue;
      const file = resolveSource(path.join(RENDERER, rel));
      if (file) targets.set(file, `${kind}${rel}`);
    }
  };
  add(forwarded, '');
  add(Object.keys(ACCESSORS_FORWARDED), 'accessors:', forwarded);
  add(WRAPS_FORWARDED, 'wraps:', forwarded);
  return targets;
}

/** The stand-in of a module of the list. @param {string} rel @param {string} real @param {string} source @param {string[]} [optional] */
function moduleStandIn(rel, real, source, optional) {
  if (rel === 'app/shell/state') return stateStandIn(real);
  if (rel === 'views/projects/helpers-island') return helpersStandIn(real);
  return functionsStandIn(real, source, optional);
}

/**
 * What the file at `file`, a target named `rel` (see standInTargets), loads as.
 * @param {string} file
 * @param {string} rel
 * @param {Record<string, string[]>} values
 * @param {Record<string, string[]>} optional
 */
function standInOf(file, rel, values, optional) {
  const real = `ax-real:${file}`;
  const source = fs.readFileSync(file, 'utf8');
  if (rel.startsWith('accessors:')) return accessorsStandIn(real, ACCESSORS_FORWARDED[rel.slice('accessors:'.length)] ?? []);
  if (rel.startsWith('wraps:')) return wrapsStandIn(real, source);
  const exported = values[rel];
  return moduleStandIn(rel, real, source, optional[rel]) + (exported ? valuesStandIn(real, exported) : '');
}

/**
 * The esbuild plugin. `keep`: modules (under src/renderer, without extension) that are the subject of
 * the test and stay real even if listed in FORWARDED.
 * `forwarded` replaces the list (a harness that needs other modules); `values`: for modules of the
 * list, the object/class exports that stand for globals too (see valuesStandIn).
 * `optional`: for modules of the list, the functions that do nothing (undefined) when the page has no
 * global of that name, as the `typeof name === 'function'` guard that skipped them did.
 * @param {{ keep?: string[], forwarded?: string[], values?: Record<string, string[]>, optional?: Record<string, string[]> }} [options]
 */
function forwardGlobalsPlugin({ keep = [], forwarded = FORWARDED, values = {}, optional = {} } = {}) {
  const replaced = replacedFiles(keep);
  const targets = standInTargets(keep, forwarded);
  return {
    name: 'forward-globals',
    /** @param {import('esbuild').PluginBuild} build */
    setup(build) {
      // R23g: xterm and its add-ons are stand-ins over the page's globals (testing/xterm-globals.js).
      require('./xterm-globals').xtermGlobalsPlugin().setup(build);
      // R23g: the registry of the page's editor and vendors reads the test's window (testing/page-vendors-window.js).
      require('./page-vendors-window').pageVendorsWindowPlugin().setup(build);
      // R23g: the action icons are the world's window.ActionIcons, or empty (testing/action-icons-world.js).
      require('./action-icons-world').actionIconsWorldPlugin().setup(build);
      build.onResolve({ filter: /^\.\.?\// }, (args) => {
        if (args.namespace === 'ax-forward') return undefined;
        // R23g: the publishers of testing/page-names are over the real modules, as the install functions were.
        if (args.importer && args.importer.split(path.sep).join('/').includes('/testing/page-names/')) return undefined;
        const file = resolveSource(path.resolve(args.resolveDir, args.path).replace(/\.(tsx?|js)$/, ''));
        const swap = file && replaced.get(file);
        if (swap) return { path: swap };
        if (!file || !targets.has(file)) return undefined;
        // A module's own folder reaches it directly, as it did before R23 (an install publishing it).
        if (path.dirname(file) === path.resolve(args.resolveDir)) return undefined;
        return { path: file, namespace: 'ax-forward' };
      });
      build.onResolve({ filter: /^ax-real:/ }, (args) => ({ path: args.path.slice('ax-real:'.length) }));
      build.onLoad({ filter: /.*/, namespace: 'ax-forward' }, (args) => {
        const rel = targets.get(args.path);
        if (rel === undefined) return undefined; // only the targets are in this namespace
        return { contents: standInOf(args.path, rel, values, optional), loader: 'js', resolveDir: path.dirname(args.path) };
      });
    },
  };
}

/**
 * What these bundles reach at load in a bare vm context: the real page modules behind the stand-ins
 * bring react-dom/server, which wants MessageChannel and TextEncoder (only streams use them).
 */
const POLYFILLS = `if (typeof MessageChannel === 'undefined') globalThis.MessageChannel = class { constructor() { this.port1 = {}; this.port2 = { postMessage() {} }; } };
if (typeof TextEncoder === 'undefined') globalThis.TextEncoder = class { encode(text) { return Uint8Array.from(unescape(encodeURIComponent(String(text))), (c) => c.charCodeAt(0)); } };
`;

/**
 * Build a renderer entry as a classic script with the plugin, in a child process.
 * @param {{ contents: string, resolveDir: string, globalName?: string, keep?: string[], forwarded?: string[], values?: Record<string, string[]>, optional?: Record<string, string[]>, define?: Record<string, string>, tsconfig?: string }} options
 * @returns {string}
 */
function buildClassic({ contents, resolveDir, globalName, keep = [], forwarded, values, optional, define, tsconfig }) {
  const script = `
const { forwardGlobalsPlugin } = require(${JSON.stringify(__filename)});
const { buildWired } = require(${JSON.stringify(path.join(__dirname, 'wire-classic.js'))});
buildWired({
  stdin: { contents: ${JSON.stringify(contents)}, resolveDir: ${JSON.stringify(resolveDir)}, loader: 'ts', sourcefile: 'classic-entry.ts' },
  bundle: true,
  format: 'iife',
  ${globalName ? `globalName: ${JSON.stringify(globalName)},` : ''}
  platform: 'browser',
  target: 'es2022',
  jsx: 'automatic',
  ${define ? `define: ${JSON.stringify(define)},` : ''}
  ${tsconfig ? `tsconfig: ${JSON.stringify(tsconfig)},` : ''}
  write: false,
  logLevel: 'silent',
  plugins: [forwardGlobalsPlugin({ keep: ${JSON.stringify(keep)}, forwarded: ${JSON.stringify(forwarded || FORWARDED)}, values: ${JSON.stringify(values || {})}, optional: ${JSON.stringify(optional || {})} })],
}).then(result => process.stdout.write(result.outputFiles[0].text), err => { process.stderr.write(String(err && err.stack || err)); process.exit(1); });
`;
  const env = { ...process.env };
  delete env.NODE_OPTIONS; // plain node: esbuild needs nothing else
  const run = spawnSync(process.execPath, ['-e', script], { cwd: path.resolve(__dirname, '..'), env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (run.status !== 0) throw new Error(`forward-globals: cannot build: ${run.stderr}`);
  return POLYFILLS + run.stdout;
}

/**
 * Whether a bundle whose inputs (esbuild metafile paths, relative to `cwd`) are `inputs` takes in a
 * page module that is not one of `keep`: then it needs buildClassic's stand-ins.
 * @param {string[]} inputs
 * @param {string} cwd
 * @param {string[]} [keep]
 */
function needsForwarding(inputs, cwd, keep = []) {
  const files = new Set(inputs.map((input) => path.resolve(cwd, input)));
  if ([...files].some((file) => /[\\/]node_modules[\\/]@xterm[\\/]/.test(file))) return true; // the xterm packages are stand-ins in the test bundles
  if ([...files].some((file) => file.startsWith(path.join(RENDERER, 'app', 'page-vendors.')))) return true; // the editor's registry reads the test's window
  return [...FORWARDED, ...Object.keys(REPLACED)].some((rel) => !keep.includes(rel) && [...files].some((file) => file.startsWith(path.join(RENDERER, rel) + '.')));
}

module.exports = { POLYFILLS, FORWARDED, ACCESSORS_FORWARDED, WRAPS_FORWARDED, REPLACED, forwardGlobalsPlugin, buildClassic, exportedFunctions, needsForwarding };
