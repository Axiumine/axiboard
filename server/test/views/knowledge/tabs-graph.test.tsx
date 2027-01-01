// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Query, ADR, Compare and the most called functions.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { FakeLink } from '../../support/fake-link';
import { folder, select, showTab, status, tools } from './screen';

const argsOf = (link: FakeLink): unknown[] => link.callsOf('knowledge-query').map((params) => params[3]);

test('a query runs on the code or on the gaps and shows its table', async () => {
  const screen = await showTab('query', { 'knowledge-query': tools({ query_graph: { columns: ['name', 'calls'], rows: [['load', 3], ['run']], total: 2 } }) });
  assert.match(await screen.frame(), /Ask the graph in Cypher/);
  await screen.press('o', 'r');
  assert.match(await screen.frame(), /2 of 2 rows/);
  await screen.press('m', 'r');
  assert.match(await screen.frame(), /Graph: Gaps/);
  assert.equal(argsOf(screen.link).length, 2);
  assert.match(JSON.stringify(argsOf(screen.link)), /"graph":"code".*"graph":"missed"/);
  await screen.press('m', 'r');
  assert.match(JSON.stringify(argsOf(screen.link).at(-1)), /"graph":"code"/);
  await screen.destroy();
});

test('more rows come after those shown, while there are more', async () => {
  const page = (args: { offset?: number }) => (args.offset ? { columns: ['name'], rows: [['second']], total: 2 } : { columns: ['name'], rows: [['first']], total: 2, has_more: true });
  const screen = await showTab('query', { 'knowledge-query': tools({ query_graph: page }) });
  await screen.press('r');
  assert.ok(screen.hints().some((hint) => hint.label === 'more'));
  await screen.press('o');
  const frame = await screen.frame();
  assert.ok(frame.includes('first') && frame.includes('second') && frame.includes('2 of 2 rows'), frame);
  await screen.press('o');
  assert.equal(argsOf(screen.link).length, 2);
  await screen.destroy();
});

test('more rows are of the query that ran, and a long query leaves the table its room', async () => {
  const page = { columns: ['name'], rows: [['first']], total: 2, has_more: true };
  const screen = await showTab('query', { 'knowledge-query': tools({ query_graph: page }) });
  await screen.press('r', 'e');
  await screen.paste(`\n${'line\n'.repeat(12)}last`);
  await screen.press('ctrl+s');
  const frame = await screen.frame();
  assert.match(frame, /more lines \(e shows the whole query\)/);
  assert.ok(frame.includes('first') && !frame.includes('last'), frame);
  await screen.press('o');
  const [ran, more] = argsOf(screen.link).map((args) => JSON.stringify(args));
  assert.equal(more, ran?.replace('"offset":0', '"offset":1'));
  await screen.destroy();
});

const SAVED = [
  { name: '', query: 'MATCH (zzz) RETURN zzz' },
  { name: 'blank', query: '   ' },
];
const saving = { 'knowledge-query': { error: 'bad cypher' }, 'set-knowledge-settings': {} };
const withSaved = status({ settings: { ...status().settings, savedQueries: SAVED } });
const savedOf = (link: FakeLink): unknown[] => link.callsOf('set-knowledge-settings').map((params) => params[1]);

test('a query is written or taken from the examples and the saved ones; a blank one does not run', async () => {
  const screen = await showTab('query', saving, withSaved);
  await screen.press('e', 'escape', 'e', 'ctrl+s', 'x', 'escape', 'x', 'return', 'x');
  await screen.type('zzz');
  await screen.press('return');
  assert.match(await screen.frame(), /MATCH \(zzz\)/);
  await screen.press('r');
  assert.match(await screen.frame(), /bad cypher/);
  await screen.press('x');
  await screen.type('blank');
  await screen.press('return', 'r');
  assert.equal(screen.link.callsOf('knowledge-query').length, 1);
  await screen.destroy();
});

test('the query is saved under a name, and a saved one is forgotten after a yes', async () => {
  const screen = await showTab('query', saving, withSaved);
  await screen.press('d', 's', 'escape', 's');
  await screen.type('mine');
  await screen.press('return');
  await screen.press('x');
  await screen.type('zzz');
  await screen.press('return', 'd', 'n', 'd', 'y', 'd');
  await screen.press('x');
  await screen.type('blank');
  await screen.press('return', 'd');
  assert.match(await screen.frame(), /Forget the saved query “blank”\?/);
  await screen.press('y');
  const saved = savedOf(screen.link);
  assert.equal(saved.length, 3);
  assert.match(JSON.stringify(saved[0]), /"name":"mine"/);
  assert.deepEqual(saved.slice(1), [{ savedQueries: [SAVED[1]] }, { savedQueries: [SAVED[0]] }]);
  await screen.destroy();
});

test('a query saved elsewhere while the name is asked is kept', async () => {
  const screen = await showTab('query', saving, withSaved);
  await screen.press('s');
  const more = [...SAVED, { name: 'theirs', query: 'MATCH (t) RETURN t' }];
  screen.link.answer('get-knowledge-status', status({ settings: { ...status().settings, savedQueries: more } }));
  await screen.type('mine');
  await screen.press('return');
  assert.match(JSON.stringify(savedOf(screen.link)), /"name":"theirs".*"name":"mine"/);
  await screen.destroy();
});

test('a label or a link of the graph is written into the query', async () => {
  const schema = { node_labels: [{ label: 'Route', count: 1 }], edge_types: [{ type: 'HANDLES', count: 1 }] };
  const screen = await showTab('query', { 'knowledge-query': tools({ get_graph_schema: schema }) });
  await screen.press('i', 'escape', 'i', 'return');
  assert.match(await screen.frame(), /:Route/);
  await screen.destroy();
});

const adr =
  (content: string, save: () => unknown = () => ({})) =>
  (_project: string, _folder: string, asked: { mode: string }) =>
    asked.mode === 'get' ? { content } : save();
const modes = (link: FakeLink): string[] => link.callsOf('knowledge-adr').map((params) => /"mode":"(\w+)"/.exec(JSON.stringify(params[2]))?.[1] ?? '');

test('a folder without a decision record starts one from the template', async () => {
  const screen = await showTab('adr', { 'knowledge-adr': adr('') });
  assert.match(await screen.frame(), /No decision record yet/);
  await screen.press('e', 'ctrl+s');
  assert.deepEqual(modes(screen.link), ['get', 'update', 'get']);
  await screen.destroy();
});

test('a record is edited, and what was written stays when the save fails', async () => {
  const failing = () => {
    throw new Error('read only');
  };
  const screen = await showTab('adr', { 'knowledge-adr': adr('# Decisions', failing) });
  assert.ok(screen.hints().some((hint) => hint.label === 'edit'));
  await screen.press('e', 'ctrl+s');
  assert.match(await screen.frame(), /read only/);
  await screen.press('escape');
  assert.deepEqual(modes(screen.link), ['get', 'update']);
  await screen.destroy();
});

test('a record that cannot be read says why', async () => {
  const screen = await showTab('adr', {});
  assert.match(await screen.frame(), /No answer for knowledge-adr/);
  await screen.destroy();
});

const TWO = status({ folders: [folder(), folder({ path: '/work/web', name: 'web' })] });
const ADDED = { nodes: { added: { items: [{ label: 'Function', qualified_name: 'x.fresh' }] } } };

test('compare needs two indexed folders', async () => {
  const screen = await showTab('compare', {});
  assert.match(await screen.frame(), /Index a second folder first/);
  await screen.destroy();
});

test('compare one folder with another, and open what one has alone', async () => {
  const screen = await showTab('compare', { 'knowledge-compare': ADDED }, TWO);
  await screen.press('r');
  assert.match(await screen.frame(), /Only in web/);
  await select(screen, 'fresh');
  await screen.press('return');
  assert.deepEqual(screen.place(), { viewId: 'knowledge.symbol', target: { projectId: 'p1', folder: '/work/web', focusOn: { name: 'web.x.fresh' } } });
  // The folder picked as "from" is never compared with itself: the other one takes its place.
  await screen.press('b', 'escape', 'b', 'down', 'return', 'r');
  assert.match(await screen.frame(), /From web to demo/);
  await screen.press('t', 'escape', 't', 'return', 'b', 'return', 'r');
  assert.deepEqual(
    screen.link.callsOf('knowledge-compare').map((params) => [params[1], params[2]]),
    [
      ['/work/demo', '/work/web'],
      ['/work/web', '/work/demo'],
      ['/work/demo', '/work/web'],
    ],
  );
  await screen.destroy();
});

test('a folder picked that loses its graph is no longer compared', async () => {
  const three = status({ folders: [folder(), folder({ path: '/work/web', name: 'web' }), folder({ path: '/work/api', name: 'api' })] });
  const screen = await showTab('compare', {}, three);
  await screen.press('b', 'down', 'down', 'return');
  assert.match(await screen.frame(), /From api to web/);
  screen.link.answer('get-knowledge-status', TWO);
  await screen.run(() => screen.link.emit('knowledge-changed'));
  assert.match(await screen.frame(), /From demo to web/);
  await screen.destroy();
});

test('a comparison that fails says why', async () => {
  const screen = await showTab('compare', { 'knowledge-compare': { error: 'too big' } }, TWO);
  await screen.press('r');
  assert.match(await screen.frame(), /too big/);
  await screen.destroy();
});

test('the most called functions open their page', async () => {
  const hubs = { columns: ['qn', 'name', 'file', 'calls'], rows: [['a.load', 'load', 'src/a.ts', 9]] };
  const screen = await showTab('hubs', { 'knowledge-query': tools({ query_graph: hubs }) });
  assert.match(await screen.frame(), /› +load/);
  await select(screen, 'load');
  await screen.press('return');
  assert.equal(screen.place().target.focusOn?.name, 'a.load');
  await screen.destroy();
  const failed = await showTab('hubs', { 'knowledge-query': { error: 'no graph' } });
  assert.match(await failed.frame(), /no graph/);
  await failed.destroy();
});
