// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Run workflow" with its inputs, and the review of the deployments a run waits for.
import type { DispatchField } from '@axiboard/shared/remote/dto-actions';
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { isRecord } from '../../../src/ui/record';
import { unsavedOf } from '../../../src/ui/unsaved';
import { Dispatch, reviewDeployments } from '../../../src/views/github/actions-forms';
import { createFakeLink, type Answers } from '../../support/fake-link';
import { harness, REF, type Said, whileSending } from '../../support/forges';
import { choose, mount, notices, pickId, shows, titles, write } from './drive';
import { deployment, DONE, runAnswer, workflow } from './fixtures';

const field = (over: Partial<DispatchField> & Pick<DispatchField, 'name' | 'type'>): DispatchField => ({ description: '', required: false, default: '', options: [], ...over });

const FIELDS = [
  field({ name: 'version', type: 'string', required: true, description: 'The version to release' }),
  field({ name: 'dry', type: 'boolean', default: 'true' }),
  field({ name: 'level', type: 'choice', options: ['patch', 'minor'] }),
  field({ name: 'channel', type: 'choice', default: 'beta', options: ['stable', 'beta'] }),
  field({ name: 'target', type: 'environment' }),
  field({ name: 'count', type: 'number', default: '2' }),
];

interface Form {
  readonly fields?: DispatchField[];
  readonly environments?: string[];
  readonly available?: boolean;
  readonly canWrite?: boolean;
  readonly reason?: string;
}

const formOf =
  ({ fields = FIELDS, environments = ['production'], available = true, canWrite = true, reason = '' }: Form = {}) =>
  (_project: unknown, _folder: unknown, params: unknown) => ({
    ok: true,
    workflow: workflow(),
    ref: isRecord(params) && typeof params['ref'] === 'string' ? params['ref'] : 'main',
    defaultBranch: 'main',
    canWrite,
    fields,
    environments,
    events: ['workflow_dispatch'],
    schedule: [],
    available,
    reason,
  });

const answers = (over: Answers = {}): Answers => ({
  'get-actions-dispatch-form': formOf(),
  'get-actions-refs': { ok: true, defaultBranch: 'main', branches: ['main', 'dev'], tags: ['v1'] },
  'edit-actions': { ok: true, kind: 'dispatch', message: 'Done' },
  ...over,
});

async function page(t: TestContext, given: Answers = answers()) {
  let done = 0;
  const link = createFakeLink(given);
  const onDone = (): void => {
    done += 1;
  };
  const screen = await mount(t, <Dispatch repo={REF} workflow={workflow()} focused onDone={onDone} />, link);
  return { screen, link, done: () => done };
}

test('the inputs of the workflow are sent once they are right', async (t) => {
  const { screen, link, done } = await page(t);
  await shows(screen, 'Run CI', 'Use workflow from: main (ctrl+f changes it)', 'version *', 'The version to release', 'patch', 'beta', 'production');
  const said = notices(t, screen);
  await screen.press('ctrl+s');
  assert.equal(said.at(-1), 'Some inputs need a look.');
  assert.equal(link.callsOf('edit-actions').length, 0);
  await screen.type('1.2.3');
  assert.deepEqual(unsavedOf(screen.hosts.unsaved), [`the inputs of ${workflow().name}`]);
  await screen.press('ctrl+s');
  assert.deepEqual(unsavedOf(screen.hosts.unsaved), []);
  assert.deepEqual(link.callsOf('edit-actions')[0]?.[2], {
    kind: 'dispatch',
    workflowId: 5,
    ref: 'main',
    inputs: { version: '1.2.3', dry: 'true', level: 'patch', channel: 'beta', target: 'production', count: '2' },
  });
  assert.equal(done(), 1);
});

test('a refused run stays on the form', async (t) => {
  const { screen, done } = await page(t, answers({ 'get-actions-dispatch-form': formOf({ fields: [field({ name: 'target', type: 'environment' })], environments: [] }), 'edit-actions': { ok: false, error: 'Refused' } }));
  const said = notices(t, screen);
  await screen.press('ctrl+s');
  assert.equal(said.at(-1), 'Refused');
  assert.equal(done(), 0);
});

test('a workflow with no inputs says so and runs', async (t) => {
  const { screen, done } = await page(t, answers({ 'get-actions-dispatch-form': formOf({ fields: [] }) }));
  await shows(screen, 'This workflow takes no inputs.');
  await screen.press('ctrl+s');
  assert.equal(done(), 1);
});

test('a workflow that cannot be run says why', async (t) => {
  const unavailable = await page(t, answers({ 'get-actions-dispatch-form': formOf({ available: false, reason: 'It has no manual trigger.' }) }));
  await shows(unavailable.screen, 'It has no manual trigger.');
  const reader = await page(t, answers({ 'get-actions-dispatch-form': formOf({ canWrite: false }) }));
  await shows(reader.screen, 'This workflow cannot be run from here.');
});

test('ctrl+f chooses the branch or tag the form is read at', async (t) => {
  const { screen, link } = await page(t);
  await screen.press('ctrl+f');
  await write(screen, null);
  assert.equal(link.callsOf('get-actions-refs').length, 0);
  await screen.press('ctrl+f');
  await write(screen, ' ');
  assert.deepEqual(link.callsOf('get-actions-refs')[0]?.[2], {});
  assert.deepEqual(titles(screen), ['main', 'dev', 'v1']);
  await pickId(screen, null);
  assert.equal(link.callsOf('get-actions-dispatch-form').length, 1);
  await screen.press('ctrl+f');
  await write(screen, 'de');
  assert.deepEqual(link.callsOf('get-actions-refs').at(-1)?.[2], { query: 'de' });
  await choose(screen, 'dev');
  await shows(screen, 'Use workflow from: dev');
  assert.deepEqual(link.callsOf('get-actions-dispatch-form').at(-1)?.[2], { workflowId: 5, ref: 'dev' });
});

test('what was filled in is asked about before another branch takes its form', async (t) => {
  const { screen, link } = await page(t);
  await screen.type('1.2.3');
  await screen.press('ctrl+f');
  await write(screen, '');
  await choose(screen, 'dev');
  assert.equal(unsavedOf(screen.hosts.unsaved).length, 1);
  assert.equal(link.callsOf('get-actions-dispatch-form').length, 1);
});

test('branches that cannot be read are said', async (t) => {
  const { screen } = await page(t, answers({ 'get-actions-refs': { ok: false } }));
  const said = notices(t, screen);
  await screen.press('ctrl+f');
  await write(screen, '');
  assert.equal(said.at(-1), 'Error: The branches could not be read.');
});

async function review(said: readonly Said[], over = runAnswer({ pendingDeployments: [deployment(true)] })) {
  const h = harness(answers(), said);
  const done = await reviewDeployments(h, over);
  return { ...h, done, params: h.link.callsOf('edit-actions').map((call) => call[2]) };
}

test('what waits for the account is approved with a comment, or rejected without', async () => {
  const approved = await review([DONE, 'approved', 'Looks good', true]);
  assert.equal(approved.done, true);
  assert.deepEqual(approved.params, [{ kind: 'review-deployments', runId: 11, environmentIds: [7], state: 'approved', comment: 'Looks good' }]);
  const rejected = await review([DONE, 'rejected', '', true]);
  assert.deepEqual(rejected.params, [{ kind: 'review-deployments', runId: 11, environmentIds: [7], state: 'rejected' }]);
});

test('the last yes names what starts, and is the one that cannot be slipped past', async () => {
  const asked = await review([DONE, 'approved', '', false]);
  const last = asked.asked.at(-1);
  assert.equal(last?.title, 'Approve and deploy?');
  assert.deepEqual(asked.params, []);
});

test('a review that is left sends nothing', async () => {
  // Left at each question in turn: the pick, the answer, the comment (Escape), the last yes.
  for (const said of [[null], ['7', DONE], [DONE, null], [DONE, 'approved', null], [DONE, 'rejected', null], [DONE, 'approved', 'Go', false]]) {
    const left = await review(said);
    assert.equal(left.done, false);
    assert.deepEqual(left.params, []);
  }
});

test('nothing to review is said', async () => {
  const none = await review([], runAnswer({ pendingDeployments: [deployment(false), deployment(true, null)] }));
  assert.equal(none.done, false);
  assert.deepEqual(none.notices, [{ text: 'Nothing of this run waits for your review now.', kind: 'info' }]);
});

test('an environment input is typed when the repository lists no environment', async (t) => {
  const { screen, link } = await page(t, answers({ 'get-actions-dispatch-form': formOf({ fields: [field({ name: 'target', type: 'environment', required: true })], environments: [] }) }));
  await screen.type('staging');
  await screen.press('ctrl+s');
  assert.deepEqual(link.callsOf('edit-actions')[0]?.[2], { kind: 'dispatch', workflowId: 5, ref: 'main', inputs: { target: 'staging' } });
});

test('while a change is on its way a review is not asked its comment', async () => {
  const h = harness(answers(), [DONE, 'approved']);
  assert.equal(await reviewDeployments(whileSending(h), runAnswer({ pendingDeployments: [deployment(true)] })), false);
  assert.equal(h.asked.filter((one) => one.kind === 'prompt').length, 0);
});

test('a choice with no option and no default starts empty', async (t) => {
  const { screen, link } = await page(t, answers({ 'get-actions-dispatch-form': formOf({ fields: [field({ name: 'level', type: 'choice' })] }) }));
  await screen.press('ctrl+s');
  assert.deepEqual(link.callsOf('edit-actions')[0]?.[2], { kind: 'dispatch', workflowId: 5, ref: 'main', inputs: { level: '' } });
});
