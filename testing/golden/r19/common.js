// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// Shared by the R19 scenario files (the session window and its host): the
// runner every scenario goes through. The page is session-window-page.js.
const fs = require('node:fs');
const path = require('node:path');

const DESKTOP = path.resolve(__dirname, '../../..');
const LEGACY_DIR = path.join(DESKTOP, 'src/renderer/legacy');
const { legacyOrClassic } = require('../../classic/pages');
const GOLDENS = path.join(__dirname, '__goldens__');

/** Is the classic script still a file of src/renderer/legacy (phase A), or has it become a module (phase B)? @param {string} name */
const legacyExists = (name) => fs.existsSync(legacyOrClassic(LEGACY_DIR, name));

/**
 * Loads a page, runs `body(page, add)` and closes it. `add(name, extra, selector)` takes a snapshot of
 * `selector` (default `region`) and adds it to the steps.
 * @template {{ env: { close(): void }, snap(selector: string): Record<string, unknown> }} P
 * @param {typeof import('../index')} golden
 * @param {Promise<P>} pagePromise
 * @param {(page: P, add: import('./types').AddStep) => Promise<void>} body
 * @param {string} [region]  the selector of the HTML each step carries
 */
async function runPage(golden, pagePromise, body, region = '#terminal-area') {
  const page = await pagePromise;
  /** @type {import('./types').Step[]} */
  const steps = [];
  const add = (/** @type {string} */ name, /** @type {Record<string, unknown>} */ extra = {}, /** @type {string} */ selector = region) => {
    steps.push({ step: name, ...extra, ...page.snap(selector) });
  };
  try {
    await body(page, add);
  } finally {
    page.env.close();
  }
  return { steps };
}

/** A copy of `value` through JSON, so of the test's own realm. @returns {unknown} */
const plain = (/** @type {unknown} */ value) => JSON.parse(JSON.stringify(value));

module.exports = { plain, runPage, legacyExists, GOLDENS, LEGACY_DIR, DESKTOP };
