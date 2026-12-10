// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// Shared by the R18b scenario files (closed cards, groups, pan, the Sessions
// tab): the runner every scenario goes through and a few helpers. The page
// itself is r18a's (testing/golden/r18a/overview-page.js).
const fs = require('node:fs');
const path = require('node:path');

const DESKTOP = path.resolve(__dirname, '../../..');
const LEGACY_DIR = path.join(DESKTOP, 'src/renderer/legacy');
const { legacyOrClassic } = require('../../classic/pages');
const GOLDENS = path.join(__dirname, '__goldens__');

/** Is the classic script still a file of src/renderer/legacy (phase A), or has it become a module (phase B)? @param {string} name */
const legacyExists = name => fs.existsSync(legacyOrClassic(LEGACY_DIR, name));

/**
 * Loads a page, runs `body(page, add)` and closes it. `add(name, extra, selector)` takes a snapshot of
 * `selector` (default `region`) and adds it to the steps.
 * @param {any} golden
 * @param {Promise<any>} pagePromise
 * @param {(page: any, add: (name: string, extra?: object, selector?: string) => void) => Promise<void>} body
 * @param {string} [region]  the selector of the HTML each step carries
 */
async function runPage(golden, pagePromise, body, region = '#main') {
  const page = await pagePromise;
  /** @type {object[]} */
  const steps = [];
  const add = (/** @type {string} */ name, /** @type {object} */ extra = {}, /** @type {string} */ selector = region) => {
    steps.push({ step: name, ...extra, ...page.snap(selector) });
  };
  try {
    await body(page, add);
  } finally {
    page.env.close();
  }
  return { steps };
}

/** Saved overview prefs under the page's key. @param {any} prefs */
const saved = prefs => ({ 'overview.prefs.v1': JSON.stringify(prefs) });

module.exports = { runPage, saved, legacyExists, GOLDENS, LEGACY_DIR, DESKTOP };
