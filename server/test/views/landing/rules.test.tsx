// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The reviews a project asks before landing, and the agents picked for its roles.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { VIEWS } from '../../../src/views/landing/index';
import { agentChoices, agentName } from '../../../src/views/landing/names';
import { pickReviewer, pickRole } from '../../../src/views/landing/roles';
import { engine, row } from '../agents/fixtures';
import { harness } from '../../support/forges';
import { answer, notice, titleOfDialog } from '../screen';
import { viewIn } from '../support/pick';
import { renderView } from '../support/screens';

const AGENTS = [row(), row({ id: 'a2', name: 'Guard' }), row({ id: 'a3', name: 'Old one', status: 'archived' })];
const RULES = [
  { pattern: '', profileId: 'a1' },
  { pattern: 'src/api/**', profileId: 'a3' },
];

async function view(rules: readonly unknown[] = RULES, agents = AGENTS) {
  const link = engine({ 'get-agent-profiles': agents }, { 'get-agent-landing-settings': { rules, roles: {} }, 'set-agent-landing-rules': { ok: true } });
  const screen = await renderView(viewIn(VIEWS, 'landing.rules'), { projectId: 'p1' }, link, { width: 120, height: 30 });
  const saved = (): unknown[] => link.callsOf('set-agent-landing-rules').map((params) => params[1]);
  return { link, screen, saved };
}

test('the rules say who reviews every change and which paths, with an agent that cannot review marked', async () => {
  const { screen } = await view();
  const frame = await screen.frame();
  for (const words of [/Before landing: review by/, /Reviewer of every change: Reviewer/, /src\/api\/\*\* › Old one \(cannot start\)/, /Add a reviewer for paths/]) assert.match(frame, words);
});

test('the reviewer of every change is picked or taken away, and saved as it is', async () => {
  const { screen, saved } = await view();
  for (const picked of [null, 'a2', '']) {
    await screen.press('return');
    await answer(screen, picked);
  }
  assert.deepEqual(saved(), [[RULES[1], { pattern: '', profileId: 'a2' }], [RULES[1]]]);
});

test('a reviewer of paths is added with its glob', async () => {
  const { screen, saved } = await view([]);
  await screen.press('down', 'return');
  await answer(screen, '  ');
  await screen.press('return');
  await answer(screen, 'docs/**');
  await answer(screen, null);
  await screen.press('return');
  await answer(screen, ' docs/** ');
  await answer(screen, 'a2');
  assert.deepEqual(saved(), [[{ pattern: 'docs/**', profileId: 'a2' }]]);
});

test('a rule of paths is removed after a yes, and what is refused is said', async () => {
  const { screen, saved, link } = await view();
  await screen.press('down', 'return', 'x');
  assert.equal(titleOfDialog(screen), 'Remove this rule?');
  await answer(screen, false);
  await screen.press('x');
  await answer(screen, true);
  assert.deepEqual(saved(), [[RULES[0]]]);
  link.answer('set-agent-landing-rules', { error: 'Too many rules.' });
  await screen.press('x');
  await answer(screen, true);
  assert.equal(notice(screen), 'Too many rules.');
});

test('with no agent that can review it says so', async () => {
  const { screen } = await view([], []);
  assert.match(await screen.frame(), /No agent can review yet/);
});

test('a project that is gone is said, not drawn as one with no rule', async () => {
  const link = engine({ 'get-agent-profiles': AGENTS }, { 'get-agent-landing-settings': { error: 'There is no such project.' } });
  const screen = await renderView(viewIn(VIEWS, 'landing.rules'), { projectId: 'p1' }, link, { width: 120, height: 30 });
  assert.match(await screen.frame(), /There is no such project\./);
});

test('a name says what is wrong with its agent, and the saved one stays a choice', () => {
  assert.equal(agentName(AGENTS, 'gone'), 'an agent that is gone');
  assert.deepEqual(
    agentChoices(AGENTS, 'a3', 'Nobody').map(({ id, title }) => [id, title]),
    [
      ['', 'Nobody'],
      ['a3', 'Old one (cannot start)'],
      ['a1', 'Reviewer'],
      ['a2', 'Guard'],
    ],
  );
});

const role = { projectId: 'p1', role: 'fixer', title: 'Fixer › Agent', none: 'A plain session' };

const roles = (agents: readonly unknown[], said: readonly (string | null)[], saved: Record<string, string> = {}) => harness({ 'get-agent-landing-settings': { rules: [], roles: saved }, 'set-agent-project-role': { ok: true } }, said, { computer: { 'get-agent-profiles': agents } });

test('an agent is given a role, or it is taken back, and left as it was when nothing is picked', async () => {
  const h = roles(AGENTS, ['a2', '', null], { fixer: 'a1' });
  await pickRole(h, role);
  await pickRole(h, role);
  await pickRole(h, role);
  assert.equal(h.asked[0]?.initial, 'a1');
  assert.deepEqual(h.link.callsOf('set-agent-project-role'), [
    ['p1', 'fixer', 'a2'],
    ['p1', 'fixer', null],
  ]);
  assert.deepEqual(
    h.notices.map((one) => one.text),
    ['Fixer › Agent: Guard', 'Fixer › Agent: A plain session'],
  );
});

test('with no agent that can start there is nothing to pick', async () => {
  const h = roles([], []);
  await pickRole(h, role);
  assert.equal(h.asked.length, 0);
  assert.match(h.notices[0]?.text ?? '', /No agent can start a session yet/);
});

test('an agent is added to one reviewer of the factory', async () => {
  const h = roles(AGENTS, ['security', 'a2', null]);
  await pickReviewer(h, 'p1');
  await pickReviewer(h, 'p1');
  assert.equal(h.asked[1]?.title, 'Security review: add agent');
  assert.deepEqual(h.link.callsOf('set-agent-project-role'), [['p1', 'factory:security', 'a2']]);
  const none = roles([], []);
  await pickReviewer(none, 'p1');
  assert.equal(none.asked.length, 0);
});
