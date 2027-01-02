// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Runs shared/src/session-view-model.ts itself (test/session-view-model.test.js runs its classic copy).
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const M = require(srcPaths.file('shared/src/session-view-model.ts'));

const NOW = new Date(2026, 8, 15, 12, 0, 0, 0).getTime();
const DAY = 24 * 3600 * 1000;

const ctxFor = (over = {}) => ({
  isRunning: (id) => id.startsWith('run'),
  needsInput: (id) => id === 'run-attn',
  isBusy: (id) => id === 'run-busy',
  isResponseReady: (id) => id === 'run-ready',
  isOpen: (id) => id.startsWith('run'),
  timeOf: (s) => Date.parse(s.modified),
  now: NOW,
  folderOf: (s) => ({ key: s.folder || '/f', label: s.folder || 'f' }),
  projectOf: (s) => (s.project ? { id: s.project, name: `P-${s.project}` } : null),
  ...over,
});

test('the lists the model offers', () => {
  assert.deepEqual(
    M.STATUS_FILTERS.map(([v]) => v),
    ['all', 'running', 'attention', 'stopped'],
  );
  assert.deepEqual(
    M.PIN_FILTERS.map(([v]) => v),
    ['all', 'pinned', 'unpinned'],
  );
  assert.deepEqual(M.CLIS, ['claude', 'codex', 'opencode', 'terminal']);
  assert.deepEqual(M.CLI_LABELS, { claude: 'Claude Code', codex: 'Codex', opencode: 'OpenCode', terminal: 'Terminal' });
  assert.deepEqual(M.DEFAULTS.sort, { by: 'activity', dir: 'desc' });
  assert.equal(M.PERIODS.length, 6);
  assert.equal(M.SORTS.length, 6);
  assert.equal(M.GROUPS.length, 11);
});

test('choices: defaults is a copy, choice falls back, normalizePlace validates', () => {
  const a = M.defaults();
  a.filters.clis.push('claude');
  assert.deepEqual(M.defaults().filters.clis, []);
  assert.equal(M.choice(M.PERIODS, '7d', 'any'), '7d');
  assert.equal(M.choice(M.PERIODS, 'zzz', 'any'), 'any');
  assert.deepEqual(M.normalizePlace({ kind: 'folder', path: '/a' }), { kind: 'folder', path: '/a' });
  assert.deepEqual(M.normalizePlace({ kind: 'project', id: 'p1' }), { kind: 'project', id: 'p1' });
  assert.equal(M.normalizePlace({ kind: 'folder', path: '' }), null);
  assert.equal(M.normalizePlace({ kind: 'folder', path: 3 }), null);
  assert.equal(M.normalizePlace({ kind: 'project', id: '' }), null);
  assert.equal(M.normalizePlace({ kind: 'project', id: 3 }), null);
  assert.equal(M.normalizePlace({ kind: 'other' }), null);
  assert.equal(M.normalizePlace('folder'), null);
  assert.equal(M.normalizePlace(null), null);
});

test('normalizeView keeps what it knows and defaults the rest', () => {
  assert.deepEqual(M.normalizeView(null), M.defaults());
  assert.deepEqual(M.normalizeView('x'), M.defaults());
  assert.deepEqual(M.normalizeView({ filters: 'x', sort: 5, group: [] }), M.defaults());
  const view = M.normalizeView({
    includeClosed: true,
    showArchived: 'yes',
    filters: { status: 'running', pinned: 'pinned', clis: ['terminal', 'claude', 'nope'], period: '3d', place: { kind: 'project', id: 'p' } },
    sort: { by: 'name', dir: 'asc' },
    group: { by: 'cli' },
  });
  assert.deepEqual(view, {
    includeClosed: true,
    showArchived: false,
    filters: { status: 'running', pinned: 'pinned', clis: ['claude', 'terminal'], period: '3d', place: { kind: 'project', id: 'p' } },
    sort: { by: 'name', dir: 'asc' },
    group: { by: 'cli' },
  });
  assert.equal(M.normalizeView({ sort: { by: 'bad', dir: 'sideways' } }).sort.dir, 'desc');
  assert.deepEqual(M.normalizeView({ filters: { clis: 'claude' } }).filters.clis, []);
});

test('sortChoices and groupChoices narrow inside a project', () => {
  assert.equal(M.sortChoices(), M.SORTS);
  assert.deepEqual(
    M.sortChoices(true).find(([v]) => v === 'place'),
    ['place', 'Folder'],
  );
  assert.deepEqual(
    M.sortChoices(true).find(([v]) => v === 'name'),
    ['name', 'Name'],
  );
  const left = (...args) => M.GROUPS.filter((choice) => !M.groupChoices(...args).includes(choice)).map(([v]) => v);
  assert.deepEqual(left(), ['next'], 'offered only where the pull requests are known');
  assert.deepEqual(left(true), ['project', 'next']);
  assert.deepEqual([left(false, true), left(true, true)], [[], ['project']]);
});

test('grouped by next step: what the session does now, then its pull requests', () => {
  const pr = (state) => ({ url: 'u', repo: 'o/r', number: 1, title: '', isDraft: false, review: null, checks: null, state, readAt: 1 });
  const known = { a: [pr('OPEN')], b: [pr('OPEN')], c: [pr('MERGED')] };
  const groupOf = (id, state, ctx) => M.groupOf('next', { id, state }, ctx).label;
  const ctx = { pullRequestsOf: (id) => known[id] ?? [] };
  assert.deepEqual([groupOf('a', 'attention', ctx), groupOf('b', 'working', ctx), groupOf('b', 'ready', ctx), groupOf('c', 'stopped', ctx), groupOf('d', 'idle', ctx)], ['Needs you', 'Working', 'In review', 'Done', 'Idle']);
  assert.equal(groupOf('a', 'idle', {}), 'Idle', 'where the pull requests are not known');
});

test('scopeView only changes a view inside a project', () => {
  const view = M.defaults();
  assert.equal(M.scopeView(view), view);
  assert.equal(M.scopeView(view, { inProject: false }), view);
  const withFolder = { ...view, filters: { ...view.filters, place: { kind: 'folder', path: '/a' } }, group: { by: 'project' } };
  const all = M.scopeView(withFolder, { inProject: true });
  assert.deepEqual(all.filters.place, { kind: 'folder', path: '/a' }, 'no folder list: every folder counts');
  assert.equal(all.group.by, 'none', 'no grouping by project inside a project');
  assert.equal(M.scopeView(withFolder, { inProject: true, folderKeys: new Set(['/a']) }).filters.place.path, '/a');
  assert.equal(M.scopeView(withFolder, { inProject: true, folderKeys: new Set(['/b']) }).filters.place, null);
  const byProject = { ...view, filters: { ...view.filters, place: { kind: 'project', id: 'p' } }, group: { by: 'cli' } };
  const scoped = M.scopeView(byProject, { inProject: true });
  assert.equal(scoped.filters.place, null);
  assert.equal(scoped.group.by, 'cli');
  assert.equal(M.scopeView(view, { inProject: true }).filters.place, null);
});

test('filtersActive, includesClosed and isListed', () => {
  const base = M.defaults().filters;
  assert.equal(M.filtersActive(base), false);
  assert.equal(M.filtersActive({ ...base, status: 'running' }), true);
  assert.equal(M.filtersActive({ ...base, pinned: 'pinned' }), true);
  assert.equal(M.filtersActive({ ...base, clis: ['claude'] }), true);
  assert.equal(M.filtersActive({ ...base, period: 'today' }), true);
  assert.equal(M.filtersActive({ ...base, place: { kind: 'folder', path: '/a' } }), true);

  const view = M.defaults();
  assert.equal(M.includesClosed(view), false);
  assert.equal(M.includesClosed({ ...view, includeClosed: true }), true);
  assert.equal(M.includesClosed({ ...view, filters: { ...view.filters, status: 'stopped' } }), true);

  assert.equal(M.isListed({ sessionId: 'a' }, view), false, 'closed and not listed');
  assert.equal(M.isListed({ sessionId: 'a' }, view, { isOpen: true }), true);
  assert.equal(M.isListed({ sessionId: 'a' }, view, { searching: true }), true);
  const closed = { ...view, includeClosed: true };
  assert.equal(M.isListed({ sessionId: 'a' }, closed), true);
  assert.equal(M.isListed({ sessionId: 'a', archived: 1 }, closed), false);
  assert.equal(M.isListed({ sessionId: 'a', archived: 1 }, { ...closed, showArchived: true }), true);
});

test('cliOf, titleOf, createdTime and priority read a session', () => {
  assert.equal(M.cliOf({ sessionId: 'a', type: 'terminal', runtime: 'codex' }), 'terminal');
  assert.equal(M.cliOf({ sessionId: 'a', runtime: 'codex' }), 'codex');
  assert.equal(M.cliOf({ sessionId: 'a', runtime: 'weird' }), 'claude');
  assert.equal(M.cliOf({ sessionId: 'a' }), 'claude');
  assert.equal(M.titleOf({ sessionId: 'a', name: 'N', aiTitle: 'T', summary: 'S' }), 'N');
  assert.equal(M.titleOf({ sessionId: 'a', name: '', aiTitle: 'T', summary: 'S' }), 'T');
  assert.equal(M.titleOf({ sessionId: 'a', aiTitle: null, summary: 'S' }), 'S');
  assert.equal(M.titleOf({ sessionId: 'a' }), '');
  assert.equal(M.createdTime({ sessionId: 'a', created: '2026-01-01T00:00:00.000Z' }), Date.parse('2026-01-01T00:00:00.000Z'));
  assert.equal(M.createdTime({ sessionId: 'a', created: 'bad', modified: '2026-02-01T00:00:00.000Z' }), Date.parse('2026-02-01T00:00:00.000Z'));
  assert.equal(M.createdTime({ sessionId: 'a' }), 0);
  assert.deepEqual([M.priority(true, true), M.priority(false, true), M.priority(true, false), M.priority(false, false)], [3, 2, 1, 0]);
});

test('periods: periodOf bands, passesPeriod filters, midnight is local', () => {
  assert.equal(M.midnight(NOW, 0), new Date(2026, 8, 15).getTime());
  assert.equal(M.midnight(NOW, 1), new Date(2026, 8, 14).getTime());
  const at = (back) => M.midnight(NOW, back) + 1000;
  assert.deepEqual(
    [0, 1, 2, 6, 29, 30].map((b) => M.periodOf(at(b), NOW)),
    ['today', 'yesterday', '3d', '7d', '30d', 'older'],
  );
  assert.equal(M.passesPeriod(at(0), 'today', NOW), true);
  assert.equal(M.passesPeriod(at(1), 'today', NOW), false);
  assert.equal(M.passesPeriod(at(1), 'yesterday', NOW), true);
  assert.equal(M.passesPeriod(at(0), 'yesterday', NOW), false);
  assert.equal(M.passesPeriod(at(2), '3d', NOW), true);
  assert.equal(M.passesPeriod(at(3), '3d', NOW), false);
  assert.equal(M.passesPeriod(at(6), '7d', NOW), true);
  assert.equal(M.passesPeriod(at(7), '7d', NOW), false);
  assert.equal(M.passesPeriod(at(29), '30d', NOW), true);
  assert.equal(M.passesPeriod(at(30), '30d', NOW), false);
  assert.equal(M.passesPeriod(0, 'any', NOW), true);
});

test('liveStateOf orders attention, working, ready, idle, stopped', () => {
  const ctx = ctxFor();
  assert.deepEqual(
    ['run-attn', 'run-busy', 'run-ready', 'run-idle', 'closed'].map((id) => M.liveStateOf(id, ctx)),
    ['attention', 'working', 'ready', 'idle', 'stopped'],
  );
});

test('liveStateOf puts what a session awaits after its work and before unread, and only while it runs', () => {
  const ctx = { ...ctxFor(), isAwaiting: () => true };
  assert.deepEqual(
    ['run-attn', 'run-busy', 'run-ready', 'run-idle', 'closed'].map((id) => M.liveStateOf(id, ctx)),
    ['attention', 'working', 'awaiting', 'awaiting', 'stopped'],
  );
});

test('passesStatusAndPin and passesFilters combine every filter', () => {
  const ctx = ctxFor();
  const s = (over = {}) => ({ sessionId: 'run-1', modified: new Date(NOW).toISOString(), ...over });
  const pass = (session, filters) => M.passesFilters(session, { ...M.defaults().filters, ...filters }, ctx);
  assert.equal(pass(s(), {}), true);
  assert.equal(M.passesStatusAndPin(s({ starred: 1 }), { status: 'all', pinned: 'pinned' }, ctx), true);
  assert.equal(M.passesStatusAndPin(s(), { status: 'all', pinned: 'pinned' }, ctx), false);
  assert.equal(M.passesStatusAndPin(s({ starred: true }), { status: 'all', pinned: 'unpinned' }, ctx), false);
  assert.equal(M.passesStatusAndPin(s(), { status: 'all', pinned: 'unpinned' }, ctx), true);
  assert.equal(pass(s(), { status: 'running' }), true);
  assert.equal(pass(s({ sessionId: 'x' }), { status: 'running' }), false);
  assert.equal(pass(s({ sessionId: 'run-attn' }), { status: 'attention' }), true);
  assert.equal(pass(s(), { status: 'attention' }), false);
  assert.equal(pass(s({ sessionId: 'x' }), { status: 'stopped' }), true);
  assert.equal(pass(s(), { status: 'stopped' }), false);
  assert.equal(pass(s(), { clis: ['codex'] }), false);
  assert.equal(pass(s({ runtime: 'codex' }), { clis: ['codex', 'terminal'] }), true);
  assert.equal(pass(s({ modified: new Date(NOW - 5 * DAY).toISOString() }), { period: 'today' }), false);
  assert.equal(pass(s(), { period: 'today' }), true);
  assert.equal(pass(s({ folder: '/a' }), { place: { kind: 'folder', path: '/a' } }), true);
  assert.equal(pass(s({ folder: '/b' }), { place: { kind: 'folder', path: '/a' } }), false);
  assert.equal(pass(s({ project: 'p' }), { place: { kind: 'project', id: 'p' } }), true);
  assert.equal(pass(s({ project: 'q' }), { place: { kind: 'project', id: 'p' } }), false);
  assert.equal(pass(s(), { place: { kind: 'project', id: 'p' } }), false);
});

const card = (id, over = {}) => ({
  id,
  session: { sessionId: id, ...(over.session || {}) },
  state: 'idle',
  sortTime: 0,
  pinned: false,
  running: false,
  placeLabel: '',
  ...over,
});

test('sessionCard reads the live state, the pin, the time and the place label', () => {
  const ctx = ctxFor();
  const withProject = M.sessionCard({ sessionId: 'run-attn', modified: new Date(NOW).toISOString(), starred: 1, project: 'p', folder: '/x' }, ctx);
  assert.deepEqual(
    { ...withProject, session: undefined },
    {
      id: 'run-attn',
      session: undefined,
      state: 'attention',
      sortTime: NOW,
      pinned: true,
      running: true,
      placeLabel: 'P-p',
    },
  );
  const inProject = M.sessionCard({ sessionId: 'a', modified: new Date(NOW).toISOString(), project: 'p', folder: '/x' }, { ...ctx, inProject: true });
  assert.equal(inProject.placeLabel, '/x');
  assert.equal(inProject.pinned, false);
  const noPlace = M.sessionCard({ sessionId: 'a', modified: new Date(NOW).toISOString() }, ctxFor({ folderOf: () => ({ key: 'k', label: '' }) }));
  assert.equal(noPlace.placeLabel, '');
});

test('sortCards orders by each sort, ties go by time, asc reverses', () => {
  const cards = [
    card('a', { sortTime: 1, pinned: true, state: 'stopped', placeLabel: 'b2', session: { sessionId: 'a', name: 'Zed', created: '2026-01-02T00:00:00Z' } }),
    card('b', { sortTime: 3, running: true, state: 'attention', placeLabel: 'b10', session: { sessionId: 'b', name: 'alpha', created: '2026-01-01T00:00:00Z' } }),
    card('c', { sortTime: 2, running: true, pinned: true, state: 'idle', placeLabel: 'b2', session: { sessionId: 'c', name: 'alpha', created: '2026-01-03T00:00:00Z' } }),
  ];
  const ids = (sort) =>
    M.sortCards(cards, sort)
      .map((c) => c.id)
      .join('');
  assert.equal(ids({ by: 'activity', dir: 'desc' }), 'bca');
  assert.equal(ids({ by: 'activity', dir: 'asc' }), 'acb');
  assert.equal(ids({ by: 'priority', dir: 'desc' }), 'cba');
  assert.equal(ids({ by: 'created', dir: 'desc' }), 'cab');
  assert.equal(ids({ by: 'name', dir: 'desc' }), 'bca', 'alpha twice, then by time, then Zed');
  assert.equal(ids({ by: 'status', dir: 'desc' }), 'bca');
  assert.equal(ids({ by: 'place', dir: 'desc' }), 'cab', 'b2 twice (by time), then b10');
  assert.equal(ids({ by: 'unknown', dir: 'desc' }), 'bca', 'an unknown sort falls back to time');
  const same = [card('x', { sortTime: 1, state: 'idle', session: { sessionId: 'x' } }), card('y', { sortTime: 2, state: 'idle', session: { sessionId: 'y' } })];
  for (const by of ['priority', 'created', 'status']) {
    assert.equal(
      M.sortCards(same, { by, dir: 'desc' })
        .map((c) => c.id)
        .join(''),
      'yx',
      `${by}: a tie goes by time`,
    );
  }
  assert.equal(M.sortCards(same, { by: 'status', dir: 'desc' }).length, 2);
  assert.equal(M.sortCards([card('p', { placeLabel: undefined }), card('q', { placeLabel: undefined })], { by: 'place', dir: 'desc' }).length, 2);
});

test('groupOf describes the group of a card under each grouping', () => {
  const ctx = ctxFor({ launchGroupOf: (s) => ({ key: 'L', label: 'Launcher', last: !!s.last }) });
  const c = (over = {}, session = {}) => card('a', { session: { sessionId: 'a', ...session }, ...over });
  assert.deepEqual(M.groupOf('folder', c({}, { folder: '/a' }), ctx), { key: '/a', label: '/a', kind: 'folder', path: '/a' });
  assert.deepEqual(M.groupOf('project', c({}, { project: 'p' }), ctx), { key: 'p', label: 'P-p', kind: 'project', projectId: 'p' });
  assert.deepEqual(M.groupOf('project', c(), ctx), { key: M.NO_PROJECT_KEY, label: 'No project', kind: 'other' });
  assert.deepEqual(M.groupOf('cli', c({}, { runtime: 'codex' }), ctx), { key: 'codex', label: 'Codex', kind: 'other' });
  assert.deepEqual(M.groupOf('kind', c({}, { type: 'terminal' }), ctx), { key: 'terminal', label: 'Terminal', kind: 'other' });
  assert.deepEqual(M.groupOf('kind', c(), ctx), { key: 'agent', label: 'Agent', kind: 'other' });
  assert.deepEqual(M.groupOf('pinned', c({ pinned: true }), ctx), { key: 'pinned', label: 'Pinned', kind: 'other' });
  assert.deepEqual(M.groupOf('pinned', c(), ctx), { key: 'others', label: 'Others', kind: 'other' });
  assert.deepEqual(M.groupOf('status', c({ state: 'ready' }), ctx), { key: 'ready', label: 'Unread', kind: 'other' });
  assert.deepEqual(M.groupOf('period', c({ sortTime: NOW }), ctx), { key: 'today', label: 'Today', kind: 'other' });
  assert.deepEqual(M.groupOf('launcher', c({}, { last: true }), ctx), { key: 'L', label: 'Launcher', last: true, kind: 'other' });
  assert.deepEqual(M.groupOf('none', c(), ctx), { key: M.ALL_KEY, label: '', kind: 'none' });
});

test('fixedGroups, lastGroupsLast and groupCards keep each order', () => {
  assert.equal(M.fixedGroups('period'), M.PERIOD_BUCKETS);
  assert.equal(M.fixedGroups('status'), M.STATUS_BUCKETS);
  assert.equal(M.fixedGroups('pinned'), M.PINNED_BUCKETS);
  assert.equal(M.fixedGroups('folder'), null);
  assert.deepEqual(
    M.lastGroupsLast([{ key: M.NO_PROJECT_KEY }, { key: 'a', last: true }, { key: 'b' }, { key: 'c' }]).map((g) => g.key),
    ['b', 'c', M.NO_PROJECT_KEY, 'a'],
  );

  const ctx = ctxFor();
  const cards = [card('1', { state: 'stopped', pinned: false, session: { sessionId: '1', project: 'p' } }), card('2', { state: 'attention', pinned: true, session: { sessionId: '2' } }), card('3', { state: 'stopped', pinned: false, session: { sessionId: '3', project: 'q' } })];
  const keys = (by) => M.groupCards(cards, by, ctx).map((g) => `${g.key}:${g.cards.map((c) => c.id).join('')}`);
  assert.deepEqual(keys('status'), ['attention:2', 'stopped:13'], 'the fixed order, and a group holds its cards');
  assert.deepEqual(keys('pinned'), ['pinned:2', 'others:13']);
  assert.deepEqual(keys('project'), ['p:1', 'q:3', `${M.NO_PROJECT_KEY}:2`], 'no project goes last');
  assert.deepEqual(keys('none'), ['__all__:123']);
});

test('buildSessionGroups lists, filters, sorts and groups, in a project too', () => {
  const iso = (offset) => new Date(NOW - offset).toISOString();
  const sessions = [
    { sessionId: 'run-1', modified: iso(1000), project: 'p', folder: '/a' },
    { sessionId: 'run-attn', modified: iso(2000), project: 'q', folder: '/b', starred: 1 },
    { sessionId: 'closed-1', modified: iso(3000), folder: '/a' },
    { sessionId: 'closed-arch', modified: iso(4000), folder: '/a', archived: 1 },
  ];
  const ctx = ctxFor();
  const plain = M.buildSessionGroups(sessions, M.defaults(), ctx);
  assert.equal(plain.total, 2, 'only the open ones');
  assert.equal(plain.running, 2);
  assert.equal(plain.groups.length, 1);

  const closed = M.buildSessionGroups(sessions, { ...M.defaults(), includeClosed: true, group: { by: 'folder' } }, ctx);
  assert.equal(closed.total, 3);
  assert.equal(closed.running, 2);
  assert.deepEqual(
    closed.groups.map((g) => g.key),
    ['/a', '/b'],
  );
  const archived = M.buildSessionGroups(sessions, { ...M.defaults(), includeClosed: true, showArchived: true }, ctx);
  assert.equal(archived.total, 4);

  const searching = M.buildSessionGroups(sessions, M.defaults(), { ...ctx, searchIds: new Set(['closed-1', 'run-1']) });
  assert.equal(searching.total, 2, 'a search looks through closed ones, and keeps only its hits');
  assert.deepEqual(
    searching.groups[0].cards.map((c) => c.id),
    ['run-1', 'closed-1'],
  );

  const view = { ...M.defaults(), filters: { ...M.defaults().filters, place: { kind: 'folder', path: '/zzz' } }, group: { by: 'project' } };
  const inProject = M.buildSessionGroups(sessions.slice(0, 1), view, { ...ctx, inProject: true });
  assert.equal(inProject.total, 1, 'a folder of another project is dropped, and no grouping by project');
  assert.equal(inProject.groups[0].key, M.ALL_KEY);
});
