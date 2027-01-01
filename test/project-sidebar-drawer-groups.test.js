// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// More of the tests of project-sidebar-drawer.test.js.

const { withAppContainers } = require('../testing/golden/load-legacy');
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { plain, others } = require('./helpers/project-sidebar-drawer-world');
const { installSessionLaunches } = require('../testing/project-helpers-vm');
const { installProjectList } = require('../testing/project-list-vm');

test('the sessions of a page are one group outside every project too, but not among the matches of a search', () => {
  const layouts = () => [{ id: 'L1', tree: { split: 'row', ratio: 0.5, a: { session: 'a1' }, b: { session: 'a4' } } }];
  const split = (options) => {
    const context = others(options);
    context.splitLayouts = layouts;
    context.cachedProjects[1].sessions.push({ sessionId: 'a4', t: 60 });
    return plain(context.sessionsWithoutProject()).map((g) => [g.folder.projectPath, g.sessions.map((s) => s.sessionId), (g.splits || []).map((x) => x.head.sessionId)]);
  };
  assert.deepEqual(split(), [
    ['/w/app', ['a3', 'a1', 'a4'], ['a1']],
    ['/w/old', ['o1'], []],
  ]);
  assert.deepEqual(split({ matches: ['a1', 'a4'] }), [['/w/app', ['a4', 'a1'], []]]);
});

test("a folder is as recent as its newest session, also when that one is in another's group", () => {
  const context = others();
  const day = 86400000;
  Object.assign(context, { sessionMaxAgeDays: 3, projectsUi: { otherFolders: {} } });
  const folder = { projectPath: '/w/app', sessions: [] };
  const now = Date.now();
  assert.equal(context.otherFolderOpen(folder, [{ t: now - 9 * day }, { t: now }]), true);
  assert.equal(context.otherFolderOpen(folder, [{ t: now - 9 * day }, { t: now - 8 * day }]), false);
});

// --- Cmd+Shift+[ / ] while a session is open ---

function navRows({ drawerOpen }) {
  const project = { id: 'p1' };
  const context = vm.createContext({
    selectedProject: () => project,
    paneGroupMode: () => 'time',
    groupSessions: () => [{ sessions: [{ sessionId: 'a' }, { sessionId: 'b' }] }, { sessions: [{ sessionId: 'c' }] }],
    document: {
      getElementById: (id) => (drawerOpen && id === 'proj-drawer-p1' ? { querySelectorAll: () => [{ dataset: { sessionId: 'c' } }, { dataset: { sessionId: 'a' } }] } : null),
    },
  });
  installProjectList(context);
  return [...context.workingSessionNavRows()].map((row) => row.dataset.sessionId);
}

test('session navigation follows the open drawer, or its grouping when closed', () => {
  assert.deepEqual(navRows({ drawerOpen: true }), ['c', 'a']);
  assert.deepEqual(navRows({ drawerOpen: false }), ['a', 'b', 'c']);
});

function tabRows({ working = false, active = null, viewerShown = true }) {
  const row = (id) => ({ dataset: { sessionId: id } });
  const context = vm.createContext({
    projectsUi: { working },
    workingSessionNavRows: () => [row('drawer')],
    activeSessionId: active,
    sessionMap: new Map([
      ['loose', { sessionId: 'loose' }],
      ['filed', { sessionId: 'filed', projectId: 'p1' }],
    ]),
    projectForSession: (s) => (s.projectId ? { project: { id: s.projectId } } : null),
    projectViewer: { style: { display: viewerShown ? 'flex' : 'none' }, querySelectorAll: () => [row('card')] },
    document: { getElementById: (id) => (id === 'proj-drawer-other' ? { querySelectorAll: () => [row('other')] } : null) },
  });
  installProjectList(context);
  return plain(context.projectsTabNavRows().map((r) => r.dataset.sessionId));
}

test('in the Projects tab, navigation follows the list the session on screen came from', () => {
  assert.deepEqual(tabRows({ working: true }), ['drawer'], 'Session tab: the project drawer');
  assert.deepEqual(tabRows({ active: 'loose', viewerShown: false }), ['other'], 'a session outside every project: the No project list');
  assert.deepEqual(tabRows({ active: 'filed' }), ['card'], 'the page: its track cards');
});

// --- Starred projects ---

function starContext() {
  const context = vm.createContext({
    PinnedOrder: require(srcPaths.file('public/pinned-order')),
    escapeHtml: (text) => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;'),
    starIconSvg: (filled) => `<svg data-filled="${filled}"></svg>`,
  });
  installProjectList(context);
  return context;
}

test('starred projects at work get a section of their own above Active, newest first', () => {
  const { projectListGroups } = starContext();
  const time = { a: 1, b: 5, c: 3, d: 9, e: 2, f: 4, g: 7, h: 8 };
  const projects = [
    { id: 'a', status: 'active', starred: true },
    { id: 'b', status: 'active' },
    { id: 'c', status: 'active', starred: true },
    { id: 'd', status: 'active' },
    { id: 'e', status: 'active', starred: true, snoozedUntil: '2026-12-02T08:00:00.000Z' },
    { id: 'f', status: 'active', snoozedUntil: '2026-12-01T08:00:00.000Z' },
    { id: 'g', status: 'done', starred: true },
    { id: 'h', status: 'done' },
  ];
  const groups = projectListGroups(projects, { isSnoozed: (p) => !!p.snoozedUntil, sortTime: (p) => time[p.id] });
  const ids = (list) => plain(list).map((p) => p.id);
  assert.deepEqual(ids(groups.starred), ['c', 'a']);
  assert.deepEqual(ids(groups.active), ['d', 'b']);
  assert.deepEqual(ids(groups.snoozed), ['e', 'f'], 'a snoozed project stays on its shelf, starred ones first');
  assert.deepEqual(ids(groups.done), ['g', 'h'], 'a finished one too, though h moved later');
});

test('the Starred section keeps the order it was dragged into; one starred since comes after, newest first', () => {
  const { projectListGroups } = starContext();
  const time = { a: 1, b: 5, c: 3, d: 9 };
  const projects = [
    { id: 'a', status: 'active', starred: true, starRank: 1 },
    { id: 'b', status: 'active', starred: true, starRank: null },
    { id: 'c', status: 'active', starred: true, starRank: 0 },
    { id: 'd', status: 'active', starred: true },
  ];
  const groups = projectListGroups(projects, { isSnoozed: () => false, sortTime: (p) => time[p.id] });
  assert.deepEqual(
    plain(groups.starred).map((p) => p.id),
    ['c', 'a', 'd', 'b'],
  );
});

// --- A project's drawer: its pinned sessions first, in the order they were dragged into ---

function groupingContext({ states = {}, sessions = [] } = {}) {
  const context = vm.createContext({
    PinnedOrder: require(srcPaths.file('public/pinned-order')),
    sessionEventTime: (s) => s.time,
    sessionState: (s) => states[s.sessionId] || '',
    trackColors: () => ({ fg: '#fff' }),
    projectSessionsAll: (p) => [...p.sessions, ...p.tracks.flatMap((t) => t.sessions)],
    Date: class extends Date {
      static now() {
        return Date.parse('2026-11-25T12:00:00');
      }
    },
    // "Launched by" reads every session the window knows (app.js), through session-launches.js.
    sessionMap: new Map(sessions.map((s) => [s.sessionId, s])),
    cleanDisplayName: (name) => name,
    escapeHtml: String,
    escapeAttr: String,
  });
  installSessionLaunches(context);
  installProjectList(context);
  return context;
}

const drawerProject = () => {
  const now = Date.parse('2026-11-25T11:00:00');
  const s = (sessionId, extra = {}) => ({ sessionId, time: now, ...extra });
  return {
    id: 'p1',
    sessions: [s('loose'), s('pin-b', { starred: 1, pinRank: 1 }), s('old-pin', { starred: 1, time: now - 9e8 })],
    tracks: [{ id: 't1', name: 'API', sessions: [s('pin-a', { starred: 1, pinRank: 0 }), s('api'), s('gone', { starred: 1, archived: 1 })] }],
  };
};

test('every grouping puts the pinned sessions first, in their order, and leaves them out of the groups under', () => {
  for (const mode of ['time', 'track', 'state', 'launcher']) {
    const groups = plain(groupingContext({ states: { api: 'running' } }).groupSessions(drawerProject(), mode));
    assert.equal(groups[0].key, 'pinned', mode);
    assert.equal(groups[0].title, 'Pinned');
    assert.deepEqual(
      groups[0].sessions.map((s) => s.sessionId),
      ['pin-a', 'pin-b', 'old-pin'],
      `${mode}: ranked first, then the newest`,
    );
    assert.equal(groups[0].unlimited, true, 'never cut at the limit');
    const below = groups.slice(1).flatMap((g) => g.sessions.map((s) => s.sessionId));
    assert.deepEqual(
      below.filter((id) => id.includes('pin')),
      [],
      `${mode}: not listed twice`,
    );
    assert.ok(!below.includes('gone') && !groups[0].sessions.some((s) => s.sessionId === 'gone'), 'an archived one stays with the archived');
  }
});

test('a drawer grouped by who launched them: a launcher with what it launched, those of a launcher elsewhere, then the others', () => {
  const now = Date.parse('2026-11-25T11:00:00');
  const s = (sessionId, extra = {}) => ({ sessionId, time: now, ...extra });
  // The launcher of `api-fix` is in another project: its group is still named after it.
  const elsewhere = s('lead-x', { name: 'Plan the release' });
  const project = {
    id: 'p1',
    sessions: [s('lead', { name: 'Fix parser', time: now - 3000 }), s('tests', { launchedBy: 'lead', time: now - 1000 }), s('loose', { time: now }), s('pin', { starred: 1, launchedBy: 'lead' }), s('old', { time: now - 9e8 })],
    tracks: [{ id: 't1', name: 'API', sessions: [s('api-fix', { launchedBy: 'lead-x', time: now - 2000 }), s('review', { launchedBy: 'lead', time: now - 4000 })] }],
  };
  const all = [...project.sessions, ...project.tracks[0].sessions, elsewhere];
  const groups = plain(groupingContext({ sessions: all }).groupSessions(project, 'launcher'));
  assert.deepEqual(
    groups.map((g) => [g.key, g.title, g.sessions.map((x) => x.sessionId)]),
    [
      ['pinned', 'Pinned', ['pin']],
      ['lead', 'Fix parser and the sessions it started', ['tests', 'lead', 'review']],
      ['lead-x', 'Plan the release and the sessions it started', ['api-fix']],
      ['none', 'Not started by a session', ['loose', 'old']],
    ],
  );
  // index.html's containers are React since R22a (app/shell/Containers.tsx): the page's markup is index.html with them
  // where they were (the frozen markup test/app-containers.test.js pins to the component).
  const combo = withAppContainers(fs.readFileSync(srcPaths.file('public/index.html'), 'utf8'));
  assert.match(combo, /<select id="projects-group-select"[^>]*>[\s\S]*<option value="launcher">Launched by<\/option>\s*<\/select>/);
  // Shared with Axiboard Server.
  const model = fs.readFileSync(srcPaths.file('shared/src/drawer-groups.ts'), 'utf8');
  assert.match(model, /const GROUP_MODES[^=]*= \[\s*\['time', 'Time'],\s*\['track', 'Track'],\s*\['state', 'State'],\s*\['next', 'Next step'],\s*\['launcher', 'Launched by'],?\s*];/);
});

test('a drawer with no pinned session has no Pinned group', () => {
  const project = drawerProject();
  project.sessions = project.sessions.filter((s) => !s.starred);
  project.tracks[0].sessions = project.tracks[0].sessions.filter((s) => !s.starred);
  const groups = plain(groupingContext().groupSessions(project, 'time'));
  assert.ok(!groups.some((g) => g.key === 'pinned'));
});

test("a project row's star says what a click does, and is filled once starred", () => {
  const { projectStarHtml } = starContext();
  const off = projectStarHtml({ name: 'A & B', starred: false });
  assert.match(off, /class="proj-star"/);
  assert.match(off, /title="Star project"/);
  assert.match(off, /aria-label="Star A &amp; B"/);
  assert.match(off, /aria-pressed="false"/);
  assert.match(off, /data-filled="false"/);
  const on = projectStarHtml({ name: 'A', starred: true });
  assert.match(on, /class="proj-star starred"/);
  assert.match(on, /title="Unstar project"/);
  assert.match(on, /aria-pressed="true"/);
  assert.match(on, /data-filled="true"/);
});
