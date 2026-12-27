// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// Where the files the tests load live now. A test names a file by its path
// under the repository root as it was before the src/ layout (main.js, db,
// harnesses/claude.js, workers/scan-projects.js, preload.js, public/app.js) or
// by its new path (src/main/db.js); file() returns the current absolute path.
// It probes .ts, .tsx, .js, .mjs and .cjs, so a later .js -> .ts rename needs no
// test edit.
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
// The four modules both the renderer and main load, now in src/common/.
const COMMON = new Set(['squad-presets', 'schedule-time', 'new-project-model', 'project-icon']);
// The terminal scripts, now TypeScript in src/renderer/terminal/ (RF5).
const TERMINAL = new Set(['terminal-manager', 'terminal-gpu', 'terminal-zoom', 'terminal-themes']);
// The viewers, now in src/renderer/views/viewer/ (R4).
// The Plans tab model, now in src/renderer/views/plans/ (R15).
const PLANS = new Set(['plans-list']);
// The Files tab, the note panel and the session file panel (R13b), now in src/renderer/views/files/.
const FILES = new Set(['files-list', 'files-view', 'note-panel', 'file-panel']);
// The message viewer, message search and stopped session panel, now in src/renderer/views/transcript/ and views/stopped-session/ (R15).
/** @type {Record<string, string>} */
const TRANSCRIPT = {
  'jsonl-viewer': 'views/transcript/viewer',
  'message-search': 'views/transcript/message-search',
  'stopped-session': 'views/stopped-session/stopped-session',
  // The Session Overview's panel (R18a): the script's name is not its module's.
  'session-overview-panel': 'views/overview/panel',
};
const VIEWER = new Set(['viewer-panel', 'viewer-toolbar', 'editor-tabs', 'json-reader', 'file-actions', 'file-window']);
// The scripts R17 converted to modules under src/renderer/views (the script's name -> its folder).
/** @type {Record<string, string>} */
const VIEWS = { 'task-runner': 'task-runner', 'tile-view': 'tiles', 'session-overview-model': 'overview', 'session-list': 'sidebar', 'search-results': 'sidebar' };
// The Session Overview's dock and page, now src/renderer/views/overview/dock.ts and overview.ts (R18a).
const OVERVIEW_DOCK = 'session-overview-dock';
const OVERVIEW_PAGE = 'session-overview';
// sidebar-bridge.js, now views/sidebar/two-windows.ts (R21): the script's name is not its module's.
const SIDEBAR_BRIDGE = 'sidebar-bridge';
const CODE = /\.(ts|tsx|js|mjs|cjs|mts|cts)$/;
const EXTS = ['.ts', '.tsx', '.js', '.mjs', '.cjs', '.mts', '.cts', '.json'];

/** @param {string} p */
const isFile = (p) => {
  try {
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
};
/** @param {string} p */
const isDir = (p) => {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
};

// The current absolute path of `abs`, trying the other code extensions and
// <dir>/index.* when it is not there as named. Unknown paths come back as given.
/** @param {string} abs */
function probe(abs) {
  if (isFile(abs)) return abs;
  // A folder is itself (require resolves its index.*; readdir wants the folder),
  // also when a module of the same name sits beside it (editor/addons, addons.mjs).
  if (isDir(abs)) return abs;
  const stem = CODE.test(abs) ? abs.replace(CODE, '') : abs;
  for (const ext of EXTS) if (isFile(stem + ext)) return stem + ext;
  return abs;
}

/** @param {string} rel */
const exists = (rel) => isFile(path.join(ROOT, rel)) || isDir(path.join(ROOT, rel)) || probe(path.join(ROOT, rel)) !== path.join(ROOT, rel);

// Old layout path (relative to the repository root) -> new layout path.
/** @param {string} rel */
function relocate(rel) {
  rel = String(rel).replace(/\\/g, '/').replace(/^\.\//, '');
  if (rel === '' || rel.startsWith('src/') || rel.startsWith('../')) return rel;
  if (exists(rel)) return rel; // still where it was: agent-guard.js, package.json, scripts/, test/, templates/, build/ ...
  if (rel === 'preload' || rel === 'preload.js') return 'src/preload/index.ts';
  if (rel === 'public') return 'src/renderer/legacy';
  if (rel.startsWith('public/')) {
    const rest = rel.slice('public/'.length);
    // The editor (RF4): public/editor/** and public/codemirror-setup.js are in src/renderer/editor/.
    if (rest === 'editor' || rest.startsWith('editor/')) return 'src/renderer/' + rest;
    if (rest.replace(CODE, '') === 'codemirror-setup') return 'src/renderer/editor/' + rest;
    // The pages (R24): src/renderer/<page>.html, Vite's inputs, out of legacy/.
    if (/^[\w-]+\.html$/.test(rest) && exists('src/renderer/' + rest)) return 'src/renderer/' + rest;
    const base = rest.replace(CODE, '');
    if (TERMINAL.has(base)) return 'src/renderer/terminal/' + rest;
    if (PLANS.has(base)) return 'src/renderer/views/plans/' + rest;
    if (FILES.has(base)) return 'src/renderer/views/files/' + rest;
    if (Object.hasOwn(TRANSCRIPT, base)) return 'src/renderer/' + TRANSCRIPT[base] + rest.slice(base.length);
    if (VIEWER.has(base)) return 'src/renderer/views/viewer/' + rest;
    if (Object.hasOwn(VIEWS, base)) return `src/renderer/views/${VIEWS[base]}/` + rest;
    if (base === OVERVIEW_DOCK) return 'src/renderer/views/overview/dock' + rest.slice(base.length);
    if (base === OVERVIEW_PAGE) return 'src/renderer/views/overview/overview' + rest.slice(base.length);
    if (base === SIDEBAR_BRIDGE) return 'src/renderer/views/sidebar/two-windows' + rest.slice(base.length);
    if (COMMON.has(base)) return 'src/common/' + rest;
    // The command catalog's snapshot (R23h): beside the harnesses that build it, inside the main bundle.
    if (rest === 'command-catalog.generated.json') return 'src/main/harnesses/commands/' + rest;
    // A classic helper the pages no longer load (R23a) that the tests still run: testing/classic/ (classic/pages.js).
    if (!exists('src/renderer/legacy/' + rest) && (exists('testing/classic/' + rest) || require('./page-helpers').NAMES.includes(rest))) return 'testing/classic/' + rest;
    return 'src/renderer/legacy/' + rest;
  }
  if (rel === 'workers' || rel.startsWith('workers/')) return 'src/' + rel;
  if (exists('src/main/' + rel)) return 'src/main/' + rel;
  return rel;
}

/**
 * Absolute current path of a file named by its old (or new) path from the repository root.
 * @param {string} rel
 */
function file(rel) {
  const relocated = relocate(rel);
  // utils.js, icons.js and tool-window.js, built from the TypeScript modules (testing/page-helpers.js).
  const generated = relocated.startsWith('testing/classic/') ? require('./page-helpers').helperFile(relocated.slice('testing/classic/'.length)) : null;
  return generated ?? probe(path.join(ROOT, relocated));
}

/**
 * Text of that file.
 * @param {string} rel
 */
function read(rel) {
  return fs.readFileSync(file(rel), 'utf8');
}

/**
 * Text of that file as JavaScript a vm can run: a .ts file's types are
 * replaced by spaces (Node's stripTypeScriptTypes, strip mode), so every
 * other character stays where it was and a cut between two markers is the
 * same code. Other files come back as read() gives them.
 * @param {string} rel
 */
function code(rel) {
  const abs = file(rel);
  const text = fs.readFileSync(abs, 'utf8');
  if (!/\.(ts|mts|cts)$/.test(abs)) return text;
  const { stripTypeScriptTypes } = /** @type {{ stripTypeScriptTypes(code: string, options: { mode: 'strip' }): string }} */ (require('module'));
  // It is experimental in Node 24: keep its one warning out of the test output.
  const emitWarning = process.emitWarning;
  process.emitWarning = /** @type {typeof process.emitWarning} */ (
    (warning, ...rest) => {
      if (String(typeof warning === 'string' ? warning : warning.message).includes('stripTypeScriptTypes')) return;
      return emitWarning.call(process, warning, .../** @type {[any]} */ (rest));
    }
  );
  try {
    return stripTypeScriptTypes(text, { mode: 'strip' });
  } finally {
    process.emitWarning = emitWarning;
  }
}

/**
 * The current absolute path of a module that main.js (or another file of
 * src/main) requires by a relative specifier ('./db', '../renderer/legacy/x'),
 * for a test that runs a cut of main.js in a vm with its own require. A
 * specifier in the old layout ('./public/x') resolves as file() does.
 * @param {string} spec
 */
function fromMain(spec) {
  const abs = path.resolve(path.dirname(file('main.js')), spec);
  const found = probe(abs);
  if (isFile(found) || isDir(found)) return found;
  return file(String(spec).replace(/^\.\//, ''));
}

module.exports = { ROOT, file, read, code, relocate, probe, fromMain };
