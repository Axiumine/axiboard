// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The session map (shared/src/session-map): its trees, what the filters leave in sight, and where the cards go.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');
const { API, NOW, from, question, session, thing } = require('../testing/session-map');

const { chainOf, isAlone, mapRoots } = require(srcPaths.file('shared/src/session-map/tree'));
const { FILTER_KEYS, FILTER_WORDS, NO_FILTERS, filterChoices, isFiltering, savedFilters, seenMap } = require(srcPaths.file('shared/src/session-map/filters'));
const { CARD_WIDTH, layoutMap } = require(srcPaths.file('shared/src/session-map/layout'));

const roots = (sessions, questions = [], things = []) => mapRoots({ sessions, questions, things });
/** A tree in a line: "a(b(c) d)". */
const drawn = ({ id, children }) => (children.length ? `${id}(${children.map(drawn).join(' ')})` : id);
const trees = (list) => list.map(({ node }) => drawn(node));
const seenTree = ({ node, isVeiled, isDimmed, children }) => {
  const under = children.length ? `(${children.map(seenTree).join(' ')})` : '';
  return `${isVeiled ? '~' : ''}${isDimmed ? '-' : ''}${node.id}${under}`;
};
const inSight = (map) => map.roots.map(({ seen }) => seenTree(seen));
const filters = (chosen = {}, over = {}) => ({ ...NO_FILTERS, ...over, chosen: { ...NO_FILTERS.chosen, ...chosen } });

const LEAD = session('lead', 2, { agent: { id: 'orc', name: 'Orchestrator' }, state: 'working', squad: 'Checkout squad' });
const CART = session('cart', 34, { ...from('lead'), agent: { id: 'fro', name: 'Frontend' }, state: 'attention', track: 'Checkout' });
const TEST = session('test', 4, { ...from('cart'), cli: 'codex', project: API });
const ALONE = session('alone', 1);
const MAP = roots([TEST, ALONE, CART, LEAD], [question('asks', 'lead')], [thing('total', 'cart'), thing('readme', 'alone', { kind: 'document' })]);

describe('the trees', () => {
  it('puts each session under the one it came from, then what it asked and what it made; what moved last comes first', () => {
    assert.deepEqual(trees(MAP), ['alone(readme)', 'lead(cart(test total) asks)']);
  });

  it('puts the sessions one started in the order they began', () => {
    assert.deepEqual(trees(roots([session('a', 90), session('late', 1, from('a')), session('early', 50, from('a'))])), ['a(early late)']);
  });

  it('keeps a session whose starter was deleted, and says so', () => {
    const [root] = roots([session('b', 3, from('gone'))]);
    assert.equal(root.isLost, true);
    assert.equal(isAlone(root), false);
  });

  it('cuts a circle where the oldest begins', () => {
    const circle = roots([session('a', 9, from('b')), session('b', 5, from('a'))]);
    assert.deepEqual(trees(circle), ['a(b)']);
    assert.equal(circle[0].isLost, false);
  });

  it('calls alone a session with no arrow, whatever it made', () => {
    assert.deepEqual(MAP.map(isAlone), [true, false]);
  });

  it('orders what has no time too', () => {
    const none = { startedAt: null, at: null };
    assert.deepEqual(trees(roots([session('x', 1, { startedAt: null }), session('y', 0, none)])), ['x', 'y']);
  });

  it('follows the chain of a card up to the first and down to the last', () => {
    assert.deepEqual([...chainOf(MAP, 'cart')].sort(), ['cart', 'lead', 'test', 'total']);
    assert.deepEqual([...chainOf(MAP, 'asks')].sort(), ['asks', 'lead']);
    assert.deepEqual([...chainOf(MAP, 'nobody')], []);
  });
});

describe('the filters', () => {
  it('leaves out the sessions with no link until they are asked for', () => {
    assert.deepEqual(inSight(seenMap(MAP, NO_FILTERS)), ['lead(cart(test total) asks)']);
    assert.deepEqual(inSight(seenMap(MAP, filters({}, { showsAlone: true }))), ['alone(readme)', 'lead(cart(test total) asks)']);
  });

  it('dims what a filter leaves out, and counts it', () => {
    const map = seenMap(MAP, filters({ project: ['api'] }));
    assert.deepEqual(inSight(map), ['-lead(-cart(test -total) -asks)']);
    assert.deepEqual([map.dimmed, map.hidden], [4, 0]);
  });

  it('hides it when that was chosen, with a mark where a chain goes on under it', () => {
    const map = seenMap(MAP, filters({ cli: ['codex'] }, { hides: ['cli'] }));
    assert.deepEqual(inSight(map), ['~lead(~cart(test) asks)']);
    assert.deepEqual([map.dimmed, map.hidden], [0, 3]);
    assert.deepEqual(inSight(seenMap(MAP, filters({ state: ['ready'] }, { hides: ['state'] }))), []);
  });

  it('knows an agent of a question as the one that was asked', () => {
    assert.deepEqual(inSight(seenMap(MAP, filters({ agent: ['dba'] }))), ['-lead(-cart(-test -total) asks)']);
    assert.deepEqual(inSight(seenMap(MAP, filters({ agent: [''] }))), ['-lead(-cart(test -total) -asks)']);
  });

  it('filters by kind', () => {
    assert.deepEqual(inSight(seenMap(MAP, filters({ kind: ['session', 'question'] }, { hides: ['kind'] }))), ['lead(cart(test) asks)']);
  });

  it('searches the words of each card, and says when they are no regular expression', () => {
    const search = (query, over = {}) => seenMap(MAP, { ...NO_FILTERS, query, ...over });
    assert.deepEqual(inSight(search('money')), ['-lead(-cart(-test -total) asks)']);
    assert.deepEqual(inSight(search('src/total')), ['-lead(-cart(-test total) -asks)']);
    assert.deepEqual(inSight(search('checkout')), ['lead(cart(-test -total) -asks)']);
    const isRegex = { options: { ...NO_FILTERS.options, isRegex: true } };
    assert.deepEqual(inSight(search('title of (cart|test)', isRegex)), ['-lead(cart(test -total) -asks)']);
    const wrong = search('(', isRegex);
    assert.equal(wrong.error, 'Not a valid regular expression');
    assert.deepEqual(inSight(wrong), ['lead(cart(test total) asks)']);
  });

  it('offers what is in the map, no agent last', () => {
    const choices = filterChoices(MAP);
    assert.deepEqual(
      choices.project.map(({ name }) => name),
      ['Fernwood Shop', 'Tidewater API'],
    );
    assert.deepEqual(
      choices.agent.map(({ value, name }) => [value, name]),
      [
        ['dba', 'Database'],
        ['fro', 'Frontend'],
        ['orc', 'Orchestrator'],
        ['', 'No agent'],
      ],
    );
    assert.deepEqual(
      choices.cli.map(({ value }) => value),
      ['claude', 'codex'],
    );
    assert.deepEqual(
      choices.state.map(({ name }) => name),
      ['Needs you', 'Working', 'Awaiting', 'Unread', 'Open', 'Closed'],
    );
    assert.deepEqual(
      choices.kind.map(({ value }) => value),
      ['session', 'question', 'file', 'document', 'page'],
    );
  });

  it('knows a deleted agent by its name, and a session of no project', () => {
    const map = roots([session('a', 1, { agent: { id: null, name: 'Old one' }, project: { id: null, name: 'No project' } })]);
    assert.deepEqual(filterChoices(map).agent, [{ value: 'Old one', name: 'Old one' }]);
    assert.deepEqual(filterChoices(map).project, [{ value: '', name: 'No project' }]);
  });

  it('reads the choices kept from another time, and nothing that is not one', () => {
    assert.deepEqual(savedFilters(null), NO_FILTERS);
    assert.deepEqual(savedFilters({ chosen: 'x', hides: 'y', showsAlone: 1, query: 'kept' }), NO_FILTERS);
    const kept = savedFilters({ chosen: { project: ['shop', 3], kind: ['page'] }, hides: ['cli', 'query', 'else'], showsAlone: true });
    assert.deepEqual(kept, filters({ project: ['shop'], kind: ['page'] }, { hides: ['cli', 'query'], showsAlone: true }));
    assert.deepEqual([isFiltering(kept), isFiltering(NO_FILTERS), isFiltering({ ...NO_FILTERS, query: 'x' })], [true, false, true]);
  });
});

describe('the places', () => {
  const place = (map, over = {}) => layoutMap(seenMap(map, { ...NO_FILTERS, showsAlone: true, ...over }).roots);
  const overlap = (a, b) => a.x === b.x && a.y < b.y + b.height && b.y < a.y + a.height;

  it('gives each step a column, and no card covers another', () => {
    const { cards, width, height } = place(MAP);
    const columns = Object.fromEntries(cards.map(({ seen, x }) => [seen.node.id, x]));
    assert.ok(columns.lead < columns.cart && columns.cart < columns.test && columns.cart === columns.asks);
    for (const a of cards) for (const b of cards) assert.ok(a === b || !overlap(a, b), `${a.seen.node.id} over ${b.seen.node.id}`);
    assert.equal(width, columns.test + CARD_WIDTH);
    assert.ok(cards.every((card) => card.y + card.height <= height));
  });

  it('puts who started others halfway down them, and a card over one low child covers nothing above it', () => {
    const map = roots([session('a', 9), session('b', 8, from('a')), session('c', 7, from('a'))], [], [thing('one', 'b'), thing('two', 'c')]);
    const { cards } = place(map);
    const middle = (id) => cards.filter(({ seen }) => seen.node.id === id).map(({ y, height }) => y + height / 2)[0];
    assert.equal(middle('a'), (middle('b') + middle('c')) / 2);
    assert.equal(middle('b'), middle('one'));
    for (const a of cards) for (const b of cards) assert.ok(a === b || !overlap(a, b));
  });

  it('draws an arrow to each card, the first ones from who started them', () => {
    const { lines, origins, cards } = place(MAP);
    assert.equal(lines.length, cards.length);
    assert.deepEqual(
      lines.filter(({ from: start }) => start === null).map(({ to }) => to.seen.node.id),
      origins.map(({ owner }) => owner.id),
    );
  });

  it('gathers the trees of a project under its name, with how many sessions are in sight', () => {
    const map = roots([session('a', 1), session('b', 2, { project: API }), session('c', 3)]);
    const { projects } = place(map, filters({ project: ['api'] }, { showsAlone: true }));
    assert.deepEqual(
      projects.map(({ project, sessions, isDimmed }) => [project.name, sessions, isDimmed]),
      [
        ['Fernwood Shop', 2, true],
        ['Tidewater API', 1, false],
      ],
    );
    assert.ok(projects[0].y < projects[1].y);
  });

  it('puts the sessions of no project under the ones of the projects, even when they moved last', () => {
    const { projects } = place(roots([session('loose', 1, { project: { id: null, name: 'No project' } }), session('a', 5, { project: API }), session('b', 9)]));
    assert.deepEqual(
      projects.map(({ project }) => project.name),
      ['Tidewater API', 'Fernwood Shop', 'No project'],
    );
  });

  it('is empty with nothing in sight', () => {
    assert.deepEqual(layoutMap([]), { cards: [], origins: [], lines: [], projects: [], width: 0, height: 0 });
    assert.ok(NOW > 0);
  });
});

describe('the filters of the map', () => {
  it('are each named, start with nothing chosen, and are all kept for another time', () => {
    assert.deepEqual(Object.keys(NO_FILTERS.chosen), [...FILTER_KEYS]);
    assert.deepEqual(
      FILTER_KEYS.map((key) => FILTER_WORDS[key]),
      ['Project', 'State', 'Agent', 'CLI', 'Kind'],
    );
    const chosen = Object.fromEntries(FILTER_KEYS.map((key) => [key, [`a ${key}`]]));
    assert.deepEqual(savedFilters({ chosen, hides: [...FILTER_KEYS] }).chosen, chosen);
    assert.deepEqual(savedFilters({ hides: [...FILTER_KEYS] }).hides, [...FILTER_KEYS]);
  });
});
