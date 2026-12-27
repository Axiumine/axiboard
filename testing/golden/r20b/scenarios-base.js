// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// What the modules of scenarios.js share: the SCENARIOS they add to, how one runs, and the world of projects, sessions and plans.

const path = require('node:path');
const { first } = require('../../must.ts');
const { loadProjectPage, makeProject, makeSession, planResult, iso } = require('./project-page');
/** @type {import('./types').PlanParser} */ const planParser = require(path.join(__dirname, '../../../testing/classic/plan-parser.js'));

/** @type {Record<string, import('./types').Scenario>} */
const SCENARIOS = {};

/**
 * Loads the page, runs `body(page, add)` (add(label, more) takes a step) and closes it.
 * @param {import('./types').Golden} golden
 * @param {import('./types').ProjectPageOptions} opts
 * @param {(page: import('./types').ProjectPage, add: import('./types').AddStep) => Promise<void>} body
 */
async function run(golden, opts, body) {
  const page = await loadProjectPage(golden, opts);
  /** @type {object[]} */
  const steps = [];
  const add = (/** @type {string} */ label, /** @type {object} */ more = {}) => {
    steps.push(page.snap(label, more));
  };
  try {
    await body(page, add);
    return { steps, errors: page.env.errors.map((e) => String((e && Reflect.get(Object(e), 'message')) || e)) };
  } finally {
    page.env.close();
  }
}

// ---- the world ----

const TRACKER = ['# Plan', '', '## Phase 1: Setup', '- [x] Install the tools', '- [x] Configure the build', '', '## Phase 2: Build', '- [x] The API', '- [ ] The screens', '- [ ] The docs', '', '## Phase 3: Ship', ''].join('\n');
const TODOS = ['# Todos', '- [ ] Write the changelog', '- [x] Fix the login bug', '- [ ] Update the logo', ''].join('\n');

/**
 * The plan of a tracker and a todo list as the database gives it since 1.5: every phase, item and todo
 * with an id. Here the id names the line of the text it was read from (t<line> in the
 * tracker, d<line> in the todos), so the live plan below can apply a change by id to its text.
 * @param {string} tracker
 * @param {string} todos
 */
function withIds(tracker, todos) {
  const plan = planParser.parsePlan(tracker);
  for (const phase of plan.phases) {
    phase.id = `t${phase.line}`;
    for (const item of phase.items) item.id = `t${item.line}`;
  }
  const items = planParser.parseTodos(todos).map((todo) => ({ ...todo, id: `d${todo.line}` }));
  return { plan, todos: items };
}

/** get-project-plan's answer for a project root. @param {string} root @param {{ tracker?: string | undefined, todos?: string, links?: import('./types').PlanLink[] }} [more] */
function planData(root, more = {}) {
  const { tracker = TRACKER, todos = TODOS, links = [] } = more;
  const ids = withIds(tracker, todos);
  return planResult(root, { ...ids, links, hasPlan: ids.plan.phases.length > 0, store: 'db', migrationError: null, backupDir: null });
}
/** The files of a project the page reads (readMemory). @param {Record<string, string>} [more] */
const filesOf = (more = {}) => ({ 'plan-tracker.md': TRACKER, 'todos.md': TODOS, ...more });

const FOLDERS = [
  { path: '/demo/alpha-app', mode: 'in-place' },
  { path: '/demo/alpha-wt', mode: 'worktree', branch: 'feature-x', sourcePath: '/demo/alpha-app' },
];

/** A session of Alpha. @param {string} id @param {Record<string, unknown>} [more] */
const alphaSession = (id, more = {}) => makeSession(id, { projectId: 'p1', projectPath: '/demo/alpha', ...more });

/** Alpha: general sessions, three tracks (one done), two attached folders, an archived session. @param {Partial<import('./types').Project> & { git?: undefined }} [more] */
function alpha(more = {}) {
  return makeProject('p1', {
    name: 'Alpha',
    root: '/demo/alpha',
    folders: FOLDERS.map((f) => ({ ...f })),
    sessions: [alphaSession('s1', { modified: iso(5) }), alphaSession('s2', { modified: iso(20), runtime: 'codex' }), alphaSession('s7', { modified: iso(3000) }), alphaSession('s8', { modified: iso(4000), archived: 1 })],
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

/** The page of Alpha with its sessions, files and plan. @param {import('./types').ProjectPageOptions} [more] */
const many = (more = {}) => ({ projects: [alpha(), beta()], states: STATES, files: { p1: filesOf() }, plan: { p1: planData('/demo/alpha') }, ...more });

/** @type {(page: import('./types').ProjectPage, selector: string) => import('./env').Control} The page's element by selector */ const q = (page, selector) => first(page.doc, selector);

/** Names the other scripts call by bare name (what the island must publish). */
const GLOBAL_NAMES = [
  'projectViewer',
  'mainEl',
  'hideProjectChrome',
  'showRememberedProjectView',
  'showProjectHome',
  'leaveProjectViews',
  'refreshProjectViews',
  'ensureWorkingTerminalVisible',
  'editingInPage',
  'cardSessionKey',
  'applySessionStatus',
  'onSessionShown',
  'onMessagesShown',
  'onTaskLogShown',
  'enterWorking',
  'workingHeaderHeight',
  'syncWorkingHeaderHeight',
  'leaveWorking',
  'showProjectTab',
  'showProjectOverview',
  'GIT_STATUS_TTL_MS',
  'folderGit',
  'folderBranch',
  'folderChipLabel',
  'folderChipLabelHtml',
  'folderSettingsText',
  'folderChipHtml',
  'bindDetachButtons',
  'loadProjectGit',
  'applyGitStatus',
  'renderOverview',
  'PROJECT_WINDOW_TAB_LABELS',
  'PROJECT_WINDOW_TAB_ORDER',
  'switchProjectWindowTab',
  'openProjectTabWindow',
  'tabWithWindow',
  'projectWindowHeaderHtml',
  'renderGitCompareWindow',
  'renderGitFileWindow',
  'showProjectWindow',
  'renderPlanMeta',
  'renderOverviewBody',
  'sessionsOfTrack',
  'buildCardSessionRow',
  'buildTrackCard',
  'showTrackInDrawer',
  'revealSessionInProjects',
  'trackGroupIndex',
  'fileKey',
  'fileContent',
  'loadProjectFiles',
  'editItemInline',
  'appendTodo',
  'planTabState',
  'planState',
  'loadProjectPlan',
  'linksFor',
  'linkedSessions',
  'phasePrompt',
  'todoPrompt',
  'startItemRows',
  'showStartItemMenu',
  'linkedBadge',
  'planSignature',
  'renderPlanTab',
  'renderPlanBody',
  'renderPhasesBody',
  'renderTodosBody',
  'buildPhaseRow',
  'buildTodoRow',
  'reloadPlanAndRender',
  'chooseProjectIcon',
  'saveProjectIcon',
  'renderSettings',
  'flashSaved',
  'showSavedFlash',
  'shortPathLabel',
  'buildTrackSettingsRow',
  'buildCwdField',
  'closeProjectPopover',
  'dismissProjectPopover',
  'showMovePopover',
  'PROJECT_WINDOW',
  'PROJECT_WINDOW_RUN',
];

const GIT = { ok: true, byPath: { '/demo/alpha-app': { git: true, branch: 'main', dirty: false }, '/demo/alpha-wt': { git: true, branch: 'feature-x', dirty: true } } };

module.exports = { SCENARIOS, run, planParser, TRACKER, TODOS, withIds, planData, filesOf, alpha, bare, single, beta, STATES, many, q, GLOBAL_NAMES, GIT };
