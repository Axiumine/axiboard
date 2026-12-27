// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// Shared by the R18b scenario files (closed cards, groups, pan, the Sessions
// tab): the runner every scenario goes through and a few helpers. The page
// itself is r18a's (testing/golden/r18a/overview-page.js).
const fs = require('node:fs');
const path = require('node:path');
const { must } = require('../../must.ts');

const DESKTOP = path.resolve(__dirname, '../../..');
const LEGACY_DIR = path.join(DESKTOP, 'src/renderer/legacy');
const { legacyOrClassic } = require('../../classic/pages');
const GOLDENS = path.join(__dirname, '__goldens__');

/** Is the classic script still a file of src/renderer/legacy (phase A), or has it become a module (phase B)? @param {string} name */
const legacyExists = (name) => fs.existsSync(legacyOrClassic(LEGACY_DIR, name));

/**
 * Loads a page, runs `body(page, add)` and closes it. `add(name, extra, selector)` takes a snapshot of
 * `selector` (default `region`) and adds it to the steps.
 * @template {{ snap(selector?: string): Record<string, unknown>, env: { close(): void } }} P
 * @param {import('./types').Golden} golden
 * @param {Promise<P>} pagePromise
 * @param {import('./types').Body<P>} body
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

/** Saved overview prefs under the page's key. @param {import('../r18a/types').OverviewSavedPrefs} prefs */
const saved = (prefs) => ({ 'overview.prefs.v1': JSON.stringify(prefs) });

/** The sort saved for a project's Sessions tab. @param {Storage} storage @returns {unknown} */
const savedSort = (storage) => {
  /** @type {{ sort: unknown }} */
  const prefs = JSON.parse(must(storage.getItem('overview.prefs.project.v1')));
  return prefs.sort;
};

/** The first two of a list the page has. @template T @param {T[]} list @returns {[T, T]} */
const two = (list) => [must(list[0]), must(list[1])];

module.exports = { two, runPage, saved, savedSort, legacyExists, GOLDENS, LEGACY_DIR, DESKTOP, must };
