// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Sessions by the agent they run: the filter, the grouping by agent and by kind, and what a saved view keeps of it.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const M = require(srcPaths.file('shared/src/session-view-model.ts'));

const ctx = { isRunning: () => false, needsInput: () => false, isBusy: () => false, isResponseReady: () => false, isOpen: () => false, timeOf: () => 0, now: 0, folderOf: () => ({ key: '/f', label: 'f' }), projectOf: () => null };
const card = (id, session) => ({ id, session: { sessionId: id, ...session }, state: 'stopped', pinned: false, sortTime: 0 });
const groups = (by, cards) => M.groupCards(cards, by, ctx).map((group) => [group.label, group.cards.map((one) => one.id)]);

test('a saved view keeps the agent filtered by, and only a name of one', () => {
  assert.equal(M.normalizeView({ filters: { agent: 'a1' } }).filters.agent, 'a1');
  for (const agent of ['', 7, {}, null]) assert.equal('agent' in M.normalizeView({ filters: { agent } }).filters, false);
  assert.equal(M.filtersActive(M.normalizeView({ filters: { agent: 'a1' } }).filters), true);
});

test('with an agent picked only its sessions pass', () => {
  const filters = { ...M.defaults().filters, agent: 'a1' };
  assert.equal(M.passesFilters({ sessionId: 'x', agentId: 'a1' }, filters, ctx), true);
  assert.equal(M.passesFilters({ sessionId: 'y', agentId: 'a2' }, filters, ctx), false);
  assert.equal(M.passesFilters({ sessionId: 'z' }, filters, ctx), false);
});

test('grouped by agent: one group each, one without a name is "Agent", and those of none come last', () => {
  const cards = [card('none', {}), card('b', { agentId: 'a2' }), card('a', { agentId: 'a1', agentName: 'Reviewer' }), card('a2', { agentId: 'a1', agentName: 'Reviewer' })];
  assert.deepEqual(groups('agent', cards), [
    ['Agent', ['b']],
    ['Reviewer', ['a', 'a2']],
    ['No agent', ['none']],
  ]);
});

test('grouped by kind, a terminal is apart from the sessions of a CLI', () => {
  assert.deepEqual(groups('kind', [card('t', { type: 'terminal' }), card('c', { runtime: 'codex' })]).toSorted(), [
    ['Agent', ['c']],
    ['Terminal', ['t']],
  ]);
});
