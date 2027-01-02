// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// shared/src/issue-query.ts: the text of the Issues search box, edited by the filter menus and pinned to the repository by main.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const q = require(srcPaths.file('shared/src/issue-query'));

test('the defaults and the sorts the menu offers', () => {
  assert.equal(q.DEFAULT_QUERY, 'is:open');
  assert.equal(q.DEFAULT_SORT, 'created-desc');
  assert.equal(q.MAX_QUERY_LENGTH, 300);
  assert.deepEqual(
    q.SORTS.map((sort) => sort.key),
    ['created-desc', 'created-asc', 'comments-desc', 'comments-asc', 'updated-desc', 'updated-asc'],
  );
  assert.ok(q.SORTS.every((sort) => sort.label));
  assert.equal(q.SORTS[0].label, 'Newest');
});

test('tokens split on spaces and keep a quoted part with its qualifier', () => {
  assert.deepEqual(q.tokens('is:open label:"good first issue" author:ann'), ['is:open', 'label:"good first issue"', 'author:ann']);
  assert.deepEqual(q.tokens('  a \t b\n c  '), ['a', 'b', 'c']);
  assert.deepEqual(q.tokens('"two words" next'), ['"two words"', 'next']);
  assert.deepEqual(q.tokens('open "quote not closed here'), ['open', '"quote not closed here']);
  assert.deepEqual(q.tokens(''), []);
  assert.deepEqual(q.tokens('   '), []);
});

test('quote puts a value with a space or a quote in quotes, without the quotes it held', () => {
  assert.equal(q.quote('bug'), 'bug');
  assert.equal(q.quote('good first issue'), '"good first issue"');
  assert.equal(q.quote('say "hi"'), '"say hi"');
  assert.equal(q.quote('"x"'), '"x"');
  assert.equal(q.quote('tab\tsep'), '"tab\tsep"');
});

test('stateOf reads is: and state: for open and closed, and null when the query takes both', () => {
  assert.equal(q.stateOf('is:open label:bug'), 'open');
  assert.equal(q.stateOf('label:bug is:closed'), 'closed');
  assert.equal(q.stateOf('state:closed'), 'closed');
  assert.equal(q.stateOf('STATE:OPEN'), 'open');
  assert.equal(q.stateOf('Is:Closed'), 'closed');
  assert.equal(q.stateOf('label:bug'), null);
  assert.equal(q.stateOf('is:issue is:merged'), null);
  assert.equal(q.stateOf('is:opening'), null);
  assert.equal(q.stateOf(''), null);
});

test('withState sets the state in front and replaces any state the query had', () => {
  assert.equal(q.withState('label:bug', 'open'), 'is:open label:bug');
  assert.equal(q.withState('is:open label:bug state:closed', 'closed'), 'is:closed label:bug');
  assert.equal(q.withState('is:closed label:"a b"', null), 'label:"a b"');
  assert.equal(q.withState('', 'open'), 'is:open');
  assert.equal(q.withState('', null), '');
  assert.equal(q.withState('is:issue', 'closed'), 'is:closed is:issue');
});

test('valuesOf lists the values a qualifier has, unquoted, and leaves out the negated ones', () => {
  assert.deepEqual(q.valuesOf('label:bug label:"good first issue" -label:wontfix author:ann', 'label'), ['bug', 'good first issue']);
  assert.deepEqual(q.valuesOf('Label:Bug', 'label'), ['Bug']);
  assert.deepEqual(q.valuesOf('author:ann word', 'label'), []);
  assert.deepEqual(q.valuesOf('label:', 'label'), ['']);
  assert.deepEqual(q.valuesOf('', 'label'), []);
  assert.deepEqual(q.valuesOf('a:b:c', 'a'), ['b:c']);
});

test('withValues sets the values of a qualifier after the other tokens, and none removes it', () => {
  assert.equal(q.withValues('is:open label:old author:ann', 'label', ['bug', 'good first issue']), 'is:open author:ann label:bug label:"good first issue"');
  assert.equal(q.withValues('is:open label:old', 'label', []), 'is:open');
  assert.equal(q.withValues('', 'assignee', ['ann']), 'assignee:ann');
  assert.equal(q.withValues('-label:wontfix label:old plain', 'label', ['x']), '-label:wontfix plain label:x');
  assert.equal(q.withValues('', 'label', []), '');
});

test('sortOf gives the sort of the query when it is one of the menu and the default otherwise', () => {
  assert.equal(q.sortOf('is:open sort:updated-desc'), 'updated-desc');
  assert.equal(q.sortOf('sort:comments-asc'), 'comments-asc');
  assert.equal(q.sortOf('is:open'), q.DEFAULT_SORT);
  assert.equal(q.sortOf('sort:interactions-desc'), q.DEFAULT_SORT);
  assert.equal(q.sortOf('-sort:updated-asc'), q.DEFAULT_SORT);
  assert.equal(q.sortOf(''), q.DEFAULT_SORT);
});

test('isDefaultQuery is true for an empty query or only the default words', () => {
  assert.equal(q.isDefaultQuery(''), true);
  assert.equal(q.isDefaultQuery('is:open'), true);
  assert.equal(q.isDefaultQuery('  is:open   is:open '), true);
  assert.equal(q.isDefaultQuery('is:open label:bug'), false);
  assert.equal(q.isDefaultQuery('is:closed'), false);
  assert.equal(q.isDefaultQuery('words'), false);
});

test('validQuery takes a string up to the limit without control characters', () => {
  assert.equal(q.validQuery('is:open label:bug'), true);
  assert.equal(q.validQuery(''), true);
  assert.equal(q.validQuery('é ü 日本'), true);
  assert.equal(q.validQuery('x'.repeat(q.MAX_QUERY_LENGTH)), true);
  assert.equal(q.validQuery('x'.repeat(q.MAX_QUERY_LENGTH + 1)), false);
  assert.equal(q.validQuery('a\nb'), false);
  assert.equal(q.validQuery('a\0b'), false);
  assert.equal(q.validQuery('a\x7fb'), false);
  for (const notText of [null, undefined, 5, {}, ['a']]) assert.equal(q.validQuery(notText), false);
});

test('scopedQuery names the repository, asks for issues, and drops what would leave them', () => {
  assert.equal(q.scopedQuery('is:open label:bug', 'acme/widgets'), 'repo:acme/widgets is:issue is:open label:bug');
  assert.equal(q.scopedQuery('', 'acme/widgets'), 'repo:acme/widgets is:issue');
  assert.equal(q.scopedQuery('some words "in quotes"', 'acme/widgets'), 'repo:acme/widgets is:issue some words "in quotes"');
  for (const dropped of ['repo:other/thing', 'org:other', 'user:ann', 'owner:ann', 'type:pr', 'archived:true', 'REPO:other/thing', '-repo:other/thing', 'is:pr', 'is:pull-request', 'is:merged', 'is:draft', 'is:PR', 'is:Draft']) {
    assert.equal(q.scopedQuery(`${dropped} label:bug`, 'acme/widgets'), 'repo:acme/widgets is:issue label:bug', dropped);
  }
  assert.equal(q.scopedQuery('is:closed is:public -label:wip author:ann', 'acme/widgets'), 'repo:acme/widgets is:issue is:closed is:public -label:wip author:ann');
});

test('the choices of the people and the milestones keep the one the query names', () => {
  const values = (entries) => entries.map((entry) => entry.value);
  assert.deepEqual(values(q.peopleEntries('author', ['ann'], undefined)), ['', 'ann']);
  assert.deepEqual(values(q.peopleEntries('assignee', ['ann'], 'zed')), ['', 'none', 'zed', 'ann']);
  assert.deepEqual(values(q.peopleEntries('assignee', [], 'none')), ['', 'none']);
  assert.deepEqual(values(q.peopleEntries('author', ['ann'], 'ann')), ['', 'ann']);
  assert.deepEqual(values(q.milestoneEntries(['v1'], 'v0')), ['', 'none', 'v0', 'v1']);
});

test("the filter menus of the list, and the choices before the repository's own", () => {
  assert.deepEqual(
    q.FILTERS.map(([key]) => key),
    ['author', 'label', 'milestone', 'assignee', 'sort'],
  );
  const values = Object.entries(q.FILTER_CHOICES).map(([key, choices]) => [key, choices.map((choice) => choice.value)]);
  assert.deepEqual(Object.fromEntries(values), { author: [''], assignee: ['', 'none'], milestone: ['', 'none'] });
});

test('a menu reads what it has picked from the query, nobody and nothing too, and the default sort as no pick', () => {
  assert.deepEqual(q.filterValues('author:ann label:a label:b', 'label'), ['a', 'b']);
  assert.deepEqual(q.filterValues('no:assignee', 'assignee'), ['none']);
  assert.deepEqual(q.filterValues('no:milestone assignee:ann', 'assignee'), ['ann']);
  assert.deepEqual(q.filterValues('no:milestone', 'milestone'), ['none']);
  assert.deepEqual(q.filterValues('no:label', 'label'), []);
  assert.deepEqual([q.filterValues('sort:created-desc', 'sort'), q.filterValues('sort:updated-asc', 'sort')], [[], ['updated-asc']]);
});

test('a pick of a menu replaces its own words and leaves the others', () => {
  assert.equal(q.withFilter('is:open author:bob', 'author', 'ann'), 'is:open author:ann');
  assert.equal(q.withFilter('is:open assignee:bob no:milestone', 'assignee', 'none'), 'is:open no:milestone no:assignee');
  assert.equal(q.withFilter('is:open no:assignee', 'assignee', ''), 'is:open');
  assert.equal(q.withSort('is:open sort:updated-asc', q.DEFAULT_SORT), 'is:open');
  assert.equal(q.withSort('is:open', 'comments-desc'), 'is:open sort:comments-desc');
});
