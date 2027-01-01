// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the desktop and the terminal share of the Session Overview (shared/src): the cards and their places, the order
// of the rows, the search by title, what a split repeats of a launch and the folders a terminal opens in.
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { compareByOrder, orderRenderItems, placeOrder, truncateRenderItems } = require('../shared/src/session-cards-order');
const { cleanLaunchSpec } = require('../shared/src/session-launch-spec');
const { buildOverviewGroups, overviewPlaces, titleMatches } = require('../shared/src/session-overview');
const { defaults } = require('../shared/src/session-view-model');
const { terminalFolders } = require('../shared/src/terminal-folders');

const NOW = Date.now();
const day = 86400000;
const session = (sessionId, daysAgo, extra = {}) => ({ sessionId, modified: new Date(NOW - daysAgo * day).toISOString(), projectPath: '/work/app', ...extra });

const context = (extra = {}) => ({
  isOpen: () => false,
  isRunning: () => false,
  needsInput: () => false,
  isBusy: () => false,
  isResponseReady: () => false,
  timeOf: (one) => Date.parse(one.modified),
  folderOf: (one) => ({ key: one.projectPath, label: 'app' }),
  projectOf: () => null,
  launchGroupOf: () => null,
  pullRequestsOf: () => [],
  visibleCount: 1,
  maxAgeDays: 3,
  now: NOW,
  ...extra,
});

const ids = (cards) => cards.map((card) => card.id);

test('the items that had a place keep their order, and the new ones go before them', () => {
  assert.deepEqual([placeOrder(1, 4), placeOrder(undefined, 0), placeOrder(0, undefined), placeOrder(undefined, undefined)], [-3, -1, 1, null]);
});

test('closed sessions are one card for each conversation, and the old ones stay behind', () => {
  const sessions = [session('a', 1, { slug: 'one' }), session('b', 2, { slug: 'one' }), session('c', 20), session('d', 30)];
  const model = buildOverviewGroups(sessions, { ...defaults(), includeClosed: true }, context());
  const [group] = model.groups;
  assert.deepEqual([model.total, ids(group.cards), ids(group.older), group.cards[0].earlierIds], [4, ['a'], ['c', 'd'], ['b']]);
  assert.deepEqual([...overviewPlaces(model.groups).values()], [['a', 'b', 'c', 'd']]);
  const all = buildOverviewGroups(sessions, { ...defaults(), includeClosed: true }, context({ expanded: new Set([group.key]) }));
  assert.deepEqual(ids(all.groups[0].cards), ['a', 'c', 'd']);
});

test('groups keep the places of the last draw, a new one on top', () => {
  const sessions = [session('a', 5, { projectPath: '/old' }), session('b', 2, { projectPath: '/new' }), session('c', 1, { projectPath: '/newest' })];
  const prefs = { ...defaults(), includeClosed: true, group: { by: 'folder' } };
  const model = buildOverviewGroups(sessions, prefs, context({ previousGroups: ['/old'] }));
  assert.deepEqual(
    model.groups.map((group) => group.key),
    ['/newest', '/new', '/old'],
  );
});

test('a title matches by name, summary or agent, whatever the case', () => {
  const one = { name: null, aiTitle: 'Tide table', summary: 7, agentName: 'Reviewer' };
  assert.deepEqual(
    ['tide', ' REVIEW ', '7', '', 'map'].map((query) => titleMatches(one, query)),
    [true, true, false, false, false],
  );
});

test('a split repeats a launch without what belonged to it alone', () => {
  assert.deepEqual(cleanLaunchSpec({ model: 'x', initialPrompt: 'Do it', worktree: true }), { model: 'x' });
  assert.deepEqual(cleanLaunchSpec(null), {});
});

test('a terminal opens in each folder of a project once, the asked one first', () => {
  assert.deepEqual(terminalFolders({ root: '/work/app', folders: [{ path: '/work/docs' }] }, '/work/app'), [
    { path: '/work/app', hint: '' },
    { path: '/work/docs', hint: 'in work/docs' },
  ]);
  assert.deepEqual(terminalFolders({ root: '/work/app' }, ''), [{ path: '/work/app', hint: '' }]);
});

test('rows go by time, or running first by priority, and keep the places they had', () => {
  const row = (id, sortTime, running = false) => ({ sortTime, pinned: false, running, element: { id } });
  const rows = [row('a', 1, true), row('b', 3), row('c', 2)];
  const order = (how) => orderRenderItems(rows, how).map((one) => one.element.id);
  assert.deepEqual(order({ order: 'recent' }), ['b', 'c', 'a']);
  assert.deepEqual(order({ order: 'priority' }), ['a', 'b', 'c']);
  assert.deepEqual(order({ order: 'recent', previousIds: ['a', 'c'] }), ['b', 'a', 'c']);
  assert.deepEqual(order({ order: 'recent', previousIds: ['a', 'c'], resort: true }), ['b', 'c', 'a']);
  assert.equal(
    compareByOrder(
      'priority',
      () => 0,
      (one) => one.sortTime,
    )(rows[0], rows[1]),
    2,
  );
});

test('the old rows are held back, unless a search shows all or nothing else would show', () => {
  const row = (id, daysAgo, more = {}) => ({ sortTime: NOW - daysAgo * day, pinned: false, running: false, element: { id }, ...more });
  const cut = (items, how) => Object.values(truncateRenderItems(items, { showAll: false, visibleCount: 1, maxAgeDays: 3, ...how })).map((part) => part.map((one) => one.element.id));
  const rows = [row('a', 1), row('b', 2), row('run', 9, { running: true }), row('pin', 9, { pinned: true })];
  assert.deepEqual(cut(rows), [['a', 'run', 'pin'], ['b']]);
  assert.deepEqual(cut(rows, { showAll: true }), [['a', 'b', 'run', 'pin'], []]);
  assert.deepEqual(cut([row('old', 9)], { now: NOW }), [['old'], []]);
  assert.deepEqual(cut([]), [[], []]);
});

test('a session left out, excluded or not found by the search is no card, and a closed one only when asked', () => {
  const sessions = [session('a', 1), session('b', 2), session('c', 3)];
  const found = (prefs, extra) => buildOverviewGroups(sessions, prefs, context(extra)).groups.flatMap((group) => ids(group.cards));
  const all = { ...defaults(), includeClosed: true };
  assert.deepEqual(found(defaults()), []);
  assert.deepEqual(found(all, { excludeIds: new Set(['a']), leftOut: new Set(['b']) }), ['c']);
  assert.deepEqual(found(defaults(), { searchIds: new Set(['b']) }), ['b']);
});

test('the open cards keep their places until a re-sort, and one just started goes on top', () => {
  const sessions = [session('a', 3), session('b', 2), session('n', 1)];
  const found = (extra) => ids(buildOverviewGroups(sessions, defaults(), context({ isOpen: () => true, ...extra })).groups[0].cards);
  const previousOrder = new Map([['__all__', ['a', 'n', 'b']]]);
  assert.deepEqual(found({}), ['n', 'b', 'a']);
  assert.deepEqual(found({ previousOrder }), ['a', 'n', 'b']);
  assert.deepEqual(found({ previousOrder, newIds: new Set() }), ['a', 'n', 'b']);
  assert.deepEqual(found({ previousOrder, newIds: new Set(['n']) }), ['n', 'a', 'b']);
  assert.deepEqual(found({ previousOrder, resort: true }), ['n', 'b', 'a']);
});

test('one card of a conversation is the latest, with the earlier ones newest first, and an open one stands alone', () => {
  const slug = { slug: 'one' };
  const sessions = [session('old', 3, slug), session('last', 1, slug), session('mid', 2, slug), session('live', 4, slug), session('other', 5, { projectPath: '/work/lib' })];
  const model = buildOverviewGroups(sessions, { ...defaults(), includeClosed: true }, context({ isOpen: (id) => id === 'live', inProject: true, visibleCount: 5, maxAgeDays: 30 }));
  const cards = model.groups.flatMap((group) => group.cards);
  assert.deepEqual(
    [...ids(cards)].sort((a, b) => a.localeCompare(b)),
    ['last', 'live', 'other'],
  );
  assert.deepEqual(cards.find((card) => card.id === 'last').earlierIds, ['mid', 'old']);
});

test('groups of a fixed order, and of a re-sort, ignore the places of the last draw', () => {
  const sessions = [session('a', 40, { projectPath: '/old' }), session('b', 0, { projectPath: '/new' })];
  const keys = (by, extra) => buildOverviewGroups(sessions, { ...defaults(), includeClosed: true, group: { by } }, context(extra)).groups.map((group) => group.key);
  assert.deepEqual(keys('folder', { previousGroups: ['/old', '/new'] }), ['/old', '/new']);
  assert.deepEqual(keys('folder', { previousGroups: ['/old', '/new'], resort: true }), ['/new', '/old']);
  assert.deepEqual(keys('period', { previousGroups: ['older', 'today'] }), ['today', 'older']);
  assert.deepEqual([...overviewPlaces([{ key: 'g', cards: [{ id: 'bare' }], older: [] }]).values()], [['bare']]);
});
