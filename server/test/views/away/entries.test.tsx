// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Where the work away and the reviews before landing are reached from: the plan, the merge queue, the factory's menu and
// the merge of a pull request and of a merge request.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ProjectPlan } from '@axiboard/shared/remote/dto';
import { VIEWS as FACTORY } from '../../../src/views/factory/index';
import { mergePull } from '../../../src/views/github/pull-actions';
import { mrMenu } from '../../../src/views/gitlab/mr-actions';
import { VIEWS as QUEUE } from '../../../src/views/merge-queue/index';
import { VIEWS as PLAN } from '../../../src/views/plan/index';
import { state } from '../../support/factory-data';
import { createFakeLink } from '../../support/fake-link';
import { harness, type Said } from '../../support/forges';
import { show } from '../../support/work';
import { aPull, contextOf, HEAD_OID } from '../github/pull-fixtures';
import { byTitle, mrHead } from '../gitlab/fixtures';
import { row } from '../agents/fixtures';
import { stateOf } from '../merge-queue/fixtures';
import { viewIn } from '../support/pick';
import { renderView } from '../support/screens';

const PLANNED: ProjectPlan = {
  plan: { phases: [], done: 0, total: 0, next: null },
  todos: [{ id: 't1', line: 1, text: 'Write docs', done: false }],
  planPath: 'plan.md',
  trackerPath: 'plan-tracker.md',
  todosPath: 'todos.md',
  hasPlan: true,
  hasTracker: true,
  hasTodos: true,
  store: 'db',
};

test('h on a todo hands it over, already ticked', async () => {
  const link = createFakeLink({ 'get-project-plan': PLANNED });
  const screen = await renderView(viewIn(PLAN, 'plan.todos'), { projectId: 'p1' }, link);
  await screen.press('h');
  assert.deepEqual(screen.place(), { viewId: 'away.hand-over', target: { projectId: 'p1', focusOn: { text: 'Write docs' } } });
});

test('a computer with no night offers no hand over on a row', async () => {
  const link = createFakeLink({ 'get-project-plan': PLANNED }, { missing: ['hand-over-tonight'] });
  const screen = await renderView(viewIn(PLAN, 'plan.todos'), { projectId: 'p1' }, link);
  await screen.press('h');
  assert.equal(screen.place().viewId, 'plan.todos');
});

test('i on the merge queue picks the agent of its fixer', async () => {
  const shown = await show(QUEUE, { projectId: 'p1' }, { 'get-merge-queue': stateOf(), 'get-agent-landing-settings': { rules: [], roles: {} } });
  await shown.press('i');
  assert.match(shown.noticed(), /No agent can start a session yet/);
  assert.doesNotMatch(await shown.frame(), /Fixer › Agent/);
  const old = await show(QUEUE, { projectId: 'p1' }, { 'get-merge-queue': stateOf() }, { link: { missing: ['set-agent-project-role'] } });
  await old.press('i');
  assert.equal(old.noticed(), '');
});

test('the merge queue says who its fixer is, and i picks another', async () => {
  const answers = { 'get-merge-queue': stateOf(), 'get-agent-landing-settings': { rules: [], roles: {} }, 'set-agent-project-role': { ok: true } };
  const shown = await show(QUEUE, { projectId: 'p1' }, answers, { link: { computer: { 'get-agent-profiles': [row(), row({ id: 'a2', name: 'Guard' })] } } });
  assert.match(await shown.frame(), /Fixer › Agent: A plain session/);
  // Read again after the pick: what the computer holds, which the notice does not say.
  shown.link.answer('get-agent-landing-settings', { rules: [], roles: { fixer: 'a2' } });
  await shown.press('i');
  await shown.answer('a1');
  assert.deepEqual(shown.link.callsOf('set-agent-project-role'), [['p1', 'fixer', 'a1']]);
  assert.match(await shown.frame(), /Fixer › Agent: Guard/);
});

test('the menu of the factory adds an agent to a reviewer', async () => {
  const shown = await show(FACTORY, { projectId: 'p1', focusOn: { screen: 'settings' } }, { 'get-factory-state': state(), 'get-project-tree': { projects: [] }, 'get-agent-landing-settings': { rules: [], roles: {} } }, { height: 60 });
  await shown.press('ctrl+o');
  await shown.answer('reviewers');
  assert.match(shown.noticed(), /No agent can start a session yet/);
});

const REFUSED = { ok: false, reason: 'This project asks a review before landing.' };
const pullAnswers = (check: unknown) => ({
  'run-pull-request-action': { ok: true },
  'check-agent-landing': check,
  'get-pull-request-checks': { ok: true, headOid: HEAD_OID },
});

test('a pull request with no pass is merged only after a second yes', async () => {
  const h = harness(pullAnswers(REFUSED), ['squash', 'delete', true, false]);
  await mergePull(contextOf(h), aPull());
  assert.equal(h.asked[3]?.title, 'Merge without the review?');
  assert.equal(h.link.callsOf('run-pull-request-action').length, 0);
});

test('a pull request whose commit is not known merges the one that was read and asked about', async () => {
  const check = (asked: unknown): unknown => (JSON.stringify(asked).includes(HEAD_OID) ? { ok: true } : { ok: false, reason: 'Not known.', needsCommit: true });
  const h = harness(pullAnswers(check), ['squash', 'delete', true]);
  await mergePull(contextOf(h), aPull({ headOid: '' }));
  assert.ok(JSON.stringify(h.link.callsOf('run-pull-request-action')).includes(HEAD_OID));
});

const COMMIT = 'd'.repeat(40);

function mergeRequest(said: readonly Said[], answers: Record<string, unknown>, sha: string) {
  const h = harness({ 'edit-gitlab-merge-request': { ok: true }, ...answers }, said);
  const context = { ...h, dialogs: byTitle(h.dialogs), head: mrHead({ sha }), approvals: null };
  return { h, run: () => mrMenu(context) };
}

const edits = (h: ReturnType<typeof harness>): unknown[] => h.link.callsOf('edit-gitlab-merge-request').map((params) => params[2]);
const needsCommit = (asked: unknown): unknown => (JSON.stringify(asked).includes(COMMIT) ? { ok: true } : { ok: false, reason: 'Not known.', needsCommit: true });

test('a merge request with no pass is not merged on a no', async () => {
  const { h, run } = mergeRequest(['>Merge', '>Done', true, false], { 'check-agent-landing': REFUSED }, COMMIT);
  await run();
  assert.deepEqual(edits(h), []);
});

test('a merge request whose commit is not known reads it from the overview', async () => {
  const read = mergeRequest(['>Merge', '>Done', true], { 'check-agent-landing': needsCommit, 'get-gitlab-merge-request': { ok: true, part: 'overview', head: { sha: COMMIT } } }, '');
  await read.run();
  assert.ok(JSON.stringify(edits(read.h)).includes(COMMIT));
  const lost = mergeRequest(['>Merge', '>Done', true], { 'check-agent-landing': needsCommit, 'get-gitlab-merge-request': { ok: true, part: 'commits', commits: [] } }, '');
  await lost.run();
  assert.deepEqual(edits(lost.h), []);
  const none = mergeRequest(['>Merge', '>Done', true], { 'check-agent-landing': { ok: true } }, '');
  await none.run();
  assert.equal(edits(none.h).length, 1);
});
