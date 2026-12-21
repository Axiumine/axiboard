// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// utils.js, icons.js and tool-window.js as classic scripts, for the harnesses that run the pages' helper scripts in a
// jsdom page or a vm context: generated from the TypeScript modules (src/renderer/ui/utils.ts, icons.ts,
// tool-window.ts) through the globals mirror (testing/page-names/app/page-globals.ts), in place of the hand-frozen
// copies testing/classic kept until R23g. Each script puts on the context's global object what the page's script put
// there, and does what it did when it loaded:
//   utils.js        its functions, CLIS, LAUNCH_CLIS and the session dialogs' choices (SessionConfig must be there);
//                   harnessIcon draws with the page's ICONS, read by name when called, as in utils.js
//   icons.js        ICONS; the three action icons come from window.ActionIcons when the page loaded
//                   action-icons.js before it, and are empty otherwise, as in icons.js
//   tool-window.js  setupWindowPin (the pin is drawn with the page's ICONS, read when called), then the pin of the
//                   page's #tool-window-pin
// esbuild cannot run inside vitest's jsdom, so they are built in a child process, once per process.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const APP_DIR = path.join(__dirname, '..');
const MIRROR = path.join(__dirname, 'page-names', 'app', 'page-globals.ts');
const UI = path.join(APP_DIR, 'src', 'renderer', 'ui');

/** The entry of each script (esbuild's stdin, TypeScript). @type {Record<string, string>} */
const ENTRIES = {
  'utils.js': `import { publishUtils } from ${JSON.stringify(MIRROR)};\npublishUtils(globalThis as unknown as Record<string, unknown>);\n`,
  'icons.js': [
    `import { publishIcons } from ${JSON.stringify(MIRROR)};`,
    `import { useActionIconSource } from ${JSON.stringify(path.join(UI, 'icons.ts'))};`,
    `type Api = { actionIconSvg(name: string, size?: number): string };`,
    `const world = globalThis as unknown as { ActionIcons?: Api } & Record<string, unknown>;`,
    `useActionIconSource((name, size) => (world.ActionIcons ? world.ActionIcons.actionIconSvg(name, size) : ''));`,
    `publishIcons(world);`,
    '',
  ].join('\n'),
  'tool-window.js': [
    `import { publishToolWindow } from ${JSON.stringify(MIRROR)};`,
    `import { windowPinAtLoad } from ${JSON.stringify(path.join(UI, 'tool-window.ts'))};`,
    `publishToolWindow(globalThis as unknown as Record<string, unknown>);`,
    `windowPinAtLoad();`,
    '',
  ].join('\n'),
};

// The CLIs section of utils.js alone (CLIS, LAUNCH_CLIS, harnessLabel, harnessIcon, cliIconClass, cliCanFork), for the tests
// that give a context their own stand-ins for the rest of utils.js (the tests slice it out of utils.js before R23g).
ENTRIES['cli-table.js'] = [
  `import { CLIS, LAUNCH_CLIS, harnessLabel, harnessIcon, cliIconClass, cliCanFork } from ${JSON.stringify(path.join(UI, 'utils.ts'))};`,
  `Object.assign(globalThis, { CLIS, LAUNCH_CLIS, harnessLabel, harnessIcon, cliIconClass, cliCanFork });`,
  '',
].join('\n');

/** The entries whose icons are the page's own ICONS global (utils.js, tool-window.js and the CLIs table read it by name). */
const WORLD_ICONS = ['utils.js', 'tool-window.js', 'cli-table.js'];

/** The names of the pages' scripts that are generated (the resolvers of the harnesses find these). */
const NAMES = ['utils.js', 'icons.js', 'tool-window.js'];

const KEY = Symbol.for('axiboard.testing.pageHelpers');
/** @type {(holder: unknown) => holder is { dir?: string }} */
const isShared = (holder) => typeof holder === 'object' && holder !== null;
/** What every copy of this module in the process shares, made by the first. */
function sharedState() {
  /** @type {unknown} */
  const held = Reflect.get(globalThis, KEY);
  if (isShared(held)) return held;
  /** @type {{ dir?: string }} */
  const made = {};
  Reflect.set(globalThis, KEY, made);
  return made;
}
const shared = sharedState();

/** The folder the scripts are written to (once per process; removed when it ends). */
function build() {
  if (shared.dir) return shared.dir;
  const env = { ...process.env };
  delete env.NODE_OPTIONS; // plain node: esbuild needs nothing else
  const run = spawnSync(process.execPath, [path.join(__dirname, 'page-helpers-build.js'), JSON.stringify(ENTRIES), JSON.stringify(WORLD_ICONS)], { cwd: APP_DIR, env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (run.status !== 0) throw new Error(`page-helpers: the helper scripts could not be built: ${run.stderr}`);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ax-page-helpers-'));
  /** @type {Record<string, string>} */
  const built = JSON.parse(run.stdout);
  for (const [name, text] of Object.entries(built)) fs.writeFileSync(path.join(dir, name), text);
  process.on('exit', () => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* the temp folder goes with the system's */ } });
  shared.dir = dir;
  return dir;
}

/**
 * The path of the generated `name` (utils.js, icons.js or tool-window.js), or null for any other name.
 * @param {string} name
 * @returns {string | null}
 */
function helperFile(name) {
  if (!NAMES.includes(name)) return null;
  return path.join(build(), name);
}

/** The CLIs table of utils.js as a classic script (see ENTRIES['cli-table.js']). */
function cliTableScript() {
  return fs.readFileSync(path.join(build(), 'cli-table.js'), 'utf8');
}

module.exports = { NAMES, helperFile, cliTableScript };
