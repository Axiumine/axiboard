// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// load-legacy.js — a legacy page in jsdom: its HTML, then its classic
// <script> tags run in tag order in the window's own context (one global
// scope, as in Electron), with the fakes of env.js.
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createEnv, withView } = require('./env');
const { legacyRoot, resolveScript, pageFile } = require('./paths');
const { themeBootSource } = require('../theme-boot');
const { islandsEntry, islandsSource } = require('../islands-build');
const { withRemovedTags, BUILT_CLASSIC } = require('../classic/pages');

/**
 * index.html's containers (R22a): the islands bundle renders them (app/shell/Containers.tsx). index.html run without
 * the bundle (or read as markup) gets them back where they were, right after <body> in place of the comment that marks
 * the spot, from the frozen markup test/app-containers.test.js pins to Containers.tsx.
 * @param {string} html
 * @param {boolean} [islands]  the islands bundle runs on this page (it renders them itself)
 */
function withAppContainers(/** @type {string} */ html, /** @type {boolean | undefined} */ islands = undefined) {
  // Only index.html itself: the comment it keeps where the markup was (a test's own page is left as it is).
  const at = /<body>\n\s*<!-- The page's containers[\s\S]*?-->\n {2}/;
  // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- one lazy run after a long literal opening, over pages of this repository and its tests
  if (islands || !at.test(html)) return html;
  const markup = fs.readFileSync(path.join(__dirname, 'r22a', 'index-body.html'), 'utf8');
  return html.replace(at, '<body>' + markup);
}

/** Scripts the build writes (no file in src/renderer/legacy), built in memory. @type {Record<string, () => string>} */
const BUILT = { 'theme-boot.js': themeBootSource, ...BUILT_CLASSIC };
/** Classic scripts that became modules but are still named by the pages the harnesses build (see testing/renderer-classic.js). */
const MOVED = new Set(['session-list.js', 'search-results.js']);

/**
 * How to build a script the build writes, or null: theme-boot.js, and with
 * `islands` the page's islands-<page>.js (testing/islands-build.js; without
 * it, the tag is missing and skipped, as it always was).
 */
function builtScript(/** @type {string} */ src, /** @type {boolean | undefined} */ islands, /** @type {string | undefined} */ file) {
  if (Object.hasOwn(BUILT, src)) return BUILT[src];
  // A pure script R21 moved to a TypeScript module (views/sidebar): the classic script that stands for it.
  if (MOVED.has(src) && file && !fs.existsSync(file)) return () => require('../renderer-classic').legacyScript(src);
  return islands && islandsEntry(src) ? () => islandsSource(src) : null;
}

/**
 * Vendor scripts that cannot run in jsdom (canvas, WebGL, workers): skipped
 * unless listed in `allow`. A view that needs them gets a stub through `globals`.
 */
const DEFAULT_DENY = [/(^|\/)@xterm\//, /(^|\/)codemirror-bundle\.js$/, /(^|\/)editor-(lang-[\w-]+|languages|lsp|vim)\.js$/, /(^|\/)pptx-preview-bundle\.js$/];

/** @typedef {import('./types').ScriptTag} ScriptTag */

/**
 * The page's script tags in order: `{src, file}` for an external script
 * (file resolved against `root`), `{inline, code}` for an inline one.
 * @param {string} html
 * @param {string} root
 */
function scriptTags(html, root) {
  /** @type {ScriptTag[]} */
  const tags = [];
  const re = /<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi;
  for (let m = re.exec(html); m; m = re.exec(html)) {
    const attrs = m[1];
    const type = /\btype\s*=\s*["']?([^"'\s>]+)/i.exec(attrs)?.[1];
    if (type && !/^(text|application)\/(javascript|ecmascript)$/i.test(type)) continue; // modules, JSON, templates
    const src = /\bsrc\s*=\s*["']([^"']+)["']/i.exec(attrs)?.[1];
    // A tag R23a took off the page, put back by withRemovedTags (testing/classic/pages.js).
    if (src) tags.push({ src, file: resolveScript(root, src.split(/[?#]/)[0]), removed: /\bdata-r23a\b/.test(attrs) });
    else if (m[2].trim()) tags.push({ src: `inline#${tags.length}`, inline: true, code: m[2] });
  }
  return tags;
}

/** Does a tag's src name this script: the same src, or the same path ending ("donate.js", "editor/x.js"). */
function sameScript(/** @type {string} */ src, /** @type {string | RegExp} */ wanted) {
  // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- the pattern comes from a test of this repository and runs on one script's short src
  if (wanted instanceof RegExp) return wanted.test(src);
  const a = src.replace(/^\.\//, '');
  const b = String(wanted).replace(/^\.\//, '');
  return a === b || a.endsWith('/' + b);
}

/** @typedef {import('./types').LegacyOptions} LegacyOptions */

/** A thrown value that carries a message: an Error of any realm. @returns {value is Error} */
const isError = (/** @type {unknown} */ value) => !!value && typeof value === 'object';

/**
 * The tags that run: those up to `upTo`, then those `scripts` picks. A script either lists that the page lacks throws.
 * @param {ScriptTag[]} all
 * @param {LegacyOptions} opts
 * @param {string} page
 */
function pickedTags(all, { upTo, scripts }, page) {
  let tags = all;
  if (upTo) {
    const at = tags.findIndex((t) => sameScript(t.src, upTo));
    if (at < 0) throw new Error(`loadLegacy: ${upTo} is not a script of ${page}`);
    tags = tags.slice(0, at + 1);
  }
  if (typeof scripts === 'function') return tags.filter((t) => scripts(t.src));
  if (!Array.isArray(scripts)) return tags;
  for (const wanted of scripts) {
    if (!tags.some((t) => sameScript(t.src, wanted))) throw new Error(`loadLegacy: ${wanted} is not a script of ${page}`);
  }
  return tags.filter((t) => scripts.some((w) => sameScript(t.src, w)));
}

/**
 * What the scripts of a page run with.
 * @typedef {{ env: import('./types').LegacyEnv, context: import('node:vm').Context, opts: LegacyOptions, page: string }} PageRun
 */

/**
 * The islands bundle of index.html is not built here: the UI primitives the page's scripts call by global name (RF2)
 * run in the page before them (and before beforeScripts, whose stand-ins replace them).
 * A stand-in the test gives in `globals` stays in place.
 * @param {PageRun} run
 */
function runPrimitives({ env, context, opts }) {
  new vm.Script(legacyPrimitivesScript(), { filename: 'ui/legacy-primitives.ts' }).runInContext(context);
  for (const [name, value] of Object.entries(opts.globals || {})) {
    Object.defineProperty(env.window, name, { value, configurable: true, writable: true, enumerable: true });
  }
}

/** Whether the deny list leaves this script out. @param {string} src @param {LegacyOptions} opts */
function denied(src, opts) {
  const deny = opts.deny || DEFAULT_DENY;
  const allow = opts.allow || [];
  // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- the patterns are the tests' own, on the address of a script of the page
  return deny.some((re) => re.test(src)) && !allow.some((w) => sameScript(src, w));
}

/** A tag's script: its own text, what the build would write, or its file's; null for a file that is not there. @param {ScriptTag} tag @param {boolean | undefined} islands */
function codeOf(tag, islands) {
  if (tag.inline) return tag.code ?? '';
  const built = builtScript(tag.src, islands, tag.file);
  if (built) return built();
  const file = tag.file ?? '';
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
}

/** A script that threw: kept in env.errors, or thrown again with its name, the window closed. @param {PageRun} run @param {string} src @param {unknown} error */
function scriptThrew({ env, opts }, src, error) {
  if (opts.onScriptError === 'collect') {
    env.errors.push(isError(error) ? error : new Error(String(error)));
    return;
  }
  if (isError(error)) error.message = `loadLegacy: ${src} threw while loading: ${error.message}`;
  env.close();
  throw error;
}

/** Runs one tag of the page, unless it is left out: noted then in env.skipped (denied) or env.missing. @param {PageRun} run @param {ScriptTag} tag */
function runTag(run, tag) {
  const { env, context, opts, page } = run;
  const { scripts } = opts;
  // A script listed in `scripts` or `allow` runs even when the deny list would skip it.
  const asked = Array.isArray(scripts) && scripts.some((w) => sameScript(tag.src, w));
  // With its islands bundle, the page has these globals already (testing/islands-build.js publishes them from
  // testing/page-names/app/page-globals.ts): their old tag stays out.
  if (tag.removed && opts.islands && !asked) return;
  if (!tag.inline && !asked && denied(tag.src, opts)) {
    env.skipped.push(tag.src);
    return;
  }
  const code = codeOf(tag, opts.islands);
  if (code === null) {
    // Built files (the *-bundle.js of `npm run bundle`) are not in a fresh checkout.
    if (opts.missing === 'throw') {
      env.close();
      throw new Error(`loadLegacy: ${tag.src} does not exist (${tag.file})`);
    }
    env.missing.push(tag.src);
    return;
  }
  try {
    new vm.Script(code, { filename: tag.inline ? `${page}#${tag.src}` : tag.file }).runInContext(context);
  } catch (error) {
    scriptThrew(run, tag.src, error);
  }
  env.loaded.push(tag.src);
}

/**
 * Builds a jsdom window from a legacy page and runs its classic scripts.
 * - `page`: 'index' or 'index.html' (default 'index'); its HTML is read from
 *   `root` (default: src/renderer/legacy/ when it exists, else public/), unless
 *   `html` gives it.
 * - `scripts`: which tags run, still in tag order: srcs (or path endings, or
 *   RegExps) or a filter; a listed src missing from the page throws. `upTo`:
 *   the tags up to and including that one. Neither: every tag.
 * - Vendor bundles in `deny` (DEFAULT_DENY) are skipped unless in `allow` or listed in `scripts`.
 * - The whole document is parsed before the first script runs (a script sees
 *   elements that come after its tag); DOMContentLoaded and load fire after
 *   the last one.
 * - `islands`: build and run the page's islands-<page>.js tag (src/renderer/islands/<page>.tsx).
 * - `onScriptError`: 'throw' (default, names the file) or 'collect' into env.errors.
 * - A script file that does not exist (a bundle not built) is skipped and
 *   listed in `env.missing`; `missing: 'throw'` makes it an error.
 * Returns the env (createEnv) plus html(selector), snapshot(selector), the
 * interactions (click, input, change, keydown, dispatch, tick, emit),
 * `loaded` (the srcs that ran), `skipped` (denied) and `missing`.
 * @param {LegacyOptions} [opts]
 * @returns {Promise<import('./types').LegacyEnv>}
 */
async function loadLegacy(opts = {}) {
  const root = opts.root || legacyRoot();
  const page = (opts.page || 'index').replace(/\.html$/, '') + '.html';
  // A page read from disk gets back the helper tags R23a took off it (their globals come from the islands harness's page-names publishers now):
  // a harness without that bundle runs them where they were (testing/classic/pages.js).
  const html = withAppContainers(opts.html ?? withRemovedTags(fs.readFileSync(pageFile(page, root), 'utf8'), page), opts.islands);
  const core = createEnv({ url: `http://localhost/${page}`, ...opts, html });
  /** @type {string[]} */
  const loaded = [];
  /** @type {string[]} */
  const skipped = [];
  /** @type {string[]} */
  const missing = [];
  const env = Object.assign(
    withView(
      core,
      () => core.document,
      (fn) => fn(),
    ),
    { loaded, skipped, missing },
  );

  const all = scriptTags(html, root);
  const tags = pickedTags(all, opts, page);
  const run = { env, context: env.dom.getInternalVMContext(), opts, page };
  if (opts.primitives !== false && all.some((t) => sameScript(t.src, 'islands-index.js'))) runPrimitives(run);
  if (opts.beforeScripts) opts.beforeScripts(env);
  for (const tag of tags) runTag(run, tag);

  // jsdom fires DOMContentLoaded and load on its own, after construction.
  if (env.document.readyState !== 'complete') {
    await new Promise((resolve) => env.window.addEventListener('load', resolve, { once: true }));
  }
  await env.settle();
  return env;
}

/** @type {string | null} */
let primitivesScript = null;
/**
 * src/renderer/ui/legacy-primitives.ts as one classic script, built once
 * by esbuild in a process of its own (esbuild does not run inside jsdom's realm).
 */
function legacyPrimitivesScript() {
  if (primitivesScript == null) {
    const { spawnSync } = require('node:child_process');
    const islands = path.join(__dirname, '..', '..', 'src', 'renderer', 'ui');
    const script =
      "require('esbuild').build({ stdin: { contents: \"import { installLegacyPrimitives } from './legacy-primitives';\\ninstallLegacyPrimitives();\\nimport { installLegacyPrimitives as publishNames } from '../../../testing/page-names/ui/legacy-primitives';\\npublishNames(window);\\n\", resolveDir: process.cwd(), sourcefile: 'legacy-primitives-entry.ts', loader: 'ts' }, bundle: true, format: 'iife', platform: 'browser', write: false, logLevel: 'silent' }).then(r => process.stdout.write(r.outputFiles[0].text), e => { console.error(e.message); process.exit(1); });";
    const run = spawnSync(process.execPath, ['-e', script], { cwd: islands, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, env: { ...process.env, NODE_OPTIONS: '' } });
    if (run.status !== 0) throw new Error(`loadLegacy: cannot build islands/legacy-primitives.ts: ${run.stderr}`);
    primitivesScript = run.stdout;
  }
  return primitivesScript;
}

/**
 * A legacy page's HTML with its <script> tags taken out: the markup a React
 * rewrite mounts into (renderReact({ html: legacyPageHtml('stats'), container: '#stats-viewer-body' })).
 * @param {string} page
 * @param {string} [root]
 */
function legacyPageHtml(/** @type {string} */ page, /** @type {string} */ root = legacyRoot()) {
  const file = pageFile(page, root);
  return withAppContainers(fs.readFileSync(file, 'utf8')).replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, '');
}

module.exports = { loadLegacy, legacyPageHtml, scriptTags, withAppContainers, DEFAULT_DENY };
