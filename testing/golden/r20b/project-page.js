// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// A jsdom page for the project page shell (R20b): the main area for a project (which view to
// show, working mode, folder git state, the Overview page and its tab bar, the project window,
// track cards, Plan and Todos, Settings, the Move popover) as legacy
// projects-view.js (from "Main area: which project view to show" to the end) and
// project-window.js give it, and as the TypeScript modules under views/project-page/ give it
// once those scripts are gone. Driven through the page's globals and DOM events only, so the
// same scenarios (scenarios.js) run before and after the conversion (test/project-page-golden.test.js).
//
// THREE MODES, chosen here:
//  a) legacy (default while legacy/projects-view.js exists): project-window.js and projects-view.js
//     are loaded as classic scripts, in the tag order of index.html, after R20a's island.
//  b) mixed (env R20B_CONVERTED=1 while the legacy file exists): R20b's island runs right after
//     R20a's; project-window.js is loaded only when PROJECT_WINDOW is not on window yet, and
//     projects-view.js with every top-level declaration whose name already is on window taken
//     out (functions, consts and lets, the two window.api.on... listener blocks when
//     reloadPlanAndRender exists, the ResizeObserver block when syncWorkingHeaderHeight exists).
//     The converted halves can be checked one at a time: the part not converted yet still runs
//     from the legacy file.
//  c) converted (legacy/projects-view.js gone): R20b's island only.
//
// The page is index-like: the sidebar's #projects-content, #main with #placeholder, #project-viewer,
// #jsonl-viewer, #terminal-area, #terminal-header and #terminals. R20a's island (projectsUi, PICONS,
// the project tree helpers, buildSessionRow, the status dots, the session launches, the project
// list's functions) runs for real; legacy utils.js, icons.js, plan-parser.js and snooze.js too.
// What app.js, the dialogs, flows, schedules, the task runner, the Files, Git, Knowledge and Env
// tabs, the Sessions tab and the Overview give the page are stand-ins that record what they were
// called with (`log`): a stand-in never declares a name that projects-view.js or project-window.js
// declares. The project list (renderProjectList, refreshProjectDrawer(s)...) and the menus' item
// builders are stand-ins too, so these goldens do not follow R20a's own rendering.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

process.env.TZ = 'UTC';

const { legacyOrClassic } = require('../../classic/pages');
const { overviewResults, showOverview } = require('../overview-answers');
const { recorder } = require('./recorder.ts');
const { must } = require('../../must.ts');
const GOLDENS = path.join(__dirname, '__goldens__');

const { PAGE, REAL, legacyExists, mode, legacyMode, inline, withoutConverted, NOW, iso, makeSession, makeProject, svgHash, HARNESSES, planResult, LEGACY_DIR } = require('./project-page-setup');
const { stepHelpers } = require('./project-page-steps');

/** @typedef {import('./types').SessionState} SessionState */
/** @typedef {import('./types').ProjectPageOptions} ProjectPageOptions */

/**
 * The page.
 * @param {import('./types').Golden} golden testing/golden
 * @param {ProjectPageOptions} [opts]
 * @returns {Promise<import('./types').ProjectPage>}
 */
async function loadProjectPage(golden, opts = {}) {
  const { r20aIslandsScript } = require('../../r20a-islands-classic');
  const { r20bIslandsScript } = require('../../r20b-islands-classic');
  const m = mode();
  /** @type {import('./types').Project[]} */ const projects = JSON.parse(JSON.stringify(opts.projects || [makeProject('p1', { name: 'Alpha' })]));
  const visibleCount = opts.visibleCount ?? 10;

  // ---- the page's scripts ----
  // islands-index.js is not built here: its tag makes the harness run the RF2 primitives (showContextMenu,
  // bindScrollingTabs...). projects-view.js and project-window.js run through __loadPageScript (below) so the
  // mixed mode can leave out what the island published; the other scripts are the real ones.
  const tags = ['<script src="islands-index.js"></script>', ...REAL.map((name) => `<script src="${name}"></script>`), '<script>__loadPageScript("project-window.js")</script>', '<script>__loadPageScript("projects-view.js")</script>'];
  const query = new URLSearchParams();
  if (opts.window) {
    query.set('projectWindow', opts.window.projectId);
    if (opts.window.tab) query.set('tab', opts.window.tab);
    for (const key of /** @type {Array<'compare' | 'file'>} */ (['compare', 'file'])) {
      const value = opts.window[key];
      if (value !== undefined) query.set(key, typeof value === 'string' ? value : JSON.stringify(value));
    }
  }
  const url = `http://localhost/index.html${query.toString() ? `?${query}` : ''}`;
  const html = PAGE.replace('SCRIPTS', tags.join('\n'));

  /** @type {string[]} */
  const log = [];
  /** What a stand-in logs of an argument. @param {unknown} v @returns {string} */
  const fmt = (v) => {
    if (v === null) return 'null';
    if (v === undefined) return 'undefined';
    if (typeof v === 'function') return 'fn';
    if (typeof v === 'string') return JSON.stringify(v);
    if (typeof v !== 'object') return String(v);
    /** @type {{ nodeType?: number, localName?: string, nodeName?: string, id?: unknown, className?: unknown, sessionId?: unknown }} */
    const o = v;
    if (typeof o.nodeType === 'number') {
      return o.nodeType === 1 ? `<${o.localName}${o.id ? '#' + o.id : ''}${o.className && typeof o.className === 'string' ? '.' + o.className.trim().split(/\s+/).join('.') : ''}>` : `#${o.nodeName}`;
    }
    if (Array.isArray(o)) return `[${o.map(fmt).join(', ')}]`;
    if (typeof o.sessionId === 'string' && 'projectPath' in o) return `session:${o.sessionId}`;
    if ('root' in o && 'tracks' in o) return `project:${o.id}`;
    if (typeof o.id === 'string' && 'sessions' in o && !('root' in o)) return `track:${o.id}`;
    const text = JSON.stringify(golden.cloneArg(o));
    return text.length > 240 ? `${text.slice(0, 240)}...` : text;
  };
  const rec = recorder(log, fmt);

  const files = opts.files || {};
  const results = {
    getHarnesses: () => Promise.resolve(HARNESSES),
    switchProjectWindowTab: () => Promise.resolve({ switched: true }),
    readMemory: (/** @type {string} */ file) => {
      const project = projects.find((p) => file.startsWith(`${p.root}/`));
      const content = project ? files[project.id]?.[file.slice(project.root.length + 1)] : undefined;
      return Promise.resolve(content === undefined ? '' : content);
    },
    getProjectGitStatus: (/** @type {string} */ id, /** @type {unknown} */ options) => {
      const git = opts.git && opts.git[id];
      return Promise.resolve(typeof git === 'function' ? git(id, options) : (git ?? { ok: false }));
    },
    getProjectPlan: (/** @type {string} */ id) => {
      const project = projects.find((p) => p.id === id);
      const given = opts.plan && opts.plan[id];
      return Promise.resolve(typeof given === 'function' ? given(id) : (given ?? planResult(project ? project.root : '/demo/none')));
    },
    setProjectIcon: (/** @type {string} */ id, /** @type {string | null} */ png) => Promise.resolve({ ok: true, project: { id, icon: png ? 'icon.png' : null, iconUrl: png ? `file:///demo/icons/${id}.png` : null } }),
    ...overviewResults(NOW, (id) => projects.find((project) => project.id === id)),
    ...(opts.results || {}),
  };

  /** What the scenarios change in the page's geometry. */
  const geometry = { header: 0, tabsWidth: opts.tabsOverflow ? 800 : 0, tabWidth: 100 };
  /** @type {import('./types').ResizeEntry[]} */
  const observers = [];
  /** @type {import('./types').MenuItem[] | null} */
  let lastMenu = null;
  /** @type {Map<string, string>} */
  const tabModes = new Map();
  /** @type {Map<string, import('./types').FilesState>} */
  const filesStates = new Map();
  /** @type {Map<string, import('./types').FilesUi>} */
  const filesUis = new Map();
  let launched = 0;

  /** @type {import('./env').LegacyEnv<import('./types').ProjectWindow>} */ const env = await golden.loadLegacy({
    html,
    url,
    primitives: true,
    localStorage: opts.localStorage || {},
    results,
    dialogs: opts.dialogs ?? {},
    beforeScripts: (page) => {
      const w = page.window;
      const doc = w.document;
      const proto = w.HTMLElement.prototype;
      const context = page.dom.getInternalVMContext();
      showOverview(w);

      /** projects-view.js and project-window.js: the legacy file as it is, or (mixed) without what the island published. */
      w.__loadPageScript = (/** @type {string} */ name) => {
        const file = legacyOrClassic(LEGACY_DIR, name);
        if (!fs.existsSync(file)) return;
        const exists = (/** @type {string} */ n) => n in w;
        let source = fs.readFileSync(file, 'utf8');
        if (name === 'project-window.js' && m !== 'legacy' && 'PROJECT_WINDOW' in w) return;
        if (name === 'projects-view.js' && m === 'mixed') source = withoutConverted(source, exists);
        new vm.Script(source, { filename: file }).runInContext(context);
      };

      // ---- geometry: jsdom has none ----
      const zero = { left: 0, top: 0, width: 0, height: 0, right: 0, bottom: 0, x: 0, y: 0 };
      const rectOf = (/** @type {number} */ left, /** @type {number} */ top, /** @type {number} */ width, /** @type {number} */ height) => ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top });
      proto.getBoundingClientRect = function () {
        if (this.id === 'project-viewer') return rectOf(0, 0, 1000, geometry.header);
        if (geometry.tabsWidth && this.classList.contains('ws-tabs')) return rectOf(0, 0, geometry.tabsWidth, 40);
        if (geometry.tabsWidth && this.classList.contains('ws-tab-group') && this.parentElement && this.parentElement.classList.contains('ws-tabs')) {
          const index = [...this.parentElement.children].findIndex((child) => child.isSameNode(this));
          return rectOf(index * geometry.tabWidth - this.parentElement.scrollLeft, 0, geometry.tabWidth, 40);
        }
        return { ...zero };
      };
      Object.defineProperty(proto, 'clientWidth', {
        configurable: true,
        get: /** @this {HTMLElement} */ function () {
          return geometry.tabsWidth && this.classList.contains('ws-tabs') ? geometry.tabsWidth : 0;
        },
      });
      Object.defineProperty(proto, 'scrollWidth', {
        configurable: true,
        get: /** @this {HTMLElement} */ function () {
          return geometry.tabsWidth && this.classList.contains('ws-tabs') ? this.children.length * geometry.tabWidth : 0;
        },
      });
      w.Element.prototype.scrollBy = function (/** @type {{ left?: number }} */ options) {
        log.push(`scrollBy ${fmt(this)} ${JSON.stringify(options)}`);
        this.scrollLeft += options.left || 0;
      };
      w.Element.prototype.scrollIntoView = function (/** @type {unknown} */ options) {
        log.push(`scrollIntoView ${fmt(this)} ${JSON.stringify(options || null)}`);
      };
      w.addEventListener('resize', () => log.push('window resize'));
      w.CSS = { escape: (/** @type {string} */ s) => String(s).replace(/(["\\\]\[.#:])/g, '\\$1') };
      /** @param {import('./types').ResizeEntry['callback']} callback @returns {import('./types').ResizeEntry} */ const entryOf = (callback) => ({ callback, targets: [] });
      w.ResizeObserver = class {
        entry = entryOf(() => {});
        /** @param {import('./types').ResizeEntry['callback']} callback */
        constructor(callback) {
          this.entry = entryOf(callback);
          observers.push(this.entry);
        }
        /** @param {Element} target */
        observe(target) {
          this.entry.targets.push(target);
        }
        unobserve() {}
        disconnect() {
          this.entry.targets.length = 0;
        }
        takeRecords() {
          return [];
        }
      };

      // ---- state of app.js and its neighbours ----
      w.sessionMap = new w.Map();
      w.openSessions = new w.Map();
      w.activePtyIds = new w.Set();
      w.attentionSessions = new w.Set();
      w.responseReadySessions = new w.Set();
      w.sessionBusyState = new w.Map();
      w.sessionSubagentState = new w.Map();
      w.pendingSessions = new w.Map();
      w.tasksByPath = new w.Map();
      w.showArchived = false;
      w.searchMatchIds = null;
      w.searchInput = { value: '' };
      w.searchExcluded = { sessions: new w.Set(), projects: new w.Set() };
      w.cachedProjectTree = { projects };
      w.cachedProjectTreeAll = opts.separateTrees ? { projects: JSON.parse(JSON.stringify(projects)) } : w.cachedProjectTree;
      w.cachedProjects = [];
      w.cachedAllProjects = [];
      w.sessionMaxAgeDays = 365;
      w.visibleSessionCount = visibleCount;
      w.activeSessionId = null;
      w.activeTab = opts.activeTab || 'projects';
      w.activeTaskView = null;
      w.gridViewActive = false;
      w.isMac = true;
      w.projectsContent = must(doc.getElementById('projects-content'));
      w.placeholder = doc.getElementById('placeholder');
      w.terminalArea = doc.getElementById('terminal-area');
      w.terminalHeader = doc.getElementById('terminal-header');
      w.terminalsEl = doc.getElementById('terminals');
      w.jsonlViewer = doc.getElementById('jsonl-viewer');
      w.sessionEventTime = (s) => Date.parse(must(s.modified));

      /** The terminal of a session, as createTerminalEntry leaves it in #terminals. */
      const openTerminal = (/** @type {import('./types').Session} */ session, /** @type {boolean} */ closed) => {
        const element = doc.createElement('div');
        element.className = 'terminal-container';
        element.dataset.sessionId = session.sessionId;
        must(doc.getElementById('terminals')).appendChild(element);
        w.openSessions.set(session.sessionId, { session, element, closed, terminal: { focus: () => log.push(`focus ${session.sessionId}`) } });
      };
      /** A session's state, set the way app.js's sets are. */
      w.__setState = (/** @type {string} */ id, /** @type {SessionState | null} */ next) => {
        const live = next !== null && next !== 'stopped';
        if (live) w.activePtyIds.add(id);
        else w.activePtyIds.delete(id);
        if (next === 'busy') w.sessionBusyState.set(id, true);
        else w.sessionBusyState.delete(id);
        if (next === 'attention') w.attentionSessions.add(id);
        else w.attentionSessions.delete(id);
        if (next === 'ready') w.responseReadySessions.add(id);
        else w.responseReadySessions.delete(id);
        const entry = w.openSessions.get(id);
        if (entry) entry.closed = next === 'stopped';
      };
      for (const project of projects) {
        for (const session of [...project.sessions, ...project.tracks.flatMap((t) => t.sessions)]) {
          w.sessionMap.set(session.sessionId, session);
          const state = (opts.states || {})[session.sessionId];
          if (state) {
            openTerminal(session, state === 'stopped');
            w.__setState(session.sessionId, state);
          }
        }
      }
      /** A session that arrives later: its record in the project (or a track) and, with a state, its terminal. */
      w.__addSession = (projectId, session, state, trackId = null) => {
        const project = must(projects.find((p) => p.id === projectId));
        const track = trackId ? project.tracks.find((t) => t.id === trackId) : null;
        (track || project).sessions.unshift(session);
        w.sessionMap.set(session.sessionId, session);
        if (state) {
          openTerminal(session, state === 'stopped');
          w.__setState(session.sessionId, state);
        }
      };

      // ---- what the Overview, the Sessions tab, app.js and the flows give the page: stand-ins that record ----
      w.__overviewOpen = false;
      w.__overviewScope = null;
      w.closeSessionOverview = rec('closeSessionOverview');
      w.isSessionOverviewOpen = () => w.__overviewOpen;
      w.overviewProjectScope = () => w.__overviewScope;
      w.sessionsTabMode = (project) => tabModes.get(project.id) || 'terminal';
      w.setSessionsTabMode = rec('setSessionsTabMode', (project, tabMode) => {
        tabModes.set(must(project).id, tabMode);
      });
      w.showProjectCards = rec('showProjectCards');
      w.showProjectChat = rec('showProjectChat');
      w.showProjectTerminal = rec('showProjectTerminal');
      w.syncSessionsBar = rec('syncSessionsBar');
      w.projectHasOpenSessions = (project) => [...project.sessions, ...project.tracks.flatMap((t) => t.sessions)].some((s) => w.openSessions.has(s.sessionId));
      w.stoppedSessionShown = (/** @type {string} */ id) => !!(w.__stoppedShown && w.__stoppedShown.has(id));
      w.showStoppedSession = rec('showStoppedSession');
      w.hideAllViewers = rec('hideAllViewers');
      w.fitAndScroll = rec('fitAndScroll', (entry) => {
        log.push(`  fitted ${entry.session.sessionId}`);
      });
      w.showSession = rec('showSession', (/** @type {string} */ id) => {
        if (id) w.activeSessionId = id;
      });
      w.selectSession = rec('selectSession');
      w.openSession = rec('openSession');
      w.openRawTerminalSession = rec('openRawTerminalSession');
      w.loadProjects = rec('loadProjects', () => Promise.resolve());
      w.launchNewSession = rec('launchNewSession', async () => {
        launched++;
        return `N${launched}`;
      });
      w.resolveDefaultSessionOptions = async (target) => {
        log.push(`resolveDefaultSessionOptions(${fmt(target)})`);
        return { model: 'sonnet' };
      };
      w.isProjectSnoozed = (p) => !!p.snoozedUntil && w.Date.parse(p.snoozedUntil) > w.Date.now();
      w.noteScreen = rec('noteScreen');
      w.isSessionRunning = (/** @type {string} */ id) => w.activePtyIds.has(id);
      w.sessionStarColor = () => '#cc9900';
      w.starIconSvg = (/** @type {boolean} */ filled) => `<i data-star="${filled}"></i>`;
      w.toggleSessionStar = rec('toggleSessionStar');
      w.sessionMemoryElement = (/** @type {string} */ id) => {
        const el = doc.createElement('span');
        el.dataset.memory = id;
        return el;
      };
      w.paintSessionMemory = () => {};
      w.forgetTerminalHistory = rec('forgetTerminalHistory');
      w.dismissSession = rec('dismissSession');
      w.pollActiveSessions = rec('pollActiveSessions');
      w.openFileInWindow = rec('openFileInWindow');
      w.projectWokeAt = () => null;
      w.projectSnoozedKey = () => '';
      w.showTaskPopover = rec('showTaskPopover');
      w.showProjectScheduleMenu = rec('showProjectScheduleMenu');
      w.openProjectNote = rec('openProjectNote');
      w.promptNewTrack = rec('promptNewTrack');
      w.removeProjectFlow = rec('removeProjectFlow');
      w.toggleProjectDone = rec('toggleProjectDone');
      w.wakeProject = rec('wakeProject');
      w.toggleTrackDone = rec('toggleTrackDone', (project, track, patch) => patch({ status: track.status === 'done' ? 'active' : 'done' }));
      w.deleteTrackFlow = rec('deleteTrackFlow');
      w.detachFolderFlow = rec('detachFolderFlow');
      w.drawWithFilesViewFromMain = rec('drawWithFilesViewFromMain', (project, draw) => draw());
      w.leaveFilesViewForWindow = rec('leaveFilesViewForWindow');
      w.setupWindowPin = rec('setupWindowPin');
      w.pickProjectIconFile = async () => {
        log.push('pickProjectIconFile()');
        return w.__pickedIcon === undefined ? null : w.__pickedIcon;
      };
      w.makeProjectIcon = async (file) => {
        log.push(`makeProjectIcon(${fmt(file)})`);
        if (w.__iconError) throw new Error(w.__iconError);
        return `PNG:${file}`;
      };
      w.projectStatusChip = (p) => (p.status && p.status !== 'active' ? `<span class="proj-status-chip" data-status="${p.status}"></span>` : '');
      w.repoWebLinkHtml = (/** @type {string} */ p) => `<span class="repo-web" data-repo="${p}"></span>`;
      w.bindRepoWebLinks = rec('bindRepoWebLinks');
      w.projectGitView = () => w.__gitView || 'changes';
      w.applyWorktreeSessionCounts = rec('applyWorktreeSessionCounts');
      // The hosted tabs: each draws a marker into the body and logs the call.
      const hosted = (/** @type {string} */ name, /** @type {string} */ tab) =>
        rec(name, (/** @type {import('./types').Project} */ project, /** @type {HTMLElement} */ body) => {
          body.innerHTML = `<div class="hosted-tab" data-hosted="${tab}" data-project="${project.id}"></div>`;
        });
      w.renderFilesTab = rec('renderFilesTab', (project, body) => {
        const root = (filesUis.get(project.id) || {}).root;
        const state = filesStates.get(`${project.id}:${root}`);
        body.innerHTML = `<div class="hosted-tab" data-hosted="files" data-project="${project.id}" data-selected="${state ? state.selected : ''}" data-expanded="${state ? [...state.expanded].sort().join(',') : ''}"></div>`;
      });
      w.renderProjectGitWorkspace = hosted('renderProjectGitWorkspace', 'git');
      w.renderKnowledgeTab = hosted('renderKnowledgeTab', 'knowledge');
      w.renderEnvTab = hosted('renderEnvTab', 'env');
      w.renderNoteWindow = hosted('renderNoteWindow', 'note');
      w.gitGraphRenderCompareView = rec('gitGraphRenderCompareView', (body) => {
        body.innerHTML = '<div class="hosted-tab" data-hosted="compare"></div>';
      });
      w.gitGraphRenderFileWindow = rec('gitGraphRenderFileWindow', (body) => {
        body.innerHTML = '<div class="hosted-tab" data-hosted="file"></div>';
      });
      w.renderProjectLanguageServers = rec('renderProjectLanguageServers');
      w.filesUi = (project) => {
        if (!filesUis.has(project.id)) filesUis.set(project.id, { root: null });
        return filesUis.get(project.id);
      };
      w.filesState = (project, root) => {
        const key = `${project.id}:${root}`;
        if (!filesStates.has(key)) filesStates.set(key, { selected: null, expanded: new w.Set(), cache: { clear: () => log.push('filesState.cache.clear()') } });
        return filesStates.get(key);
      };
      Object.assign(w, opts.extra || {});

      // R20a's island: projectsUi, PICONS, the project tree helpers, buildSessionRow, the status dots, the session
      // launches and the project list's functions. Then what replaces some of those (the list is drawn elsewhere
      // and its menus have goldens of their own): stand-ins that record.
      w.eval(r20aIslandsScript());
      w.showContextMenu = (menu, at) => {
        const where = at && at.anchor ? `anchor ${fmt(at.anchor)}` : `at ${at && at.x},${at && at.y}`;
        /** @type {(item: import('./types').MenuItem) => string} */ const text = (item) =>
          item.sep ? '-' : item.head ? `# ${item.head}` : `${item.label}${item.hint ? ` (${item.hint})` : ''}${item.icon ? ' *' : ''}${item.disabled ? ' [disabled]' : ''}${item.submenu ? ` > [${item.submenu.map(text).join(' | ')}]` : ''}`;
        log.push(`menu ${where} [${menu.map(text).join(' | ')}]`);
        lastMenu = menu;
      };
      w.renderProjectList = rec('renderProjectList');
      w.refreshProjectCounts = rec('refreshProjectCounts');
      w.refreshProjectDrawers = rec('refreshProjectDrawers');
      w.setSessionGroupMode = rec('setSessionGroupMode', (/** @type {string} */ groupMode) => {
        w.projectsUi.groupMode = groupMode;
      });
      w.refreshProjectDrawer = rec('refreshProjectDrawer', (/** @type {string} */ id) => {
        // A drawer with a group per Track and a row per session, as the real one lays them out.
        const project = projects.find((p) => p.id === id);
        let drawer = doc.getElementById(`proj-drawer-${id}`);
        if (!drawer) {
          drawer = doc.createElement('div');
          drawer.id = `proj-drawer-${id}`;
          w.projectsContent.appendChild(drawer);
        }
        if (!project) return;
        drawer.replaceChildren();
        for (const group of w.groupSessions(project, w.paneGroupMode(project))) {
          const sec = doc.createElement('div');
          sec.className = 'pane-sec';
          sec.dataset.group = group.key;
          drawer.appendChild(sec);
          for (const s of group.sessions.slice(0, group.unlimited ? undefined : 8)) {
            const row = doc.createElement('div');
            row.className = 'pane-session';
            row.dataset.sessionId = s.sessionId;
            drawer.appendChild(row);
          }
        }
      });
      /** @type {<A extends unknown[]>(name: string, labels: (...a: A) => string[]) => (...a: A) => import('./types').MenuItem[]} */
      const items = (name, labels) => rec(name, (...a) => labels(...a).map((label) => ({ label, onClick: () => log.push(`${name} -> ${label}`) })));
      w.projectMenuItems = items('projectMenuItems', (/** @type {import('./types').Project} */ p, /** @type {{ fromPage?: boolean } | undefined} */ o) => [`Project menu${o && o.fromPage ? ' (page)' : ''}`, `Rename ${p.name}`]);
      w.trackMenuItems = items('trackMenuItems', (/** @type {import('./types').Project} */ p, /** @type {import('./types').Track | null} */ t) => [t ? `Track menu ${t.name}` : 'General menu', 'Rename track']);
      w.sessionMoveItems = items('sessionMoveItems', (/** @type {import('./types').Session} */ s) => (w.__moveTargets === undefined ? [`Move ${s.sessionId} to Alpha`, `Move ${s.sessionId} to Beta`] : w.__moveTargets));
      w.sessionMenuItems = items('sessionMenuItems', (/** @type {import('./types').Session} */ s) => [`Rename ${s.sessionId}`, 'Pin session']);
      w.sessionWindowMenuItems = items('sessionWindowMenuItems', (/** @type {import('./types').Session} */ s) => [`Open ${s.sessionId} in a window`]);
      w.showNewSessionMenu = rec('showNewSessionMenu');
      w.attachFolderAsk = rec('attachFolderAsk');
      w.launchFromTrack = rec('launchFromTrack');
      // R20b's island, in the modes that have it.
      if (m !== 'legacy') w.eval(r20bIslandsScript());
    },
  });

  const w = env.window;
  const doc = env.document;
  if (!opts.keepLoad) {
    env.fake.take();
    log.splice(0);
    env.dialogs.splice(0);
  }

  const { snap, menu, menuClick, resize, nodeHtml, open, project } = stepHelpers({ golden, env, log, fmt, observers, projects, lastMenu: () => lastMenu });

  return { env, w, doc, log, snap, nodeHtml, open, menu, menuClick, resize, geometry, observers, tabModes, filesStates, project, projects, legacy: legacyMode(), mode: m };
}

module.exports = { loadProjectPage, legacyMode, mode, makeProject, makeSession, planResult, iso, NOW, GOLDENS, svgHash, withoutConverted, inline, legacyExists, LEGACY_DIR };
