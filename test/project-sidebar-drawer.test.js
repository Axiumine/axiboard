// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { plain, others } = require('./helpers/project-sidebar-drawer-world');

const { parsePlan, parseTodos } = require(srcPaths.file('public/plan-parser'));
const { installProjectHelpers } = require('../testing/project-helpers-vm');
const { installProjectList } = require('../testing/project-list-vm');
const { setInnerHtml } = require('../testing/test-dom.ts');

// --- Navigation: the Session tab and the session it remembers ---

function navigation({ open = ['s1'] } = {}) {
  const project = { id: 'p1' };
  const sessions = new Map([
    ['s1', { sessionId: 's1', projectId: 'p1' }],
    ['s2', { sessionId: 's2', projectId: 'p2' }],
  ]);
  const context = vm.createContext({
    projectsUi: { selectedProjectId: 'p1', navigationByProject: new Map() },
    openSessions: new Map(open.map((id) => [id, { session: sessions.get(id) }])),
    sessionMap: sessions,
    projectForSession: (session) => (session ? { project: { id: session.projectId } } : null),
  });
  // The tab tables and the navigation helpers, now views/projects/ (helpers.ts, ui-state.ts).
  installProjectHelpers(context);
  return { context, project };
}

test('opening a session selects the Session tab and leaving it keeps the session', () => {
  const { context, project } = navigation();
  context.rememberProjectSession(project, 's1');
  assert.equal(context.projectTab(project), 'session');
  assert.equal(context.projectTabSession(project)?.sessionId, 's1');

  context.setProjectTab(project, 'plan');
  context.rememberProjectOverview(project);
  assert.equal(context.projectTab(project), 'plan', 'another tab stays where the user put it');
  assert.equal(context.projectNavigation(project).sessionId, 's1', 'the Session tab can bring it back');

  context.setProjectTab(project, 'session');
  context.rememberProjectOverview(project);
  assert.equal(context.projectTab(project), 'overview', 'the page never stays on Session without the terminal');
});

test('a session whose terminal is gone takes the Session tab with it', () => {
  const { context, project } = navigation({ open: [] });
  context.rememberProjectSession(project, 's1');
  assert.equal(context.projectTabSession(project), null, 'no open terminal, nothing to show');

  const live = navigation();
  live.context.rememberProjectSession(live.project, 's1');
  live.context.forgetProjectSessionState('s1');
  assert.equal(live.context.projectTab(live.project), 'overview');
  assert.equal(live.context.projectNavigation(live.project).sessionId, null);
});

test('a stopped session shown with its messages comes back on the Session tab', () => {
  const { context, project } = navigation({ open: [] });
  context.rememberProjectSession(project, 's1');
  context.stoppedSessionShown = (id) => id === 's1';
  assert.equal(context.projectTabSession(project)?.sessionId, 's1');
  // Another project's session is still not this one's to show.
  context.stoppedSessionShown = (id) => id === 's2';
  context.rememberProjectSession(project, 's2');
  assert.equal(context.projectTabSession(project), null);

  const shown = [];
  Object.assign(context, { showSession: (id) => shown.push(['terminal', id]), showStoppedSession: (s) => shown.push(['messages', s.sessionId]) });
  context.showTabSession({ sessionId: 's2' });
  context.showTabSession({ sessionId: 's1' });
  assert.deepEqual(plain(shown), [
    ['messages', 's2'],
    ['terminal', 's1'],
  ]);
});

test("the Session tab only shows the project's own session", () => {
  const { context, project } = navigation({ open: ['s2'] });
  context.rememberProjectSession(project, 's2');
  assert.equal(context.projectTabSession(project), null);
});

// --- The project row's second line: numbers only, the word on hover ---

const NOTHING_ARCHIVED = { phases: 0, phasesDone: 0, todos: 0, todosDone: 0 };

function subline({ files = {}, archive = NOTHING_ARCHIVED, tracks = 0, sessions = 0, tail = '7m ago' } = {}) {
  const context = vm.createContext({
    parsePlan,
    parseTodos,
    fileContent: (_project, name) => files[name] ?? null,
    archivedCounts: () => archive,
    projectSessionsAll: (p) => p.sessions,
    escapeHtml: (text) => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;'),
  });
  // The row functions, now views/projects/ (list-rows.ts, drawers-model.ts).
  installProjectList(context);
  context.projectSublineTail = () => tail;
  const project = { id: 'p1', tracks: Array.from({ length: tracks }, (_, i) => ({ id: 't' + i })), sessions: Array.from({ length: sessions }, (_, i) => ({ sessionId: 's' + i })) };
  return { text: context.projectSubline(project), html: context.projectSublineHtml(project) };
}

test('the second line lists plan, todos, tracks and sessions as numbers, then the time', () => {
  const { text, html } = subline({
    files: { 'plan-tracker.md': '## [x] Phase 1: One\n- [x] a\n\n## Phase 2: Two\n- [ ] b\n', 'todos.md': '- [ ] a\n- [x] b\n- [ ] c\n' },
    tracks: 3,
    sessions: 36,
  });
  assert.equal(text, 'Plan 1/2 · Todos 2/3 · Tracks 3 · Sessions 36 · 7m ago');
  const shown = html.replace(/<span class="proj-stat-label">[^<]*<\/span>/g, '').replace(/<[^<>]+>/g, '');
  assert.equal(shown, '1/2 · 2/3 · 3 · 36 · 7m ago', 'without the pointer only the numbers show');
  assert.match(html, /data-stat="plan"><span class="proj-stat-label">Plan&nbsp;<\/span>1\/2/);
  assert.match(html, /data-stat="sessions"><span class="proj-stat-label">Sessions&nbsp;<\/span>36/);
});

test('the second line counts the archive with what is active', () => {
  const files = { 'plan-tracker.md': '## Phase 9: Nine\n- [ ] b\n', 'todos.md': '- [ ] a\n' };
  // One of the archived phases was dropped unfinished.
  assert.equal(subline({ files, archive: { phases: 8, phasesDone: 7, todos: 5, todosDone: 5 }, tail: '' }).text, 'Plan 7/9 · Todos 1/6 · Tracks — · Sessions —');
  // Everything is in the archive: there is a plan all the same.
  assert.equal(subline({ files: { 'plan-tracker.md': '', 'todos.md': '' }, archive: { phases: 8, phasesDone: 8, todos: 5, todosDone: 5 }, tail: '' }).text, 'Plan 8/8 · Todos 0/5 · Tracks — · Sessions —');
});

test('none is a long dash, and unread plan files show as still loading', () => {
  const empty = subline({ files: { 'plan-tracker.md': '', 'todos.md': '' } });
  assert.equal(empty.text, 'Plan — · Todos — · Tracks — · Sessions — · 7m ago');
  const loading = subline({ files: {}, tracks: 1, sessions: 2, tail: '' });
  assert.equal(loading.text, 'Plan … · Todos … · Tracks 1 · Sessions 2');
});

// --- Redrawing a drawer ---

function redraw(current, next, AppTheme) {
  const replaced = [];
  const el = { innerHTML: current, replaceChildren: (...nodes) => replaced.push(nodes) };
  const context = vm.createContext(AppTheme ? { AppTheme } : {});
  installProjectList(context);
  const changed = context.replaceDrawerContent(el, { innerHTML: next, childNodes: ['bar', 'list'] });
  return { changed, replaced };
}

test('a drawer whose rows did not change is left alone', () => {
  const { changed, replaced } = redraw('<b>same</b>', '<b>same</b>');
  assert.equal(changed, false);
  assert.equal(replaced.length, 0, 'no flicker under the pointer while a session writes');
});

test('a changed drawer gets the new content', () => {
  const { changed, replaced } = redraw('<b>old</b>', '<b>new</b>');
  assert.equal(changed, true);
  assert.deepEqual(replaced, [['bar', 'list']]);
});

test('with an app theme the new rows are compared in the colours the ones on screen have', () => {
  const theme = {
    paint: (node) => {
      setInnerHtml(node, node.innerHTML.replace('#d73a4a', '#a0202e'));
    },
  };
  const same = redraw('<b style="color:#a0202e">pin</b>', '<b style="color:#d73a4a">pin</b>', theme);
  assert.equal(same.changed, false);
  assert.equal(same.replaced.length, 0);
  assert.equal(redraw('<b style="color:#a0202e">pin</b>', '<b style="color:#d73a4a">other</b>', theme).changed, true);
});

// --- The sidebar search opens the drawers that hold matches ---

function drawers({ matches = null, expanded = {} } = {}) {
  const projects = [
    { id: 'p1', sessions: [{ sessionId: 'a' }], tracks: [{ sessions: [{ sessionId: 'b', archived: 1 }] }] },
    { id: 'p2', sessions: [{ sessionId: 'c' }], tracks: [] },
  ];
  let renders = 0;
  const context = vm.createContext({
    searchMatchIds: matches ? new Set(matches) : null,
    projectsUi: { expandedProjects: { ...expanded }, searchDrawerOverride: new Map() },
    cachedProjectTreeAll: { projects },
    projectSessionsAll: (p) => [...p.sessions, ...p.tracks.flatMap((t) => t.sessions)],
    sessionEventTime: () => 0,
    findTreeProject: (id) => projects.find((p) => p.id === id),
    saveProjectsUi() {},
    renderProjectList: () => renders++,
  });
  installProjectList(context);
  return { context, projects, renders: () => renders };
}

test('without a search only the chevron opens a drawer', () => {
  const { context, projects } = drawers({ expanded: { p2: true } });
  assert.equal(context.projectDrawerOpen(projects[0]), false);
  assert.equal(context.projectDrawerOpen(projects[1]), true);
  context.toggleProjectDrawer('p1');
  assert.equal(context.projectDrawerOpen(projects[0]), true);
  assert.equal(context.projectsUi.expandedProjects.p1, true);
});

test('during a search the matches show under the rows, so drawers stay closed', () => {
  const { context, projects } = drawers({ matches: ['a'], expanded: { p1: true } });
  assert.equal(context.projectDrawerOpen(projects[0]), false, 'an open drawer would list the matches twice');
  context.searchMatchIds = null;
  assert.equal(context.projectDrawerOpen(projects[0]), true, 'and comes back after the search');
});

test('the chevron still opens a drawer during a search, for that search only', () => {
  const { context, projects } = drawers({ matches: ['a'] });
  context.toggleProjectDrawer('p1');
  assert.equal(context.projectDrawerOpen(projects[0]), true);
  assert.equal(context.projectsUi.expandedProjects.p1, true, 'and is remembered after the search');
});

test('sessions outside every project, by folder, newest folder and session first', () => {
  const groups = others().sessionsWithoutProject();
  assert.deepEqual(
    plain(groups.map((g) => [g.folder.projectPath, g.sessions.map((s) => s.sessionId)])),
    [
      ['/w/app', ['a3', 'a1']],
      ['/w/old', ['o1']],
    ],
    'a session filed in a project and a folder with only those stay out',
  );
});

test('archived sessions follow the Archive switch, and a search narrows the list', () => {
  assert.deepEqual(
    plain(
      others({ archived: true })
        .sessionsWithoutProject()
        .map((g) => g.folder.projectPath),
    ),
    ['/w/app', '/w/old', '/w/archive'],
  );
  const searching = others({ matches: ['o1', 'z1'] });
  assert.deepEqual(plain(searching.sessionsWithoutProject().map((g) => g.sessions.map((s) => s.sessionId))), [['o1'], ['z1']]);
  assert.equal(searching.otherSessionsOpen(), true, 'a search opens the row');
  assert.deepEqual(
    plain(
      others({ matches: ['o1', 'z1'], excluded: ['z1'] })
        .sessionsWithoutProject()
        .map((g) => g.sessions.map((s) => s.sessionId)),
    ),
    [['o1']],
    'a match left out with its X stays out',
  );
  assert.equal(others().otherSessionsOpen(), false, 'closed by default');
});
