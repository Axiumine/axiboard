// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The pages under Management: the caches, the runners, the deployments and a workflow file.
import type { Cache, Deployment, Runner } from '@axiboard/shared/remote/dto-actions';
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import type { ReactNode } from 'react';
import { isRecord } from '../../../src/ui/record';
import { Caches } from '../../../src/views/github/actions-caches';
import { Deployments } from '../../../src/views/github/actions-deployments';
import { Runners, WorkflowFile } from '../../../src/views/github/actions-manage';
import { createFakeLink, type Answers, type FakeLink } from '../../support/fake-link';
import { REF } from '../../support/forges';
import { asked, choose, confirm, copies, hides, isAsking, mount, notices, pickId, shows, titles, write } from './drive';
import { repoInfo, SITE } from './fixtures';

const DONE_EDIT = { ok: true, kind: 'x', message: 'Done' };

async function page(t: TestContext, node: ReactNode, answers: Answers): Promise<{ screen: Awaited<ReturnType<typeof mount>>; link: FakeLink }> {
  const link = createFakeLink({ 'edit-actions': DONE_EDIT, ...answers });
  return { screen: await mount(t, node, link), link };
}

const cache = (over: Partial<Cache> = {}): Cache => ({ id: 1, key: 'npm-linux', ref: 'refs/heads/main', version: 'v', size: 1024, createdAt: null, lastAccessedAt: '2026-01-02T10:00:00Z', ...over });

const cachesOf = (total: number, usage: { count: number; size: number } | null) => (_project: unknown, _folder: unknown, params: unknown) => ({
  ok: true,
  caches: [cache(), cache({ id: 2, key: 'cargo', lastAccessedAt: null })],
  total,
  page: isRecord(params) ? Number(params['page']) : 1,
  perPage: 100,
  usage,
});

test('the caches are sorted, paged, read again and deleted', async (t) => {
  const { screen, link } = await page(t, <Caches repo={REF} focused />, { 'get-actions-caches': cachesOf(150, { count: 2, size: 2048 }) });
  const last = () => link.callsOf('get-actions-caches').at(-1)?.[2];
  await shows(screen, 'Caches (enter deletes one)', 'Newest/largest first', '2 caches · 2 KB in all · Page 1 of 2', 'npm-linux', 'cargo', 'main', 'used');
  await screen.press('s');
  assert.equal(asked(screen, 'pick').initial, 'last_accessed_at');
  await choose(screen, 'Size');
  assert.deepEqual(last(), { sort: 'size_in_bytes', direction: 'desc', page: 1 });
  await screen.press('s');
  await pickId(screen, null);
  await screen.press('[', ']');
  assert.deepEqual(last(), { sort: 'size_in_bytes', direction: 'desc', page: 2 });
  await screen.press(']', '[');
  assert.deepEqual(last(), { sort: 'size_in_bytes', direction: 'desc', page: 1 });
  const read = link.callsOf('get-actions-caches').length;
  await screen.press('r');
  assert.equal(link.callsOf('get-actions-caches').length, read + 1);
  await screen.press('return');
  assert.equal(asked(screen, 'confirm').text, 'npm-linux\n\nThe next run that needs it builds it again.');
  await confirm(screen);
  assert.deepEqual(link.callsOf('edit-actions')[0]?.[2], { kind: 'delete-cache', cacheId: 1 });
});

test('the caches are filtered by the start of their key and by branch, and sorted either way', async (t) => {
  const { screen, link } = await page(t, <Caches repo={REF} focused />, { 'get-actions-caches': cachesOf(1, null) });
  const last = () => link.callsOf('get-actions-caches').at(-1)?.[2];
  await screen.press('d');
  assert.deepEqual(last(), { sort: 'last_accessed_at', direction: 'asc', page: 1 });
  await shows(screen, 'Oldest/smallest first');
  await screen.press('d', 'f');
  await write(screen, ' npm ');
  assert.deepEqual(last(), { sort: 'last_accessed_at', direction: 'desc', page: 1, key: 'npm' });
  await screen.press('b');
  await write(screen, 'main');
  assert.deepEqual(last(), { sort: 'last_accessed_at', direction: 'desc', page: 1, key: 'npm', ref: 'refs/heads/main' });
  await shows(screen, 'Key: npm · Branch: main · Newest/largest first');
  await screen.press('f');
  await write(screen, null);
  await screen.press('b');
  await write(screen, '');
  assert.deepEqual(last(), { sort: 'last_accessed_at', direction: 'desc', page: 1, key: 'npm' });
});

test('a filter that finds no cache says so', async (t) => {
  const { screen } = await page(t, <Caches repo={REF} focused />, { 'get-actions-caches': { ok: true, caches: [], total: 0, page: 1, perPage: 100, usage: null } });
  await screen.press('b');
  await write(screen, 'dev');
  await shows(screen, 'No caches match.');
});

test('the caches are counted when GitHub says no usage, and none is said', async (t) => {
  const counted = await page(t, <Caches repo={REF} focused />, { 'get-actions-caches': cachesOf(1, null) });
  await shows(counted.screen, '1 cache');
  const none = await page(t, <Caches repo={REF} focused />, { 'get-actions-caches': { ok: true, caches: [], total: 0, page: 1, perPage: 100, usage: null } });
  await shows(none.screen, 'This repository has no caches.');
  const failed = await page(t, <Caches repo={REF} focused />, { 'get-actions-caches': { ok: false } });
  await shows(failed.screen, 'Error: The caches could not be read.');
});

const runner = (over: Partial<Runner> = {}): Runner => ({
  id: 3,
  name: 'box-one',
  os: 'Linux',
  status: 'idle',
  busy: false,
  ephemeral: true,
  labels: [
    { name: 'self-hosted', custom: false },
    { name: 'gpu', custom: true },
  ],
  ...over,
});

const runnersOf = (admin: boolean) => ({ ok: true, admin, runners: [runner(), runner({ id: 4, name: 'box-two', status: 'offline', ephemeral: false })], total: 2, repo: repoInfo() });

test('a runner gets other labels or is removed', async (t) => {
  const { screen, link } = await page(t, <Runners repo={REF} focused />, { 'get-actions-runners': runnersOf(true) });
  await shows(screen, 'box-one', 'Idle', 'ephemeral', 'box-two', 'Offline', 'self-hosted, gpu');
  await screen.press('return');
  await choose(screen, 'Edit labels…');
  assert.equal(asked(screen, 'prompt').initial, 'gpu');
  await write(screen, ' fast, ,big ');
  await screen.press('return');
  await choose(screen, 'Edit labels…');
  await write(screen, null);
  await screen.press('return');
  await choose(screen, 'Remove runner');
  await confirm(screen);
  assert.deepEqual(
    link.callsOf('edit-actions').map((call) => call[2]),
    [
      { kind: 'runner-labels', runnerId: 3, labels: ['fast', 'big'] },
      { kind: 'runner-remove', runnerId: 3 },
    ],
  );
  const read = link.callsOf('get-actions-runners').length;
  await screen.press('r');
  assert.equal(link.callsOf('get-actions-runners').length, read + 1);
});

test('who does not administer the repository only sees its runners', async (t) => {
  const { screen } = await page(t, <Runners repo={REF} focused />, { 'get-actions-runners': runnersOf(false) });
  await screen.press('return');
  assert.equal(isAsking(screen), false);
});

const deployed = (over: Partial<Deployment> = {}): Deployment => ({
  id: 1,
  environment: 'production',
  state: 'active',
  ref: 'main',
  sha: 'abcdef1234567890',
  creator: 'ann',
  createdAt: null,
  status: 'success',
  logUrl: `${SITE}/log`,
  environmentUrl: `${SITE}/live`,
  actions: null,
  ...over,
});

const DEPLOYMENTS = {
  ok: true,
  environments: [
    { id: 1, name: 'production', active: deployed() },
    { id: 2, name: 'staging', active: null },
  ],
  deployments: [deployed({ actions: { runId: 11, jobId: null } }), deployed({ id: 2 }), deployed({ id: 3, state: 'inactive', status: 'inactive', environmentUrl: '' })],
  totalCount: 3,
  hasNextPage: true,
  endCursor: null,
};

test('a deployment opens its run or gives its address, one environment at a time', async (t) => {
  const runs: number[] = [];
  const { screen, link } = await page(t, <Deployments repo={REF} focused onRun={(runId) => runs.push(runId)} onJob={() => undefined} />, { 'get-actions-deployments': DEPLOYMENTS });
  const copied = copies(t, screen);
  const last = () => link.callsOf('get-actions-deployments').at(-1)?.[2];
  await shows(screen, 'Deployments · All environments · 3 deployments', 'Active deployments', 'Deployment history', 'production main', 'Inactive', 'm loads older deployments.');
  assert.deepEqual(last(), { maxAge: 60_000 });
  await screen.press('return', 'down', 'return');
  assert.deepEqual(titles(screen), ['View logs', 'Open: copy the address']);
  await choose(screen, 'View logs');
  await screen.press('down', 'return');
  await choose(screen, 'Open: copy the address');
  await screen.press('down', 'return');
  assert.deepEqual(runs, [11]);
  assert.deepEqual(copied, [`${SITE}/live`, `${SITE}/live`, `${SITE}/log`]);
  await screen.press('e');
  assert.deepEqual(titles(screen), ['All environments', 'production', 'staging']);
  await choose(screen, 'production');
  await shows(screen, 'Deployments · production');
  assert.deepEqual(last(), { environment: 'production' });
  await screen.press('e');
  await pickId(screen, null);
  await screen.press('e');
  await choose(screen, 'All environments');
  assert.deepEqual(last(), {});
  const read = link.callsOf('get-actions-deployments').length;
  await screen.press('r');
  assert.equal(link.callsOf('get-actions-deployments').length, read + 1);
});

test('older deployments are loaded, each once, kept while the first are read again, and dropped by r', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const older = { ...DEPLOYMENTS, deployments: [deployed({ id: 3 }), deployed({ id: 4, ref: 'older' })], hasNextPage: false };
  const answer = (_project: unknown, _folder: unknown, params: unknown) => (isRecord(params) && params['after'] ? older : { ...DEPLOYMENTS, endCursor: 'next' });
  const { screen, link } = await page(t, <Deployments repo={REF} focused onRun={() => undefined} onJob={() => undefined} />, { 'get-actions-deployments': answer });
  await screen.press('m');
  await shows(screen, 'production older');
  await hides(screen, 'm loads older deployments.');
  assert.deepEqual(link.callsOf('get-actions-deployments').at(-1)?.[2], { after: 'next' });
  await screen.run(() => t.mock.timers.tick(30_000));
  await shows(screen, 'production older');
  assert.equal(link.callsOf('get-actions-deployments').length, 3);
  await screen.press('r');
  await hides(screen, 'production older');
});

test('an active deployment with no address opens its run, or gives its log', async (t) => {
  const runs: number[] = [];
  const environments = [
    { id: 1, name: 'production', active: deployed({ environmentUrl: '', actions: { runId: 12, jobId: null } }) },
    { id: 2, name: 'staging', active: deployed({ id: 5, ref: '', environmentUrl: '' }) },
  ];
  const { screen } = await page(t, <Deployments repo={REF} focused onRun={(runId) => runs.push(runId)} onJob={() => undefined} />, { 'get-actions-deployments': { ...DEPLOYMENTS, environments, deployments: [] } });
  const copied = copies(t, screen);
  await shows(screen, 'abcdef1');
  await screen.press('return', 'down', 'return');
  assert.deepEqual(runs, [12]);
  assert.deepEqual(copied, [`${SITE}/log`]);
});

test('a deployment made by a job opens that job; one with nothing but its address copies it', async (t) => {
  const jobs: number[] = [];
  const deployments = [deployed({ id: 7, actions: { runId: 11, jobId: 31 }, environmentUrl: '' }), deployed({ id: 6, logUrl: '' })];
  const { screen } = await page(t, <Deployments repo={REF} focused onRun={() => undefined} onJob={(jobId) => jobs.push(jobId)} />, { 'get-actions-deployments': { ...DEPLOYMENTS, environments: [], deployments } });
  const copied = copies(t, screen);
  await shows(screen, 'Deployment history');
  await screen.press('return', 'down', 'return');
  assert.deepEqual(jobs, [31]);
  assert.deepEqual(copied, [`${SITE}/live`]);
});

test('before the deployments are read there is no environment to name', async (t) => {
  const { screen } = await page(t, <Deployments repo={REF} focused onRun={() => undefined} onJob={() => undefined} />, { 'get-actions-deployments': () => new Promise(() => undefined) });
  await screen.press('e');
  assert.deepEqual(titles(screen), ['All environments']);
});

test('with no deployment anywhere none is said', async (t) => {
  const { screen } = await page(t, <Deployments repo={REF} focused onRun={() => undefined} onJob={() => undefined} />, { 'get-actions-deployments': { ...DEPLOYMENTS, environments: [], deployments: [], hasNextPage: false } });
  await shows(screen, 'No deployments.');
  await hides(screen, 'older deployments');
});

test('older deployments that cannot be read are said', async (t) => {
  const answer = (_project: unknown, _folder: unknown, params: unknown) => (isRecord(params) && params['after'] ? { ok: false, error: 'No more' } : { ...DEPLOYMENTS, endCursor: 'next' });
  const { screen } = await page(t, <Deployments repo={REF} focused onRun={() => undefined} onJob={() => undefined} />, { 'get-actions-deployments': answer });
  const said = notices(t, screen);
  await screen.press('m');
  assert.equal(said.at(-1), 'No more');
});

const FILE_PATH = '.github/workflows/ci.yml';

async function file(t: TestContext, answer: unknown) {
  return page(t, <WorkflowFile repo={REF} path={FILE_PATH} gitRef="main" focused />, { 'get-actions-workflow-file': answer });
}

test('a workflow file shows, with what YAML says of it when it cannot read it', async (t) => {
  const read = await file(t, { ok: true, path: FILE_PATH, ref: 'main', text: 'name: CI' });
  await shows(read.screen, `Workflow file · ${FILE_PATH}`, 'name: CI');
  assert.deepEqual(read.link.callsOf('get-actions-workflow-file')[0]?.[2], { path: FILE_PATH, ref: 'main' });
  const broken = await file(t, { ok: true, path: FILE_PATH, ref: 'main', text: 'name: [', error: 'The sequence does not end' });
  await shows(broken.screen, 'The sequence does not end', 'name: [');
});

test('a workflow file that cannot be read says why', async (t) => {
  const gone = await file(t, { ok: false, error: 'It is gone' });
  await shows(gone.screen, 'Error: It is gone');
  const silent = await file(t, { ok: false });
  await shows(silent.screen, 'Error: The workflow file could not be read.');
});
