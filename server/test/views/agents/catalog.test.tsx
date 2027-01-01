// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page of a ready agent: what is read of it, its files, and what each key makes of it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { answer, notice, titleOfDialog } from '../screen';
import { engine, open, project, row, store, type Computer } from './fixtures';
import { CATALOG, ready } from './library-fixtures';

const ID = 'financial-analyst';

const answers = (over: Record<string, unknown> = {}) => ({
  'get-agent-catalog': CATALOG,
  'get-catalog-agent': ready(),
  'get-catalog-skill': { body: 'List the costs.' },
  'get-catalog-skill-file': { text: 'month,cost' },
  'adopt-catalog-agent': { ...row({ id: 'made', name: 'Financial Analyst' }), instructions: '' },
  ...over,
});

async function page(over: Record<string, unknown> = {}, computer: Computer = {}) {
  const link = engine(computer, answers(over));
  const screen = await open('agents.catalog', { focusOn: { id: ID } }, link);
  return { link, screen };
}

test('a ready agent shows what it is for, its skills with where they come from, and its instructions', async () => {
  const { screen } = await page();
  const frame = await screen.frame();
  assert.match(frame, /Financial Analyst · Ready to use · Finance/);
  assert.match(frame, /It has no memory yet\./);
  assert.match(frame, /Skills it comes with/);
  assert.match(frame, /Written for Axiboard · 1 more file/);
  assert.match(frame, /Where it comes from: example\.com\/agents\/analyst · MIT/);
  assert.match(frame, /Read the numbers first\./);
});

test('f reads the text of a skill and each of its files', async () => {
  const { screen, link } = await page();
  await screen.press('f');
  await answer(screen, null);
  await screen.press('f');
  await answer(screen, 'budget/');
  assert.match(await screen.frame(), /budget\/SKILL\.md/);
  assert.match(await screen.frame(), /List the costs\./);
  await screen.press('escape', 'f');
  await answer(screen, 'budget/template.csv');
  assert.match(await screen.frame(), /budget\/template\.csv · 1k characters/);
  assert.match(await screen.frame(), /month,cost/);
  assert.deepEqual(link.callsOf('get-catalog-skill-file'), [['budget', 'template.csv']]);
});

test('a file that cannot be read is said', async () => {
  const { screen } = await page({ 'get-catalog-skill': { error: 'No such skill' } });
  await screen.press('f');
  await answer(screen, 'budget/');
  assert.equal(notice(screen), 'No such skill');
});

test('s, q and c make it the user first: a session, a question, or its instructions to change', async () => {
  const { screen, link } = await page();
  await screen.press('s');
  assert.deepEqual(screen.place(), { viewId: 'sessions.new', target: { focusOn: { agent: 'made' } } });
  await screen.press('q');
  assert.deepEqual(screen.place(), { viewId: 'agents.ask', target: { focusOn: { agent: 'made' } } });
  await screen.press('c');
  assert.deepEqual(screen.place(), { viewId: 'agents.page', target: { focusOn: { id: 'made', tab: 'instructions' } } });
  assert.deepEqual(link.callsOf('adopt-catalog-agent'), [[ID], [ID], [ID]]);
});

test('shift+s schedules it, in the project picked', async () => {
  const link = engine({}, { ...answers(), ...store([project(), project({ id: 'p2', name: 'Second' })]) });
  const screen = await open('agents.catalog', { focusOn: { id: ID } }, link);
  await screen.press('shift+s');
  assert.equal(titleOfDialog(screen), 'Schedule in');
  await answer(screen, 'p2');
  assert.deepEqual(screen.place(), { viewId: 'schedules.edit-project', target: { projectId: 'p2', focusOn: { agent: 'made', name: 'Financial Analyst' } } });
});

test('a refused adoption is said and nothing opens', async () => {
  const { screen } = await page({ 'adopt-catalog-agent': { error: 'Not in the catalog' } });
  await screen.press('s');
  assert.equal(notice(screen), 'Not in the catalog');
  assert.equal(screen.place().viewId, 'agents.catalog');
});

test('one with no skill says so, and an area the catalog has not is named by its id', async () => {
  const { screen } = await page({ 'get-catalog-agent': ready({ skillDetails: [], area: 'legal' }) });
  const frame = await screen.frame();
  assert.match(frame, /It comes with no skill/);
  assert.match(frame, /Ready to use · legal/);
  assert.ok(!screen.hints().some((hint) => hint.label === 'read a file'));
});

test('a skill with no other file says only where it comes from', async () => {
  const plain = { name: 'plain', description: 'A plain one', source: 'https://example.com/skills/plain', license: 'MIT', files: [] };
  const { screen } = await page({ 'get-catalog-agent': ready({ skillDetails: [plain] }) });
  assert.match(await screen.frame(), /example\.com\/skills\/plain · MIT/);
  assert.ok(!(await screen.frame()).includes('more file'));
});

test('a page that cannot be read says why', async () => {
  const link = engine({}, answers({ 'get-catalog-agent': { error: 'No such agent' }, 'get-agent-catalog': { error: 'gone' } }));
  const screen = await open('agents.catalog', {}, link);
  assert.match(await screen.frame(), /No such agent/);
});
