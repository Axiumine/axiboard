// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Catalog and Used lists of the agents and the references to a ready agent (shared/src/agents-catalog-list.ts,
// agent-catalog.ts). The phone reads the same ones.
const test = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');

const shared = (name) => require(paths.file(`shared/src/${name}.ts`));
const { CATALOG_PREFIX, catalogRef, catalogIdOf } = shared('agent-catalog');
const list = shared('agents-catalog-list');

const ready = (id, name, area, role) => ({ id, name, role, area, icon: 'list', color: 'green', skills: [] });
const CATALOG = {
  areas: [
    { id: 'engineering', name: 'Engineering' },
    { id: 'finance', name: 'Finance' },
    { id: 'empty', name: 'Nobody here' },
  ],
  agents: [ready('financial-analyst', 'Financial Analyst', 'finance', 'Reads the numbers'), ready('code-reviewer', 'Code Reviewer', 'engineering', 'Reads a change before it lands'), ready('sre', 'Site Reliability', 'engineering', 'Keeps services up')],
};
const profile = (id, more = {}) => ({ id, name: id, role: '', status: 'active', catalogId: null, firstUsedAt: null, ...more });
const WORKED = '2026-03-04T10:00:00.000Z';

/** What the Catalog list shows: each section with the ids of its ready agents and of the profiles in their places. */
const shown = (rows, query = '', catalog = CATALOG) => list.catalogSections(catalog, rows, query).map(({ id, entries }) => [id, entries.map(({ agent, row }) => (agent ? agent.id : `profile ${row.id}`))]);

test('the ready agents are listed by area, in the order of the areas, and an area with nobody is left out', () => {
  assert.deepEqual(shown([]), [
    ['engineering', ['code-reviewer', 'sre']],
    ['finance', ['financial-analyst']],
  ]);
  assert.deepEqual(
    list.catalogSections(CATALOG, [], '').map(({ name }) => name),
    ['Engineering', 'Finance'],
  );
});

test('the agents of the user that never worked come first, and one that worked or was put away is with the used', () => {
  const rows = [profile('mine'), profile('veteran', { firstUsedAt: WORKED }), profile('shelved', { status: 'archived' })];
  const [own] = list.catalogSections(CATALOG, rows, '');
  assert.equal(own.id, list.OWN_SECTION);
  assert.equal(own.name, list.CATALOG_WORDS.own);
  assert.deepEqual(shown(rows)[0], [list.OWN_SECTION, ['profile mine']]);
  assert.deepEqual(
    list.usedAgents(rows).map(({ id }) => id),
    ['veteran', 'shelved'],
  );
});

test('a profile made from a ready agent takes its place until it works', () => {
  const made = profile('p1', { catalogId: 'code-reviewer' });
  assert.deepEqual(shown([made]), [
    ['engineering', ['profile p1', 'sre']],
    ['finance', ['financial-analyst']],
  ]);
});

test('a profile that never worked, of a ready agent that works in another, is with the user’s own', () => {
  const rows = [profile('blank', { catalogId: 'code-reviewer' }), profile('worked', { catalogId: 'code-reviewer', firstUsedAt: WORKED })];
  assert.deepEqual(shown(rows), [
    [list.OWN_SECTION, ['profile blank']],
    ['engineering', ['sre']],
    ['finance', ['financial-analyst']],
  ]);
});

test('a ready agent that worked leaves the catalog, and its area goes when it was the only one', () => {
  const worked = profile('p1', { catalogId: 'financial-analyst', firstUsedAt: WORKED });
  assert.deepEqual(shown([worked]), [['engineering', ['code-reviewer', 'sre']]]);
  assert.deepEqual(list.usedAgents([worked]), [worked]);
});

test('a ready agent put away is with the used ones, not in the catalog', () => {
  const archived = profile('p1', { catalogId: 'financial-analyst', status: 'archived' });
  assert.equal(list.listOfAgent(archived), 'used');
  assert.deepEqual(shown([archived]), [['engineering', ['code-reviewer', 'sre']]]);
});

test('deleting the profile of a ready agent gives the ready one back', () => {
  const worked = profile('p1', { catalogId: 'financial-analyst', firstUsedAt: WORKED });
  assert.equal(
    shown([worked]).some(([id]) => id === 'finance'),
    false,
  );
  assert.deepEqual(shown([])[1], ['finance', ['financial-analyst']]);
});

test('a profile of a ready agent the app no longer has stays among the user own', () => {
  assert.deepEqual(shown([profile('p1', { catalogId: 'retired' })])[0], [list.OWN_SECTION, ['profile p1']]);
});

test('a search finds every word in the name, the role or the area, whatever the case', () => {
  assert.deepEqual(shown([], 'ANALYST'), [['finance', ['financial-analyst']]]);
  assert.deepEqual(shown([], 'lands'), [['engineering', ['code-reviewer']]]);
  assert.deepEqual(shown([], 'engineering'), [['engineering', ['code-reviewer', 'sre']]]);
  assert.deepEqual(shown([], '  services   engineering '), [['engineering', ['sre']]]);
  assert.deepEqual(shown([], 'services finance'), []);
  const rows = [profile('p1', { name: 'Fernwood Keeper', role: 'Looks after the shop' })];
  assert.deepEqual(shown(rows, 'keeper shop'), [[list.OWN_SECTION, ['profile p1']]]);
});

test('the heading of the user own agents is not an area a search finds them by', () => {
  assert.deepEqual(shown([profile('p1', { name: 'Keeper' })], 'used'), []);
});

test('the number of a list counts its places, not its sections', () => {
  assert.equal(list.countEntries(list.catalogSections(CATALOG, [profile('mine')], '')), 4);
  assert.equal(list.countEntries([]), 0);
});

test('Catalog opens first until an agent has worked', () => {
  assert.equal(list.firstList([]), 'catalog');
  assert.equal(list.firstList([profile('a'), profile('b', { status: 'archived' })]), 'catalog');
  assert.equal(list.firstList([profile('a'), profile('b', { firstUsedAt: WORKED })]), 'used');
  assert.equal(list.isUsedAgent({ firstUsedAt: null }), false);
});

test('where a text comes from is its page and licence, or that it was written for the app', () => {
  assert.equal(list.originText({ source: 'https://example.com/agents/reviewer', license: 'MIT' }), 'example.com/agents/reviewer · MIT');
  assert.equal(list.originText({ source: '', license: 'GPL-3.0-only' }), 'Written for Axiboard');
});

test('an empty list says what is missing, and what a search did not find', () => {
  assert.equal(list.nothingText('squads', true, CATALOG), 'No squad matches your search.');
  assert.match(list.nothingText('squads', false, CATALOG), /^A squad is a group of agents/);
  assert.equal(list.nothingText('catalog', true, CATALOG), list.CATALOG_WORDS.noMatch);
  assert.equal(list.nothingText('used', false, CATALOG), list.CATALOG_WORDS.noneUsed);
  assert.equal(list.nothingText('catalog', false, CATALOG), list.CATALOG_WORDS.allUsed);
  assert.match(list.nothingText('catalog', false, { areas: [], agents: [] }), /^No agent yet/);
});

test('the user own agents start open and an area closed, until it is switched', () => {
  assert.equal(list.isAreaOpen(new Set(), list.OWN_SECTION), true);
  assert.equal(list.isAreaOpen(new Set(), 'finance'), false);
  assert.equal(list.isAreaOpen(new Set(['finance']), 'finance'), true);
  assert.equal(list.isAreaOpen(new Set([list.OWN_SECTION]), list.OWN_SECTION), false);
});

test('a ready agent is named where a profile id is expected, and a profile id is not taken for one', () => {
  assert.equal(catalogRef('sre'), `${CATALOG_PREFIX}sre`);
  assert.equal(catalogIdOf(catalogRef('sre')), 'sre');
  assert.equal(catalogIdOf('0b6c2f0e-profile'), null);
});
