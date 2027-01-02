// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Agents & Squads, every agent: the callable mark, which are shown, and what is changed of one.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fieldsOf } from '../../../../src/common/unknown-values';
import type { Rendered } from '../../support/render-view';
import { answer, notice, titleOfDialog } from '../screen';
import { at, shifted } from '../support/pick';
import { agent, engine, open, row } from './fixtures';
import { CATALOG, ready, squads } from './library-fixtures';

const CUSTOM = row({ id: 'a4', name: 'Custom', catalogId: 'code-reviewer', callable: false });

const answers = (over: Record<string, unknown> = {}) => ({
  'get-agent-catalog': CATALOG,
  'get-agent-squads': squads(),
  'get-changed-agents': ['a4'],
  'get-catalog-agent': ready({ instructions: 'As shipped.' }),
  'adopt-catalog-agent': { ...agent({ id: 'made' }) },
  'restore-default-agent': { ...agent({ id: 'a4' }) },
  ...over,
});

async function page(over: Record<string, unknown> = {}, computer: Record<string, unknown> = {}) {
  const link = engine({ 'get-agent-profiles': [row(), CUSTOM], 'update-agent-profile': {}, 'get-agent-profile': agent(), ...computer }, answers(over));
  const screen = await open('agents.settings', { focusOn: { tab: 'agents' } }, link);
  return { link, screen };
}

const choices = (screen: Rendered): string[] => {
  const [asked] = screen.hosts.dialogs.asked.get();
  return asked?.kind === 'pick' ? asked.choices.map((one) => one.id) : [];
};

const changes = (link: ReturnType<typeof engine>) => link.callsOf('update-agent-profile');

test('every agent is listed, with whether sessions can call it and whose it is', async () => {
  const { screen } = await page();
  const frame = await screen.frame();
  assert.match(frame, /All agents · 3 shown\./);
  assert.match(frame, /\[x\] Reviewer/);
  assert.match(frame, /Yours · Reads the changes/);
  assert.match(frame, /\[ \] Custom/);
  assert.match(frame, /Changed/);
  assert.match(frame, /\[x\] Financial Analyst/);
});

test('space switches the mark; a ready agent becomes the user own when it is saved, not before', async () => {
  const { screen, link } = await page();
  assert.equal(link.callsOf('adopt-catalog-agent').length, 0);
  await screen.press('space');
  await screen.press('down', 'down', 'space');
  assert.deepEqual(changes(link), [
    ['a1', { callable: false }],
    ['made', { callable: false }],
  ]);
  assert.deepEqual(link.callsOf('adopt-catalog-agent'), [['financial-analyst']]);
});

test('the cursor follows a ready agent once it is the user own', async () => {
  const made = row({ id: 'made', name: 'Financial Analyst', catalogId: 'financial-analyst', callable: false });
  const { screen, link } = await page();
  await screen.press('down', 'down');
  // Read again, it is first of the list: the cursor goes with it.
  link.answer('get-agent-profiles', [made, row(), CUSTOM]);
  await screen.press('space', 'space');
  assert.deepEqual(changes(link), [
    ['made', { callable: false }],
    ['made', { callable: true }],
  ]);
});

test('a search stays while a mark is switched, and across the editor', async () => {
  const { screen, link } = await page();
  await screen.press('/');
  await screen.type('custom');
  await screen.press('return');
  assert.match(await screen.frame(), /1 shown\./);
  await screen.press('space');
  assert.deepEqual(changes(link), [['a4', { callable: true }]]);
  await screen.press('return');
  await answer(screen, 'instructions');
  await screen.press('escape');
  const frame = await screen.frame();
  assert.match(frame, /1 shown\./);
  assert.match(frame, /Search /);
});

test('a narrows to those made by the user, changed, or of an area, and / searches the areas too', async () => {
  const { screen } = await page();
  await screen.press('a');
  await answer(screen, null);
  await screen.press('a');
  await answer(screen, 'own');
  assert.match(await screen.frame(), /Made by you · 1 shown\./);
  await screen.press('a');
  await answer(screen, 'changed');
  assert.match(await screen.frame(), /Changed by you · 1 shown\./);
  await screen.press('a');
  await answer(screen, 'finance');
  assert.match(await screen.frame(), /Finance · 1 shown\./);
  await screen.press('a');
  await answer(screen, '');
  await screen.press('/');
  await screen.type('engineering');
  const frame = await screen.frame();
  assert.match(frame, /Custom/);
  assert.ok(!frame.includes('Reviewer'));
});

test('with none shown there is no mark to switch', async () => {
  const { screen } = await page({ 'get-changed-agents': [] });
  await screen.press('a');
  await answer(screen, 'changed');
  assert.match(await screen.frame(), /No agent matches your search\./);
  assert.ok(!screen.hints().some((hint) => hint.label === 'callable'));
});

test('the menu offers what each agent takes, and opens its page or the ready one', async () => {
  const { screen } = await page();
  await screen.press('return');
  assert.deepEqual(choices(screen), ['words', 'instructions', 'page', 'share']);
  await answer(screen, 'share');
  assert.deepEqual(screen.place(), { viewId: 'agents.share', target: { focusOn: { what: 'agent', id: 'a1', name: 'Reviewer' } } });
  await screen.press('return');
  await answer(screen, 'page');
  assert.deepEqual(screen.place(), { viewId: 'agents.page', target: { focusOn: { id: 'a1' } } });
  await screen.press('down', 'return');
  assert.deepEqual(choices(screen), ['words', 'instructions', 'usual', 'page', 'share', 'restore']);
  await answer(screen, null);
  await screen.press('down', 'return');
  assert.deepEqual(choices(screen), ['words', 'instructions', 'page']);
  await answer(screen, 'page');
  assert.deepEqual(screen.place(), { viewId: 'agents.catalog', target: { focusOn: { id: 'financial-analyst' } } });
});

test('name and description are asked one after the other, and leaving one saves nothing', async () => {
  const { screen, link } = await page();
  for (const replies of [[null], [' '], ['New', null]]) {
    await screen.press('return');
    await answer(screen, 'words');
    for (const reply of replies) await answer(screen, reply);
  }
  assert.equal(changes(link).length, 0);
  await screen.press('return');
  await answer(screen, 'words');
  await answer(screen, ' New ');
  await answer(screen, 'Why');
  assert.deepEqual(changes(link), [['a1', { name: 'New', role: 'Why' }]]);
});

test('the instructions are written in the whole view and saved with ctrl+s', async () => {
  const { screen, link } = await page();
  await screen.press('return');
  await answer(screen, 'instructions');
  assert.match(await screen.frame(), /Instruction text of Reviewer/);
  await screen.type(' Twice.');
  await screen.press('ctrl+s');
  assert.match(String(fieldsOf(at(changes(link), 0)[1])['instructions']), /Twice\./);
  assert.match(await screen.frame(), /3 shown\./);
});

test('leaving the instructions unsaved asks first; a ready agent shows those of the catalog', async () => {
  const { screen } = await page();
  await screen.press('down', 'down', 'return');
  await answer(screen, 'instructions');
  assert.match(await screen.frame(), /As shipped\./);
  await screen.type(' More.');
  await screen.press('escape');
  assert.ok(titleOfDialog(screen));
  await answer(screen, true);
  assert.match(await screen.frame(), /3 shown\./);
});

test('an agent that is gone has no instructions to write', async () => {
  const { screen } = await page({}, { 'get-agent-profile': null });
  await screen.press('return');
  await answer(screen, 'instructions');
  assert.equal(notice(screen), 'That agent is no longer there.');
});

test('the instructions of the catalog are put back, and a changed agent restored, each after a yes', async () => {
  const { screen, link } = await page();
  await screen.press('down', 'return');
  await answer(screen, 'usual');
  await answer(screen, false);
  await screen.press('return');
  await answer(screen, 'usual');
  await answer(screen, true);
  assert.deepEqual(changes(link), [['a4', { instructions: 'As shipped.' }]]);
  await screen.press('return');
  await answer(screen, 'restore');
  assert.equal(titleOfDialog(screen), 'Restore Custom?');
  await answer(screen, false);
  await screen.press('return');
  await answer(screen, 'restore');
  await answer(screen, true);
  assert.deepEqual(link.callsOf('restore-default-agent'), [['a4']]);
});

test('[ and ] change section', async () => {
  const { screen, link } = await page();
  link.answer('get-repository-agents', []);
  await screen.press(']');
  assert.match(await screen.frame(), /None of your repositories has such a folder/);
  await screen.press(']');
  assert.match(await screen.frame(), /Squads as JSON/);
  await screen.press(']');
  assert.match(await screen.frame(), /Interface squad/);
  await screen.press('[');
  assert.match(await screen.frame(), /Agents as JSON/);
  await screen.click('Agents');
  await shifted(screen, 'a');
  assert.match(await screen.frame(), /shown\./);
});
