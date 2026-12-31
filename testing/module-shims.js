// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// Module mocks for the classic-script test bundles (testing/terminal-classic.js,
// testing/nav-classic.js): what vi.mock does for vitest, for the esbuild
// bundles the node tests run in a vm context or a jsdom window.
//
// Until R23c the terminal and nav modules read the page's other functions and
// app.js's state by their bare names, and those tests gave their own (stubs
// that log, a fake app, lexical `const openSessions = new Map()`). The modules
// now import them (app/shell/state.ts, the grid, the plans...). In these
// bundles, each module named here is replaced by a shim that reads the same
// name from the page's global scope when called, as the bare name did: a
// function forwards to the global function of its name (none: it does
// nothing, as the typeof guards those calls had), a const is a live view
// of the global of its name, and app/shell/state.ts's `app.x` reads and writes
// the global `x`. Lexical globals (a classic script's `const`) are found too:
// the name is evaluated in the global scope. The real modules stay what the
// page runs; only these test bundles take the shims.
const fs = require('node:fs');
const path = require('node:path');
const { must } = require('./must.ts');

const RENDERER = path.resolve(__dirname, '../src/renderer');

/** Reads and writes a global of the page by its name, lexical ones included (indirect eval runs in the global scope). */
const RUNTIME = `
const __axGlobal = (name) => (0, eval)("typeof " + name + " === 'undefined' ? undefined : " + name);
const __axSetGlobal = (name, value) => {
  globalThis.__axShimValue = value;
  try { (0, eval)(name + ' = globalThis.__axShimValue'); } finally { delete globalThis.__axShimValue; }
};
const __axLive = (name) => new Proxy({}, {
  get(_, key) { const target = __axGlobal(name); const value = Reflect.get(target, key, target); return typeof value === 'function' ? value.bind(target) : value; },
  set(_, key, value) { __axGlobal(name)[key] = value; return true; },
  has(_, key) { return key in __axGlobal(name); },
});
`;

/**
 * The source of a renderer module (path under src/renderer, without extension).
 * @param {string} modulePath
 */
function moduleSource(modulePath) {
  for (const ext of ['.ts', '.tsx']) {
    const file = path.join(RENDERER, modulePath + ext);
    if (fs.existsSync(file)) return fs.readFileSync(file, 'utf8');
  }
  throw new Error(`module-shims: no module ${modulePath}`);
}

/**
 * A module's exported functions and values, each forwarding to the global of its name.
 * @param {string} modulePath
 */
function genericShim(modulePath) {
  const source = moduleSource(modulePath);
  /** @type {string[]} */ const lines = [];
  for (const m of source.matchAll(/^export (?:async )?function\*? ([A-Za-z_$][\w$]*)/gm)) {
    // A missing one does nothing, as the `typeof name === 'function'` guards the calls had (the page always has it).
    lines.push(`export function ${m[1]}(...args) { const fn = __axGlobal('${m[1]}'); return typeof fn === 'function' ? fn(...args) : undefined; }`);
  }
  // `export { a, b } from './x'`: the same forwarding functions (platformIsMac keeps the platform's own answer).
  for (const m of source.matchAll(/^export \{([^}]+)} from/gm)) {
    for (const part of must(m[1], 'the names a shim re-exports').split(',')) {
      // The character before `as` keeps the search linear; what is split off with it is not the last part.
      const name = part
        .trim()
        .split(/\S\s+as\s+/)
        .pop();
      if (!name) continue;
      lines.push(name === 'platformIsMac' ? "export function platformIsMac() { return typeof window !== 'undefined' && !!window.api && window.api.platform === 'darwin'; }" : `export function ${name}(...args) { const fn = __axGlobal('${name}'); return typeof fn === 'function' ? fn(...args) : undefined; }`);
    }
  }
  // A class: `new X(...)` makes the page's X (a constructor returning an object gives that object).
  for (const m of source.matchAll(/^export (?:abstract )?class ([A-Za-z_$][\w$]*)/gm)) {
    lines.push(`export function ${m[1]}(...args) { return new (__axGlobal('${m[1]}'))(...args); }`);
  }
  for (const m of source.matchAll(/^export (?:const|let|var) ([A-Za-z_$][\w$]*)/gm)) {
    lines.push(`export const ${m[1]} = __axLive('${m[1]}');`);
  }
  // A function with overloads is written once for each: one shim does for all.
  return [...new Set(lines)].join('\n');
}

/** app/shell/state.ts: the lets as globals, the consts live, the elements and sessionMap by name, the keys as they are. */
function stateShim() {
  const source = moduleSource('app/shell/state');
  const lines = [
    'export const app = new Proxy({}, { get: (_, key) => __axGlobal(key), set: (_, key, value) => { __axSetGlobal(key, value); return true; } });',
    'export function el(name) { return __axGlobal(name); }',
    'export function pageElement(id) { return document.getElementById(id); }',
    'export function inFolder(session) { return session; }',
    "export function sessionMap() { return __axGlobal('sessionMap'); }",
    "export function projectWindow() { return __axGlobal('PROJECT_WINDOW') ?? null; }",
    "export function sessionWindow() { return __axGlobal('SESSION_WINDOW') ?? null; }",
  ];
  // The keys and numbers keep their values; the Maps and Sets are the page's.
  for (const m of source.matchAll(/^export const ([A-Za-z_$][\w$]*)(?:: [^=]+|) = ('[^']*'|\d+|\[[^\]]*]);/gm)) {
    lines.push(`export const ${m[1]} = ${m[2]};`);
  }
  for (const m of source.matchAll(/^export const ([A-Za-z_$][\w$]*) = new (?:Map|Set)/gm)) {
    lines.push(`export const ${m[1]} = __axLive('${m[1]}');`);
  }
  lines.push("export const searchExcluded = __axLive('searchExcluded');");
  return lines.join('\n');
}

/** terminal/platform.ts: the page's isMac when it has one (a test's, or the one installTerminalManager published), else the platform. */
function platformShim() {
  return ["export function platformIsMac() { return typeof window !== 'undefined' && !!window.api && window.api.platform === 'darwin'; }", "export function isMac() { const mac = __axGlobal('isMac'); return mac === undefined ? platformIsMac() : mac; }"].join('\n');
}

/** views/plans/controller.tsx: its functions by name, and the shown plan as the page's accessors (currentPlanFilename...). */
function plansControllerShim() {
  return genericShim('views/plans/controller')
    .split('\n')
    .filter((line) => !line.startsWith('export const currentPlan '))
    .concat([
      'export const currentPlan = {',
      "  get filename() { return __axGlobal('currentPlanFilename'); }, set filename(value) { __axSetGlobal('currentPlanFilename', value); },",
      "  get filePath() { return __axGlobal('currentPlanFilePath'); }, set filePath(value) { __axSetGlobal('currentPlanFilePath', value); },",
      "  get content() { return __axGlobal('currentPlanContent'); }, set content(value) { __axSetGlobal('currentPlanContent', value); },",
      '};',
    ])
    .join('\n');
}

/**
 * A module's accessors of what an island or an install made (settingsMain(), processViewerMain(),
 * projectHelpers()...): an object whose functions are the page's globals of their names, as the
 * functions were read by name; the module's other exports forward as in genericShim.
 * @param {string} modulePath
 * @param {string[]} accessors
 * @param {string[]} extra
 */
function accessorsShim(modulePath, accessors, extra) {
  return genericShim(modulePath)
    .split('\n')
    .filter((line) => !accessors.some((name) => line.startsWith(`export function ${name}(`)))
    .concat(extra)
    .join('\n');
}

/** views/settings/SettingsPanel.tsx: settingsMain() has the page's Settings functions (none: a window without the page). */
function settingsPanelShim() {
  return accessorsShim(
    'views/settings/SettingsPanel',
    ['settingsMain'],
    [
      "export function settingsMain() { const call = (name) => (...args) => { const fn = __axGlobal(name); return typeof fn === 'function' ? fn(...args) : undefined; };",
      "  return typeof __axGlobal('openSettingsViewer') === 'function' ? { openSettingsViewer: call('openSettingsViewer'), closeSettingsViewer: call('closeSettingsViewer'), openLicensesDialog: call('openLicensesDialog') } : null; }",
    ],
  );
}

/** views/task-manager/island.tsx: processViewerMain() opens and closes the page's process viewer. */
function processViewerShim() {
  return accessorsShim(
    'views/task-manager/island',
    ['processViewerMain'],
    [
      "export function processViewerMain() { const call = (name) => (...args) => { const fn = __axGlobal(name); return typeof fn === 'function' ? fn(...args) : undefined; };",
      "  return typeof __axGlobal('openProcessViewer') === 'function' ? { open: call('openProcessViewer'), close: call('closeProcessViewer') } : null; }",
    ],
  );
}

/** views/projects/helpers-island.ts: projectHelpers() calls the page's global functions (a missing one does nothing), projectsUi() is its state. */
function helpersIslandShim() {
  return accessorsShim(
    'views/projects/helpers-island',
    ['projectHelpers', 'projectsUi'],
    ["export function projectHelpers() { return new Proxy({}, { get: (_, name) => (typeof name === 'string' ? (...args) => { const fn = __axGlobal(name); return typeof fn === 'function' ? fn(...args) : undefined; } : undefined) }); }", "export function projectsUi() { return __axGlobal('projectsUi'); }"],
  );
}

/** views/project-flows/island.ts: projectFlows() calls the page's global functions of their names. */
function projectFlowsShim() {
  return accessorsShim(
    'views/project-flows/island',
    ['projectFlows'],
    ["export function projectFlows() { return new Proxy({}, { get: (_, name) => (typeof name === 'string' ? (...args) => { const fn = __axGlobal(name); if (typeof fn !== 'function') throw new TypeError(name + ' is not a function'); return fn(...args); } : undefined) }); }"],
  );
}

/**
 * The accessors of the command palette and the prompt improver: their page functions, each a no-op when the page has none.
 * @param {string} modulePath
 * @param {string} accessor
 */
function islandFunctionsShim(modulePath, accessor) {
  return accessorsShim(modulePath, [accessor], [`export function ${accessor}() { return new Proxy({}, { get: (_, name) => (typeof name === 'string' ? (...args) => { const fn = __axGlobal(name); return typeof fn === 'function' ? fn(...args) : undefined; } : undefined) }); }`]);
}

/**
 * A page variable another module owns, read through its accessor: the global of that name.
 * @param {string} modulePath
 * @param {string} accessor
 */
function variableShim(modulePath, accessor) {
  return accessorsShim(modulePath, [accessor], [`export function ${accessor}() { return __axGlobal('${accessor}'); }`]);
}

/** views/sidebar/sessions/render.ts: the search's shown sessions are the page's sidebarSearchShown. */
function sessionsRenderShim() {
  return genericShim('views/sidebar/sessions/render')
    .split('\n')
    .filter((line) => !/getSidebarSearchShown|setSidebarSearchShown/.test(line))
    .concat(["export function getSidebarSearchShown() { return __axGlobal('sidebarSearchShown'); }", "export function setSidebarSearchShown(value) { __axSetGlobal('sidebarSearchShown', value); }"])
    .join('\n');
}

const SPECIAL = {
  'views/plans/controller': plansControllerShim,
  'app/shell/state': stateShim,
  'terminal/platform': platformShim,
  'views/settings/SettingsPanel': settingsPanelShim,
  'views/task-manager/island': processViewerShim,
  'views/projects/helpers-island': helpersIslandShim,
  'views/project-flows/island': projectFlowsShim,
  'views/commands/CommandPalette': () => islandFunctionsShim('views/commands/CommandPalette', 'commandsMain'),
  'views/prompt-improver/PromptImproverMain': () => islandFunctionsShim('views/prompt-improver/PromptImproverMain', 'improverMain'),
  'views/grid/grid-view': () => variableShim('views/grid/grid-view', 'gridCards'),
  'views/task-runner/task-runner': () => variableShim('views/task-runner/task-runner', 'activeTaskView'),
  'views/sidebar/sessions/render': sessionsRenderShim,
};

/**
 * The esbuild plugin that replaces the modules `modules` (paths under src/renderer, without extension) by shims.
 * @param {string[]} modules
 */
function moduleShims(modules) {
  const wanted = new Map(modules.map((m) => [path.join(RENDERER, m), m]));
  return {
    name: 'ax-module-shims',
    /** @param {import('esbuild').PluginBuild} build */
    setup(build) {
      // R23g: xterm and its add-ons are stand-ins over the page's globals (testing/xterm-globals.js).
      require('./xterm-globals').xtermGlobalsPlugin().setup(build);
      require('./page-vendors-window').pageVendorsWindowPlugin().setup(build);
      // R23g: the action icons are the world's window.ActionIcons, or empty (testing/action-icons-world.js).
      require('./action-icons-world').actionIconsWorldPlugin().setup(build);
      build.onResolve({ filter: /^\./ }, (/** @type {import('esbuild').OnResolveArgs} */ args) => {
        const resolved = path.resolve(args.resolveDir, args.path).replace(/\.(tsx?|js)$/, '');
        const modulePath = wanted.get(resolved);
        return modulePath ? { path: modulePath, namespace: 'ax-shim' } : undefined;
      });
      build.onLoad({ filter: /.*/, namespace: 'ax-shim' }, (/** @type {import('esbuild').OnLoadArgs} */ args) => {
        const make = SPECIAL[/** @type {keyof typeof SPECIAL} */ (args.path)] || (() => genericShim(args.path));
        return { contents: `${RUNTIME}\n${make()}\n`, loader: 'js' };
      });
    },
  };
}

/**
 * esbuild.buildSync(options) with the shims of `modules`: esbuild takes plugins only in its async API, so the
 * build runs in a child Node process (options must be JSON). Returns the bundle's text.
 * @param {Record<string, unknown>} options
 * @param {string[]} modules
 * @returns {string}
 */
function buildWithShims(options, modules) {
  const { execFileSync } = require('node:child_process');
  const bundle = execFileSync(process.execPath, [__filename], {
    input: JSON.stringify({ options, modules }),
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  // The real modules behind the shims bring react-dom/server (see forward-globals.js).
  return require('./forward-globals').POLYFILLS + bundle;
}

module.exports = { moduleShims, buildWithShims };

// The child of buildWithShims: reads { options, modules } on stdin, prints the bundle.
if (require.main === module) {
  let input = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (chunk) => {
    input += chunk;
  });
  process.stdin.on('end', async () => {
    /** @type {{ options: import('esbuild').BuildOptions, modules: string[] }} */ const { options, modules } = JSON.parse(input);
    const esbuild = require('esbuild');
    const result = await esbuild.build({ ...options, write: false, plugins: [moduleShims(modules)] });
    const out = result.outputFiles && result.outputFiles[0];
    if (!out) throw new Error('module-shims: esbuild wrote no output');
    process.stdout.write(out.text);
  });
}
