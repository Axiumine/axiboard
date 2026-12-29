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
  await screen.press('r');
  assert.match(await screen.frame(), /2 of 2 rows/);
  await screen.press('m', 'r');
  assert.match(await screen.frame(), /Graph: Gaps/);
  assert.equal(argsOf(screen.link).length, 2);
  assert.match(JSON.stringify(argsOf(screen.link)), /"graph":"code".*"graph":"missed"/);
  await screen.press('m', 'r');
  assert.match(JSON.stringify(argsOf(screen.link).at(-1)), /"graph":"code"/);
  await screen.destroy();
});

test('a query is written or taken from the examples and the saved ones; a blank one does not run', async () => {
  const settings = {
    ...status().settings,
    savedQueries: [
      { name: '', query: 'MATCH (zzz) RETURN zzz' },
      { name: 'blank', query: '   ' },
    ],
  };
  const screen = await showTab('query', { 'knowledge-query': { error: 'bad cypher' } }, status({ settings }));
  await screen.press('e', 'escape', 'e', 'ctrl+s', 'x', 'escape', 'x');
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

test('compare one folder with another', async () => {
  const screen = await showTab('compare', { 'knowledge-compare': ADDED }, TWO);
  await screen.press('r');
  assert.match(await screen.frame(), /Only in web/);
  await select(screen, 'fresh');
  await screen.press('return', 'b', 'escape', 'b', 'down', 'return', 'r');
  assert.match(await screen.frame(), /From web to web/);
  await screen.press('t', 'escape', 't', 'return', 'r');
  assert.deepEqual(
    screen.link.callsOf('knowledge-compare').map((params) => [params[1], params[2]]),
    [
      ['/work/demo', '/work/web'],
      ['/work/web', '/work/demo'],
    ],
  );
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
  await screen.press('return');
  await select(screen, 'load');
  await screen.press('return');
  assert.equal(screen.place().target.focusOn?.name, 'a.load');
  await screen.destroy();
  const failed = await showTab('hubs', { 'knowledge-query': { error: 'no graph' } });
  assert.match(await failed.frame(), /no graph/);
  await failed.destroy();
});
