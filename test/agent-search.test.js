// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The search of the ready agents for a session (src/main/agents/agent-search.ts): by the words of a request, the best first.
const test = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');

const { searchedAgents } = require(paths.file('src/main/agents/agent-search.ts'));
const { AgentCatalog } = require(paths.file('src/main/agents/catalog.ts'));
const { CATALOG } = require('./helpers/agent-profiles-world');

const idsOf = (rows) => rows.map(({ id }) => id);
const found = (query, list = new AgentCatalog(CATALOG).list()) => idsOf(searchedAgents(list, query));
/** The catalog the app ships. */
const shipped = (query) => found(query, new AgentCatalog().list());

test('one word that matches is enough, and those with more of them come first', () => {
  assert.deepEqual(found('NUMBERS company'), ['financial-analyst']);
  assert.deepEqual(found('finance'), ['financial-analyst', 'economist'], 'the name of the area too');
  assert.deepEqual(found('numbers markets of finance'), ['financial-analyst', 'economist']);
  assert.deepEqual(found('markets finance'), ['economist', 'financial-analyst'], 'two words before one');
  assert.deepEqual(found('astrology'), []);
});

test('words that say nothing of an agent do not count, and a search of only those gives every agent', () => {
  assert.deepEqual(found('an agent for the markets'), ['economist']);
  assert.deepEqual(found('   '), ['debugger', 'financial-analyst', 'economist']);
  assert.deepEqual(found('the agent'), ['debugger', 'financial-analyst', 'economist']);
});

test('a word is found from its beginning, in one or many, and a short one only whole', () => {
  assert.deepEqual(found('debug'), ['debugger']);
  assert.deepEqual(found('debuggers'), ['debugger']);
  assert.deepEqual(found('bugger'), []);
  assert.deepEqual(found('fa'), [], '"fails" and "financial" only begin with it');
});

test('the name counts more than what it is for, and an area the file does not name is no obstacle', () => {
  const row = (id, role) => ({ id, name: id, role, area: 'gone', icon: '', color: '', skills: [] });
  assert.deepEqual(found('release', { areas: [], agents: [row('writer', 'writes release notes'), row('release-manager', 'plans')] }), ['release-manager', 'writer']);
});

test('twenty at most', () => {
  const agents = Array.from({ length: 30 }, (_, at) => ({ id: `a${at}`, name: 'Same', role: '', area: '', icon: '', color: '', skills: [] }));
  assert.equal(found('same', { areas: [], agents }).length, 20);
});

test('in the catalog of the app, what a user asks for is among the first', () => {
  const isAmong = (query, id, first = 5) => assert.ok(shipped(query).slice(0, first).includes(id), `${query}: ${shipped(query).slice(0, first).join(', ')}`);
  isAmong('review the UI of a page', 'ui-designer');
  isAmong('accessibility', 'accessibility-auditor', 1);
  isAmong('debug a function that fails', 'debugger', 1);
  isAmong('security of the code', 'application-security-engineer');
  isAmong('slow performance', 'performance-engineer');
  isAmong('write the documentation', 'technical-writer');
});
