// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// What the modules of overview-scenarios.js share: the SCENARIOS they add to, and how one runs.

const { loadOverviewPage } = require('./overview-page');

/** @typedef {Awaited<ReturnType<typeof loadOverviewPage>>} OverviewPage */ /** @type {Record<string, (golden: typeof import('../index')) => Promise<object>>} */
const SCENARIOS = {};

/**
 * Loads the page, runs `body(page, add)` (add(name, extra) takes a snapshot) and closes it.
 * @param {typeof import('../index')} golden
 * @param {import('./overview-page').OverviewPageOptions} opts
 * @param {(page: OverviewPage, add: (name: string, extra?: object) => void) => Promise<void>} body
 */
async function run(golden, opts, body) {
  const page = await loadOverviewPage(golden, opts);
  /** @type {object[]} */
  const steps = [];
  const add = (/** @type {string} */ name, /** @type {object} */ extra = {}) => {
    steps.push({ step: name, ...extra, ...page.snap() });
  };
  try {
    await body(page, add);
  } finally {
    page.env.close();
  }
  return { steps };
}

/** Saved prefs under the page's key. @param {import('./types').OverviewSavedPrefs} prefs */
const saved = (prefs) => ({ 'overview.prefs.v1': JSON.stringify(prefs) });

const rect = (/** @type {number} */ width, /** @type {number} */ height) => () => ({ left: 0, top: 0, width, height, right: width, bottom: height, x: 0, y: 0 });

module.exports = { SCENARIOS, run, saved, rect };
