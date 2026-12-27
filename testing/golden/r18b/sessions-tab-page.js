// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// A jsdom page for a project's Sessions tab (sessions-tab.js and, later, the
// TypeScript module that replaces it). It is r18a's Overview page
// (r18a/overview-page.js: the sidebar, #main, #terminal-area with its header and
// #terminals, the Overview's modules, R17's tiles and the grid, real) with
// sessions-tab.js on top, loaded as index.html does: the legacy file while it
// exists, else its LEGACY entry of testing/renderer-classic.js (installed before
// the classic scripts, as the islands bundle is).
//
// The page also has what projects-view.js gives the tab: stand-ins that record
// what they were called with (the page's `log`): selectedProject,
// projectTabSession, setProjectTab, showProjectOverview, enterWorking (which
// ends in syncSessionsBar, as the real one does), runningWorkInProject,
// confirmStopWork, stopRunningWork and the sidebar drawer's rows. What the
// scenarios change (which sessions run, whether a stop is confirmed) is in
// `config`.
const { loadOverviewPage } = require('../r18a/overview-page');

/** The buttons of the session in focus, as #terminal-header has them (before the file browser's toggle, then Stop). */
const HEADER_BUTTONS = `<button id="command-catalog-btn" title="Commands">C</button><button id="prompt-improver-btn" title="Improve prompt">I</button><button id="project-files-btn" title="Files">F</button><button id="terminal-stop-btn">Stop</button>`;

/** @typedef {import('./types').SessionsTabPageOptions} SessionsTabPageOptions */

/** @param {import('./types').OverviewPage} page @returns {page is import('./types').OverviewPage<import('./types').SessionsTabWindow>} */
const hasSessionsTab = (page) => 'sessionsTabMode' in page.w;

/** @param {import('./types').StandInWindow} w @returns {Map<string, string>} */
const rememberedMap = (w) => new w.Map();

/**
 * The page.
 * @param {import('./types').Golden} golden testing/golden
 * @param {SessionsTabPageOptions} [opts]
 * @returns {Promise<import('./types').SessionsTabPage>}
 */
async function loadSessionsTabPage(golden, opts = {}) {
  /** What the scenarios change in what the stand-ins say. */
  /** @type {import('./types').SessionsTabPage['config']} */ const config = {
    /** session ids reported as the project's running sessions */ running: [],
    busy: [],
    confirm: true,
    /** what tab and session the project remembers */ remembered: null,
  };
  /** @type {import('./types').OverviewPage} */ const page = await loadOverviewPage(golden, {
    sessions: 8,
    ready: true,
    state: () => 'running',
    ...opts,
    sessionsTab: true,
    pageHtml: (/** @type {string} */ html) => (opts.headerButtons === false ? html : html.replace('<button id="terminal-stop-btn">Stop</button>', HEADER_BUTTONS)),
    extra: (/** @type {import('./types').StandInWindow} */ w, /** @type {import('./types').StandInTools} */ { log, short, doc }) => ({
      // projects-view.js's reads a missing session as no project.
      projectForSession: ((/** @type {import('./types').OverviewWindow['projectForSession']} */ original) => (/** @type {import('../r18a/types').PageSession | null} */ session) => (session ? original(session) : null))(w.projectForSession),
      projectsUi: { selectedProjectId: 'p1', remembered: rememberedMap(w), working: false },
      selectedProject: () => w.cachedProjectTreeAll.projects.find((p) => p.id === w.projectsUi.selectedProjectId) || null,
      projectTabSession: () => (config.remembered ? w.sessionMap.get(config.remembered) || null : null),
      setProjectTab: (/** @type {import('./types').PageProject} */ project, /** @type {string} */ tab) => log.push(`setProjectTab ${project.id} ${tab}`),
      showProjectOverview: () => log.push('showProjectOverview'),
      enterWorking: (/** @type {import('./types').PageProject} */ project, /** @type {import('../r18a/types').PageSession | null} */ session) => {
        log.push(`enterWorking ${project.id} ${session ? short(session.sessionId) : 'no session'}`);
        w.projectsUi.selectedProjectId = project.id;
        w.projectsUi.working = true;
        doc.getElementById('main').classList.add('project-working');
        w.syncSessionsBar?.();
      },
      runningWorkInProject: (/** @type {import('./types').PageProject} */ project) => {
        log.push(`runningWorkInProject ${project.id}`);
        return {
          sessions: config.running.map((id) => w.sessionMap.get(id)).filter(Boolean),
          tasks: [{ label: 'dev' }],
          busy: config.busy.map((id) => w.sessionMap.get(id)).filter(Boolean),
        };
      },
      confirmStopWork: async (/** @type {import('./types').PageProject} */ project, /** @type {import('./types').RunningWork} */ running) => {
        log.push(`confirmStopWork ${project.id} [${running.sessions.map((s) => short(s.sessionId)).join(',')}] busy [${running.busy.map((s) => short(s.sessionId)).join(',')}]`);
        return config.confirm;
      },
      stopRunningWork: async (/** @type {import('./types').RunningWork} */ running) => {
        log.push(`stopRunningWork [${running.sessions.map((s) => short(s.sessionId)).join(',')}]`);
      },
      refreshSidebar: () => log.push('refreshSidebar'),
    }),
  });
  if (!hasSessionsTab(page)) throw new Error('r18b: no sessions-tab.js on the page');
  const { w, doc, env } = page;

  /** The place of each part of a drag: what the page needs for dropping onto a session shown alone. */
  const rects = { container: { left: 100, top: 50, width: 400, height: 300 } };
  /** @type {import('./types').RectPrototype} */ const proto = w.HTMLElement.prototype;
  const previous = proto.getBoundingClientRect;
  proto.getBoundingClientRect = function () {
    if (this.classList.contains('terminal-container') && this.classList.contains('visible') && this.parentElement && this.parentElement.id === 'terminals') {
      const r = rects.container;
      return { left: r.left, top: r.top, width: r.width, height: r.height, right: r.left + r.width, bottom: r.top + r.height, x: r.left, y: r.top };
    }
    return previous.call(this);
  };

  /** The pending DOM of the project's drawer in the sidebar: a row for each session id. */
  const drawerRows = (/** @type {string[]} */ ids, /** @type {string[]} */ pinned = []) => {
    const content = doc.getElementById('sidebar-content');
    content.innerHTML = '';
    for (const id of ids) {
      const row = doc.createElement('div');
      row.className = 'pane-session';
      row.dataset.sessionId = id;
      if (pinned.includes(id)) {
        row.dataset.orderGroup = 'pinned';
        row.draggable = true;
      }
      row.innerHTML = '<span class="pane-title">Row</span><button class="pane-btn" type="button">x</button>';
      content.appendChild(row);
    }
    return /** @type {import('./types').RowLookup} */ ((id) => content.querySelector(`.pane-session[data-session-id="${id}"]`));
  };

  /** The tile layouts the Session tab saved. */
  const layouts = () => {
    const text = env.localStorage.getItem('tileLayouts.v1');
    if (!text) return null;
    try {
      return JSON.stringify(JSON.parse(text));
    } catch {
      return text;
    }
  };

  /** The project p1 and p2. */
  const projects = () => w.cachedProjectTreeAll.projects;

  return Object.assign(page, { config, rects, drawerRows, layouts, projects });
}

module.exports = { loadSessionsTabPage, HEADER_BUTTONS };
