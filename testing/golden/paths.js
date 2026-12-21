// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// paths.js — where the legacy renderer pages live. The port moves
// public/ to src/renderer/legacy/: the harness takes
// whichever exists, the new place first.
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const DESKTOP_ROOT = path.resolve(__dirname, '..', '..');

/** The folder of the legacy pages' files: their styles and the classic scripts (the pages themselves are in src/renderer since R24: pageFile). */
function legacyRoot() {
  for (const dir of [path.join(DESKTOP_ROOT, 'src', 'renderer', 'legacy'), path.join(DESKTOP_ROOT, 'public')]) {
    if (fs.existsSync(path.join(dir, 'style.css'))) return dir;
  }
  return path.join(DESKTOP_ROOT, 'public');
}

/**
 * The file a page's script src names. In the src/ layout the pages' folder no
 * longer holds everything they load: the build copies src/common/*.js next to
 * them, and node_modules is one folder further up (out/renderer is two levels
 * under the repository root, as src/renderer/legacy is, but the sources still say
 * ../node_modules/). So from src/renderer/legacy, a src that is not there is
 * looked for where the build takes it from.
 * @param {string} root
 * @param {string} src
 */
function resolveScript(/** @type {string} */ root, /** @type {string} */ src) {
  const file = path.resolve(root, src);
  if (fs.existsSync(file)) return file;
  if (path.resolve(root) !== path.join(DESKTOP_ROOT, 'src', 'renderer', 'legacy')) return file;
  if (src.startsWith('../node_modules/')) return path.join(DESKTOP_ROOT, src.slice('../'.length));
  const common = path.join(DESKTOP_ROOT, 'src', 'common', src);
  if (fs.existsSync(common)) return common;
  // A classic helper the pages no longer load (R23a): the copy the tests keep (testing/classic/pages.js).
  const generated = require('../page-helpers').helperFile(src);
  if (generated) return generated;
  const classic = path.join(DESKTOP_ROOT, 'testing', 'classic', src);
  return fs.existsSync(classic) ? classic : file;
}

/**
 * A page's HTML file. R24 moved the pages out of src/renderer/legacy to
 * src/renderer/<page>.html (Vite's inputs, one folder up): read from the
 * legacy root, a page is found there; from any other root, in that root.
 * @param {string} page  'index' or 'index.html'
 * @param {string} [root]
 */
function pageFile(/** @type {string} */ page, /** @type {string} */ root = legacyRoot()) {
  const name = page.replace(/\.html$/, '') + '.html';
  const moved = path.join(DESKTOP_ROOT, 'src', 'renderer', name);
  if (path.resolve(root) === path.join(DESKTOP_ROOT, 'src', 'renderer', 'legacy') && fs.existsSync(moved)) return moved;
  return path.join(root, name);
}

module.exports = { DESKTOP_ROOT, legacyRoot, resolveScript, pageFile };
