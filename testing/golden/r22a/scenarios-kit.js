// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// What the app shell's scenarios (scenarios.js) are made with: how one runs and what it reads of the page.
const { loadAppPage } = require('./app-page');
/** @import { AppPage, AppPageOptions, AddStep, Scenario, ScenarioBody } from './app-page-types' */
/** @import { Golden } from '../types' */

/** @type {Record<string, Scenario>} */
const SCENARIOS = {};

/** The regions most steps take. */
const LIST = '#sidebar-content';
const HEADER = '#terminal-header';
const STATUS = '#status-bar';
const TABS = '#sidebar-tabs';

/**
 * Loads the page, runs `body(page, add)` and closes it. `add(name, regions, extra)` takes a step.
 * @param {Golden} golden
 * @param {AppPageOptions['variant']} variant
 * @param {AppPageOptions} opts
 * @param {ScenarioBody} body
 */
async function run(golden, variant, opts, body) {
  const page = await loadAppPage(golden, { ...opts, variant: variant || 'legacy' });
  /** @type {object[]} */
  const steps = [];
  /** @type {AddStep} */
  const add = (name, regions = [], extra = {}, options = {}) => {
    steps.push({ step: name, ...extra, ...page.snap(regions, options) });
  };
  try {
    await body(page, add);
  } finally {
    page.close();
  }
  return { steps };
}

/** Defines a scenario. @param {string} name @param {AppPageOptions | ((golden: Golden) => AppPageOptions)} opts @param {ScenarioBody} body */
const scenario = (name, opts, body) => {
  SCENARIOS[name] = (golden, variant) => run(golden, variant, typeof opts === 'function' ? opts(golden) : opts, body);
};

/** @type {(el: HTMLElement) => el is HTMLInputElement} */
const isInput = (el) => 'placeholder' in el && 'value' in el;

/** The display of the main area's pages and the sidebar's panes: which one is on screen. @param {AppPage} page */
const shown = (page) => {
  const doc = page.doc;
  const byId = (/** @type {string} */ id) => {
    const el = doc.getElementById(id);
    if (!el) throw new TypeError(`no #${id}`);
    return el;
  };
  const searchInput = () => {
    const el = byId('search-input');
    if (!isInput(el)) throw new TypeError('#search-input is not an input');
    return el;
  };
  const look = (/** @type {string} */ id) => {
    const el = doc.getElementById(id);
    if (!el) return 'absent';
    /** @type {string[]} */
    const parts = [];
    if (el.style.display) parts.push(`display:${el.style.display}`);
    if (el.hidden) parts.push('hidden');
    return parts.join(' ') || 'shown';
  };
  return {
    main: Object.fromEntries(['placeholder', 'terminal-area', 'terminal-header', 'grid-viewer', 'stats-viewer', 'memory-viewer', 'plan-viewer', 'project-viewer', 'settings-viewer', 'process-viewer', 'jsonl-viewer', 'stopped-session'].map((id) => [id, look(id)])),
    sidebar: Object.fromEntries(['sidebar-content', 'projects-content', 'plans-content', 'stats-content', 'memory-content', 'session-filters', 'search-bar', 'overview-panel', 'files-filters', 'plans-filters', 'donate-bar', 'search-actions'].map((id) => [id, look(id)])),
    sidebarClass: byId('sidebar').className,
    sidebarWidth: byId('sidebar').style.width,
    tabs: [...doc.querySelectorAll('#sidebar-tabs .sidebar-tab')].map(
      (t) =>
        `${t.getAttribute('data-tab') || t.id}:${[...t.classList]
          .filter((c) => c !== 'sidebar-tab')
          .sort()
          .join('.')}`,
    ),
    searchPlaceholder: searchInput().placeholder,
    searchValue: searchInput().value,
    searchBar: byId('search-bar').className,
  };
};

module.exports = { SCENARIOS, run, scenario, shown, LIST, HEADER, STATUS, TABS };
