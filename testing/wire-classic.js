// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// The builds of the classic test bundles with their seams filled, as the page fills them (src/renderer/app/wire): a
// module that is called through a seam gets what it calls from there, with what the bundle has for each import (the
// real module, or the harness's stand-in).
const path = require('node:path');
const { buildWithShims } = require('./module-shims');

const RENDERER = path.resolve(__dirname, '../src/renderer');

/** The modules (under src/renderer, without extension) that hold what app/wire gives. */
const SEAMS = [
  'app/shell/seams',
  'terminal/terminal-host',
  'terminal/replay-hooks',
  'views/files/project-chrome',
  'views/project-files/files-env',
  'views/git-changes/page-deps',
  'views/git-graph/page-deps',
  'views/git-workspace/workspace',
  'views/overview/overview-state',
  'views/project-page/page-seams',
  'views/projects/list-actions',
  'views/stopped-session/stopped-seam',
  'views/tiles/tile-own',
  'views/worktrees/wt-painters',
];

/** The shell modules whose calls of the views app/wire/shell.ts gives. */
const SHELL_SEAMED = ['app/shell/activity', 'app/shell/open-session', 'app/shell/projects', 'app/shell/running', 'app/shell/sidebar-controls'];

/** An esbuild metafile's input as a path under src/renderer without extension (its namespace and query dropped). @param {string} input */
function moduleOf(input) {
  const [file = ''] = input.replace(/^[a-z-]+:(?=[./])/, '').split('?');
  return path
    .relative(RENDERER, path.resolve(file))
    .split(path.sep)
    .join('/')
    .replace(/\.tsx?$/, '');
}

/**
 * `options` (a build with a stdin entry) with `head` before the entry's source.
 * @template {import('esbuild').BuildOptions} T
 * @param {T} options
 * @param {string} head
 * @returns {T}
 */
function withHead(options, head) {
  const stdin = options.stdin;
  return { ...options, stdin: { ...stdin, contents: head + String(stdin?.contents) } };
}

/**
 * The options to build again when `built`, the first bundle of `options`, takes in a seam (the page wired at the head of
 * the entry), else null.
 * @template {import('esbuild').BuildOptions} T
 * @param {T} options
 * @param {{ metafile?: import('esbuild').Metafile }} built
 * @returns {T | null}
 */
function again(options, built) {
  if (!Object.keys(built.metafile?.inputs ?? {}).some((input) => SEAMS.includes(moduleOf(input)))) return null;
  const from = path.relative(String(options.stdin?.resolveDir), path.join(RENDERER, 'app/wire')).split(path.sep).join('/');
  const specifier = from.startsWith('.') ? from : `./${from}`;
  return withHead(options, `import { wirePage as __axWirePage } from ${JSON.stringify(specifier)};\n__axWirePage();\n`);
}

/**
 * esbuild.buildSync, wired; the result has its metafile.
 * @param {import('esbuild').BuildOptions & { write: false }} options
 */
function buildWiredSync(options) {
  const esbuild = require('esbuild');
  const first = esbuild.buildSync({ ...options, metafile: true });
  const next = again(options, first);
  return next ? esbuild.buildSync({ ...next, metafile: true }) : first;
}

/**
 * esbuild.build (the one that takes plugins), wired.
 * @param {import('esbuild').BuildOptions & { write: false }} options
 */
async function buildWired(options) {
  const esbuild = require('esbuild');
  const first = await esbuild.build({ ...options, metafile: true });
  const next = again(options, first);
  return next ? esbuild.build(next) : first;
}

/**
 * A bundle of shell modules alone, whose other modules are shims (module-shims.js): their seams, filled with the shims.
 * @param {Record<string, unknown> & import('esbuild').BuildOptions} options
 * @param {string[]} shims
 * @param {string[]} modules
 */
function buildShimmed(options, shims, modules) {
  const lines = modules.some((m) => SHELL_SEAMED.includes(m)) ? ["import { wireShell } from './app/wire/shell';", 'wireShell();'] : [];
  // A start says how its replay ended to the session window.
  if (modules.includes('app/shell/open-session')) lines.push("import * as axSessionWindow from './views/session-window/session-window';", "import { setReplayHooks } from './terminal/replay-hooks';", 'setReplayHooks(axSessionWindow);');
  return buildWithShims(lines.length ? withHead(options, `${lines.join('\n')}\n`) : options, shims);
}

/**
 * The lines that re-export a module given whole (an `import * as` of app/wire), with the `members` that are `listed` as
 * the page's functions of their names (`fwd`, renderer-classic-forward.js).
 * @param {string} from the module, as the line's source
 * @param {string[]} members
 * @param {Set<string | undefined>} listed
 */
function wholeModule(from, members, listed) {
  return [`export * from ${from};`, ...members.filter((member) => listed.has(member)).map((member) => `export const ${member} = fwd(${JSON.stringify(member)});`)];
}

module.exports = { buildWired, buildWiredSync, buildShimmed, wholeModule };
