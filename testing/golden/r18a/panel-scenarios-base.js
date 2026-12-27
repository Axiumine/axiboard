// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// What the modules of panel-scenarios.js share: the SCENARIOS they add to, and how one runs.

const { loadPanelPage } = require('./panel-page');

/** @type {Record<string, (golden: typeof import('../index')) => Promise<object>>} */
const SCENARIOS = {};

/**
 * Runs `body(page, step)`, where step(name) records a snapshot; closes the page.
 * @param {typeof import('../index')} golden
 * @param {(page: import('./panel-page').PanelPage, step: (name: string, selector?: string) => void) => Promise<object | void>} body
 * @param {import('./panel-page').PanelPageOptions} [opts]
 */
async function steps(golden, body, opts) {
  const page = await loadPanelPage(golden, opts);
  /** @type {object[]} */
  const out = [];
  const step = (/** @type {string} */ name, /** @type {string} */ selector = '#overview-panel') => {
    out.push({ step: name, ...page.snap(selector) });
  };
  try {
    const extra = await body(page, step);
    return { ...(extra || {}), steps: out };
  } finally {
    page.env.close();
  }
}

module.exports = { SCENARIOS, steps };
