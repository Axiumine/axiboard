// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// What a step of project-page.js's page reads and does after it loaded: the snapshot, the menus, the ResizeObservers, opening a project.
const { must } = require('../../must.ts');
const { svgHash } = require('./project-page-setup');

/**
 * @param {object} page what loadProjectPage made
 * @param {import('./types').Golden} page.golden testing/golden
 * @param {import('./env').LegacyEnv<import('./types').ProjectWindow>} page.env
 * @param {string[]} page.log what the stand-ins recorded
 * @param {(v: unknown) => string} page.fmt what the log says of an argument
 * @param {import('./types').ResizeEntry[]} page.observers
 * @param {import('./types').Project[]} page.projects
 * @param {() => import('./types').MenuItem[] | null} page.lastMenu the items showContextMenu was last given
 */
function stepHelpers({ golden, env, log, fmt, observers, projects, lastMenu }) {
  const w = env.window;
  const doc = env.document;

  /** The html of `selector`, each svg reduced to a hash of itself (the icons are many and long, and a change of one still shows). @param {string} selector */
  const htmlOf = (selector) => {
    const node = doc.querySelector(selector);
    if (!node) return '';
    const copy = doc.importNode(node, true);
    for (const svg of [...copy.querySelectorAll('svg')]) {
      const stand = doc.createElement('svg');
      stand.setAttribute('data-icon', svgHash(golden, svg));
      svg.replaceWith(stand);
    }
    return golden.normalizeHtml(copy, { skip: '' });
  };
  /** The saved choices that changed since the step before. */
  let lastStorage = env.localStorage.dump();
  const storageChanges = () => {
    const now = env.localStorage.dump();
    /** @type {Record<string, unknown>} */
    const changed = {};
    for (const key of new Set([...Object.keys(now), ...Object.keys(lastStorage)])) {
      if (now[key] === lastStorage[key]) continue;
      let value = now[key] ?? null;
      try {
        if (value !== null) value = JSON.parse(value);
      } catch {
        /* text */
      }
      changed[key] = value;
    }
    lastStorage = now;
    return changed;
  };
  /** The html of the step before, per key: a step that draws the same says so. */
  /** @type {Map<string, string>} */ const lastHtml = new Map();
  /** What the shared state says, beside the HTML: the selection, the working layout, the selected project's tab and session. */
  /** @type {() => unknown} */ const uiState = () => {
    const ui = w.projectsUi;
    const sel = ui.selectedProjectId;
    const nav = sel && ui.navigationByProject.get(sel);
    return JSON.parse(
      JSON.stringify({
        selected: sel,
        working: ui.working,
        tab: nav ? nav.tab : null,
        tabSession: nav ? nav.sessionId : null,
        track: sel ? (ui.trackByProject[sel] ?? null) : null,
        activeTab: w.activeTab,
        activeSessionId: w.activeSessionId,
        doneCardsOpen: Object.keys(ui.doneCardsOpen).sort(),
        archivedOpen: Object.keys(ui.archivedOpen).sort(),
        expandedProjects: Object.keys(ui.expandedProjects).sort(),
        otherOpen: ui.otherOpen,
        otherFolders: Object.keys(ui.otherFolders).sort(),
        expandedLists: Object.keys(ui.expandedLists).sort(),
        groupMode: ui.groupMode,
        title: doc.title,
      }),
    );
  };
  /**
   * A step: the html of #main (and more selectors by key), the window.api calls, the stand-ins' log, the dialogs,
   * the saved choices that changed and the shared UI state.
   * @param {string} label
   * `selectors` (key → selector) replaces the default { html: '#main' }.
   * @param {{ selectors?: Record<string, string>, extra?: Record<string, unknown> }} [more]
   */
  const snap = (label, more = {}) => {
    /** @type {Record<string, string>} */
    const htmls = {};
    for (const [key, selector] of Object.entries(more.selectors || { html: '#main' })) {
      const html = htmlOf(selector);
      htmls[key] = lastHtml.get(key + selector) === html ? '= the html of the step before' : html;
      lastHtml.set(key + selector, html);
    }
    return {
      step: label,
      ...htmls,
      calls: env.fake.take(),
      log: log.splice(0),
      dialogs: env.dialogs.splice(0),
      storage: storageChanges(),
      ui: uiState(),
      focus: doc.activeElement === doc.body ? 'body' : fmt(doc.activeElement),
      ...(more.extra || {}),
    };
  };

  /** The items of the last menu showContextMenu was given. */
  const menu = () => lastMenu();
  /**
   * Chooses an item of the last menu (a path of labels goes through submenus) as a click does, then lets promises settle.
   * @param {...string} labels
   */
  const menuClick = async (...labels) => {
    let items = lastMenu();
    /** @type {import('./types').MenuItem | undefined} */
    let item;
    for (const label of labels) {
      item = (items || []).find((i) => i.label === label);
      if (!item) throw new Error(`project page: no menu item "${label}" in ${JSON.stringify((items || []).map((i) => i.label || i.head || '-'))}`);
      items = item.submenu || null;
    }
    if (!item?.onClick) throw new Error(`project page: menu item "${labels.join(' > ')}" has no onClick`);
    const out = item.onClick();
    await env.settle();
    return out;
  };
  /** Runs the callbacks of the ResizeObservers that watch an element (all of them, or those watching `selector`). @param {string} [selector] */
  const resize = async (selector) => {
    for (const observer of observers.slice()) {
      if (selector && !observer.targets.some((t) => t.matches && t.matches(selector))) continue;
      observer.callback([], observer);
    }
    await env.settle();
  };
  /** The html of a detached node (a card a function returned), as a step shows it. @param {Node} node */
  const nodeHtml = (node) => {
    const holder = doc.createElement('div');
    holder.appendChild(node.cloneNode(true));
    for (const svg of [...holder.querySelectorAll('svg')]) {
      const stand = doc.createElement('svg');
      stand.setAttribute('data-icon', svgHash(golden, svg));
      svg.replaceWith(stand);
    }
    return golden.normalizeHtml(holder, { skip: '', inner: true });
  };
  /** Selects a project and shows its page (showProjectOverview) on a tab, as the sidebar's click does. */
  const open = async (/** @type {string} */ id = 'p1', /** @type {string} */ tab) => {
    await env.run((win) => {
      win.projectsUi.selectedProjectId = id;
      if (tab) win.setProjectTab(id, tab);
      win.showProjectOverview();
    });
  };
  /** The step's project, by id. @param {string} id */
  const project = (/** @type {string} */ id) =>
    must(
      projects.find((p) => p.id === id),
      id,
    );

  return { snap, menu, menuClick, resize, nodeHtml, open, project };
}

module.exports = { stepHelpers };
