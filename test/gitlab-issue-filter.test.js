// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// shared/src/gitlab-issue-filter.ts: the filter of the GitLab Issues view, its check and the request it makes.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const filter = require(srcPaths.file('shared/src/gitlab-issue-filter'));

test('the default filter narrows nothing, and the state alone does not make it a filter', () => {
  const base = filter.defaultFilter();
  assert.deepEqual(base, { state: 'opened', search: '', author: '', assignee: '', labels: [], milestone: '', confidential: 'any', sort: 'created-desc' });
  assert.equal(filter.isDefaultFilter(base), true);
  assert.equal(filter.isDefaultFilter(filter.withState(base, 'closed')), true);
  assert.equal(filter.isDefaultFilter({ ...base, labels: ['bug'] }), false);
  assert.equal(filter.isDefaultFilter({ ...base, sort: 'title-asc' }), false);
  assert.notEqual(filter.defaultFilter(), filter.defaultFilter(), 'every call is a copy');
});

test('a filter a caller sent is completed from the default, or refused', () => {
  assert.deepEqual(filter.normalizeFilter(undefined), filter.defaultFilter());
  assert.deepEqual(filter.normalizeFilter(null), filter.defaultFilter());
  assert.deepEqual(filter.normalizeFilter({}), filter.defaultFilter());
  const sent = { state: 'all', search: ' leak ', author: 'ann', assignee: 'None', labels: [' a ', 'type::*'], milestone: '19.8', confidential: 'only', sort: 'popularity-desc' };
  assert.deepEqual(filter.normalizeFilter(sent), { ...sent, search: 'leak', labels: ['a', 'type::*'] });
  const bad = [
    [],
    'x',
    5,
    { state: 'deleted' },
    { state: 5 },
    { sort: 'size-desc' },
    { confidential: 'maybe' },
    { search: 5 },
    { search: 'a\nb' },
    { search: 'x'.repeat(201) },
    { author: {} },
    { labels: 'bug' },
    { labels: [5] },
    { labels: [''] },
    { labels: ['  '] },
    { labels: Array.from({ length: 21 }, (_, i) => `l${i}`) },
  ];
  for (const value of bad) assert.equal(filter.normalizeFilter(value), null, JSON.stringify(value));
});

test('the request of a filter names each thing narrowed by, and the order', () => {
  const base = filter.defaultFilter();
  assert.deepEqual(filter.filterParams(base), [
    ['state', 'opened'],
    ['order_by', 'created_at'],
    ['sort', 'desc'],
  ]);
  assert.deepEqual(filter.filterParams({ ...base, state: 'all' }), [
    ['order_by', 'created_at'],
    ['sort', 'desc'],
  ]);
  const all = { ...base, state: 'closed', search: 'leak', author: 'ann', assignee: 'bob', labels: ['a', 'type::*'], milestone: '19.8', confidential: 'not', sort: 'due_date-asc' };
  assert.deepEqual(filter.filterParams(all), [
    ['state', 'closed'],
    ['search', 'leak'],
    ['in', 'title,description'],
    ['author_username', 'ann'],
    ['assignee_username', 'bob'],
    ['labels', 'a,type::*'],
    ['milestone', '19.8'],
    ['confidential', 'false'],
    ['order_by', 'due_date'],
    ['sort', 'asc'],
  ]);
  assert.deepEqual(filter.filterParams({ ...all, confidential: 'only', assignee: 'None' }, { counts: true }), [
    ['search', 'leak'],
    ['in', 'title,description'],
    ['author_username', 'ann'],
    ['assignee_id', 'None'],
    ['labels', 'a,type::*'],
    ['milestone', '19.8'],
    ['confidential', 'true'],
  ]);
  assert.deepEqual(filter.filterParams({ ...base, assignee: 'Any' }), [
    ['state', 'opened'],
    ['assignee_id', 'Any'],
    ['order_by', 'created_at'],
    ['sort', 'desc'],
  ]);
  assert.deepEqual(filter.filterParams({ ...base, sort: 'unknown' }), [['state', 'opened']], 'a sort that is not known leaves the order to GitLab');
});

test('values are escaped so they cannot leave the endpoint, and a scope is read from a label name', () => {
  assert.equal(filter.encodeValue("a b/c..d*e(f)!'g"), 'a%20b%2Fc%2E%2Ed%2Ae%28f%29%21%27g');
  assert.equal(
    filter.queryOf([
      ['labels', 'type::*'],
      ['search', 'a&b'],
    ]),
    'labels=type%3A%3A%2A&search=a%26b',
  );
  assert.equal(filter.scopeOf('type::feature'), 'type');
  for (const name of ['bug', '::x', 'x::', 'type:']) assert.equal(filter.scopeOf(name), null, name);
  assert.equal(filter.validText('ok'), true);
  assert.equal(filter.validText('a\u0000b'), false);
});

test('the words of "no value" and "any value", and the sorts a view offers, are fixed', () => {
  assert.equal(filter.NONE, 'None');
  assert.equal(filter.ANY, 'Any');
  assert.equal(filter.DEFAULT_SORT, 'created-desc');
  assert.ok(
    filter.SORTS.some((sort) => sort.key === filter.DEFAULT_SORT),
    'the default sort is one of them',
  );
  assert.equal(new Set(filter.SORTS.map((sort) => sort.key)).size, filter.SORTS.length, 'each sort has a key of its own');
  assert.ok(filter.SORTS.every((sort) => ['asc', 'desc'].includes(sort.direction)));
});

test('the choices of the menus, with the current value kept among them', () => {
  const values = (entries) => entries.map((entry) => entry.value);
  assert.deepEqual(values(filter.peopleEntries('author', ['ann'])), ['', 'ann']);
  assert.deepEqual(values(filter.peopleEntries('assignee', ['ann'])), ['', 'None', 'Any', 'ann']);
  assert.deepEqual(values(filter.milestoneEntries(['v1'])), ['', 'None', 'Any', 'v1']);
  const entries = filter.milestoneEntries(['v1']);
  assert.equal(filter.withCurrent(entries, ''), entries);
  assert.equal(filter.withCurrent(entries, 'None'), entries);
  assert.equal(filter.withCurrent(entries, 'v1'), entries);
  assert.deepEqual(values(filter.withCurrent(entries, 'v0')), ['', 'v0', 'None', 'Any', 'v1']);
  assert.deepEqual(values(filter.CONFIDENTIAL_CHOICES), ['any', 'only', 'not']);
});

test('each scope of the labels is offered once, as any value of it', () => {
  assert.deepEqual(filter.anyOfScopes(['type::bug', 'docs', 'type::feature', 'team::web', '::x', 'y::']), ['type::*', 'team::*']);
  assert.deepEqual(filter.anyOfScopes([]), []);
});

test('the menus over the list, and their first choices: narrow nothing, nobody, anybody, or what may be seen', () => {
  assert.deepEqual(
    filter.FILTERS.map(([, label]) => label),
    ['Author', 'Labels', 'Milestones', 'Assignees', 'Confidential', 'Sort'],
  );
  const values = Object.entries(filter.FILTER_CHOICES).map(([key, choices]) => [key, choices.map((choice) => choice.value)]);
  assert.deepEqual(Object.fromEntries(values), { author: [''], assignee: ['', filter.NONE, filter.ANY], milestone: ['', filter.NONE, filter.ANY] });
  const asked = filter.CONFIDENTIAL_CHOICES.map(({ value }) => new Map(filter.filterParams({ ...filter.defaultFilter(), confidential: value })).get('confidential') ?? null);
  assert.deepEqual(asked, [null, 'true', 'false']);
});

test('a menu is on when the filter narrows, or orders, by what it picks', () => {
  const base = filter.defaultFilter();
  const on = (value) => filter.FILTERS.map(([key]) => key).filter((key) => filter.filterOn(value, key));
  assert.deepEqual(on(base), []);
  const changes = { author: { author: 'ann' }, label: { labels: ['bug'] }, milestone: { milestone: '19.8' }, assignee: { assignee: filter.NONE }, confidential: { confidential: 'only' }, sort: { sort: 'due_date-asc' } };
  for (const [key, change] of Object.entries(changes)) assert.deepEqual(on({ ...base, ...change }), [key], key);
});
