// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the desktop and the terminal share of the Session Overview (shared/src): the cards and their places, the order
// of the rows, the search by title, what a split repeats of a launch and the folders a terminal opens in.
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { placeOrder } = require('../shared/src/session-cards-order');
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
