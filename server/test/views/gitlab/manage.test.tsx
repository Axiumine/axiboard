// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Manage pages of the pipelines: schedules, environments, deployments and runners.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import type { PipelinePerson, PipelineSchedule, ProjectDeployment, ProjectEnvironment, ProjectRunner } from '@axiboard/shared/remote/dto-gitlab';
import { Manage, type Section } from '../../../src/views/gitlab/manage';
import { createFakeLink, type FakeLink } from '../../support/fake-link';
import { REF } from '../../support/forges';
import { createHosts, renderInShell, type Rendered } from '../../support/render-view';
import { choose, field } from './fixtures';

const ANN: PipelinePerson = { username: 'ann', name: 'Ann', avatarUrl: null, webUrl: null };

const NIGHTLY: PipelineSchedule = { id: 1, description: 'Nightly', ref: 'main', cron: '0 1 * * *', timezone: 'UTC', nextRunAt: '2026-01-02T00:00:00Z', active: true, owner: ANN, lastPipeline: { id: 4, status: 'success', webUrl: null } };
const WEEKLY: PipelineSchedule = { id: 2, description: 'Weekly', ref: 'dev', cron: '0 2 * * 1', timezone: 'UTC', nextRunAt: null, active: false, owner: null, lastPipeline: null };

const deployment = (over: Partial<ProjectDeployment> = {}): ProjectDeployment => ({ id: 1, iid: 1, status: 'success', ref: 'main', sha: 'abcdef0123456', environment: 'production', createdAt: null, updatedAt: null, user: ANN, jobId: null, jobName: null, pipelineId: null, ...over });

const ENVIRONMENTS: ProjectEnvironment[] = [
  { id: 7, name: 'production', externalUrl: 'https://app.example.com', state: 'available', tier: 'production', lastDeployment: deployment() },
  { id: 8, name: 'retired', externalUrl: null, state: 'stopped', tier: null, lastDeployment: null },
];

const RUNNERS: ProjectRunner[] = [
  { id: 5, description: '', shared: true, type: 'instance_type', paused: true, online: true, status: 'online' },
  { id: 6, description: 'mac runner', shared: false, type: 'project_type', paused: false, online: false, status: 'offline' },
];

const page = (items: readonly unknown[], nextPage: number | null = null) => ({ ok: true, section: 'schedules', items, page: 1, nextPage });

interface Shown {
  readonly screen: Rendered;
  readonly link: FakeLink;
  /** What the page asked to show over it. */
  readonly opened: string[];
  readonly sent: () => unknown[];
}

async function show(t: TestContext, section: Section, answer: unknown): Promise<Shown> {
  const link = createFakeLink({ 'get-gitlab-pipelines-manage': answer, 'edit-gitlab-pipelines': { ok: true } });
  const opened: string[] = [];
  const screen = await renderInShell(<Manage repo={REF} section={section} focused onPipeline={(id) => opened.push(`pipeline ${id}`)} onJob={(id) => opened.push(`job ${id}`)} />, createHosts(link, 'gitlab.pipelines', {}), { width: 160, height: 30 });
  t.after(() => screen.destroy());
  return { screen, link, opened, sent: () => link.callsOf('edit-gitlab-pipelines').map((params) => params[2]) };
}

/** Opens the menu of the row under the cursor and takes the entry at `at`. */
async function action(screen: Rendered, at: number): Promise<void> {
  await screen.press('return');
  await choose(screen, at);
}

test('schedules show their time and state, and m reads the next page', async (t) => {
  let next: number | null = 2;
  const { screen, link } = await show(t, 'schedules', (_project: unknown, _folder: unknown, params: unknown) => (field(params, 'page') === 1 ? page([NIGHTLY], next) : page([WEEKLY])));
  const frame = await screen.frame();
  for (const part of [/Schedules/, /Nightly/, /active · main · 0 1 \* \* \* · next /, /Ann · Passed/]) assert.match(frame, part);
  assert.doesNotMatch(frame, /Weekly/);
  await screen.press('m');
  const both = await screen.frame();
  assert.match(both, /inactive · dev · 0 2 \* \* 1/);
  // The next page alone is read.
  const pages = (): unknown[] => link.callsOf('get-gitlab-pipelines-manage').map((params) => field(params[2], 'page'));
  assert.deepEqual(pages(), [1, 2]);
  await screen.press('r');
  assert.deepEqual(pages(), [1, 2, 1, 2]);
  next = null;
  await screen.press('r');
  assert.doesNotMatch(await screen.frame(), /Weekly/);
});

test('a schedule is run, taken over, and deleted after a yes', async (t) => {
  const { screen, sent } = await show(t, 'schedules', page([NIGHTLY]));
  await action(screen, 0);
  await action(screen, 2);
  await action(screen, 3);
  assert.match(await screen.frame(), /Delete the schedule "Nightly"\? Its pipelines stay\./);
  await screen.press('n');
  await action(screen, 3);
  await screen.press('y');
  assert.deepEqual(sent(), [
    { kind: 'schedule-run', scheduleId: 1 },
    { kind: 'schedule-take-ownership', scheduleId: 1 },
    { kind: 'schedule-delete', scheduleId: 1 },
  ]);
});

test('a schedule is edited, and n makes a new one', async (t) => {
  const { screen, sent } = await show(t, 'schedules', page([NIGHTLY]));
  await action(screen, 1);
  assert.match(await screen.frame(), /Edit schedule/);
  await screen.press('return', 'return', 'return', 'return', 'return');
  await screen.press('n');
  assert.match(await screen.frame(), /New schedule/);
  await screen.type('Weekly');
  await screen.press('return');
  await screen.type('main');
  await screen.press('return', 'return', 'return', 'return');
  assert.deepEqual(sent(), [
    { kind: 'schedule-edit', scheduleId: 1, description: 'Nightly', ref: 'main', cron: '0 1 * * *', timezone: 'UTC', active: true },
    { kind: 'schedule-create', description: 'Weekly', ref: 'main', cron: '0 1 * * *', timezone: 'UTC', active: true },
  ]);
});

test('an environment is opened by its address, or stopped after a yes', async (t) => {
  const { screen, sent } = await show(t, 'environments', page(ENVIRONMENTS));
  const frame = await screen.frame();
  assert.match(frame, /available · production · main/);
  assert.match(frame, /retired/);
  await action(screen, 0);
  assert.match(await screen.frame(), /Sent to the clipboard|cannot copy/);
  await action(screen, 1);
  assert.match(await screen.frame(), /Stop the environment "production"\?/);
  await screen.press('n');
  await action(screen, 1);
  await screen.press('y');
  assert.deepEqual(sent(), [{ kind: 'environment-stop', environmentId: 7 }]);
  await screen.press('down', 'return');
  const none = await screen.frame();
  assert.doesNotMatch(none, /copy its address/);
  assert.doesNotMatch(none, /Stop$/m);
  assert.match(none, /Nothing matches/);
});

test('deployments and runners are read only', async (t) => {
  const deployments = await show(t, 'deployments', page([deployment(), deployment({ id: 2, user: null, environment: 'staging' })]));
  const listed = await deployments.screen.frame();
  assert.match(listed, /production main/);
  assert.match(listed, /Passed · abcdef01 · Ann/);
  assert.match(listed, /staging main/);
  await deployments.screen.press('return');
  assert.equal(deployments.screen.hosts.dialogs.asked.get().length, 0);
  const runners = await show(t, 'runners', page(RUNNERS));
  const frame = await runners.screen.frame();
  for (const part of [/● Runner 5/, /online · instance_type · shared · paused/, /○ mac runner/, /offline · project_type/]) assert.match(frame, part);
  await runners.screen.press('return', 'n', 'm');
  assert.equal(runners.screen.hosts.dialogs.asked.get().length, 0);
  assert.equal(runners.link.callsOf('get-gitlab-pipelines-manage').length, 1);
});

test('an empty section says so', async (t) => {
  const { screen } = await show(t, 'environments', page([]));
  assert.match(await screen.frame(), /There are no environments here\./);
});

test('a schedule that is off is not run, and one that ran opens its pipeline', async (t) => {
  const off = await show(t, 'schedules', page([WEEKLY]));
  await off.screen.press('return');
  const menu = await off.screen.frame();
  assert.match(menu, /Take ownership/);
  assert.doesNotMatch(menu, /Run now|Open pipeline/);
  const on = await show(t, 'schedules', page([NIGHTLY]));
  await action(on.screen, 4);
  assert.deepEqual(on.opened, ['pipeline 4']);
});

test('environments are filtered by state, and deployments by environment', async (t) => {
  const environments = await show(t, 'environments', page(ENVIRONMENTS));
  const last = (shown: Shown) => shown.link.callsOf('get-gitlab-pipelines-manage').at(-1)?.[2];
  assert.deepEqual(last(environments), { section: 'environments', page: 1, state: 'available' });
  assert.match(await environments.screen.frame(), /Environments · available/);
  await environments.screen.press('f');
  await choose(environments.screen, 1);
  assert.deepEqual(last(environments), { section: 'environments', page: 1, state: 'stopped' });
  await environments.screen.press('f', 'escape');
  assert.equal(environments.link.callsOf('get-gitlab-pipelines-manage').length, 2);
  const deployments = await show(t, 'deployments', page([]));
  await deployments.screen.press('f');
  await deployments.screen.type(' staging ');
  await deployments.screen.press('return');
  assert.deepEqual(last(deployments), { section: 'deployments', page: 1, environment: 'staging' });
  assert.match(await deployments.screen.frame(), /Deployments · environment: staging/);
  await deployments.screen.press('f', 'escape');
  assert.equal(deployments.link.callsOf('get-gitlab-pipelines-manage').length, 2);
});

test('a deployment opens its job or its pipeline', async (t) => {
  const both = deployment({ jobId: 3, jobName: 'ship', pipelineId: 8 });
  const bare = deployment({ id: 2, environment: 'staging', jobId: 4 });
  const only = deployment({ id: 3, environment: 'review', pipelineId: 9 });
  const { screen, opened } = await show(t, 'deployments', page([both, bare, only]));
  await action(screen, 0);
  await action(screen, 1);
  await screen.press('down', 'return');
  assert.match(await screen.frame(), /Open job #4/);
  await choose(screen, 0);
  await screen.press('down');
  await action(screen, 0);
  assert.deepEqual(opened, ['job 3', 'pipeline 8', 'job 4', 'pipeline 9']);
});
