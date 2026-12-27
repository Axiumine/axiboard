// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Session Overview model (views/overview/session-overview-model.ts) loaded as TypeScript, as the renderer does:
// card sorting, truncation and slugs, geometry, the lifecycle and the helpers. session-overview-model.test.js pins the same
// behaviour through the classic copy the page-names world runs; this one reports the model's own coverage.
const { test } = require('node:test');
const assert = require('node:assert/strict');

// The model itself (TypeScript, loaded as it is): what the vm-world test beside it pins through the classic copy.
const srcPaths = require('../testing/paths');
// By a computed path: the type checker does not follow it into the TypeScript the renderer is built from.
const model = require(srcPaths.file('src/renderer/views/overview/session-overview-model.ts'));
const sessionLaunches = require(srcPaths.file('src/renderer/views/projects/session-launches.ts'));

// Objects compare as plain copies.
const plain = (value) => JSON.parse(JSON.stringify(value));
const LAZY = new Set(model.overviewLazyNames);
const constant = (name) => plain(LAZY.has(name) ? model.overviewConstant(name) : model[name]);
const fn = (name) => model[name];

const NOW = new Date(2026, 5, 15, 10, 0).getTime();
const day = 86400000;
const ago = (days) => NOW - days * day;

// A session whose last activity was `days` ago; the model reads it through ctx.timeOf.
const s = (id, extra = {}) => ({ sessionId: id, modified: new Date(ago(extra.days ?? 1)).toISOString(), projectPath: '/Users/demo/app', ...extra });
const labelOf = (p) => p.split('/').filter(Boolean).slice(-1)[0];
const ctxFor = (extra = {}) => ({
  isOpen: () => true,
  isRunning: () => false,
  needsInput: () => false,
  isBusy: () => false,
  isResponseReady: () => false,
  timeOf: (x) => Date.parse(x.modified),
  folderOf: (x) => ({ key: x.projectPath, label: labelOf(x.projectPath) }),
  projectOf: (x) => x.project || null,
  searchIds: null,
  leftOut: new Set(),
  excludeIds: new Set(),
  previousOrder: new Map(),
  resort: false,
  expanded: new Set(),
  visibleCount: 10,
  maxAgeDays: 30,
  now: NOW,
  ...extra,
});
const prefsWith = (extra = {}) => {
  const base = plain(constant('OVERVIEW_DEFAULTS'));
  return { ...base, ...extra, filters: { ...base.filters, ...extra.filters }, sort: { ...base.sort, ...extra.sort }, group: { ...base.group, ...extra.group }, layout: { ...base.layout, ...extra.layout }, search: { ...base.search, ...extra.search } };
};
const build = (sessions, prefsExtra, ctxExtra) => plain(fn('buildOverview')(sessions, prefsWith(prefsExtra), ctxFor(ctxExtra)));
const cardIds = (group) => group.cards.map((c) => c.id);
const allIds = (result) => result.groups.flatMap(cardIds);

test('cards follow the chosen sort and direction on resort', () => {
  const sessions = [
    s('a', { days: 3, name: 'Beta', created: new Date(ago(10)).toISOString(), projectPath: '/Users/demo/zeta' }),
    s('b', { days: 2, name: 'alpha', created: new Date(ago(30)).toISOString(), starred: 1, projectPath: '/Users/demo/alpha' }),
    s('c', { days: 1, aiTitle: 'Gamma', created: new Date(ago(20)).toISOString(), projectPath: '/Users/demo/mid' }),
  ];
  const running = new Set(['a']);
  const input = new Set(['c']);
  const ctx = { resort: true, isRunning: (id) => running.has(id) || input.has(id), needsInput: (id) => input.has(id) };
  const order = (sort, extra = {}) => cardIds(build(sessions, { sort }, { ...ctx, ...extra }).groups[0]);
  assert.deepEqual(order({ by: 'activity', dir: 'desc' }), ['c', 'b', 'a']);
  assert.deepEqual(order({ by: 'activity', dir: 'asc' }), ['a', 'b', 'c']);
  assert.deepEqual(order({ by: 'priority', dir: 'desc' }), ['c', 'a', 'b']);
  assert.deepEqual(order({ by: 'created', dir: 'desc' }), ['a', 'c', 'b']);
  assert.deepEqual(order({ by: 'name', dir: 'desc' }), ['b', 'a', 'c']);
  assert.deepEqual(order({ by: 'name', dir: 'asc' }), ['c', 'a', 'b']);
  assert.deepEqual(order({ by: 'status', dir: 'desc' }), ['c', 'a', 'b']);
  assert.deepEqual(order({ by: 'place', dir: 'desc' }), ['b', 'c', 'a']);
});

test('closed cards are truncated per group, open ones never, and a search, a filter or an expanded group shows all', () => {
  const sessions = [s('open', { days: 0.5 }), s('c1', { days: 1 }), s('c2', { days: 2 }), s('c3', { days: 3 }), s('c4', { days: 4 }), s('c5', { days: 40, starred: 1 }), s('c6', { days: 41 })];
  const open = new Set(['open']);
  const ctx = { isOpen: (id) => open.has(id), visibleCount: 2 };
  const base = build(sessions, { includeClosed: true }, ctx);
  const group = base.groups[0];
  assert.deepEqual(cardIds(group), ['open', 'c1', 'c2', 'c5']);
  assert.deepEqual(
    group.older.map((c) => c.id),
    ['c3', 'c4', 'c6'],
  );

  const key = group.key;
  assert.deepEqual(build(sessions, { includeClosed: true }, { ...ctx, expanded: new Set([key]) }).groups[0].older, []);
  assert.equal(build(sessions, { includeClosed: true }, { ...ctx, expanded: new Set([key]) }).groups[0].cards.length, 7);
  assert.equal(build(sessions, { includeClosed: true }, { ...ctx, searchIds: new Set(sessions.map((x) => x.sessionId)) }).groups[0].cards.length, 7);
  assert.equal(build(sessions, { includeClosed: true, filters: { clis: ['claude'] } }, ctx).groups[0].cards.length, 7);

  // Open sessions are never held back, however many and however old.
  const many = [1, 2, 3, 4, 5].map((i) => s('o' + i, { days: 60 + i }));
  const everyone = build(many, {}, { visibleCount: 1, maxAgeDays: 1 });
  assert.equal(everyone.groups[0].cards.length, 5);
  assert.deepEqual(everyone.groups[0].older, []);

  // A group of closed cards alone, none recent enough, still shows them.
  const stale = build([s('x', { days: 50 }), s('y', { days: 60 })], { includeClosed: true }, { isOpen: () => false });
  assert.deepEqual(cardIds(stale.groups[0]), ['x', 'y']);
});

test('closed sessions sharing a slug show the latest with the earlier count', () => {
  const sessions = [s('x1', { slug: 'job', days: 3 }), s('x2', { slug: 'job', days: 1 }), s('x3', { slug: 'job', days: 2 }), s('y1', { slug: 'other', days: 1 }), s('o1', { slug: 'job', days: 4 }), s('o2', { slug: 'job', days: 5 })];
  const open = new Set(['o1', 'o2']);
  const group = build(sessions, { includeClosed: true }, { isOpen: (id) => open.has(id) }).groups[0];
  const byId = Object.fromEntries(group.cards.map((c) => [c.id, c]));
  assert.deepEqual(Object.keys(byId).sort(), ['o1', 'o2', 'x2', 'y1']);
  assert.equal(byId.x2.earlier, 2);
  assert.equal(byId.y1.earlier, 0);
  assert.equal(byId.o1.earlier, 0);
});

test('a card lists the earlier sessions of its slug, newest first', () => {
  const sessions = [s('x1', { slug: 'job', days: 3 }), s('x2', { slug: 'job', days: 1 }), s('x3', { slug: 'job', days: 2 }), s('y1', { slug: 'other', days: 1 })];
  const group = build(sessions, { includeClosed: true }, { isOpen: () => false }).groups[0];
  const byId = Object.fromEntries(group.cards.map((c) => [c.id, c]));
  assert.deepEqual(byId.x2.earlierIds, ['x3', 'x1']);
  assert.equal(byId.x2.earlier, 2);
  assert.deepEqual(byId.y1.earlierIds, []);
});

test('a resumed session keeps its place', () => {
  // Three closed cards in their places. The middle one is resumed: it is open
  // now, running and the most recent, and still where its closed card was.
  const sessions = [s('a', { days: 1 }), s('b', { days: 2 }), s('c', { days: 3 })];
  const first = build(sessions, { includeClosed: true }, { isOpen: () => false });
  assert.deepEqual(cardIds(first.groups[0]), ['a', 'b', 'c']);
  const previousOrder = new Map([[first.groups[0].key, ['a', 'b', 'c']]]);
  const resumed = [s('a', { days: 1 }), s('b', { days: 0 }), s('c', { days: 3 })];
  const ctx = { isOpen: (id) => id === 'b', isRunning: (id) => id === 'b', previousOrder };
  const later = build(resumed, { includeClosed: true }, ctx).groups[0];
  assert.deepEqual(cardIds(later), ['a', 'b', 'c']);
  assert.equal(later.cards[1].live, true);
  // Grouped by folder, its group keeps its place too.
  const folders = [s('a', { days: 1, projectPath: '/Users/demo/alpha' }), s('b', { days: 2, projectPath: '/Users/demo/beta' })];
  const previousGroups = ['/Users/demo/alpha', '/Users/demo/beta'];
  const moved = [folders[0], s('b', { days: 0, projectPath: '/Users/demo/beta' })];
  const groups = build(moved, { includeClosed: true, group: { by: 'folder' } }, { ...ctx, previousGroups }).groups;
  assert.deepEqual(
    groups.map((g) => g.key),
    previousGroups,
  );
});

test('a session just started goes on top of its group, also with closed cards shown', () => {
  const places = (result) => fn('overviewPlaces')(result.groups);
  const closed = [s('c1', { days: 1 }), s('c2', { days: 2 })];
  const first = build(closed, { includeClosed: true }, { isOpen: () => false });
  assert.deepEqual(cardIds(first.groups[0]), ['c1', 'c2']);

  // The render between its launch and its terminal: listed and not open, so a
  // closed card brought in after the known ones, and given that place.
  const started = [...closed, s('n', { days: 0 })];
  const gap = build(started, { includeClosed: true }, { isOpen: () => false, previousOrder: places(first) });
  assert.deepEqual(cardIds(gap.groups[0]), ['c1', 'c2', 'n']);

  // Its terminal is there and it is new: on top, the known cards in their places.
  const live = { isOpen: (id) => id === 'n', isRunning: (id) => id === 'n' };
  const onTop = build(started, { includeClosed: true }, { ...live, previousOrder: places(gap), newIds: new Set(['n']) });
  assert.deepEqual(cardIds(onTop.groups[0]), ['n', 'c1', 'c2']);
  assert.equal(onTop.groups[0].cards[0].live, true);
  // From then on it keeps that place, as every card does.
  const next = build(started, { includeClosed: true }, { ...live, previousOrder: places(onTop) });
  assert.deepEqual(cardIds(next.groups[0]), ['n', 'c1', 'c2']);
  // A closed card that turns live without being new (Resume) keeps its place.
  const resumed = build(started, { includeClosed: true }, { ...live, previousOrder: places(gap) });
  assert.deepEqual(cardIds(resumed.groups[0]), ['c1', 'c2', 'n']);
  // Closed cards hidden, nothing gave it a place: on top either way.
  const hidden = build(started, {}, { ...live, previousOrder: new Map([[first.groups[0].key, []]]), newIds: new Set(['n']) });
  assert.deepEqual(cardIds(hidden.groups[0]), ['n']);
});

test('closed sessions a search brings in go after the live ones, and a new live card still goes on top', () => {
  // The closed ones are the most recent: by time alone they would come first.
  const live = [s('live1', { days: 2 }), s('live2', { days: 3 })];
  const closed = [s('c0', { days: 0.1 }), s('c1', { days: 0.2 }), s('c2', { days: 0.3 })];
  const open = new Set(['live1', 'live2']);
  const ctx = { isOpen: (id) => open.has(id) };
  const first = build(live, {}, ctx);
  assert.deepEqual(cardIds(first.groups[0]), ['live1', 'live2']);
  const previousOrder = new Map([[first.groups[0].key, ['live1', 'live2']]]);

  // A search brings in c0..c2: after the known cards, in the sort's order.
  const searchIds = new Set(['live1', 'live2', 'c0', 'c1', 'c2']);
  const found = build([...live, ...closed], {}, { ...ctx, previousOrder, searchIds });
  assert.deepEqual(cardIds(found.groups[0]), ['live1', 'live2', 'c0', 'c1', 'c2']);
  const reversed = build([...live, ...closed], { sort: { dir: 'asc' } }, { ...ctx, previousOrder, searchIds });
  assert.deepEqual(cardIds(reversed.groups[0]), ['live1', 'live2', 'c2', 'c1', 'c0']);

  // A new live card still goes on top, however old.
  open.add('new');
  const withNew = build([...live, ...closed, s('new', { days: 5 })], {}, { ...ctx, previousOrder, searchIds: new Set([...searchIds, 'new']) });
  assert.deepEqual(cardIds(withNew.groups[0]), ['new', 'live1', 'live2', 'c0', 'c1', 'c2']);
});

test('held-back and earlier sessions keep their places from one render to the next', () => {
  // overviewPlaces is what the page passes back as previousOrder.
  const places = (result) => fn('overviewPlaces')(result.groups);
  const placesIn = (result, key) => Array.from(places(result).get(key));
  const sessions = [s('open', { days: 0.5 }), s('c1', { days: 1 }), s('c2', { days: 2 }), s('c3', { days: 3 }), s('c4', { days: 4 })];
  const ctx = { isOpen: (id) => id === 'open', visibleCount: 2 };
  const first = build(sessions, { includeClosed: true }, ctx);
  assert.deepEqual(cardIds(first.groups[0]), ['open', 'c1', 'c2']);
  const key = first.groups[0].key;
  assert.deepEqual(placesIn(first, key), ['open', 'c1', 'c2', 'c3', 'c4']);
  // The held-back ones are not new cards: they stay behind "+ N older".
  const second = build(sessions, { includeClosed: true }, { ...ctx, previousOrder: places(first) });
  assert.deepEqual(cardIds(second.groups[0]), ['open', 'c1', 'c2']);
  assert.deepEqual(
    second.groups[0].older.map((c) => c.id),
    ['c3', 'c4'],
  );
  // Shown all ("+ N older"), they come after the others.
  const expanded = build(sessions, { includeClosed: true }, { ...ctx, previousOrder: places(first), expanded: new Set([key]) });
  assert.deepEqual(cardIds(expanded.groups[0]), ['open', 'c1', 'c2', 'c3', 'c4']);

  // The latest of a slug is resumed: the earlier one it stood for takes the place after it, not the top.
  const slugged = [s('a', { days: 1 }), s('x2', { slug: 'job', days: 2 }), s('x1', { slug: 'job', days: 4 }), s('c', { days: 3 })];
  const before = build(slugged, { includeClosed: true }, { isOpen: () => false });
  assert.deepEqual(cardIds(before.groups[0]), ['a', 'x2', 'c']);
  assert.deepEqual(placesIn(before, key), ['a', 'x2', 'x1', 'c']);
  const resumed = [slugged[0], s('x2', { slug: 'job', days: 0 }), slugged[2], slugged[3]];
  const after = build(resumed, { includeClosed: true }, { isOpen: (id) => id === 'x2', previousOrder: places(before) });
  assert.deepEqual(cardIds(after.groups[0]), ['a', 'x2', 'x1', 'c']);
});

test('docked sessions are not cards', () => {
  const sessions = [s('a'), s('b')];
  const result = build(sessions, {}, { excludeIds: new Set(['a']) });
  assert.deepEqual(allIds(result), ['b']);
});

test('a card says what it is', () => {
  const sessions = [s('a', { days: 0.2, starred: 1 })];
  const card = build(sessions, {}, { isRunning: () => true, isResponseReady: () => true }).groups[0].cards[0];
  assert.equal(card.id, 'a');
  assert.equal(card.session.sessionId, 'a');
  assert.equal(card.live, true);
  assert.equal(card.state, 'ready');
  assert.equal(card.pinned, true);
  assert.equal(card.running, true);
  assert.equal(card.earlier, 0);
  assert.equal(card.sortTime, Date.parse(sessions[0].modified));
  const closed = build(sessions, { includeClosed: true }, { isOpen: () => false }).groups[0].cards[0];
  assert.equal(closed.live, false);
  assert.equal(closed.state, 'stopped');
});

test('layout geometry', () => {
  const geometry = (layout, size) => plain(fn('layoutGeometry')({ ...plain(constant('OVERVIEW_DEFAULTS')).layout, ...layout }, size));
  const fit = geometry({ mode: 'grid-fit', cols: 2, rows: 2 }, { width: 1000, height: 800, count: 9 });
  assert.equal(fit.perPage, 4);
  assert.equal(fit.pages, 3);
  assert.equal(fit.cols, 2);
  assert.equal(fit.rows, 2);
  assert.equal(fit.cardWidth, (1000 - 14) / 2);
  assert.equal(fit.cardHeight, (800 - 14) / 2);

  const down = geometry({ mode: 'grid-down', cols: 3 }, { width: 1000, height: 800, count: 9 });
  assert.equal(down.cols, 3);
  assert.equal(down.cardHeight, 450);
  assert.equal(down.pages, 1);

  const across = geometry({ mode: 'grid-across', rows: 2, cardWidth: 600 }, { width: 1000, height: 800, count: 9 });
  assert.equal(across.rows, 2);
  assert.equal(across.cardWidth, 600);
  assert.equal(across.cardHeight, (800 - 14) / 2);
  assert.equal(across.pages, 1);

  assert.equal(geometry({ mode: 'rows' }, { width: 1000, height: 800, count: 5 }).cols, 1);
  assert.equal(geometry({ mode: 'columns' }, { width: 1000, height: 800, count: 5 }).rows, 1);
  assert.equal(geometry({ mode: 'grid-fit' }, { width: 1000, height: 800, count: 0 }).pages, 1);
  assert.equal(geometry({ mode: 'grid-fit', cols: 2, rows: 2 }, { width: 1000, height: 800, count: 9, gap: 0 }).cardWidth, 500);

  const slice = fn('pageSlice');
  assert.deepEqual(Array.from(slice([1, 2, 3, 4, 5, 6, 7, 8, 9], 0, 4)), [1, 2, 3, 4]);
  assert.deepEqual(Array.from(slice([1, 2, 3, 4, 5, 6, 7, 8, 9], 2, 4)), [9]);
  assert.deepEqual(Array.from(slice([1, 2, 3], 5, 4)), []);
});

test('the lifecycle ignores the close its own mount causes', () => {
  const calls = [];
  let lifecycle;
  lifecycle = fn('createOverviewLifecycle')({
    mount() {
      calls.push('mount');
      lifecycle.close('page');
    },
    unmount(reason) {
      calls.push('unmount:' + reason);
    },
  });
  assert.equal(lifecycle.isOpen(), false);
  lifecycle.close('tab');
  assert.deepEqual(calls, []);
  lifecycle.open();
  assert.equal(lifecycle.isOpen(), true);
  assert.deepEqual(calls, ['mount']);
  lifecycle.close('tab');
  assert.equal(lifecycle.isOpen(), false);
  lifecycle.close('tab');
  assert.deepEqual(calls, ['mount', 'unmount:tab']);
});

// --- Group by: Launched by (session-launches.js gives the groups, through ctx as the page does) ---

test('Launched by: a launcher with the sessions it started, those of a launcher in another group, and the others last', () => {
  const launches = sessionLaunches;
  const sessions = [
    s('p', { name: 'Fix parser', days: 3 }),
    s('c1', { summary: 'Write the tests', launchedBy: 'p', days: 1 }),
    s('c2', { summary: 'Review', launchedBy: 'p', days: 4 }),
    s('g', { summary: 'Check the docs', launchedBy: 'c1', days: 2 }),
    s('alone', { summary: 'Something else', days: 0 }),
    s('other', { summary: 'More', days: 5 }),
  ];
  const index = launches.buildLaunchIndex(sessions);
  const ctx = { launchGroupOf: (session) => launches.launchGroupOf(session, index) };
  const groups = build(sessions, { group: { by: 'launcher' } }, ctx).groups;
  assert.deepEqual(
    groups.map((g) => [g.key, g.label, g.kind]),
    [
      ['p', 'Fix parser and the sessions it started', 'other'],
      ['c1', 'Started by Write the tests', 'other'],
      ['none', 'Not started by a session', 'other'],
    ],
  );
  assert.deepEqual(groups.map(cardIds), [['c1', 'p', 'c2'], ['g'], ['alone', 'other']]);
  // Last also when the last render had it first.
  const again = build(sessions, { group: { by: 'launcher' } }, { ...ctx, previousGroups: ['none', 'c1', 'p'] }).groups;
  assert.deepEqual(
    again.map((g) => g.key),
    ['c1', 'p', 'none'],
  );
  assert.equal(fn('normalizeOverviewPrefs')({ group: { by: 'launcher' } }).group.by, 'launcher', 'a choice that is kept');
});

test('overviewDefaults gives a fresh copy of the defaults each time', () => {
  const a = fn('overviewDefaults')();
  const b = fn('overviewDefaults')();
  assert.deepEqual(plain(a), plain(constant('OVERVIEW_DEFAULTS')));
  assert.notEqual(a, b);
  a.filters.clis.push('codex');
  a.group.collapsed.push('x');
  assert.deepEqual(plain(b.filters.clis), []);
  assert.deepEqual(plain(fn('overviewDefaults')().group.collapsed), []);
  assert.deepEqual(plain(constant('OVERVIEW_DEFAULTS')).filters.clis, []);
});

test('overviewClamp rounds, clamps and falls back on anything that is not a finite number', () => {
  const clamp = (value, range, fallback) => fn('overviewClamp')(value, range, fallback);
  assert.equal(clamp(3.6, [1, 8], 2), 4);
  assert.equal(clamp(0, [1, 8], 2), 1);
  assert.equal(clamp(99, [1, 8], 2), 8);
  assert.equal(clamp('5', [1, 8], 2), 2);
  assert.equal(clamp(NaN, [1, 8], 2), 2);
  assert.equal(clamp(Infinity, [1, 8], 2), 2);
  assert.equal(clamp(undefined, [1, 8], 2), 2);
  assert.equal(clamp(null, [1, 8], 2), 2);
});

test('overviewCliOf names the CLI of a session', () => {
  const cliOf = (session) => fn('overviewCliOf')(session);
  assert.equal(cliOf({ type: 'terminal', runtime: 'codex' }), 'terminal');
  assert.equal(cliOf({ runtime: 'codex' }), 'codex');
  assert.equal(cliOf({ runtime: 'opencode' }), 'opencode');
  assert.equal(cliOf({ runtime: 'mystery' }), 'claude');
  assert.equal(cliOf({}), 'claude');
});

test('orderCards: sorted without an earlier order, kept places with one, new live cards on top, brought-in closed ones last', () => {
  const card = (id, sortTime, live = true) => ({ id, sortTime, live, pinned: false, running: false, session: { sessionId: id } });
  const order = (cards, options) => plain(fn('orderCards')(cards, options).map((c) => c.id));
  const sort = { by: 'activity', dir: 'desc' };
  const cards = [card('a', 1), card('b', 3), card('c', 2)];
  assert.deepEqual(order(cards, { sort }), ['b', 'c', 'a']);
  assert.deepEqual(order([], { sort, previousIds: ['a'] }), []);
  // Places held: a, c, b stay as they were.
  assert.deepEqual(order(cards, { sort, previousIds: ['a', 'c', 'b'] }), ['a', 'c', 'b']);
  // Resort ignores them.
  assert.deepEqual(order(cards, { sort, previousIds: ['a', 'c', 'b'], resort: true }), ['b', 'c', 'a']);
  // A new live card goes on top; a closed card never placed goes after, by the sort.
  const more = [...cards, card('n', 9), card('z', 8, false), card('y', 7, false)];
  assert.deepEqual(order(more, { sort, previousIds: ['a', 'c', 'b'] }), ['n', 'a', 'c', 'b', 'z', 'y']);
});

test('in a project there is no project to group by, and a folder filter of another project is dropped', () => {
  const sessions = [s('a', { projectPath: '/Users/demo/app' }), s('b', { projectPath: '/Users/demo/lib', days: 2 })];
  const place = (path) => ({ place: { kind: 'folder', path } });
  assert.equal(build(sessions, { group: { by: 'project' } }, { inProject: true }).groups.length, 1);
  assert.deepEqual(allIds(build(sessions, { filters: place('/elsewhere') }, { inProject: true })).sort(), ['a', 'b']);
  assert.deepEqual(allIds(build(sessions, { filters: place('/Users/demo/lib') }, { inProject: true })), ['b']);
  assert.deepEqual(allIds(build(sessions, { filters: place('/elsewhere') })), []);
});

test('the places of a render list each card, its earlier sessions and the cards held back', () => {
  const places = fn('overviewPlaces')([
    { key: 'g', cards: [{ id: 'a', earlierIds: ['a0', 'a1'] }, { id: 'b' }], older: [{ id: 'o', earlierIds: ['o0'] }] },
    { key: 'h', cards: [], older: [] },
  ]);
  assert.deepEqual(
    [...places],
    [
      ['g', ['a', 'a0', 'a1', 'b', 'o', 'o0']],
      ['h', []],
    ],
  );
});
