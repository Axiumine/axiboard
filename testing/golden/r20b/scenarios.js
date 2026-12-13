// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// The project page shell (legacy projects-view.js from "Main area: which project view to show" to
// the end, and project-window.js; later the TypeScript modules under views/project-page/): routing
// between the project's views, working mode, folder git, the Overview page and its tab bar, the
// project window, track cards, Plan and Todos, the side cards, Settings and the Move popover.
// Driven through the page's globals and DOM events (project-page.js), so the same scenarios run
// before and after the conversion (test/project-page-golden.test.js).
// Goldens: testing/golden/r20b/__goldens__/project-page-*.json.
//
// Every scenario returns { steps, errors }: a step is { step, html (#main, normalized), calls
// (window.api since the step before), log (what the stand-ins were called with), dialogs, storage
// (saved choices that changed), ui (the shared state's summary), focus, ...extras }. Nothing in
// them is an internal object of the file under test (planTabState, element identity, listener
// counts): the DOM, the calls and the log only, so a rewrite that reuses elements gives the same.
//
// NAMES. A scenario's name starts with its group: shell (routing, refreshing), working (the working
// layout), header (the page header), tabs (the tab bar and the hosted tabs), overview, track
// (track cards and the drawer), git (folder git state), plan, todos, side (side cards), settings,
// window (the project window), move (the Move popover), events (window.api events).
const path = require('node:path');
const { loadProjectPage, legacyMode, makeProject, makeSession, planResult, iso, GOLDENS } = require('./project-page');
const planParser = require(path.join(__dirname, '../../../testing/classic/plan-parser.js'));

/** @type {Record<string, (golden: any) => Promise<object>>} */
const SCENARIOS = {};

/**
 * Loads the page, runs `body(page, add)` (add(label, more) takes a step) and closes it.
 * @param {any} golden
 * @param {import('./project-page').ProjectPageOptions} opts
 * @param {(page: any, add: (label: string, more?: object) => void) => Promise<void>} body
 */
async function run(golden, opts, body) {
  const page = await loadProjectPage(golden, opts);
  /** @type {object[]} */
  const steps = [];
  const add = (/** @type {string} */ label, /** @type {object} */ more = {}) => { steps.push(page.snap(label, more)); };
  try {
    await body(page, add);
    return { steps, errors: page.env.errors.map((/** @type {any} */ e) => String(e && e.message || e)) };
  } finally {
    page.env.close();
  }
}

// ---- the world ----

const TRACKER = ['# Plan', '', '## Phase 1: Setup', '- [x] Install the tools', '- [x] Configure the build', '', '## Phase 2: Build', '- [x] The API', '- [ ] The screens', '- [ ] The docs', '', '## Phase 3: Ship', ''].join('\n');
const TODOS = ['# Todos', '- [ ] Write the changelog', '- [x] Fix the login bug', '- [ ] Update the logo', ''].join('\n');
const PLAN_MD = '# Plan\n\nBuild it, then ship it.\n';

/**
 * The plan of a tracker and a todo list as the database gives it since 1.5: every phase, item and
 * todo with an id. Here the id names the line of the text it was read from (t<line> in the
 * tracker, d<line> in the todos), so the live plan below can apply a change by id to its text.
 * @param {string} tracker @param {string} todos
 */
function withIds(tracker, todos) {
  const plan = planParser.parsePlan(tracker);
  for (const phase of plan.phases) {
    phase.id = `t${phase.line}`;
    for (const item of phase.items) item.id = `t${item.line}`;
  }
  const items = planParser.parseTodos(todos).map((/** @type {any} */ todo) => ({ ...todo, id: `d${todo.line}` }));
  return { plan, todos: items };
}

/** get-project-plan's answer for a project root. @param {string} root @param {Record<string, any>} [more] */
function planData(root, more = {}) {
  const { tracker = TRACKER, todos = TODOS, links = [], hasPlan = true } = more;
  return planResult(root, { ...withIds(tracker, todos), links, hasPlan, store: 'db', revision: 1, migrationError: null, straggler: null, backupDir: null });
}
/** The files of a project the page reads (readMemory). @param {Record<string, string>} [more] */
const filesOf = (more = {}) => ({ 'plan.md': PLAN_MD, 'plan-tracker.md': TRACKER, 'todos.md': TODOS, ...more });

const FOLDERS = [
  { path: '/demo/alpha-app', mode: 'in-place' },
  { path: '/demo/alpha-wt', mode: 'worktree', branch: 'feature-x', sourcePath: '/demo/alpha-app' },
];

/** A session of Alpha. @param {string} id @param {Record<string, unknown>} [more] */
const alphaSession = (id, more = {}) => makeSession(id, { projectId: 'p1', projectPath: '/demo/alpha', ...more });

/** Alpha: general sessions, three tracks (one done), two attached folders, an archived session. @param {Record<string, any>} [more] */
function alpha(more = {}) {
  return makeProject('p1', {
    name: 'Alpha', root: '/demo/alpha', folders: FOLDERS.map(f => ({ ...f })),
    sessions: [
      alphaSession('s1', { modified: iso(5) }),
      alphaSession('s2', { modified: iso(20), runtime: 'codex' }),
      alphaSession('s7', { modified: iso(3000) }),
      alphaSession('s8', { modified: iso(4000), archived: 1 }),
    ],
    tracks: [
      { id: 't1', name: 'Backend', cwd: '/demo/alpha/server', cli: 'codex', status: 'active', sessions: [alphaSession('s3', { trackId: 't1', modified: iso(8) }), alphaSession('s4', { trackId: 't1', modified: iso(15) })] },
      { id: 't2', name: 'Docs', cwd: '/demo/alpha-app', cli: null, status: 'active', sessions: [] },
      { id: 't3', name: 'Old work', cwd: null, cli: 'claude', status: 'done', sessions: [alphaSession('s5', { trackId: 't3', modified: iso(9000) })] },
    ],
    ...more,
  });
}
/** Alpha with nothing in it. */
const bare = () => makeProject('p1', { name: 'Alpha', root: '/demo/alpha' });
/** Alpha with one session. */
const single = () => makeProject('p1', { name: 'Alpha', root: '/demo/alpha', sessions: [alphaSession('s1', { modified: iso(5) })] });
/** Beta: one session. */
const beta = () => makeProject('p2', { name: 'Beta', root: '/demo/beta', sessions: [makeSession('s6', { projectId: 'p2', projectPath: '/demo/beta', modified: iso(30) })] });

/** @type {Record<string, 'running' | 'busy' | 'attention' | 'ready' | 'stopped'>} */
const STATES = { s1: 'running', s2: 'busy', s3: 'attention', s4: 'stopped', s6: 'running' };

/** The page of Alpha with its sessions, files and plan. @param {Record<string, any>} [more] */
const many = (more = {}) => ({ projects: [alpha(), beta()], states: STATES, files: { p1: filesOf() }, plan: { p1: planData('/demo/alpha') }, ...more });

/** The page's element by selector, as a node of the page. @param {any} page @param {string} selector */
const q = (page, selector) => page.doc.querySelector(selector);

/** Names the other scripts call by bare name (what the island must publish). */
const GLOBAL_NAMES = [
  'projectViewer', 'mainEl', 'hideProjectChrome', 'showRememberedProjectView', 'showProjectHome', 'leaveProjectViews', 'refreshProjectViews',
  'ensureWorkingTerminalVisible', 'editingInPage', 'cardSessionKey', 'applySessionStatus', 'onSessionShown', 'onMessagesShown', 'onTaskLogShown',
  'enterWorking', 'workingHeaderHeight', 'syncWorkingHeaderHeight', 'leaveWorking', 'showProjectTab', 'showProjectOverview', 'GIT_STATUS_TTL_MS',
  'folderGit', 'folderBranch', 'folderChipLabel', 'folderChipLabelHtml', 'folderModeText', 'folderSettingsText', 'folderChipHtml', 'bindDetachButtons',
  'loadProjectGit', 'applyGitStatus', 'renderOverview', 'PROJECT_WINDOW_TAB_LABELS', 'PROJECT_WINDOW_TAB_ORDER', 'switchProjectWindowTab',
  'openProjectTabWindow', 'tabWithWindow', 'projectWindowHeaderHtml', 'renderGitCompareWindow', 'renderGitFileWindow', 'showProjectWindow',
  'renderPlanMeta', 'renderOverviewBody', 'sessionsOfTrack', 'buildCardSessionRow', 'buildTrackCard', 'showTrackInDrawer', 'revealSessionInProjects',
  'trackGroupIndex', 'fileKey', 'fileContent', 'loadProjectFiles', 'planKindFor', 'editItemInline', 'toggleFileLine', 'appendTodo',
  'openProjectFileInEditor', 'planTabState', 'planState', 'loadProjectPlan', 'linksFor', 'linkedSessions', 'phasePrompt', 'todoPrompt', 'startItemRows',
  'showStartItemMenu', 'linkedBadge', 'planSignature', 'renderPlanTab', 'renderPlanBody', 'renderPhasesBody', 'renderTodosBody', 'buildPhaseRow',
  'buildTodoRow', 'reloadPlanAndRender', 'hasPlanText', 'bindAddedFilesCard', 'recentFilesByProject', 'loadRecentFiles', 'recentFilesHtml',
  'bindRecentFilesCard', 'renderSideCards', 'chooseProjectIcon', 'saveProjectIcon', 'renderSettings', 'flashSaved', 'showSavedFlash', 'shortPathLabel',
  'buildTrackSettingsRow', 'buildCwdField', 'closeProjectPopover', 'dismissProjectPopover', 'showMovePopover', 'PROJECT_WINDOW', 'PROJECT_WINDOW_RUN',
];

// ---- shell: what the page declares, routing, refreshing ----

SCENARIOS['shell-load'] = golden => run(golden, { projects: [alpha()], keepLoad: true }, async (page, add) => {
  add('the page loaded: what the scripts called at load (the window.api listeners)');
  add('the names the other scripts call by bare name', {
    extra: {
      types: Object.fromEntries(GLOBAL_NAMES.map(name => [name, page.env.eval(`typeof ${name}`)])),
      projectWindow: page.env.eval('PROJECT_WINDOW'),
      runNames: page.env.eval('PROJECT_WINDOW_RUN'),
      bodyClass: page.doc.body.className,
      labels: page.env.eval('PROJECT_WINDOW_TAB_LABELS'),
      order: page.env.eval('PROJECT_WINDOW_TAB_ORDER'),
      ttl: page.env.eval('GIT_STATUS_TTL_MS'),
      viewer: page.env.eval('projectViewer === document.getElementById("project-viewer")'),
      main: page.env.eval('mainEl === document.getElementById("main")'),
    },
  });
  add('the listeners are the page\'s: both window.api subscriptions have one', {
    extra: { plan: page.env.fake.listeners('onProjectPlanChanged').length, note: page.env.fake.listeners('onProjectNoteChanged').length },
  });
});

SCENARIOS['shell-hide-chrome'] = golden => run(golden, many(), async (page, add) => {
  await page.open('p1');
  add('the project page is shown');
  await page.env.run((/** @type {any} */ w) => w.hideProjectChrome());
  add('hideProjectChrome: the Overview is closed for the page, the viewer hidden');
  await page.env.run((/** @type {any} */ w) => w.enterWorking(page.project('p1'), page.project('p1').sessions[0]));
  page.log.splice(0);
  await page.env.run((/** @type {any} */ w) => w.hideProjectChrome());
  add('hideProjectChrome in the working layout also leaves it (and fires resize)');
  await page.env.tick(20);
  add('the resize fired a frame later');
});

SCENARIOS['shell-remembered-none'] = golden => run(golden, many(), async (page, add) => {
  await page.env.run((/** @type {any} */ w) => w.showRememberedProjectView());
  add('no selected project: every viewer hidden, the placeholder shown');
  await page.env.run((/** @type {any} */ w) => w.showProjectHome());
  add('showProjectHome is the same');
});

SCENARIOS['shell-remembered-overview'] = golden => run(golden, many(), async (page, add) => {
  page.w.projectsUi.selectedProjectId = 'p1';
  await page.env.run((/** @type {any} */ w) => w.showRememberedProjectView());
  add('a selected project on its Overview: the page is drawn');
  page.w.setProjectTab('p1', 'plan');
  await page.env.run((/** @type {any} */ w) => w.showProjectHome());
  add('showProjectHome on its Plan tab');
});

SCENARIOS['shell-remembered-session'] = golden => run(golden, many(), async (page, add) => {
  page.w.projectsUi.selectedProjectId = 'p1';
  page.w.rememberProjectSession('p1', 's1');
  await page.env.run((/** @type {any} */ w) => w.showRememberedProjectView());
  add('the Session tab is remembered with a live session: it is shown again');
  page.w.__stoppedShown = new page.w.Set(['s4']);
  page.w.rememberProjectSession('p1', 's4');
  await page.env.run((/** @type {any} */ w) => w.showRememberedProjectView());
  add('a stopped session shown by its messages comes back as that');
  page.w.rememberProjectSession('p1', 's7');
  await page.env.run((/** @type {any} */ w) => w.showRememberedProjectView());
  add('a session with no terminal left falls back to the Overview');
});

SCENARIOS['shell-remembered-cards-and-grid'] = golden => run(golden, many(), async (page, add) => {
  page.w.projectsUi.selectedProjectId = 'p1';
  page.w.rememberProjectSession('p1', 's1');
  page.w.setSessionsTabMode(page.project('p1'), 'cards');
  page.log.splice(0);
  await page.env.run((/** @type {any} */ w) => w.showRememberedProjectView());
  add('the Sessions tab was left on Cards: its cards come back');
  page.w.gridViewActive = true;
  await page.env.run((/** @type {any} */ w) => w.showRememberedProjectView());
  add('with the grid view on, the Overview is drawn instead');
});

SCENARIOS['shell-leave-views'] = golden => run(golden, many(), async (page, add) => {
  await page.open('p1');
  add('the page is shown');
  await page.env.run((/** @type {any} */ w) => w.leaveProjectViews());
  add('leaving: nothing to close, the viewer hidden');
  await page.open('p1');
  page.w.__overviewScope = 'p1';
  page.log.splice(0);
  await page.env.run((/** @type {any} */ w) => w.leaveProjectViews());
  add('with the project\'s Cards open they are closed for the page');
  await page.env.run((/** @type {any} */ w) => w.enterWorking(page.project('p1'), page.project('p1').sessions[0]));
  page.w.__overviewScope = null;
  page.log.splice(0);
  await page.env.run((/** @type {any} */ w) => w.leaveProjectViews());
  add('leaving from the working layout leaves it too');
});

// ---- shell: refreshProjectViews ----

SCENARIOS['shell-refresh-other-tab'] = golden => run(golden, many({ activeTab: 'stats' }), async (page, add) => {
  page.w.projectsUi.selectedProjectId = 'p1';
  await page.env.run((/** @type {any} */ w) => w.refreshProjectViews());
  add('on another tab only the project list is drawn again');
});

SCENARIOS['shell-refresh-page'] = golden => run(golden, many(), async (page, add) => {
  await page.open('p1', 'settings');
  q(page, '#ws-set-name').focus();
  add('Settings is shown with the name field focused');
  page.project('p1').name = 'Alpha renamed';
  await page.env.run((/** @type {any} */ w) => w.refreshProjectViews());
  add('a project refresh draws the page again and puts the focus back on the field');
  await page.env.run((/** @type {any} */ w) => w.refreshProjectViews({ reason: 'sessions' }));
  add('a sessions refresh only patches the status');
});

SCENARIOS['shell-refresh-sessions'] = golden => run(golden, many(), async (page, add) => {
  await page.open('p1');
  add('the Overview with its cards');
  page.w.__setState('s1', 'attention');
  page.w.__setState('s3', 'running');
  await page.env.run((/** @type {any} */ w) => w.refreshProjectViews({ reason: 'sessions' }));
  add('two sessions changed state: their cards are rebuilt in place, the others left alone');
  page.w.activeTab = 'sessions';
  page.w.__setState('s2', 'ready');
  await page.env.run((/** @type {any} */ w) => w.refreshProjectViews({ reason: 'sessions' }));
  add('the Sessions tab also keeps the project page current');
});

SCENARIOS['shell-refresh-editing'] = golden => run(golden, many(), async (page, add) => {
  await page.open('p1');
  await page.env.click('#ws-todo-add');
  add('the todo field is open in the side card and focused');
  await page.env.input('.ws-todo-input', 'half a todo');
  page.w.__setState('s1', 'attention');
  await page.env.run((/** @type {any} */ w) => w.refreshProjectViews());
  add('a refresh while typing a todo only patches the status: the field stays with its text');
  await page.env.keydown('.ws-todo-input', 'Escape');
  await page.env.run((/** @type {any} */ w) => w.refreshProjectViews());
  add('with the field closed the page is drawn again');
});

SCENARIOS['shell-refresh-no-project'] = golden => run(golden, many(), async (page, add) => {
  await page.open('p1');
  page.w.projectsUi.selectedProjectId = null;
  await page.env.run((/** @type {any} */ w) => w.refreshProjectViews());
  add('the viewer is open but nothing is selected: it hides and the placeholder shows');
  page.w.projectsUi.selectedProjectId = 'p2';
  await page.env.run((/** @type {any} */ w) => w.refreshProjectViews());
  add('a hidden viewer is left alone');
});

SCENARIOS['shell-refresh-working'] = golden => run(golden, many(), async (page, add) => {
  page.w.projectsUi.selectedProjectId = 'p1';
  await page.env.run((/** @type {any} */ w) => { w.activeSessionId = 's1'; w.onSessionShown('s1'); });
  add('the working layout for s1');
  await page.env.run((/** @type {any} */ w) => w.refreshProjectViews({ reason: 'sessions' }));
  add('a sessions refresh in the working layout patches the header and checks the terminal');
  await page.env.run((/** @type {any} */ w) => w.refreshProjectViews());
  add('a project refresh draws the header again');
  page.w.__setState('s1', 'stopped');
  await page.env.run((/** @type {any} */ w) => w.refreshProjectViews({ reason: 'sessions' }));
  add('the session stopped: the header stays, the terminal stays behind its banner');
  page.w.activeSessionId = null;
  page.w.projectsUi.selectedProjectId = null;
  await page.env.run((/** @type {any} */ w) => w.refreshProjectViews());
  add('no session and no selected project: the working layout is left');
});

// ---- working: the terminal under the project's header ----

SCENARIOS['working-enter'] = golden => run(golden, many(), async (page, add) => {
  await page.env.run((/** @type {any} */ w) => { w.activeSessionId = 's3'; w.onSessionShown('s3'); });
  add('showSession(s3) ends in onSessionShown: the project of the session is selected, its Backend track too');
  await page.env.tick(20);
  add('a frame later the window gets a resize');
  await page.env.run((/** @type {any} */ w) => w.onSessionShown('s1'));
  add('another session of the project: already working, so no resize');
  await page.env.tick(20);
  add('...and nothing a frame later');
});

SCENARIOS['working-on-session-shown-guards'] = golden => run(golden, many(), async (page, add) => {
  page.w.activeTab = 'stats';
  await page.env.run((/** @type {any} */ w) => w.onSessionShown('s1'));
  add('on another tab nothing happens');
  page.w.activeTab = 'sessions';
  page.w.gridViewActive = true;
  await page.env.run((/** @type {any} */ w) => w.onSessionShown('s1'));
  add('the grid view on: working is left');
  page.w.gridViewActive = false;
  page.w.sessionMap.set('x1', { sessionId: 'x1', projectPath: '/demo/elsewhere', modified: iso(1) });
  await page.env.run((/** @type {any} */ w) => w.onSessionShown('x1'));
  add('a session outside every project: working is left');
  await page.env.run((/** @type {any} */ w) => w.onSessionShown('s1'));
  add('the Sessions tab shows a project\'s session under its page too');
});

SCENARIOS['working-messages'] = golden => run(golden, many(), async (page, add) => {
  page.w.activeTab = 'stats';
  await page.env.run((/** @type {any} */ w) => w.onMessagesShown(page.project('p1').sessions[0]));
  add('on another tab nothing happens');
  page.w.activeTab = 'projects';
  await page.env.run((/** @type {any} */ w) => w.onMessagesShown(page.project('p1').tracks[0].sessions[1]));
  add('messages of a stopped session use the working layout');
  await page.env.run((/** @type {any} */ w) => w.onMessagesShown({ sessionId: 'x2', projectPath: '/demo/elsewhere' }));
  add('a session of no project changes nothing');
});

SCENARIOS['working-task-log'] = golden => run(golden, many(), async (page, add) => {
  await page.env.run((/** @type {any} */ w) => w.onTaskLogShown());
  add('no selected project: nothing');
  page.w.projectsUi.selectedProjectId = 'p2';
  page.w.activeTab = 'stats';
  await page.env.run((/** @type {any} */ w) => w.onTaskLogShown());
  add('on another tab: nothing');
  page.w.activeTab = 'projects';
  await page.env.run((/** @type {any} */ w) => w.onTaskLogShown());
  add('a task log opens on the Session tab with no session behind it');
});

SCENARIOS['working-header-height'] = golden => run(golden, many(), async (page, add) => {
  await page.env.run((/** @type {any} */ w) => { w.activeSessionId = 's1'; w.onSessionShown('s1'); });
  add('working, the header has no height yet', { extra: { measured: page.env.eval('workingHeaderHeight') } });
  page.geometry.header = 132;
  const first = await page.env.run((/** @type {any} */ w) => w.syncWorkingHeaderHeight());
  add('measured 132: --ws-head-h is set', { extra: { returned: first, measured: page.env.eval('workingHeaderHeight') } });
  const second = await page.env.run((/** @type {any} */ w) => w.syncWorkingHeaderHeight());
  add('the same height again changes nothing', { extra: { returned: second } });
  page.geometry.header = 150.4;
  await page.resize('#project-viewer');
  add('the header grew: the observer sets the variable and refits the terminal (resize)');
  await page.env.tick(20);
  page.geometry.header = 0;
  const none = await page.env.run((/** @type {any} */ w) => w.syncWorkingHeaderHeight());
  add('a height of 0 is ignored', { extra: { returned: none } });
  await page.env.run((/** @type {any} */ w) => w.leaveWorking());
  page.geometry.header = 99;
  const off = await page.env.run((/** @type {any} */ w) => w.syncWorkingHeaderHeight());
  add('not working: nothing is measured', { extra: { returned: off } });
});

SCENARIOS['working-leave'] = golden => run(golden, many(), async (page, add) => {
  await page.env.run((/** @type {any} */ w) => w.leaveWorking());
  add('not working: leaving does nothing');
  await page.env.run((/** @type {any} */ w) => { w.activeSessionId = 's1'; w.onSessionShown('s1'); });
  await page.env.tick(20);
  page.log.splice(0);
  await page.env.run((/** @type {any} */ w) => w.leaveWorking());
  add('leaving: the class goes, the Sessions bar syncs, a resize follows');
  await page.env.tick(20);
  add('the resize a frame later');
});

SCENARIOS['working-ensure-visible'] = golden => run(golden, many(), async (page, add) => {
  const ensure = (/** @type {any} */ options = undefined) => page.env.run((/** @type {any} */ w) => w.ensureWorkingTerminalVisible(page.project('p1'), options));
  await ensure();
  add('not working: nothing');
  page.w.projectsUi.selectedProjectId = 'p1';
  await page.env.run((/** @type {any} */ w) => { w.activeSessionId = 's1'; w.onSessionShown('s1'); });
  page.doc.querySelector('.terminal-container').classList.remove('visible');
  page.log.splice(0);
  await ensure();
  add('a healthy working layout with the terminal hidden: it is marked visible and fitted');
  await ensure();
  add('nothing to repair and no refit: no fit');
  await ensure({ refit: true });
  add('refit asked: fitted');
  page.doc.getElementById('main').classList.remove('project-working');
  page.doc.getElementById('project-viewer').style.display = 'none';
  page.doc.getElementById('terminal-area').style.display = 'none';
  page.doc.getElementById('terminal-header').style.display = 'none';
  page.doc.getElementById('placeholder').style.display = '';
  await ensure();
  add('everything lost: class, viewer, terminal area and header are brought back');
  page.w.__overviewOpen = true;
  page.doc.getElementById('main').classList.remove('project-working');
  await ensure();
  add('with the Overview open nothing is touched');
  page.w.__overviewOpen = false;
  page.doc.getElementById('jsonl-viewer').style.display = '';
  await ensure();
  add('the transcript showing: nothing is touched');
  page.doc.getElementById('jsonl-viewer').style.display = 'none';
  page.w.activeTaskView = { id: 'task' };
  await ensure();
  add('a task view: nothing is touched');
  page.w.activeTaskView = null;
  page.w.activeSessionId = 's6';
  await ensure();
  add('a session of another project: nothing is touched');
  page.w.activeSessionId = 'missing';
  await ensure();
  add('a session with no terminal: nothing is touched');
  page.w.activeSessionId = null;
  await ensure();
  add('no active session: nothing');
});

SCENARIOS['working-apply-session-status'] = golden => run(golden, many(), async (page, add) => {
  page.w.tasksByPath.set('/demo/alpha', { tasks: [{ name: 'build', run: { running: true } }, { name: 'lint', run: null }] });
  page.w.tasksByPath.set('/demo/alpha-app', { tasks: [{ name: 'serve', run: { running: true } }] });
  await page.open('p1');
  add('the Overview with two running tasks on the Tasks button');
  page.w.tasksByPath.delete('/demo/alpha-app');
  page.w.__setState('s2', 'attention');
  await page.env.run((/** @type {any} */ w) => w.applySessionStatus(page.project('p1')));
  add('one task left: the badge says 1; the card of the session that moved is rebuilt');
  page.w.tasksByPath.clear();
  await page.env.run((/** @type {any} */ w) => w.applySessionStatus(page.project('p1')));
  add('no task: the badge hides');
  await page.env.run((/** @type {any} */ w) => w.cardSessionKey(page.project('p1').sessions));
  await page.open('p1', 'git');
  page.w.__gitView = 'worktrees';
  page.log.splice(0);
  await page.env.run((/** @type {any} */ w) => w.applySessionStatus(page.project('p1')));
  add('the Git tab on Worktrees: the worktrees count their sessions');
  page.w.__gitView = 'changes';
  await page.env.run((/** @type {any} */ w) => w.applySessionStatus(page.project('p1')));
  add('the Git tab on another view: nothing');
  await page.open('p1', 'plan');
  page.w.__setState('s1', 'ready');
  await page.env.run((/** @type {any} */ w) => w.applySessionStatus(page.project('p1')));
  add('only the Overview tab has cards to patch');
});

SCENARIOS['working-card-session-key'] = golden => run(golden, many(), async (page, add) => {
  const key = await page.env.run((/** @type {any} */ w) => w.cardSessionKey(page.project('p1').sessions));
  const empty = await page.env.run((/** @type {any} */ w) => w.cardSessionKey([]));
  add('the key of a list of sessions and states', { extra: { key, empty } });
});

// ---- header: the page's header, its chips and buttons ----

SCENARIOS['header-variants'] = golden => run(golden, {
  projects: [
    alpha({ hasNote: true, iconUrl: 'file:///demo/icons/p1.png' }),
    makeProject('p2', { name: 'Beta <b>', root: '/demo/beta', status: 'done', folders: [] }),
    makeProject('p3', { name: 'Gamma', root: '/demo/gamma', snoozedUntil: '2026-02-01T09:00:00.000Z', folders: [{ path: '/demo/gamma-lib', mode: 'in-place' }] }),
  ],
  states: STATES,
}, async (page, add) => {
  await page.open('p1');
  add('a project with a note, an icon and two folders');
  await page.open('p2');
  add('a done project with a name that needs escaping and no folders');
  await page.open('p3');
  add('a snoozed project with one folder');
  page.w.tasksByPath.set('/demo/gamma', { tasks: [{ name: 'dev', run: { running: true } }] });
  await page.open('p3');
  add('with a running task the Tasks button shows its count');
});

SCENARIOS['header-buttons'] = golden => run(golden, many(), async (page, add) => {
  await page.open('p1');
  page.log.splice(0);
  await page.env.click('#ws-new');
  add('New session: the menu for the project, anchored on the button');
  await page.env.click('#ws-more');
  add('the More button shows the project menu as on the page');
  await page.menuClick('Rename Alpha');
  add('an item of the menu runs');
  await page.env.click('#ws-note');
  add('Note opens the project note');
  await page.env.click('#ws-tasks');
  add('Tasks opens the task popover for the project and its folders');
  await page.env.click('#ws-schedules');
  add('Schedules opens the schedule menu');
  await page.env.click('#ws-add-folder');
  add('the folder chip asks for a folder to attach');
  await page.env.click('.ws-chip--folder[data-path="/demo/alpha-app"] .ws-chip-x');
  add('detaching the first folder asks about it');
  await page.env.click('.ws-chip--folder[data-path="/demo/alpha-wt"] .ws-chip-x');
  add('detaching the worktree asks about it');
});

SCENARIOS['header-session-tab'] = golden => run(golden, { projects: [alpha(), beta(), bare2()], states: { s6: 'running' } }, async (page, add) => {
  await page.open('p3');
  add('a project with no open session has no Sessions tab');
  await page.open('p2');
  add('a project with an open session shows the Sessions tab with its state dot');
  page.w.rememberProjectSession('p2', 's6');
  await page.env.run((/** @type {any} */ w) => w.renderOverview());
  add('with a session in focus its title is the tab\'s tooltip');
  page.w.__setState('s6', 'attention');
  await page.env.run((/** @type {any} */ w) => w.renderOverview());
  add('the tab\'s dot follows the state');
});

/** A project with nothing, p3. */
function bare2() { return makeProject('p3', { name: 'Gamma', root: '/demo/gamma' }); }

// ---- tabs: the tab bar and the tabs the page hosts ----

SCENARIOS['tabs-each'] = golden => run(golden, many({ git: { p1: { ok: true, byPath: {} } } }), async (page, add) => {
  await page.open('p1');
  add('Overview');
  for (const tab of ['plan', 'todos', 'files', 'git', 'knowledge', 'env', 'settings', 'overview']) {
    await page.env.click(`.ws-tab[data-tab="${tab}"]`);
    add(`the ${tab} tab: the page header, the tab bar and the hosted view's call`);
  }
});

SCENARIOS['tabs-session-tab'] = golden => run(golden, many(), async (page, add) => {
  await page.open('p1');
  await page.env.click('.ws-tab--session');
  add('Sessions with open sessions but none remembered: the split of the tab');
  page.w.rememberProjectSession('p1', 's1');
  page.log.splice(0);
  await page.env.run((/** @type {any} */ w) => w.showProjectTab(page.project('p1'), 'session'));
  add('Sessions with a remembered one: it is shown');
  page.w.setSessionsTabMode(page.project('p1'), 'cards');
  await page.env.run((/** @type {any} */ w) => w.showProjectTab(page.project('p1'), 'session'));
  add('Sessions left on Cards: the cards');
  page.w.setSessionsTabMode(page.project('p1'), 'terminal');
  page.w.projectsUi.navigationByProject.get('p1').sessionId = null;
  for (const id of ['s1', 's2', 's3', 's4']) { page.w.openSessions.delete(id); }
  await page.env.run((/** @type {any} */ w) => w.showProjectTab(page.project('p1'), 'session'));
  add('Sessions with nothing open and nothing remembered, not working: the Overview');
});

SCENARIOS['working-keeps-chat'] = golden => run(golden, many(), async (page, add) => {
  await page.env.run((/** @type {any} */ w) => { w.activeSessionId = 's1'; w.onSessionShown('s1'); });
  add('a session shown makes the tab Terminal');
  page.w.setSessionsTabMode(page.project('p1'), 'chat');
  page.log.splice(0);
  await page.env.run((/** @type {any} */ w) => { w.activeSessionId = 's3'; w.onSessionShown('s3'); });
  add('a session shown while the tab is Chat keeps Chat: the tab\'s mode is not set again');
  page.w.projectsUi.navigationByProject.get('p1').sessionId = null;
  page.log.splice(0);
  await page.env.run((/** @type {any} */ w) => w.showProjectTab(page.project('p1'), 'session'));
  add('Sessions left on Chat with open sessions but none remembered: the Chat shows one (showProjectChat)');
});

SCENARIOS['tabs-session-while-working'] = golden => run(golden, many(), async (page, add) => {
  await page.env.run((/** @type {any} */ w) => { w.activeSessionId = 's1'; w.onSessionShown('s1'); });
  add('working');
  page.w.projectsUi.navigationByProject.get('p1').sessionId = null;
  for (const id of ['s1', 's2', 's3', 's4']) { page.w.openSessions.delete(id); }
  await page.env.run((/** @type {any} */ w) => w.showProjectTab(page.project('p1'), 'session'));
  add('the Session tab stays on screen for a task log with no session behind it');
  await page.env.run((/** @type {any} */ w) => w.showProjectTab(page.project('p1'), 'plan'));
  add('another tab while working goes back to the page: the terminal area is hidden');
});

SCENARIOS['tabs-window-buttons'] = golden => run(golden, many(), async (page, add) => {
  await page.open('p1');
  page.log.splice(0);
  await page.env.click('.ws-tab-window[data-window-tab="plan"]');
  add('the pop-out button of Plan opens it in a window of its own');
  await page.env.click('.ws-tab-window[data-window-tab="files"]');
  add('Files first leaves the Files view for the window');
  await page.env.click('.ws-tab-window[data-window-tab="settings"]');
  add('Settings');
});

SCENARIOS['tabs-overflow'] = golden => run(golden, many({ tabsOverflow: true }), async (page, add) => {
  await page.open('p1');
  const scroll = () => ({ scrollLeft: q(page, '.ws-tabs').scrollLeft, classes: q(page, '.ws-tabs').className, boxes: page.doc.querySelectorAll('.tabs-scroll').length, arrows: page.doc.querySelectorAll('.tabs-arrow').length });
  add('the bar is wider than its box: the fade on the right', { extra: scroll() });
  await page.env.click('.ws-tab[data-tab="settings"]');
  add('the last tab opened: the bar scrolls it into sight', { extra: scroll() });
  await page.env.run((/** @type {any} */ w) => w.refreshProjectViews());
  add('the page drawn again keeps where the bar was scrolled to', { extra: scroll() });
  q(page, '.ws-tabs').scrollLeft = 0;
  await page.env.dispatch('.ws-tabs', 'scroll');
  add('a scroll back to the start updates the fades', { extra: scroll() });
  await page.env.dispatch('.ws-tabs', 'wheel', { deltaY: 40, deltaX: 0 }, 'WheelEvent');
  add('a vertical wheel turns sideways', { extra: scroll() });
  await page.env.dispatch('.ws-tabs', 'wheel', { deltaY: 10, deltaX: 40 }, 'WheelEvent');
  add('a sideways swipe is left to the bar', { extra: scroll() });
  await page.env.click('.tabs-arrow--right');
  add('the right arrow scrolls by 60% of the width', { extra: scroll() });
  await page.env.click('.tabs-arrow--left');
  add('the left arrow', { extra: scroll() });
  page.geometry.tabsWidth = 1200;
  await page.resize('.ws-tabs');
  add('a wider window: the observer syncs the fades', { extra: scroll() });
});

SCENARIOS['tabs-no-overflow'] = golden => run(golden, many(), async (page, add) => {
  await page.open('p1');
  add('a bar that fits has no fades', { extra: { classes: q(page, '.ws-tabs').className, arrows: page.doc.querySelectorAll('.tabs-arrow').length } });
});

// ---- overview: the Overview tab's page ----

SCENARIOS['overview-no-project'] = golden => run(golden, many(), async (page, add) => {
  await page.env.run((/** @type {any} */ w) => w.showProjectOverview());
  add('no selected project: nothing changes');
  await page.env.run((/** @type {any} */ w) => w.renderOverview());
  add('renderOverview with nothing selected draws nothing');
});

SCENARIOS['overview-empty'] = golden => run(golden, { projects: [bare()] }, async (page, add) => {
  await page.open('p1');
  add('a project with no session and no track: the hint under the General card');
});

SCENARIOS['overview-one-session'] = golden => run(golden, { projects: [single()], states: { s1: 'busy' }, files: { p1: filesOf() }, plan: { p1: planData('/demo/alpha') } }, async (page, add) => {
  await page.open('p1');
  add('one session: its row on the General card');
  await page.env.click('.tcard .pane-session');
  add('a click on the row');
});

SCENARIOS['overview-many-sessions'] = golden => run(golden, many(), async (page, add) => {
  await page.open('p1');
  add('tracks as cards: General, Backend, Docs, and the done one collapsed; the side cards beside them');
  await page.env.run((/** @type {any} */ w) => w.showProjectOverview());
  add('shown again: the page is the same');
});

SCENARIOS['overview-done-track'] = golden => run(golden, many(), async (page, add) => {
  await page.open('p1');
  await page.env.click('.tcard--done .tcard-h');
  add('a click on the done track\'s heading opens it', { extra: { open: Object.keys(page.w.projectsUi.doneCardsOpen) } });
  await page.env.click('.tcard--done .tcard-h');
  add('and closes it again');
  await page.env.click('.tcard--done .tcard-new');
  add('its New session button keeps its own job (the card stays closed)');
});

SCENARIOS['overview-visible-count'] = golden => run(golden, many({ visibleCount: 1 }), async (page, add) => {
  await page.open('p1');
  add('only one row per card, "+ N more" in the foot');
  await page.env.click('.tcard[data-track-key="general"] .tcard-more-sessions');
  add('the more button shows the track in the sidebar\'s drawer');
});

SCENARIOS['overview-archived'] = golden => run(golden, many(), async (page, add) => {
  await page.open('p1');
  add('General has an archived session: a closed "1 archived" button');
  await page.env.click('.tcard[data-track-key="general"] .tcard-archived');
  add('opened: the archived list under the foot, the choice saved, the page drawn again');
  await page.env.click('.tcard[data-track-key="general"] .tcard-archived');
  add('closed again');
});

SCENARIOS['overview-new-track'] = golden => run(golden, many(), async (page, add) => {
  await page.open('p1');
  page.log.splice(0);
  await page.env.click('#ws-new-track');
  add('New track asks for a track name');
});

SCENARIOS['overview-working-page'] = golden => run(golden, many(), async (page, add) => {
  await page.env.run((/** @type {any} */ w) => { w.activeSessionId = 's1'; w.onSessionShown('s1'); });
  add('the page header and tabs over the terminal: the Session tab is active and its body empty');
  await page.env.click('.ws-tab[data-tab="settings"]');
  add('another tab leaves the terminal');
  await page.env.run((/** @type {any} */ w) => w.renderOverview());
  add('renderOverview again');
});

SCENARIOS['overview-tab-meta'] = golden => run(golden, many(), async (page, add) => {
  await page.open('p1');
  add('the Plan and Todos tabs count phases done and open todos once the files are read');
  page.w.projectsUi.files.clear();
  await page.env.run((/** @type {any} */ w) => w.renderPlanMeta(page.project('p1')));
  add('renderPlanMeta with nothing read: both empty');
});

// ---- track: track cards and the sidebar drawer ----

SCENARIOS['track-cards'] = golden => run(golden, many({ visibleCount: 10 }), async (page, add) => {
  const project = page.project('p1');
  /** @type {Record<string, any>} */
  const cards = {};
  for (const [key, track] of /** @type {Array<[string, any]>} */ ([['general', null], ['backend', project.tracks[0]], ['docs', project.tracks[1]], ['done', project.tracks[2]]])) {
    const card = await page.env.run((/** @type {any} */ w) => w.buildTrackCard(project, track));
    cards[`${key}Html`] = page.nodeHtml(card);
  }
  add('buildTrackCard for General, a track with sessions and a CLI, an empty track and a done one', { extra: cards });
});

SCENARIOS['track-cwd-labels'] = golden => run(golden, {
  projects: [alpha({ defaultCwd: '/demo/alpha-app', tracks: [
    { id: 'a', name: 'Inside', cwd: '/demo/alpha/server/api', cli: null, status: 'active', sessions: [] },
    { id: 'b', name: 'Root', cwd: '/demo/alpha', cli: null, status: 'active', sessions: [] },
    { id: 'c', name: 'Outside', cwd: '/demo/other/place', cli: 'opencode', status: 'active', sessions: [] },
  ] })],
}, async (page, add) => {
  const project = page.project('p1');
  /** @type {Record<string, any>} */
  const cards = {};
  for (const track of project.tracks) cards[`${track.id}Html`] = page.nodeHtml(await page.env.run((/** @type {any} */ w) => w.buildTrackCard(project, track)));
  cards.generalHtml = page.nodeHtml(await page.env.run((/** @type {any} */ w) => w.buildTrackCard(project, null)));
  add('the folder a card names: inside the project, the project folder, outside; General with a default folder', { extra: cards });
});

SCENARIOS['track-buttons'] = golden => run(golden, many(), async (page, add) => {
  await page.open('p1');
  page.log.splice(0);
  await page.env.click('.tcard[data-track-key="t1"] .tcard-new');
  add('a card\'s New session button launches from the track');
  await page.env.click('.tcard[data-track-key="general"] .tcard-new');
  add('General\'s');
  await page.env.click('.tcard[data-track-key="t1"] .tcard-more');
  add('the track menu on the dots button');
  await page.menuClick('Rename track');
  add('a track menu item');
  await page.env.dispatch('.tcard[data-track-key="t2"]', 'contextmenu', { clientX: 120, clientY: 80 }, 'MouseEvent');
  add('right-click on a track card: the same menu at the pointer');
  await page.env.dispatch('.tcard[data-track-key="general"]', 'contextmenu', { clientX: 5, clientY: 6 }, 'MouseEvent');
  add('General has no menu of its own');
});

SCENARIOS['track-sessions-of-track'] = golden => run(golden, many(), async (page, add) => {
  const project = page.project('p1');
  const ids = (/** @type {any[]} */ list) => list.map(s => s.sessionId);
  const general = ids(await page.env.run((/** @type {any} */ w) => w.sessionsOfTrack(project, 'general')));
  const none = ids(await page.env.run((/** @type {any} */ w) => w.sessionsOfTrack(project, null)));
  const backend = ids(await page.env.run((/** @type {any} */ w) => w.sessionsOfTrack(project, 't1')));
  const missing = await page.env.run((/** @type {any} */ w) => w.sessionsOfTrack(project, 'nope')).then((/** @type {any} */ l) => ids(l));
  add('sessions of a track: newest first, archived left out', { extra: { general, none, backend, missing } });
});

SCENARIOS['track-show-in-drawer'] = golden => run(golden, many(), async (page, add) => {
  await page.env.run((/** @type {any} */ w) => w.showTrackInDrawer(page.project('p1'), 't1'));
  add('the track\'s list opens in the project\'s drawer, grouped by track', { selectors: { html: '#main', projectsHtml: '#projects-content' } });
  await page.env.run((/** @type {any} */ w) => w.showTrackInDrawer(page.project('p1'), 'general'));
  add('General\'s list', { selectors: { html: '#main', projectsHtml: '#projects-content' } });
  await page.env.run((/** @type {any} */ w) => w.showTrackInDrawer(page.project('p1'), 'missing'));
  add('a track that is not there: the drawer itself', { selectors: { html: '#main', projectsHtml: '#projects-content' } });
});

SCENARIOS['track-group-index'] = golden => run(golden, many(), async (page, add) => {
  page.w.projectsUi.groupMode = 'track';
  const project = page.project('p1');
  /** @type {Record<string, any>} */
  const at = {};
  for (const key of ['t1', 't2', 't3', 'general', 'missing']) at[key] = await page.env.run((/** @type {any} */ w) => w.trackGroupIndex(project, key));
  add('where a track\'s group sits in the Track view', { extra: { at } });
});

SCENARIOS['track-reveal-session'] = golden => run(golden, many(), async (page, add) => {
  const reveal = (/** @type {string} */ id) => page.env.run((/** @type {any} */ w) => w.revealSessionInProjects(id));
  await page.env.run((/** @type {any} */ w) => w.refreshProjectDrawer('p1'));
  page.log.splice(0);
  const known = await reveal('s3');
  add('a session of a project: the drawer opens, its row is found and scrolled to', { extra: { known }, selectors: { html: '#main', projectsHtml: '#projects-content' } });
  const unknown = await reveal('nope');
  add('an unknown session', { extra: { unknown } });
  page.w.sessionMap.set('x1', { sessionId: 'x1', name: 'Loose', projectPath: '/demo/elsewhere', modified: iso(2) });
  const loose = await reveal('x1');
  add('a session outside every project: the No project drawer and its folder open', { extra: { loose } });
  page.w.projectsUi.groupMode = 'track';
  page.w.visibleSessionCount = 1;
  const past = await reveal('s2');
  add('past the visible count the group\'s list opens too', { extra: { past } });
});

// ---- git: the folders' branch and state ----

const GIT = { ok: true, byPath: { '/demo/alpha-app': { git: true, branch: 'main', dirty: false }, '/demo/alpha-wt': { git: true, branch: 'feature-x', dirty: true } } };

SCENARIOS['git-chips'] = golden => run(golden, many({ git: { p1: GIT } }), async (page, add) => {
  await page.open('p1');
  add('the folder chips and the Folders card show each folder\'s branch; the in-place folder is "in place", the worktree is "modified"', { selectors: { html: '.ws-chips', sideHtml: '#ws-side .ws-frow' } });
  await page.env.click('.ws-tab[data-tab="settings"]');
  add('the Settings rows: branch and where the folder came from', { selectors: { html: '#ws-set-folders' } });
});

SCENARIOS['git-apply-status'] = golden => run(golden, many({ git: { p1: { ok: false } } }), async (page, add) => {
  await page.open('p1');
  add('git not readable yet: the chips show only the folder names', { selectors: { html: '.ws-chips', sideHtml: '#ws-side .ws-frow' } });
  page.env.fake.setResult('getProjectGitStatus', () => Promise.resolve(GIT));
  const changed = await page.env.run((/** @type {any} */ w) => w.loadProjectGit(page.project('p1'), { force: true }));
  await page.env.run((/** @type {any} */ w) => w.applyGitStatus(page.project('p1')));
  add('forced load with a result, then applyGitStatus: chips and rows patched in place', { extra: { changed }, selectors: { html: '.ws-chips', sideHtml: '#ws-side .ws-frow' } });
  await page.env.click('.ws-tab[data-tab="settings"]');
  page.env.fake.setResult('getProjectGitStatus', () => Promise.resolve({ ok: true, byPath: { '/demo/alpha-app': { git: false }, '/demo/alpha-wt': { git: true, branch: 'feature-y', dirty: false } } }));
  const again = await page.env.run((/** @type {any} */ w) => w.loadProjectGit(page.project('p1'), { force: true }));
  await page.env.run((/** @type {any} */ w) => w.applyGitStatus(page.project('p1')));
  add('on Settings a changed result patches the rows', { extra: { changed: again }, selectors: { html: '#ws-set-folders', chipsHtml: '.ws-chips' } });
});

SCENARIOS['git-ttl'] = golden => run(golden, many({ git: { p1: GIT } }), async (page, add) => {
  const project = page.project('p1');
  const load = (/** @type {any} */ options = undefined) => page.env.run((/** @type {any} */ w) => w.loadProjectGit(project, options));
  const first = await load();
  add('the first load asks main and reports a change', { extra: { changed: first }, selectors: { html: '.ws-chips' } });
  const second = await load();
  add('within 30 seconds nothing is asked', { extra: { changed: second } });
  await page.env.tick(29000);
  const third = await load();
  add('at 29 s still fresh', { extra: { changed: third } });
  await page.env.tick(2000);
  const fourth = await load();
  add('past 30 s it asks again and finds nothing new', { extra: { changed: fourth } });
  const forced = await load({ force: true });
  add('force asks anyway', { extra: { changed: forced } });
  project.folders.push({ path: '/demo/alpha-extra', mode: 'in-place' });
  const covers = await load();
  add('a folder the cache does not cover makes it ask again', { extra: { changed: covers } });
  page.env.fake.setResult('getProjectGitStatus', () => Promise.resolve({ ok: true, byPath: { ...GIT.byPath, '/demo/alpha-extra': { git: true, branch: 'dev', dirty: false } } }));
  const forced2 = await load({ force: true });
  add('with the new folder in the answer a change is reported', { extra: { changed: forced2 } });
});

SCENARIOS['git-errors'] = golden => run(golden, many({ results: { getProjectGitStatus: () => Promise.reject(new Error('git is gone')) } }), async (page, add) => {
  const project = page.project('p1');
  const rejected = await page.env.run((/** @type {any} */ w) => w.loadProjectGit(project));
  add('a rejected call is swallowed: no change', { extra: { changed: rejected } });
  page.env.fake.setResult('getProjectGitStatus', () => Promise.resolve({ ok: false, error: 'not a repository' }));
  const notOk = await page.env.run((/** @type {any} */ w) => w.loadProjectGit(project, { force: true }));
  add('an answer that is not ok: no change', { extra: { changed: notOk } });
  page.env.fake.setResult('getProjectGitStatus', () => Promise.resolve(undefined));
  const nothing = await page.env.run((/** @type {any} */ w) => w.loadProjectGit(project, { force: true }));
  add('no answer at all: no change', { extra: { changed: nothing } });
  await page.open('p1');
  add('a page drawn meanwhile shows the folder names only', { selectors: { html: '.ws-chips' } });
});

SCENARIOS['git-text-helpers'] = golden => run(golden, many({ git: { p1: { ok: true, byPath: {
  '/demo/alpha-app': { git: true, branch: 'main', dirty: true },
  '/demo/alpha-wt': { git: true, branch: 'feature-x', dirty: false },
  '/demo/plain': { git: false },
} } } }), async (page, add) => {
  const project = page.project('p1');
  await page.env.run((/** @type {any} */ w) => w.loadProjectGit(project));
  const folders = [
    { path: '/demo/alpha-app', mode: 'in-place' },
    { path: '/demo/alpha-wt', mode: 'worktree', branch: 'feature-x', sourcePath: '/demo/alpha-app' },
    { path: '/demo/plain', mode: 'in-place' },
    { path: '/demo/unread', mode: 'in-place' },
    { path: '/demo/unread-wt', mode: 'worktree' },
  ];
  /** @type {Record<string, unknown>} */
  const values = {};
  for (const folder of folders) {
    const name = folder.path.split('/').pop() || '';
    values[name] = await page.env.run((/** @type {any} */ w) => ({
      git: w.folderGit(project, folder), branch: w.folderBranch(project, folder), chip: w.folderChipLabel(project, folder),
      chipHtml: w.folderChipLabelHtml(project, folder), mode: w.folderModeText(project, folder), settings: w.folderSettingsText(project, folder),
    }));
  }
  const chip = await page.env.run((/** @type {any} */ w) => w.folderChipHtml(project, { path: '/demo/a&b', mode: 'worktree', branch: 'x<y' }));
  add('the folder texts for in-place and worktree folders, with and without git state', { extra: { values, chipHtml: chip } });
});

SCENARIOS['git-detach-buttons'] = golden => run(golden, many(), async (page, add) => {
  const project = page.project('p1');
  const root = page.doc.createElement('div');
  root.innerHTML = '<div class="row" data-path="/demo/alpha-app"><button class="x">x</button></div><div class="row" data-path="/demo/unknown"><button class="x">x</button></div>';
  page.doc.body.appendChild(root);
  await page.env.run((/** @type {any} */ w) => w.bindDetachButtons(project, root, '.x'));
  await page.env.click(root.querySelectorAll('.x')[0]);
  add('a button asks to detach the folder its row names');
  await page.env.click(root.querySelectorAll('.x')[1]);
  add('a row for a path the project does not have asks nothing');
});

// ---- plan ----

/**
 * A plan that main would keep: the tracker and todos as text, answering get-project-plan, the
 * changes by id of apply-plan-ops (an id is t<line> or d<line>, withIds), and the plan's text with
 * its revision (get-plan-text, save-plan-text). `deleted` keeps what a delete took away, for
 * restore.
 * @param {string} root
 * @param {{ tracker?: string, todos?: string, links?: any[] }} [more]
 */
function live(root, more = {}) {
  /** @type {Record<string, string>} */
  const text = { 'plan-tracker.md': more.tracker ?? TRACKER, 'todos.md': more.todos ?? TODOS, 'plan.md': PLAN_MD, 'CLAUDE.md': '' };
  const links = more.links || [];
  const doc = { revision: 1 };
  /** @type {Map<string, { file: string, at: number, lines: string[] }>} */
  const deleted = new Map();
  const data = () => planResult(root, { ...withIds(text['plan-tracker.md'], text['todos.md']), links, hasPlan: true, store: 'db', revision: doc.revision, migrationError: null, straggler: null, backupDir: null });
  const fileOf = (/** @type {string} */ kind) => (kind === 'todos' ? 'todos.md' : 'plan-tracker.md');
  const lines = (/** @type {string} */ file) => text[file].split('\n');
  const isHeading = (/** @type {string} */ line) => /^##\s/.test(line);
  /** The file and the line an id names. @param {string} id */
  const at = id => ({ file: id[0] === 'd' ? 'todos.md' : 'plan-tracker.md', line: Number(id.slice(1)) });
  /** How many lines from `line` belong to the entry there: a phase's heading takes its items along. @param {string[]} all @param {number} line */
  const span = (all, line) => {
    if (!isHeading(all[line])) return 1;
    let end = line + 1;
    while (end < all.length && !isHeading(all[end]) && all[end].trim()) end++;
    return end - line;
  };
  /** @param {any} op */
  const apply = op => {
    switch (op.op) {
      case 'set_done': case 'set_text': {
        const { file, line } = at(op.id);
        if (op.op === 'set_text' && isHeading(lines(file)[line] || '')) {
          const all = lines(file);
          all[line] = all[line].replace(/^(##\s+(?:\[[ xX]\]\s+)?).*$/, `$1${op.text}`);
          text[file] = all.join('\n');
          return null;
        }
        const result = op.op === 'set_done' ? planParser.toggleLine(text[file], line, op.done) : planParser.setLineText(text[file], line, op.text);
        if (!result.ok) return 'There is no such entry any more.';
        text[file] = result.content;
        return null;
      }
      case 'add_todo':
        text['todos.md'] = planParser.appendItem(text['todos.md'], op.text, 'Todos');
        return null;
      case 'add_phase':
        text['plan-tracker.md'] = `${text['plan-tracker.md'].replace(/\n*$/, '\n')}\n## ${op.text}\n`;
        return null;
      case 'add_item': {
        const all = lines('plan-tracker.md');
        const { line } = at(op.phase);
        all.splice(line + span(all, line), 0, `- [ ] ${op.text}`);
        text['plan-tracker.md'] = all.join('\n');
        return null;
      }
      case 'delete': {
        const { file, line } = at(op.id);
        const all = lines(file);
        deleted.set(op.id, { file, at: line, lines: all.splice(line, span(all, line)) });
        text[file] = all.join('\n');
        return null;
      }
      case 'restore': {
        const gone = deleted.get(op.id);
        if (!gone) return 'There is nothing to restore.';
        deleted.delete(op.id);
        const all = lines(gone.file);
        all.splice(gone.at, 0, ...gone.lines);
        text[gone.file] = all.join('\n');
        return null;
      }
      case 'move': {
        const { file, line } = at(op.id);
        const all = lines(file);
        const [moved] = all.splice(line, 1);
        const target = op.after ? at(op.after).line : null;
        // Into the place after the sibling, counted before the line left; null: before the first sibling.
        const first = () => {
          if (file === 'todos.md') return all.findIndex(l => /^\s*- \[/.test(l));
          let heading = line - 1;
          while (heading >= 0 && !isHeading(all[heading])) heading--;
          return heading + 1;
        };
        const to = target === null ? first() : (target < line ? target + 1 : target);
        all.splice(to, 0, moved);
        text[file] = all.join('\n');
        return null;
      }
      default:
        return `This fake has no ${op.op}.`;
    }
  };
  return {
    text, links, doc, deleted,
    results: {
      getProjectPlan: () => Promise.resolve(data()),
      readMemory: (/** @type {string} */ file) => Promise.resolve(text[file.slice(root.length + 1)] ?? ''),
      applyPlanOps: (/** @type {string} */ id, /** @type {any[]} */ ops) => {
        for (const op of ops) {
          const error = apply(op);
          if (error) return Promise.resolve({ error });
        }
        return Promise.resolve({ ok: true, ids: {}, created: [], plan: data() });
      },
      getPlanText: () => Promise.resolve({ ok: true, body: text['plan.md'], revision: doc.revision, readOnly: false, straggler: null }),
      savePlanText: (/** @type {string} */ id, /** @type {string} */ body, /** @type {number} */ base) => {
        if (base !== doc.revision) return Promise.resolve({ conflict: true, revision: doc.revision, body: text['plan.md'] });
        text['plan.md'] = body;
        doc.revision += 1;
        return Promise.resolve({ ok: true, revision: doc.revision });
      },
      setPlanItem: (/** @type {string} */ id, /** @type {string} */ kind, /** @type {number} */ line, /** @type {boolean} */ done) => {
        const result = planParser.toggleLine(text[fileOf(kind)], line, done);
        if (!result.ok) return Promise.resolve({ error: 'There is no such line any more.' });
        text[fileOf(kind)] = result.content;
        return Promise.resolve({ ok: true });
      },
      editPlanItem: (/** @type {string} */ id, /** @type {string} */ kind, /** @type {number} */ line, /** @type {string} */ value) => {
        const result = planParser.setLineText(text[fileOf(kind)], line, value);
        if (!result.ok) return Promise.resolve({ error: 'There is no such line any more.' });
        text[fileOf(kind)] = result.content;
        return Promise.resolve({ ok: true });
      },
      appendPlanItem: (/** @type {string} */ id, /** @type {string} */ kind, /** @type {string} */ value) => {
        text['todos.md'] = planParser.appendItem(text['todos.md'], value, 'Todos');
        return Promise.resolve({ ok: true });
      },
    },
  };
}

/** Links that sessions left on plan items. */
const LINKS = [
  { file: 'plan', itemText: 'Phase 2: Build', sessionId: 's1', kind: 'started', at: iso(120) },
  { file: 'plan', itemText: 'Phase 2: Build', sessionId: 's3', kind: 'ticked', at: iso(60) },
  { file: 'plan', itemText: 'Phase 2: Build', sessionId: 'gone', kind: 'started', at: iso(30) },
  { file: 'plan', itemText: 'The screens', sessionId: 's1', kind: 'started', at: iso(45) },
  { file: 'plan', itemText: 'Phase 1: Setup', sessionId: 's2', kind: 'ticked', at: iso(2000) },
  { file: 'todos', itemText: 'Write the changelog', sessionId: 's4', kind: 'started', at: iso(10) },
  { file: 'todos', itemText: 'Update the logo', sessionId: 's1', kind: 'started', at: iso(300) },
  { file: 'todos', itemText: 'Update the logo', sessionId: 's2', kind: 'ticked', at: iso(200) },
];

/** @param {{ tracker?: string, todos?: string, links?: any[] }} [more] @param {Record<string, any>} [extra] */
const withPlan = (more = {}, extra = {}) => {
  const store = live('/demo/alpha', more);
  return { store, opts: many({ results: store.results, ...extra }) };
};

SCENARIOS['plan-loading'] = golden => {
  /** @type {(value: any) => void} */
  let release = () => {};
  const pending = new Promise(resolve => { release = resolve; });
  return run(golden, many({ results: { getProjectPlan: () => pending } }), async (page, add) => {
    await page.open('p1', 'plan');
    add('the first look at a project has nothing to show: "Loading the plan…"', { selectors: { html: '#ws-body' } });
    release(planData('/demo/alpha'));
    await page.env.settle();
    add('the plan arrived: the phases are drawn and the tab meta counts them', { selectors: { html: '.ws-tabs', bodyHtml: '#ws-body' } });
  });
};

SCENARIOS['plan-phases'] = golden => {
  const { opts } = withPlan({ links: LINKS });
  return run(golden, opts, async (page, add) => {
    await page.open('p1', 'plan');
    add('the phases: the next one is open by default, a done one folded, an empty one has no chevron', { selectors: { html: '#ws-body' } });
    await page.env.click('.ws-phase:nth-child(1) .ws-phase-head');
    add('a click on a folded phase opens it', { selectors: { html: '#ws-body' } });
    await page.env.click('.ws-phase:nth-child(1) .ws-phase-head');
    add('and folds it again', { selectors: { html: '#ws-body' } });
    await page.env.click('.ws-phase.next .ws-phase-head');
    add('the next phase can be folded', { selectors: { html: '#ws-body' } });
    await page.env.click('.ws-phase:nth-child(3) .ws-phase-head');
    add('a phase with no items does nothing', { selectors: { html: '#ws-body' } });
    await page.env.run((/** @type {any} */ w) => w.renderOverview());
    add('drawn again: the choices are kept', { selectors: { html: '#ws-body' } });
  });
};

SCENARIOS['plan-toggle-item'] = golden => {
  const { opts } = withPlan();
  return run(golden, opts, async (page, add) => {
    await page.open('p1', 'plan');
    add('the plan', { selectors: { html: '#ws-body' } });
    await page.env.click('.ws-phase:nth-child(2) .ws-phase-item:nth-child(2) input');
    add('ticking an item: set-plan-item, then the plan and the files are read again and drawn', { selectors: { html: '#ws-body', metaHtml: '.ws-tabs' } });
    await page.env.click('.ws-phase:nth-child(2) .ws-phase-item:nth-child(3) input');
    add('ticking the last open item makes the phase done and moves "next"', { selectors: { html: '#ws-body', metaHtml: '.ws-tabs' } });
    await page.env.click('.ws-phase:nth-child(2) .ws-phase-item:nth-child(1) input');
    add('unticking an item', { selectors: { html: '#ws-body' } });
  });
};

SCENARIOS['plan-toggle-phase'] = golden => {
  const { opts } = withPlan();
  return run(golden, opts, async (page, add) => {
    await page.open('p1', 'plan');
    await page.env.click('.ws-phase:nth-child(3) .ws-phase-box');
    add('the heading checkbox of the last phase ticks the whole phase', { selectors: { html: '#ws-body' } });
    await page.env.click('.ws-phase:nth-child(3) .ws-phase-box');
    add('and unticks it', { selectors: { html: '#ws-body' } });
  });
};

SCENARIOS['plan-toggle-error'] = golden => {
  const { opts } = withPlan({}, { results: { ...live('/demo/alpha').results, applyPlanOps: () => Promise.resolve({ error: 'The plan changed meanwhile.' }) } });
  return run(golden, opts, async (page, add) => {
    await page.open('p1', 'plan');
    await page.env.click('.ws-phase.next .ws-phase-item:nth-child(2) input');
    add('a refused tick: the dialog, the box back as it was and enabled', { selectors: { html: '#ws-body' }, extra: { checked: q(page, '.ws-phase.next .ws-phase-item:nth-child(2) input').checked, disabled: q(page, '.ws-phase.next .ws-phase-item:nth-child(2) input').disabled } });
    await page.env.click('.ws-phase:nth-child(3) .ws-phase-box');
    add('a refused phase tick', { selectors: { html: '#ws-body' }, extra: { checked: q(page, '.ws-phase:nth-child(3) .ws-phase-box').checked } });
  });
};

SCENARIOS['plan-inline-edit'] = golden => {
  const { opts } = withPlan();
  return run(golden, opts, async (page, add) => {
    await page.open('p1', 'plan');
    const text = '.ws-phase.next .ws-phase-item:nth-child(2) .ws-todo-text';
    await page.env.dispatch(text, 'dblclick', {}, 'MouseEvent');
    add('a double click turns the text into an input holding it', { selectors: { html: '#ws-body' }, extra: { focus2: page.doc.activeElement.className } });
    await page.env.keydown('.ws-todo-edit', 'Escape');
    add('Escape puts the text back', { selectors: { html: '#ws-body' } });
    await page.env.dispatch(text, 'dblclick', {}, 'MouseEvent');
    await page.env.keydown('.ws-todo-edit', 'Enter');
    add('Enter with the same text puts it back and asks nothing', { selectors: { html: '#ws-body' } });
    await page.env.dispatch(text, 'dblclick', {}, 'MouseEvent');
    await page.env.input('.ws-todo-edit', '   ');
    await page.env.keydown('.ws-todo-edit', 'Enter');
    add('Enter with an empty text puts the old one back', { selectors: { html: '#ws-body' } });
    await page.env.dispatch(text, 'dblclick', {}, 'MouseEvent');
    await page.env.dispatch('.ws-todo-edit', 'blur', {}, 'FocusEvent');
    add('leaving the field puts the text back', { selectors: { html: '#ws-body' } });
    await page.env.dispatch(text, 'dblclick', {}, 'MouseEvent');
    await page.env.input('.ws-todo-edit', 'The new screens');
    await page.env.keydown('.ws-todo-edit', 'Enter');
    add('Enter with a new text: apply-plan-ops (set_text), the item shows the new text, the plan is read again', { selectors: { html: '#ws-body' } });
  });
};

SCENARIOS['plan-inline-edit-error'] = golden => {
  const { opts } = withPlan({}, { results: { ...live('/demo/alpha').results, applyPlanOps: () => Promise.resolve({ error: 'Nothing to edit there.' }) } });
  return run(golden, opts, async (page, add) => {
    await page.open('p1', 'plan');
    await page.env.dispatch('.ws-phase.next .ws-phase-item:nth-child(2) .ws-todo-text', 'dblclick', {}, 'MouseEvent');
    await page.env.input('.ws-todo-edit', 'Something else');
    await page.env.keydown('.ws-todo-edit', 'Enter');
    add('a refused edit: the dialog, the field enabled and focused with the new text', { selectors: { html: '#ws-body' }, extra: { disabled: q(page, '.ws-todo-edit').disabled, active: page.doc.activeElement === q(page, '.ws-todo-edit') } });
  });
};

SCENARIOS['plan-start-menus'] = golden => {
  const { opts } = withPlan();
  return run(golden, opts, async (page, add) => {
    await page.open('p1', 'plan');
    page.log.splice(0);
    await page.env.click('.ws-phase.next .ws-phase-start');
    add('Start on a phase: a head, one row per CLI, and the open tracks with their own rows');
    await page.menuClick('Claude');
    add('a CLI row launches with the phase prompt, filed under the phase');
    await page.env.click('.ws-phase.next .ws-phase-start');
    await page.menuClick('Backend', 'Codex');
    add('a CLI of a track launches in the track\'s folder');
    await page.env.click('.ws-phase.next .ws-phase-item:nth-child(2) .ws-item-start');
    add('Start on an item: the same menu');
    await page.menuClick('Claude');
    add('with the item prompt');
    await page.env.click('.ws-phase:nth-child(3) .ws-phase-start');
    await page.menuClick('Codex');
    add('a phase with no open items has a shorter prompt');
    add('a done phase has no Start button', { extra: { starts: page.doc.querySelectorAll('.ws-phase.done .ws-phase-start').length } });
  });
};

SCENARIOS['plan-links'] = golden => {
  const { opts } = withPlan({ links: LINKS });
  return run(golden, opts, async (page, add) => {
    await page.open('p1', 'plan');
    add('badges: a phase with two known sessions and a vanished one, an item with one, a done phase', { selectors: { html: '#ws-body' } });
    await page.env.click('.ws-phase.next .ws-phase-head .ws-plan-links');
    add('a badge with several sessions opens a menu: head and one row per session with its hint');
    await page.menuClick('Session s1');
    add('a row selects that session');
    await page.env.click('.ws-phase.next .ws-phase-item:nth-child(2) .ws-plan-links');
    add('a badge with one session selects it right away');
    await page.env.click('.ws-phase.next .ws-phase-item:nth-child(2) .ws-plan-links');
    add('and the phase did not fold (the click stays on the badge)', { selectors: { html: '#ws-body' } });
  });
};

SCENARIOS['plan-states'] = golden => {
  const variants = /** @type {Array<[string, any]>} */ ([
    ['rejects', () => Promise.reject(new Error('main did not answer'))],
    ['not ok', () => Promise.resolve({ ok: false })],
    ['not ok with a reason', () => Promise.resolve({ ok: false, error: 'plan-tracker.md is unreadable' })],
    ['no plan yet', () => Promise.resolve(planResult('/demo/alpha'))],
    ['plan.md only', () => Promise.resolve(planResult('/demo/alpha', { hasPlan: true }))],
    ['a tracker with phases but no items', () => Promise.resolve(planData('/demo/alpha', { tracker: '## Phase 1\n\n## Phase 2\n' }))],
    ['everything done', () => Promise.resolve(planData('/demo/alpha', { tracker: '## A\n- [x] one\n## B\n- [x] two\n' }))],
  ]);
  return run(golden, many(), async (page, add) => {
    await page.open('p1', 'plan');
    for (const [label, fn] of variants) {
      page.env.fake.setResult('getProjectPlan', fn);
      await page.env.run((/** @type {any} */ w) => w.reloadPlanAndRender(page.project('p1'), page.env.eval('planState')(page.project('p1'))));
      add(`the Plan tab when get-project-plan ${label}`, { selectors: { html: '#ws-body' } });
    }
  });
};

SCENARIOS['plan-refresh'] = golden => {
  const { store, opts } = withPlan();
  return run(golden, opts, async (page, add) => {
    await page.open('p1', 'plan');
    add('the plan', { selectors: { html: '#ws-body' } });
    const body = page.doc.getElementById('ws-body');
    await page.env.run((/** @type {any} */ w) => w.renderPlanTab(page.project('p1'), body, 'plan'));
    add('a refresh that changed nothing: the same page', { selectors: { html: '#ws-body' } });
    store.links.push({ file: 'plan', itemText: 'Phase 1: Setup', sessionId: 's2', kind: 'ticked', at: iso(5) });
    await page.env.run((/** @type {any} */ w) => w.renderPlanTab(page.project('p1'), body, 'plan'));
    add('a refresh with a new link redraws: the badge appears', { selectors: { html: '#ws-body' } });
    // The answer arrives after the user left for another tab: nothing is drawn under it.
    /** @type {(value: any) => void} */
    let release = () => {};
    page.env.fake.setResult('getProjectPlan', () => new Promise(resolve => { release = resolve; }));
    await page.env.run((/** @type {any} */ w) => w.renderPlanTab(page.project('p1'), body, 'plan'));
    await page.env.click('.ws-tab[data-tab="settings"]');
    release(planData('/demo/alpha', { tracker: '## Late\n- [ ] nothing\n' }));
    await page.env.settle();
    add('the answer came after the user went to Settings: Settings stays', { selectors: { html: '#ws-body' } });
  });
};

SCENARIOS['plan-open-files'] = golden => {
  const { opts } = withPlan();
  return run(golden, opts, async (page, add) => {
    await page.open('p1', 'plan');
    await page.env.run((/** @type {any} */ w) => w.openProjectFileInEditor(page.project('p1'), 'docs/notes/today.md'));
    add('a nested file expands its folders in the tree', { selectors: { html: '#ws-body' } });
    await page.env.run((/** @type {any} */ w) => w.openProjectFileInEditor(page.project('p1'), 'docs\\win\\x.md'));
    add('a path with backslashes expands with them', { selectors: { html: '#ws-body' } });
  });
};

SCENARIOS['plan-text'] = golden => {
  const { store, opts } = withPlan();
  return run(golden, opts, async (page, add) => {
    await page.open('p1', 'plan');
    await page.env.click('#plan-open-plan');
    add('Plan text: the plan\'s text in the tab, read with get-plan-text', { selectors: { html: '#ws-body' } });
    await page.env.input('.ws-plan-textarea', '# Plan\n\nBuild it, test it, then ship it.\n');
    await page.env.click('#plan-text-save');
    add('Save: save-plan-text from the revision it read, "Saved"', { selectors: { html: '#ws-body' }, extra: { text: store.text['plan.md'], revision: store.doc.revision } });
    // A session saves the text meanwhile.
    store.text['plan.md'] = '# Plan\n\nA session rewrote it.\n';
    store.doc.revision += 1;
    await page.env.input('.ws-plan-textarea', '# Plan\n\nMine.\n');
    await page.env.click('#plan-text-save');
    add('saved by someone else meanwhile: nothing is overwritten, the two texts side by side', { selectors: { html: '#ws-body' }, extra: { text: store.text['plan.md'] } });
    await page.env.click('#plan-conflict-mine');
    add('Keep mine: saved again on the new revision', { selectors: { html: '#ws-body' }, extra: { text: store.text['plan.md'], revision: store.doc.revision } });
    store.text['plan.md'] = '# Plan\n\nTheirs again.\n';
    store.doc.revision += 1;
    await page.env.input('.ws-plan-textarea', '# Plan\n\nMine again.\n');
    await page.env.click('#plan-text-save');
    await page.env.click('#plan-conflict-theirs');
    add('Take theirs: the editor starts again from the saved text', { selectors: { html: '#ws-body' }, extra: { text: store.text['plan.md'], field: q(page, '.ws-plan-textarea').value } });
    await page.env.click('#plan-text-close');
    add('Phases goes back to the phases', { selectors: { html: '#ws-body' } });
  });
};

SCENARIOS['plan-delete-undo'] = golden => {
  const { store, opts } = withPlan();
  return run(golden, opts, async (page, add) => {
    await page.open('p1', 'plan');
    await page.env.click('.ws-phase.next .ws-phase-item:nth-child(2) .ws-item-more');
    add('the "…" of an item: edit, move, delete');
    await page.menuClick('Delete');
    add('Delete: apply-plan-ops (delete), the item is gone, the Undo bar says which', { selectors: { html: '#ws-body' }, extra: { tracker: store.text['plan-tracker.md'] } });
    await page.env.click('#plan-undo');
    add('Undo: apply-plan-ops (restore), the item is back, the bar is gone', { selectors: { html: '#ws-body' }, extra: { tracker: store.text['plan-tracker.md'] } });
    await page.env.click('.ws-phase:nth-child(1) .ws-phase-more');
    await page.menuClick('Delete the phase');
    add('deleting a phase takes its items along', { selectors: { html: '#ws-body' } });
    await page.env.click('#plan-undo-close');
    add('the bar can be dismissed', { selectors: { html: '#ws-body' } });
  });
};

SCENARIOS['plan-add-and-move'] = golden => {
  const { store, opts } = withPlan();
  return run(golden, opts, async (page, add) => {
    await page.open('p1', 'plan');
    await page.env.click('#plan-phase-add');
    add('+ Phase opens a field under the phases', { selectors: { html: '#ws-phases' } });
    await page.env.input('.ws-todo-input', 'Phase 4: Celebrate');
    await page.env.keydown('.ws-todo-input', 'Enter');
    add('Enter: apply-plan-ops (add_phase), the phase is last', { selectors: { html: '#ws-phases' }, extra: { tracker: store.text['plan-tracker.md'] } });
    await page.env.click('.ws-phase:nth-child(3) .ws-phase-more');
    await page.menuClick('Add an item');
    add('Add an item opens the phase with a field in it', { selectors: { html: '.ws-phase:nth-child(3)' } });
    await page.env.input('.ws-todo-input', 'Tag the release');
    await page.env.keydown('.ws-todo-input', 'Enter');
    add('Enter: apply-plan-ops (add_item)', { selectors: { html: '.ws-phase:nth-child(3)' }, extra: { tracker: store.text['plan-tracker.md'] } });
    await page.env.click('.ws-phase.next .ws-phase-item:nth-child(3) .ws-item-more');
    await page.menuClick('Move up');
    add('Move up: apply-plan-ops (move after the item two places up)', { selectors: { html: '.ws-phase.next' }, extra: { tracker: store.text['plan-tracker.md'] } });
    await page.env.click('.ws-phase.next .ws-phase-more');
    await page.menuClick('Rename');
    await page.env.input('.ws-todo-edit', 'Phase 2: Build it');
    await page.env.keydown('.ws-todo-edit', 'Enter');
    add('Rename: the title becomes a field, Enter saves it (set_text)', { selectors: { html: '.ws-phase.next .ws-phase-head' }, extra: { tracker: store.text['plan-tracker.md'] } });
  });
};

SCENARIOS['plan-banners'] = golden => {
  const files = planData('/demo/alpha');
  const notMoved = { ...files, store: 'files', migrationError: 'The backup of plan.md could not be checked.' };
  return run(golden, many({ plan: { p1: notMoved }, results: { retryPlanMigration: () => Promise.resolve({ error: 'Still no luck.' }) } }), async (page, add) => {
    await page.open('p1', 'plan');
    add('a plan not moved yet: the banner with the reason and Retry, read only', { selectors: { html: '#ws-body' } });
    await page.env.click('#plan-migrate-retry');
    add('Retry: retry-plan-migration, its refusal', { selectors: { html: '#plan-migrate-banner' } });
    page.env.fake.setResult('getProjectPlan', () => Promise.resolve({ ...files, straggler: { file: 'plan.md', at: iso(3) } }));
    page.env.fake.setResult('resolvePlanStraggler', () => Promise.resolve({ ok: true }));
    page.env.fake.setResult('getPlanText', () => Promise.resolve({ ok: true, body: '# Plan\n\nThe plan.\n', revision: 4, readOnly: false, straggler: { file: 'plan.md', at: iso(3), body: '# Plan\n\nWhat a session wrote.\n' } }));
    await page.open('p1', 'todos');
    await page.open('p1', 'plan');
    add('a plan.md a session wrote after the move: Compare, Use it, Discard', { selectors: { html: '#plan-straggler-banner' } });
    await page.env.click('#plan-straggler-compare');
    add('Compare: the plan\'s text beside what the session wrote', { selectors: { html: '#ws-body' } });
    await page.env.click('#plan-straggler-use');
    add('Use it: resolve-plan-straggler (use), back to the phases');
    await page.env.emit('onProjectPlanStraggler', 'p1', { file: 'plan-tracker.md', sessionId: 's1' });
    add('a session still writes plan-tracker.md: the banner names it', { selectors: { html: '#plan-writers-banner' } });
    await page.env.click('#plan-writers-close');
    add('dismissed', { selectors: { html: '#ws-body .ws-plan-banners' } });
  });
};

SCENARIOS['plan-export'] = golden => run(golden, many({ results: { exportPlanFiles: () => Promise.resolve({ ok: true, dir: '/demo/alpha/.axiboard-backup/export-2026-01-01' }), openPlanBackup: () => Promise.resolve({ ok: true, dir: '/demo/alpha/.axiboard-backup' }) } }), async (page, add) => {
  await page.open('p1', 'plan');
  await page.env.click('#plan-more');
  add('the Plan card\'s "…": Export as Markdown, Open the backup folder');
  await page.menuClick('Export as Markdown');
  add('Export: export-plan-files, a note says where', { selectors: { html: '#plan-notice' } });
  await page.env.click('#plan-more');
  await page.menuClick('Open the backup folder');
  add('Open the backup folder: open-plan-backup');
});

SCENARIOS['plan-helpers'] = golden => {
  const { opts } = withPlan({ links: LINKS });
  return run(golden, opts, async (page, add) => {
    await page.open('p1', 'plan');
    const project = page.project('p1');
    const data = planData('/demo/alpha', { links: LINKS });
    const values = await page.env.run((/** @type {any} */ w) => {
      const phase = /** @type {any} */ (data.plan.phases[1]);
      return {
        kinds: [w.planKindFor('todos.md'), w.planKindFor('plan-tracker.md'), w.planKindFor('x')],
        links: w.linksFor(data, 'plan', 'Phase 2: Build').map((/** @type {any} */ l) => l.sessionId),
        noLinks: w.linksFor(null, 'plan', 'x').length,
        linked: w.linkedSessions(data, 'plan', 'Phase 2: Build').map((/** @type {any} */ l) => [l.session.sessionId, l.link.kind]),
        phasePrompt: w.phasePrompt(data, phase),
        phasePromptNoPlan: w.phasePrompt({ ...data, hasPlan: false }, data.plan.phases[2]),
        todoPrompt: w.todoPrompt(data, data.todos[0]),
        // A plan that could not be moved into the database yet: the prompts still name its files.
        phasePromptFiles: w.phasePrompt({ ...data, store: 'files' }, phase),
        todoPromptFiles: w.todoPrompt({ ...data, store: 'files' }, data.todos[0]),
        fileKey: w.fileKey(project, 'plan.md'),
        fileContent: [w.fileContent(project, 'plan-tracker.md'), w.fileContent(project, 'nope.md')],
        hasPlanText: [w.hasPlanText(''), w.hasPlanText(null), w.hasPlanText('# Plan\n<!-- the template -->\n'), w.hasPlanText('# Plan\nreal text'), w.hasPlanText('# A\n\n# B')],
        shortPath: [w.shortPathLabel('/demo/a/b/c'), w.shortPathLabel('')],
        signaturePlan: w.planSignature({ data, error: null }, 'plan'),
        signatureTodos: w.planSignature({ data, error: null }, 'todos'),
        signatureError: w.planSignature({ data: null, error: 'x' }, 'plan'),
        signatureErrorNone: w.planSignature({ data: null, error: null }, 'todos'),
      };
    });
    add('what the pure helpers answer', { extra: { values } });
  });
};

// ---- todos ----

SCENARIOS['todos-list'] = golden => {
  const { opts } = withPlan({ links: LINKS });
  return run(golden, opts, async (page, add) => {
    await page.open('p1', 'todos');
    add('the open todos, a "Show 1 done" button, the counts', { selectors: { html: '#ws-body', metaHtml: '.ws-tabs' } });
    await page.env.click('#plan-todo-done');
    add('Show done lists the done ones too', { selectors: { html: '#ws-body' } });
    await page.env.click('#plan-todo-done');
    add('Hide done', { selectors: { html: '#ws-body' } });
  });
};

SCENARIOS['todos-empty'] = golden => run(golden, many({ plan: { p1: planData('/demo/alpha', { todos: '' }) }, files: { p1: filesOf({ 'todos.md': '' }) } }), async (page, add) => {
  await page.open('p1', 'todos');
  add('no todo at all: the hint and no Show button', { selectors: { html: '#ws-body' } });
  page.env.fake.setResult('getProjectPlan', () => Promise.resolve(planData('/demo/alpha', { todos: '- [x] only a done one\n' })));
  await page.env.run((/** @type {any} */ w) => w.reloadPlanAndRender(page.project('p1'), page.env.eval('planState')(page.project('p1'))));
  add('only done ones: "Everything is done"', { selectors: { html: '#ws-body' } });
});

SCENARIOS['todos-toggle'] = golden => {
  const { opts } = withPlan();
  return run(golden, opts, async (page, add) => {
    await page.open('p1', 'todos');
    await page.env.click('.ws-todo:nth-child(1) input');
    add('ticking a todo: set-plan-item, the files and the plan are read again; the list drops it', { selectors: { html: '#ws-body', metaHtml: '.ws-tabs' } });
    await page.env.click('#plan-todo-done');
    await page.env.click('.ws-todo.done input');
    add('unticking a done one with Show done on', { selectors: { html: '#ws-body' } });
  });
};

SCENARIOS['todos-toggle-error'] = golden => {
  const { opts } = withPlan({}, { results: { ...live('/demo/alpha').results, applyPlanOps: () => Promise.resolve({ error: 'Cannot change the todos.' }) } });
  return run(golden, opts, async (page, add) => {
    await page.open('p1', 'todos');
    await page.env.click('.ws-todo:nth-child(1) input');
    add('a refused tick: the dialog, the box back as it was', { selectors: { html: '#ws-body' }, extra: { checked: q(page, '.ws-todo:nth-child(1) input').checked, disabled: q(page, '.ws-todo:nth-child(1) input').disabled } });
  });
};

SCENARIOS['todos-add'] = golden => {
  const { opts } = withPlan();
  return run(golden, opts, async (page, add) => {
    await page.open('p1', 'todos');
    await page.env.click('#plan-todo-add');
    add('Add opens an input at the top of the list, focused', { selectors: { html: '#ws-body' }, extra: { active: page.doc.activeElement.className } });
    await page.env.click('#plan-todo-add');
    add('a second click adds no second input', { selectors: { html: '#ws-body' } });
    await page.env.keydown('.ws-todo-input', 'Enter');
    add('Enter with nothing typed does nothing', { selectors: { html: '#ws-body' } });
    await page.env.keydown('.ws-todo-input', 'Escape');
    add('Escape removes the input', { selectors: { html: '#ws-body' } });
    await page.env.click('#plan-todo-add');
    await page.env.input('.ws-todo-input', '  Ship the beta  ');
    await page.env.keydown('.ws-todo-input', 'Enter');
    add('Enter with a text: append-plan-item, the plan is read again, the list shows it', { selectors: { html: '#ws-body', metaHtml: '.ws-tabs' } });
  });
};

SCENARIOS['todos-add-error'] = golden => {
  const { opts } = withPlan({}, { results: { ...live('/demo/alpha').results, applyPlanOps: () => Promise.resolve({ error: 'The todos are read only.' }) } });
  return run(golden, opts, async (page, add) => {
    await page.open('p1', 'todos');
    await page.env.click('#plan-todo-add');
    await page.env.input('.ws-todo-input', 'Cannot be written');
    await page.env.keydown('.ws-todo-input', 'Enter');
    add('a refused add: the dialog, the input enabled with its text', { selectors: { html: '#ws-body' }, extra: { disabled: q(page, '.ws-todo-input').disabled, value: q(page, '.ws-todo-input').value } });
  });
};

SCENARIOS['todos-edit-and-start'] = golden => {
  const { opts } = withPlan({ links: LINKS });
  return run(golden, opts, async (page, add) => {
    await page.open('p1', 'todos');
    await page.env.dispatch('.ws-todo:nth-child(1) .ws-todo-text', 'dblclick', {}, 'MouseEvent');
    await page.env.input('.ws-todo-edit', 'Write the release notes');
    await page.env.keydown('.ws-todo-edit', 'Enter');
    add('editing a todo: edit-plan-item (todos), the files are read again', { selectors: { html: '#ws-body' } });
    page.log.splice(0);
    await page.env.click('.ws-todo:nth-child(2) .ws-item-start');
    add('Start on a todo: the menu');
    await page.menuClick('Codex');
    add('launched with the todo prompt');
    await page.env.click('.ws-todo:nth-child(2) .ws-plan-links');
    add('the badge of a todo with two sessions opens a menu');
  });
};

SCENARIOS['todos-errors'] = golden => run(golden, many({ results: { getProjectPlan: () => Promise.resolve({ ok: false, error: 'todos.md cannot be read' }) } }), async (page, add) => {
  await page.open('p1', 'todos');
  add('the plan could not be read: the reason in place of the list', { selectors: { html: '#ws-body' } });
});

// ---- side: the Overview's side cards ----

SCENARIOS['side-plan-card'] = golden => {
  /** @type {Array<[string, Record<string, string>]>} */
  const variants = [
    ['no plan and no tracker', { 'plan.md': '', 'plan-tracker.md': '' }],
    ['a plan written and no phases yet', { 'plan.md': PLAN_MD, 'plan-tracker.md': '# Plan\n' }],
    ['phases with a next one', { 'plan.md': PLAN_MD, 'plan-tracker.md': TRACKER }],
    ['every phase done', { 'plan.md': PLAN_MD, 'plan-tracker.md': '## A\n- [x] a\n## B\n- [x] b\n' }],
    ['a plan holding only its heading and a comment', { 'plan.md': '# Plan\n\n<!-- write here -->\n', 'plan-tracker.md': '' }],
  ];
  return run(golden, many(), async (page, add) => {
    for (const [label, files] of variants) {
      page.w.projectsUi.files.clear();
      // The plan is in the database: its text through get-plan-text, its phases through get-project-plan.
      page.env.fake.setResult('getPlanText', () => Promise.resolve({ ok: true, body: files['plan.md'], revision: 1, readOnly: false, straggler: null }));
      page.env.fake.setResult('getProjectPlan', () => Promise.resolve(planData('/demo/alpha', { tracker: files['plan-tracker.md'], hasPlan: !!files['plan.md'] })));
      await page.open('p1');
      add(`the Plan card: ${label}`, { selectors: { html: '#ws-side .ws-card:nth-child(1)' } });
    }
    await page.env.click('#ws-plan-open');
    add('Open goes to the Plan tab', { selectors: { html: '#ws-body' } });
  });
};

SCENARIOS['side-todos-card'] = golden => {
  const manyTodos = ['# Todos', ...Array.from({ length: 11 }, (_, i) => `- [ ] Todo number ${i + 1}`), '- [x] Done one', ''].join('\n');
  const { opts } = withPlan({ todos: manyTodos });
  return run(golden, opts, async (page, add) => {
    await page.open('p1');
    add('the Todos card: the first eight, "+ 3 more", the counts', { selectors: { html: '#ws-side .ws-card:nth-child(2)' } });
    await page.env.click('#ws-todo-more');
    add('+ more opens the Todos tab', { selectors: { html: '#ws-body' } });
    await page.open('p1', 'overview');
    await page.env.click('#ws-todos .ws-todo:nth-child(1) input');
    add('ticking a todo writes it and redraws the card', { selectors: { html: '#ws-side .ws-card:nth-child(2)' } });
    await page.env.dispatch('#ws-todos .ws-todo:nth-child(1) .ws-todo-text', 'dblclick', {}, 'MouseEvent');
    await page.env.input('.ws-todo-edit', 'Todo number two, edited');
    await page.env.keydown('.ws-todo-edit', 'Enter');
    add('editing in place', { selectors: { html: '#ws-side .ws-card:nth-child(2)' } });
    page.log.splice(0);
    await page.env.click('#ws-todos .ws-todo:nth-child(2) .ws-item-start');
    add('Start on a todo of the card');
    await page.menuClick('Claude');
    add('launched with the todo prompt (it names the todo by its id)');
    await page.env.click('#ws-todo-add');
    await page.env.input('.ws-todo-input', 'A card todo');
    await page.env.keydown('.ws-todo-input', 'Enter');
    add('adding a todo from the card', { selectors: { html: '#ws-side .ws-card:nth-child(2)' } });
    await page.env.click('#ws-todo-add');
    await page.env.click('#ws-todo-add');
    add('a second click adds no second input', { selectors: { html: '#ws-todos' } });
    await page.env.keydown('.ws-todo-input', 'Escape');
    add('Escape closes it', { selectors: { html: '#ws-todos' } });
  });
};

SCENARIOS['side-todos-card-empty'] = golden => run(golden, many({ plan: { p1: planData('/demo/alpha', { todos: '' }) }, files: { p1: filesOf({ 'todos.md': '' }) } }), async (page, add) => {
  await page.open('p1');
  add('no todo: the hint', { selectors: { html: '#ws-side .ws-card:nth-child(2)' } });
});

SCENARIOS['side-recent-files'] = golden => {
  const FILES = [
    { relativePath: 'docs/notes/today.md', name: 'today.md', added: iso(15) },
    { relativePath: 'README.md', name: 'README.md', added: iso(3000) },
    { relativePath: 'src\\win.js', name: 'win.js', added: iso(60) },
  ];
  /** @type {(value: any) => void} */
  let release = () => {};
  const pending = new Promise(resolve => { release = resolve; });
  return run(golden, many({ results: { listRecentProjectFiles: () => pending } }), async (page, add) => {
    await page.open('p1');
    add('the list is being read: "Looking for files…"', { selectors: { html: '#ws-recent-files' } });
    release({ ok: true, files: FILES });
    await page.env.settle();
    add('the files, newest as given, with their folder and age', { selectors: { html: '#ws-recent-files' } });
    await page.env.click('.ws-recent-file[data-rel="docs/notes/today.md"]');
    add('a row opens the file on the Files tab (its folders expand)', { selectors: { html: '#ws-body' } });
    await page.open('p1', 'overview');
    await page.env.click('#ws-recent-files-all');
    add('All files goes to the Files tab', { selectors: { html: '#ws-body' } });
  });
};

SCENARIOS['side-recent-files-states'] = golden => run(golden, many(), async (page, add) => {
  const project = page.project('p1');
  /** @type {Array<[string, any]>} */
  const answers = [
    ['an empty folder', () => Promise.resolve({ ok: true, files: [] })],
    ['a failure with a reason', () => Promise.resolve({ ok: false, error: 'The folder is not readable.' })],
    ['a failure without one', () => Promise.resolve({ ok: false })],
    ['a rejected call', () => Promise.reject(new Error('listing blew up'))],
  ];
  for (const [label, fn] of answers) {
    page.env.fake.setResult('listRecentProjectFiles', fn);
    page.env.eval('recentFilesByProject').clear();
    await page.open('p1');
    add(`Recent Files for ${label}`, { selectors: { html: '#ws-recent-files' } });
  }
  page.env.fake.setResult('listRecentProjectFiles', () => Promise.resolve({ ok: true, files: [{ relativePath: 'a.md', name: 'a.md', added: iso(1) }] }));
  page.env.eval('recentFilesByProject').clear();
  await page.env.run((/** @type {any} */ w) => w.loadRecentFiles(project));
  await page.env.run((/** @type {any} */ w) => w.loadRecentFiles(project));
  add('two loads in a row ask once', {});
  await page.env.tick(9000);
  await page.env.run((/** @type {any} */ w) => w.loadRecentFiles(project));
  add('at 9 s the listing is reused', {});
  await page.env.tick(2000);
  await page.env.run((/** @type {any} */ w) => w.loadRecentFiles(project));
  add('past 10 s it is asked again', {});
  const html = await page.env.run((/** @type {any} */ w) => w.recentFilesHtml({ id: 'unknown' }));
  add('a project never listed shows the waiting text', { extra: { html } });
});

SCENARIOS['side-folders-card'] = golden => run(golden, many({ git: { p1: GIT } }), async (page, add) => {
  await page.open('p1');
  add('the Folders card with two folders', { selectors: { html: '#ws-side .ws-card:nth-child(4)' } });
  page.log.splice(0);
  await page.env.click('#ws-folders-add');
  add('Attach asks for a folder');
  await page.env.click('#ws-side .ws-frow[data-path="/demo/alpha-wt"] .ws-frow-x');
  add('detaching the worktree row');
  page.project('p1').folders = [];
  await page.env.run((/** @type {any} */ w) => w.renderSideCards(page.project('p1'), page.doc.getElementById('ws-side')));
  add('no folder attached', { selectors: { html: '#ws-side .ws-card:nth-child(4)' } });
});

SCENARIOS['side-added-files'] = golden => run(golden, many({ results: {
  addProjectFiles: (/** @type {string} */ id, /** @type {string[]} */ paths) => Promise.resolve({ ok: true, files: paths.map(p => ({ name: p.split('/').pop(), relativePath: `added-files/${p.split('/').pop()}` })), dirPath: '/demo/alpha/added-files', errors: [] }),
  openPath: () => Promise.resolve({}),
} }), async (page, add) => {
  const card = { html: '#ws-side .ws-added-files-card' };
  await page.open('p1');
  add('the Added Files card with none', { selectors: card });
  await page.drag('#ws-added-files-drop', 'dragenter');
  add('dragging over: the drop zone marks itself', { selectors: card });
  await page.drag('#ws-added-files-drop', 'dragover');
  await page.drag('#ws-added-files-drop', 'dragleave');
  add('leaving unmarks it', { selectors: card });
  await page.drag('#ws-added-files-drop', 'drop', []);
  add('a drop with no file does nothing', { selectors: card });
  await page.drag('#ws-added-files-drop', 'drop', [{ path: '/demo/downloads/a.png' }, { path: '/demo/downloads/b.txt' }]);
  add('a drop of two files: get-path-for-file twice, add-project-files, the card lists them and the Files cache clears', { selectors: card });
  await page.env.click('#ws-added-files-open');
  add('Open shows the folder', { selectors: card });
});

SCENARIOS['side-added-files-errors'] = golden => run(golden, many({ results: {
  getPathForFile: (/** @type {any} */ file) => { if (file.bad) throw new Error('no path'); return file.path || ''; },
  addProjectFiles: (/** @type {string} */ id, /** @type {string[]} */ paths) => (paths.length > 1 ? Promise.resolve({ ok: true, files: [{ name: 'one.txt', relativePath: 'added-files/one.txt' }], dirPath: '/demo/alpha/added-files', errors: ['two.txt: exists', 'three.txt: too big'] }) : Promise.reject(new Error('disk full'))),
  openPath: () => Promise.resolve({ error: 'Cannot open the folder.' }),
} }), async (page, add) => {
  const card = { html: '#ws-side .ws-added-files-card' };
  await page.open('p1');
  await page.drag('#ws-added-files-drop', 'drop', [{ bad: true }, { path: '' }]);
  add('files with no path (a failing call, an empty path) add nothing', { selectors: card });
  await page.drag('#ws-added-files-drop', 'drop', [{ path: '/demo/in/x.txt' }]);
  add('a rejected add: the dialog and the label back to "Drop files here"', { selectors: card });
  await page.drag('#ws-added-files-drop', 'drop', [{ path: '/demo/in/one.txt' }, { path: '/demo/in/two.txt' }]);
  add('some added, some not: the card lists what was added and a dialog lists the rest', { selectors: card });
  await page.env.click('#ws-added-files-open');
  add('Open with an error shows it', { selectors: card });
});

// ---- settings: the Settings tab ----

/** Alpha as Settings shows it: every control with a value. @param {Record<string, any>} [more] */
const configured = (more = {}) => alpha({ defaultCwd: '/demo/alpha-app', sharedBranch: false, branchName: 'work', iconUrl: 'file:///demo/icons/p1.png', ...more });

SCENARIOS['settings-render'] = golden => run(golden, {
  projects: [
    alpha({ git: undefined }),
    configured({ id: 'p2', name: 'Configured', slug: 'configured', root: '/demo/configured', snoozedUntil: '2026-03-01T08:30:00.000Z', status: 'done', folders: [{ path: '/demo/elsewhere/lib', mode: 'in-place' }], tracks: [{ id: 'tx', name: 'Only <track>', cwd: '/demo/elsewhere', cli: 'gemini', status: 'done', sessions: [] }], sessions: [] }),
    makeProject('p3', { name: 'Plain', root: '/demo/plain' }),
  ],
  git: { p1: GIT },
}, async (page, add) => {
  const body = { html: '#ws-body' };
  await page.open('p1', 'settings');
  add('Settings of a project with folders, tracks, a shared branch and no icon', { selectors: body });
  await page.open('p2', 'settings');
  add('a snoozed, done project with its own folder, branch, icon and a track with an unknown CLI', { selectors: body });
  await page.open('p3', 'settings');
  add('a plain project: no folders, no tracks', { selectors: body });
});

SCENARIOS['settings-name'] = golden => run(golden, many(), async (page, add) => {
  await page.open('p1', 'settings');
  const body = { html: '#ws-body' };
  page.log.splice(0);
  q(page, '#ws-set-name').focus();
  await page.env.input('#ws-set-name', 'Alpha two');
  await page.env.keydown('#ws-set-name', 'Enter');
  add('Enter blurs the field and saves: update-project, the "Saved" mark, the list refreshes', { selectors: body });
  await page.env.tick(1500);
  add('the mark is still on at 1.5 s', { selectors: body });
  await page.env.tick(200);
  add('and gone after 1.6 s', { selectors: body });
  q(page, '#ws-set-name').focus();
  await page.env.input('#ws-set-name', '   ');
  q(page, '#ws-set-name').blur();
  add('an empty name goes back to the old one and asks nothing', { selectors: body, extra: { value: q(page, '#ws-set-name').value } });
  q(page, '#ws-set-name').focus();
  await page.env.input('#ws-set-name', 'Alpha two');
  q(page, '#ws-set-name').blur();
  add('the same name asks nothing', { selectors: body });
  page.env.fake.setResult('updateProject', () => Promise.resolve({ error: 'That name is taken.' }));
  q(page, '#ws-set-name').focus();
  await page.env.input('#ws-set-name', 'Beta');
  q(page, '#ws-set-name').blur();
  await page.env.settle();
  add('a refused name: the dialog and the field back', { selectors: body, extra: { value: q(page, '#ws-set-name').value } });
});

SCENARIOS['settings-icon'] = golden => run(golden, many(), async (page, add) => {
  await page.open('p1', 'settings');
  const body = { html: '#ws-body' };
  page.log.splice(0);
  await page.env.click('#ws-set-icon');
  add('Choose image with no file picked does nothing', { selectors: body });
  page.w.__pickedIcon = 'FILE';
  await page.env.click('#ws-set-icon');
  add('a picked file is made into a picture and saved: set-project-icon, both trees updated, the page drawn again, the list refreshed', { selectors: body });
  await page.env.click('#ws-set-icon-remove');
  add('Remove goes back to the initials', { selectors: body });
  page.w.__iconError = 'That image is too small.';
  await page.env.click('#ws-set-icon');
  add('a picture that cannot be made: the dialog', { selectors: body });
  page.w.__iconError = undefined;
  page.env.fake.setResult('setProjectIcon', () => Promise.resolve({ error: 'Cannot save the picture.' }));
  await page.env.click('#ws-set-icon');
  add('a picture main refuses: the dialog and nothing redrawn', { selectors: body });
});

SCENARIOS['settings-buttons'] = golden => run(golden, many({ plan: { p1: planData('/demo/alpha') } }), async (page, add) => {
  const project = page.project('p1');
  project.snoozedUntil = '2026-02-01T09:00:00.000Z';
  await page.open('p1', 'settings');
  add('Settings opened: the language servers list is handed its box and its button', { selectors: { html: '#ws-set-lsp' } });
  await page.env.click('#ws-set-open');
  add('the project folder opens in the file manager');
  await page.env.click('#ws-set-folders .ws-frow[data-path="/demo/alpha-app"] .ws-item-open');
  add('a folder\'s Open');
  await page.env.click('#ws-set-folders .ws-frow[data-path="/demo/alpha-wt"] .ws-item-x');
  add('a folder\'s Detach');
  await page.env.click('#ws-set-attach');
  add('Attach folder');
  await page.env.click('#ws-set-new-track');
  add('New track');
  await page.env.click('#ws-set-status');
  add('Mark as done');
  await page.env.click('#ws-set-wake');
  add('Wake now of a snoozed project');
  await page.env.click('#ws-set-remove');
  add('Remove project');
});

SCENARIOS['settings-cwd'] = golden => run(golden, many(), async (page, add) => {
  await page.open('p1', 'settings');
  const field = { html: '#ws-set-cwd' };
  add('"Sessions start in": the project folder, then each attached folder', { selectors: field });
  await page.env.change('#ws-set-cwd select', '/demo/alpha-wt');
  add('picking a folder saves it as the default', { selectors: field });
  await page.env.change('#ws-set-cwd select', '');
  add('the first option saves null', { selectors: field });
  page.env.fake.setResult('updateProject', () => Promise.resolve({ error: 'Not a folder.' }));
  await page.env.change('#ws-set-cwd select', '/demo/alpha-app');
  add('a refused folder: the dialog, no refresh', { selectors: field });
  page.project('p1').defaultCwd = '/demo/somewhere/else';
  await page.env.run((/** @type {any} */ w) => w.renderOverview());
  add('a default folder that is not attached is listed with its path', { selectors: field });
});

SCENARIOS['settings-cwd-field'] = golden => run(golden, many(), async (page, add) => {
  const project = page.project('p1');
  /** @type {Record<string, any>} */
  const html = {};
  for (const [name, args] of /** @type {Array<[string, any[]]>} */ ([
    ['none', [null, 'Project folder (alpha)', []]],
    ['current', ['/demo/alpha-app', 'Project folder (alpha)', []]],
    ['outside', ['/demo/else', 'Project default (x)', [{ value: '/demo/alpha', label: 'Project folder (alpha)' }]]],
    ['extra-twice', ['/demo/alpha-app', 'Default', [{ value: '/demo/alpha-app', label: 'Dupe' }]]],
  ])) {
    const field = await page.env.run((/** @type {any} */ w) => w.buildCwdField(project, ...args, () => {}));
    html[`${name}Html`] = page.nodeHtml(field);
  }
  /** @type {any[]} */
  const picked = [];
  const field = await page.env.run((/** @type {any} */ w) => w.buildCwdField(project, null, 'First', [], (/** @type {any} */ value) => picked.push(value)));
  page.doc.body.appendChild(field);
  await page.env.change(field.querySelector('select'), '/demo/alpha-wt');
  await page.env.change(field.querySelector('select'), '');
  add('the select with folders, a current value outside the options and extra options; its callback gets the value or null', { extra: { ...html, picked } });
});

SCENARIOS['settings-branch'] = golden => run(golden, many(), async (page, add) => {
  await page.open('p1', 'settings');
  const row = { html: '#ws-set-branch-row' };
  add('the worktree branch row: shared, the placeholder is the slug', { selectors: row });
  page.log.splice(0);
  q(page, '#ws-set-branch').focus();
  await page.env.input('#ws-set-branch', 'release');
  await page.env.keydown('#ws-set-branch', 'Enter');
  add('a branch name saves on Enter: sharedBranch and branchName', { selectors: row });
  await page.env.click('#ws-set-shared');
  add('turning "Same in every repo" off hides the name and saves at once', { selectors: row, extra: { display: q(page, '#ws-set-branch').style.display } });
  await page.env.click('#ws-set-shared');
  add('turning it on again', { selectors: row, extra: { display: q(page, '#ws-set-branch').style.display } });
  q(page, '#ws-set-branch').focus();
  q(page, '#ws-set-branch').blur();
  add('leaving the field unchanged saves nothing', { selectors: row });
  page.env.fake.setResult('updateProject', () => Promise.resolve({ error: 'Invalid branch name.' }));
  await page.env.input('#ws-set-branch', 'bad name');
  q(page, '#ws-set-branch').focus();
  q(page, '#ws-set-branch').blur();
  await page.env.settle();
  add('a refused branch: the dialog', { selectors: row });
});

SCENARIOS['settings-track-rows'] = golden => run(golden, many({ results: { getHarnesses: () => Promise.resolve([{ id: 'claude', label: 'Claude', enabled: true }, { id: 'codex', label: 'Codex', enabled: true }, { id: 'opencode', label: 'OpenCode', enabled: false }]) } }), async (page, add) => {
  await page.open('p1', 'settings');
  const rows = { html: '#ws-set-tracks' };
  add('a row per track: name, its folder select, CLI select (enabled CLIs, "Ask each time"), Done/Reopen, delete', { selectors: rows });
  page.log.splice(0);
  const first = '#ws-set-tracks .ws-trow:nth-child(1)';
  q(page, `${first} .ws-trow-name`).focus();
  await page.env.input(`${first} .ws-trow-name`, 'Backend v2');
  await page.env.keydown(`${first} .ws-trow-name`, 'Enter');
  add('renaming on Enter: update-track and the list refresh', { selectors: rows });
  q(page, `${first} .ws-trow-name`).focus();
  await page.env.input(`${first} .ws-trow-name`, '');
  q(page, `${first} .ws-trow-name`).blur();
  add('an empty name goes back', { selectors: rows, extra: { value: q(page, `${first} .ws-trow-name`).value } });
  await page.env.change(`${first} .ws-select:not(.ws-trow-cli)`, '/demo/alpha-app');
  add('the track\'s folder', { selectors: rows });
  await page.env.change(`${first} .ws-select:not(.ws-trow-cli)`, '');
  add('"Project default" saves null', { selectors: rows });
  await page.env.change(`${first} .ws-trow-cli`, 'claude');
  add('the CLI', { selectors: rows });
  await page.env.change(`${first} .ws-trow-cli`, '');
  add('"Ask each time" saves null', { selectors: rows });
  await page.env.click(`${first} .ws-trow-status`);
  add('Done goes through the flow with the track and its saver', { selectors: rows });
  await page.env.click(`#ws-set-tracks .ws-trow:nth-child(3) .ws-trow-status`);
  add('Reopen of the done track', { selectors: rows });
  await page.env.click(`${first} .ws-trow-delete`);
  add('delete asks the flow', { selectors: rows });
  page.env.fake.setResult('updateTrack', () => Promise.resolve({ error: 'Cannot rename a track in use.' }));
  q(page, `${first} .ws-trow-name`).focus();
  await page.env.input(`${first} .ws-trow-name`, 'Other');
  q(page, `${first} .ws-trow-name`).blur();
  await page.env.settle();
  add('a refused change: the dialog and no list refresh', { selectors: rows });
});

SCENARIOS['settings-track-cwd-options'] = golden => run(golden, { projects: [alpha({ defaultCwd: '/demo/alpha-app' })] }, async (page, add) => {
  await page.open('p1', 'settings');
  add('with a project default folder a track can also pick the project folder', { selectors: { html: '#ws-set-tracks' } });
});

SCENARIOS['settings-saved-flash'] = golden => run(golden, many(), async (page, add) => {
  await page.open('p1', 'settings');
  const body = { html: '#ws-body' };
  await page.env.run((/** @type {any} */ w) => w.flashSaved(q(page, '#ws-set-name-saved')));
  add('flashSaved marks "Saved"', { selectors: body });
  await page.env.tick(1000);
  await page.env.run((/** @type {any} */ w) => w.renderOverview());
  add('a redraw within the time keeps the mark (the 600 ms left)', { selectors: body });
  await page.env.tick(599);
  add('still on 1 ms before the end', { selectors: body });
  await page.env.tick(2);
  add('off', { selectors: body });
  await page.env.run((/** @type {any} */ w) => w.flashSaved(q(page, '#ws-set-branch-saved')));
  await page.env.tick(1000);
  await page.env.run((/** @type {any} */ w) => w.flashSaved(q(page, '#ws-set-branch-saved')));
  await page.env.tick(1000);
  add('a second flash restarts the time', { selectors: body });
  await page.env.tick(700);
  add('off 1.6 s after the second', { selectors: body });
  await page.env.run((/** @type {any} */ w) => w.flashSaved(null));
  await page.env.tick(2000);
  await page.env.run((/** @type {any} */ w) => w.renderOverview());
  add('flashSaved of nothing does nothing; an old flash is not brought back', { selectors: body });
});

// ---- window: a tab of the project in a window of its own ----

/** The compare and file windows' queries. */
const COMPARE = { repo: '/demo/alpha-app', hashes: ['a1b2c3', 'd4e5f6'], labels: ['main', 'feature'], subjects: ['First', 'Second'] };
const FILE = { repo: '/demo/alpha-app', path: 'src/deep/file.js', kind: 'modified', fromRev: 'a1', toRev: 'b2' };

/** Loads a project window page and runs showProjectWindow (as app.js does once the projects are loaded). @param {any} golden @param {Record<string, any>} window @param {Record<string, any>} [more] */
async function windowPage(golden, window, more = {}) {
  return loadProjectPage(golden, many({ window, ...more }));
}

/**
 * A scenario of a project window.
 * @param {Record<string, any>} window
 * @param {(page: any, add: (label: string, more?: object) => void) => Promise<void>} [after]
 * @param {Record<string, any>} [more]
 */
const windowScenario = (window, after, more = {}) => (/** @type {any} */ golden) => run(golden, many({ window, ...more }), async (page, add) => {
  add('loaded: the window class on the body, PROJECT_WINDOW from the query', { extra: { bodyClass: page.doc.body.className, projectWindow: page.env.eval('PROJECT_WINDOW') }, selectors: { html: '#main' } });
  await page.env.run((/** @type {any} */ w) => w.showProjectWindow());
  add('showProjectWindow: the project on its tab, the title, no sidebar chrome', { extra: { projectWindow: page.env.eval('PROJECT_WINDOW') } });
  if (after) await after(page, add);
});

for (const tab of ['overview', 'plan', 'todos', 'files', 'git', 'knowledge', 'env', 'settings']) {
  SCENARIOS[`window-tab-${tab}`] = windowScenario({ projectId: 'p1', tab });
}
SCENARIOS['window-no-tab'] = windowScenario({ projectId: 'p1' });
SCENARIOS['window-unknown-tab'] = windowScenario({ projectId: 'p1', tab: 'nonsense' });
SCENARIOS['window-note'] = windowScenario({ projectId: 'p1', tab: 'note' });
SCENARIOS['window-compare'] = windowScenario({ projectId: 'p1', tab: 'git', compare: COMPARE });
SCENARIOS['window-file'] = windowScenario({ projectId: 'p1', tab: 'git', file: FILE });
SCENARIOS['window-compare-wins-over-file'] = windowScenario({ projectId: 'p1', tab: 'git', compare: COMPARE, file: FILE });
SCENARIOS['window-compare-on-another-tab'] = windowScenario({ projectId: 'p1', tab: 'plan', compare: COMPARE });
SCENARIOS['window-invalid-query'] = (/** @type {any} */ golden) => run(golden, many(), async (page, add) => {
  const reads = [];
  for (const [label, window] of /** @type {Array<[string, any]>} */ ([
    ['compare is not JSON', { projectId: 'p1', tab: 'git', compare: 'not json', file: 'also not' }],
    ['compare lacks hashes', { projectId: 'p1', tab: 'git', compare: { repo: '/demo/x' } }],
    ['compare has a repo that is not text', { projectId: 'p1', tab: 'git', compare: { repo: 5, hashes: [] } }],
    ['file has an empty path', { projectId: 'p1', tab: 'git', file: { repo: '/demo/x', path: '' } }],
    ['file lacks the repo', { projectId: 'p1', tab: 'git', file: { path: 'a.js' } }],
    ['compare is JSON null', { projectId: 'p1', compare: 'null' }],
    ['no project id', { projectId: '' }],
  ])) {
    const other = await loadProjectPage(golden, many({ window }));
    reads.push({ label, projectWindow: other.env.eval('PROJECT_WINDOW'), bodyClass: other.doc.body.className });
    other.env.close();
  }
  add('what PROJECT_WINDOW makes of a query that is not what main sends', { extra: { reads } });
});
SCENARIOS['window-missing-project'] = windowScenario({ projectId: 'gone', tab: 'plan' }, async (page, add) => {
  add('the placeholder says so and the title too', { extra: { text: q(page, '#placeholder p').textContent } });
});

SCENARIOS['window-switch-tab'] = windowScenario({ projectId: 'p1', tab: 'overview' }, async (page, add) => {
  const state = () => ({ tab: page.env.eval('PROJECT_WINDOW.tab'), href: page.w.location.href });
  page.log.splice(0);
  await page.env.click('.ws-window-tab-btn[data-window-tab="plan"]');
  add('a tab of the strip: main moves the window, the query keeps the tab, the page shows it', { extra: state() });
  await page.env.click('.ws-window-tab-btn[data-window-tab="plan"]');
  add('the tab it is on asks nothing', { extra: state() });
  page.env.fake.setResult('switchProjectWindowTab', () => Promise.resolve({ switched: false }));
  await page.env.click('.ws-window-tab-btn[data-window-tab="git"]');
  add('main brought another window forward: this one stays', { extra: state() });
  page.env.fake.setResult('switchProjectWindowTab', () => Promise.reject(new Error('no window')));
  await page.env.click('.ws-window-tab-btn[data-window-tab="env"]');
  add('a failing call changes nothing', { extra: state() });
  page.env.fake.setResult('switchProjectWindowTab', () => Promise.resolve({ switched: true }));
  await page.env.run((/** @type {any} */ w) => w.switchProjectWindowTab(page.project('p1'), 'nonsense'));
  add('a tab that has no label asks nothing', { extra: state() });
  await page.env.run((/** @type {any} */ w) => w.switchProjectWindowTab(page.project('p1'), 'settings'));
  add('Settings', { extra: state() });
});

SCENARIOS['window-switch-tab-in-main'] = golden => run(golden, many(), async (page, add) => {
  await page.open('p1');
  await page.env.run((/** @type {any} */ w) => w.switchProjectWindowTab(page.project('p1'), 'plan'));
  add('in the main window switchProjectWindowTab does nothing', {});
});

SCENARIOS['window-open-tab-window'] = golden => run(golden, many(), async (page, add) => {
  const result = await page.env.run((/** @type {any} */ w) => w.openProjectTabWindow(page.project('p1'), 'plan'));
  add('openProjectTabWindow opens the project\'s tab in a window: the main process\' answer is returned', { extra: { returned: result === undefined ? null : result } });
  await page.env.run((/** @type {any} */ w) => w.openProjectTabWindow(page.project('p1'), 'files'));
  add('the Files tab leaves the Files view for the window first');
});

SCENARIOS['window-header-html'] = windowScenario({ projectId: 'p1', tab: 'plan' }, async (page, add) => {
  const project = page.project('p1');
  /** @type {Record<string, any>} */
  const out = {};
  for (const tab of ['overview', 'plan', 'todos', 'files', 'git', 'knowledge', 'env', 'settings', 'unknown', 'session']) {
    out[`${tab}Html`] = await page.env.run((/** @type {any} */ w) => w.projectWindowHeaderHtml(project, tab));
  }
  out.tabsHtml = await page.env.run((/** @type {any} */ w) => ['overview', 'files', 'settings'].map(tab => w.tabWithWindow(tab, `<button>${tab}</button>`)));
  add('the header of a window for each tab, and the strip\'s tab with its window button', { extra: { ...out, title: page.doc.title } });
});

SCENARIOS['window-header-titles'] = (/** @type {any} */ golden) => run(golden, many(), async (page, add) => {
  const titles = [];
  for (const window of /** @type {Array<Record<string, any>>} */ ([
    { projectId: 'p1', tab: 'git', compare: COMPARE }, { projectId: 'p1', tab: 'git', file: FILE }, { projectId: 'p1', tab: 'note' },
    { projectId: 'p1', tab: 'git', file: { repo: '/demo/x', path: '/' } }, { projectId: 'p1', tab: 'files' },
  ])) {
    const other = await loadProjectPage(golden, many({ window }));
    await other.env.run((/** @type {any} */ w) => w.showProjectWindow());
    titles.push({ tab: window.tab, title: other.doc.title, header: other.nodeHtml(other.doc.querySelector('.ws-header')) });
    other.env.close();
  }
  add('the title and header of a comparison, a file, the note, a file named by a slash and a plain tab', { extra: { titles } });
});

SCENARIOS['window-run-in-main'] = windowScenario({ projectId: 'p1', tab: 'overview' }, async (page, add) => {
  page.log.splice(0);
  const session = page.project('p1').sessions[0];
  await page.env.run((/** @type {any} */ w) => {
    w.openSession(session);
    w.selectSession(session);
    w.showSession('s1');
    w.launchNewSession({ projectPath: '/demo/alpha', projectId: 'p1' }, { runtime: 'claude' });
    w.openRawTerminalSession({ projectPath: '/demo/alpha' });
  });
  add('every function that needs the terminals is replaced by a call to the main window', { extra: { runNames: page.env.eval('PROJECT_WINDOW_RUN') } });
});

SCENARIOS['window-main-keeps-functions'] = golden => run(golden, many(), async (page, add) => {
  const session = page.project('p1').sessions[0];
  await page.env.run((/** @type {any} */ w) => {
    w.openSession(session);
    w.showSession('s1');
    w.launchNewSession({ projectPath: '/demo/alpha' }, {});
  });
  add('in the main window the functions are the page\'s own', { extra: { bodyClass: page.doc.body.className, projectWindow: page.env.eval('PROJECT_WINDOW') } });
});

SCENARIOS['window-header-actions'] = windowScenario({ projectId: 'p1', tab: 'git' }, async (page, add) => {
  add('the pin is set up; the window has no New session, Note or Tasks buttons', { extra: { pin: page.doc.querySelectorAll('#tool-window-pin').length, ids: ['ws-new', 'ws-note', 'ws-tasks', 'ws-more'].map(id => page.doc.getElementById(id) !== null) } });
});

SCENARIOS['window-refresh'] = windowScenario({ projectId: 'p1', tab: 'plan' }, async (page, add) => {
  await page.env.run((/** @type {any} */ w) => w.refreshProjectViews());
  add('a refresh draws the window\'s page again');
  await page.env.run((/** @type {any} */ w) => w.refreshProjectViews({ reason: 'sessions' }));
  add('a sessions refresh patches the status');
});

// ---- move: the Sessions tab's Move button ----

SCENARIOS['move-popover'] = golden => run(golden, many(), async (page, add) => {
  const anchor = page.doc.createElement('button');
  anchor.id = 'move-anchor';
  page.doc.body.appendChild(anchor);
  const session = page.project('p1').sessions[0];
  await page.env.run((/** @type {any} */ w) => w.showMovePopover(session, anchor));
  add('Move shows the session\'s move items as a menu on the button');
  await page.menuClick('Move s1 to Beta');
  add('choosing a target runs its item');
  page.w.__moveTargets = [];
  await page.env.run((/** @type {any} */ w) => w.showMovePopover(session, anchor));
  add('with no target: a disabled line says there are no projects');
});

SCENARIOS['move-close-and-dismiss'] = golden => run(golden, many(), async (page, add) => {
  const doc = page.doc;
  const make = () => {
    const element = doc.createElement('div');
    element.id = 'popover';
    element.innerHTML = '<span id="inside">in</span>';
    const anchor = doc.createElement('button');
    anchor.id = 'anchor';
    anchor.innerHTML = '<i id="anchor-icon"></i>';
    doc.body.append(element, anchor);
    page.w.openProjectPopover = { element, anchor };
    doc.addEventListener('pointerdown', page.w.dismissProjectPopover);
  };
  const state = () => ({ open: page.w.openProjectPopover !== null, popover: doc.getElementById('popover') !== null });
  const down = (/** @type {string} */ id) => page.env.dispatch(`#${id}`, 'pointerdown', {}, 'MouseEvent');
  await page.env.run((/** @type {any} */ w) => w.closeProjectPopover());
  add('closing with no popover open does nothing', { extra: state() });
  make();
  await down('inside');
  add('a press inside the popover keeps it', { extra: state() });
  await down('anchor-icon');
  add('a press on the anchor keeps it', { extra: state() });
  await down('elsewhere');
  add('a press elsewhere closes it and stops listening', { extra: state() });
  await down('elsewhere');
  add('a second press does nothing', { extra: state() });
  make();
  await page.env.run((/** @type {any} */ w) => w.closeProjectPopover());
  await down('elsewhere');
  add('closing by hand removes the element and the listener', { extra: state() });
  await page.env.run((/** @type {any} */ w) => w.dismissProjectPopover({ target: doc.body }));
  add('dismissing with no popover open does nothing', { extra: state() });
});

// ---- events: what main tells the page ----

SCENARIOS['events-plan-changed'] = golden => {
  const { store, opts } = withPlan();
  return run(golden, opts, async (page, add) => {
    await page.env.emit('onProjectPlanChanged', 'unknown');
    add('a project the page does not know: nothing');
    await page.env.emit('onProjectPlanChanged', 'p2');
    add('another project than the selected one: its files are read again and the list counts refresh');
    page.w.projectsUi.selectedProjectId = 'p1';
    page.w.activeTab = 'stats';
    await page.env.emit('onProjectPlanChanged', 'p1');
    add('on another tab of the app only the counts refresh');
    page.w.activeTab = 'projects';
    await page.env.emit('onProjectPlanChanged', 'p1');
    add('the project selected but its viewer hidden: the counts only');
    await page.open('p1', 'overview');
    store.text['todos.md'] += '- [ ] Added by a session\n';
    await page.env.emit('onProjectPlanChanged', 'p1');
    add('the Overview shown: the page is drawn again with the new todo', { selectors: { html: '#ws-side .ws-card:nth-child(2)' } });
    await page.env.click('.ws-tab[data-tab="todos"]');
    store.text['todos.md'] += '- [ ] Another one\n';
    await page.env.emit('onProjectPlanChanged', 'p1');
    add('a Plan or Todos tab refetches and draws what moved', { selectors: { html: '#ws-body' } });
    await page.env.click('#plan-todo-add');
    store.text['todos.md'] += '- [ ] While typing\n';
    await page.env.emit('onProjectPlanChanged', 'p1');
    add('with a todo field open nothing is drawn', { selectors: { html: '#ws-body' } });
    await page.env.keydown('.ws-todo-input', 'Escape');
    await page.env.run((/** @type {any} */ w) => w.enterWorking(page.project('p1'), page.project('p1').sessions[0]));
    store.text['todos.md'] += '- [ ] While working\n';
    await page.env.emit('onProjectPlanChanged', 'p1');
    add('in the working layout only the Plan and Todos counts move', { selectors: { html: '.ws-tabs' } });
  });
};

SCENARIOS['events-note-changed'] = golden => run(golden, { projects: [bare(), beta()], separateTrees: true }, async (page, add) => {
  await page.open('p1');
  add('the note button without a dot', { selectors: { html: '#ws-note' } });
  await page.env.emit('onProjectNoteChanged', 'p1', true);
  add('a note was written: the dot shows', { selectors: { html: '#ws-note' }, extra: { has: page.project('p1').hasNote, copy: page.env.eval('cachedProjectTreeAll.projects[0].hasNote') } });
  await page.env.emit('onProjectNoteChanged', 'p2', true);
  add('another project\'s note moves only its own flag', { selectors: { html: '#ws-note' }, extra: { p2: page.project('p2').hasNote } });
  await page.env.emit('onProjectNoteChanged', 'p1', false);
  add('the note emptied: the dot hides', { selectors: { html: '#ws-note' } });
  await page.env.emit('onProjectNoteChanged', 'nope', true);
  add('an unknown project changes nothing', { selectors: { html: '#ws-note' } });
  page.w.projectsUi.selectedProjectId = null;
  await page.env.emit('onProjectNoteChanged', 'p1', true);
  add('nothing selected: no dot to move', { selectors: { html: '#ws-note' } });
});

module.exports = { SCENARIOS, GOLDENS, legacyProjectPage: legacyMode, many };
