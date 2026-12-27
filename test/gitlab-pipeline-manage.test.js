// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/gitlab/pipeline-manage.ts: the Manage lists (schedules with their last pipeline, runners, environments,
// deployments), their filters and paging.
const srcPaths = require('../testing/paths');
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fake = require('../testing/gitlab-fake');

const manage = require(srcPaths.file('src/main/gitlab/pipeline-manage'));
after(() => fake.uninstall());

const OWNER = { id: 5, username: 'ann', name: 'Ann Lee', avatar_url: 'https://gitlab.com/a.png', web_url: 'https://gitlab.com/ann' };
const SCHEDULES = [
  { id: 1, description: 'Nightly', ref: 'refs/heads/main', cron: '0 1 * * *', cron_timezone: 'UTC', next_run_at: '2026-12-19T01:00:00.000Z', active: true, owner: OWNER },
  { id: 2, description: 'Weekly', ref: 'main', cron: '0 2 * * 0', active: false, next_run_at: null },
  { id: 3, description: 'Lone', ref: 'main', cron: '* * * * *', active: true },
  { nope: true },
];
const RUNNERS = [
  { id: 11, description: 'saas-linux', ip_address: null, active: true, paused: false, is_shared: true, runner_type: 'instance_type', name: null, online: true, status: 'online' },
  { id: 12, description: '', name: 'mine', active: false, paused: true, is_shared: false, runner_type: 'project_type', online: false, status: 'offline' },
  { id: 13, active: false },
  { bad: 1 },
];
const DEPLOYMENT = { id: 40, iid: 3, ref: 'main', sha: 'a'.repeat(40), status: 'success', created_at: '2026-12-18T10:00:00Z', updated_at: '2026-12-18T10:05:00Z', user: OWNER, deployable: { id: 101, name: 'deploy', pipeline: { id: 77 } }, environment: { id: 9, name: 'production' } };

function gitlab(overrides = {}) {
  return fake.install((endpoint) => {
    for (const [prefix, reply] of Object.entries(overrides)) if (endpoint.startsWith(prefix)) return reply;
    if (endpoint.startsWith('/pipeline_schedules?')) return fake.json(SCHEDULES, { 'X-Next-Page': '2' });
    if (endpoint === '/pipeline_schedules/1') return fake.json({ ...SCHEDULES[0], last_pipeline: { id: 77, status: 'failed', web_url: 'https://gitlab.com/acme/widgets/-/pipelines/77' } });
    if (endpoint === '/pipeline_schedules/2') return fake.json({ ...SCHEDULES[1], last_pipeline: { status: 'x' } });
    if (endpoint.startsWith('/runners?')) return fake.json(RUNNERS);
    if (endpoint.startsWith('/environments?')) return fake.json([{ id: 9, name: 'production', external_url: 'https://example.com', state: 'available', tier: 'production', last_deployment: DEPLOYMENT }, { id: 10, name: 'review/x', state: 'stopped' }, { x: 1 }]);
    if (endpoint.startsWith('/deployments?')) return fake.json([DEPLOYMENT, { id: 41, deployable: null }, { no: 'id' }]);
    return null;
  });
}

test('the schedules come with their owner and the pipeline they last ran, which the list does not give', async () => {
  gitlab();
  const result = await manage.manage('/code/widgets', { section: 'schedules' });
  assert.deepEqual([result.ok, result.section, result.page, result.nextPage, result.items.length], [true, 'schedules', 1, 2, 3]);
  const [nightly, weekly, lone] = result.items;
  assert.deepEqual([nightly.description, nightly.cron, nightly.timezone, nightly.active, nightly.owner.username, nightly.lastPipeline], ['Nightly', '0 1 * * *', 'UTC', true, 'ann', { id: 77, status: 'failed', webUrl: 'https://gitlab.com/acme/widgets/-/pipelines/77' }]);
  assert.deepEqual([weekly.timezone, weekly.lastPipeline, weekly.nextRunAt, weekly.owner], ['UTC', null, null, null], 'a last pipeline without an id is none');
  assert.equal(lone.lastPipeline, null, 'a schedule that cannot be read whole stays as the list gave it');
});

test('the runners, the environments and the deployments are normalized, each with the filters that are valid', async () => {
  const calls = gitlab();
  const runners = await manage.manage('/code/widgets', { section: 'runners', page: 2 });
  assert.deepEqual(
    runners.items.map((r) => [r.id, r.description, r.shared, r.type, r.paused, r.online, r.status]),
    [
      [11, 'saas-linux', true, 'instance_type', false, true, 'online'],
      [12, 'mine', false, 'project_type', true, false, 'offline'],
      [13, '', false, '', true, false, ''],
    ],
  );
  assert.equal(calls.at(-1).args[1], 'projects/acme%2Fwidgets/runners?per_page=30&page=2');
  const envs = await manage.manage('/code/widgets', { section: 'environments', state: 'stopped' });
  assert.equal(calls.at(-1).args[1], 'projects/acme%2Fwidgets/environments?per_page=30&page=1&states=stopped');
  assert.deepEqual([envs.items.length, envs.items[0].tier, envs.items[0].externalUrl, envs.items[0].lastDeployment.jobName, envs.items[1].lastDeployment, envs.items[1].tier], [2, 'production', 'https://example.com', 'deploy', null, null]);
  await manage.manage('/code/widgets', { section: 'environments', state: 'bogus' });
  assert.equal(calls.at(-1).args[1], 'projects/acme%2Fwidgets/environments?per_page=30&page=1');
  const deployments = await manage.manage('/code/widgets', { section: 'deployments', environment: 'production' });
  assert.equal(calls.at(-1).args[1], 'projects/acme%2Fwidgets/deployments?per_page=30&page=1&order_by=created_at&sort=desc&environment=production');
  assert.deepEqual(
    deployments.items.map((d) => [d.id, d.environment, d.jobId, d.pipelineId, d.user && d.user.username]),
    [
      [40, 'production', 101, 77, 'ann'],
      [41, '', null, null, null],
    ],
  );
  await manage.manage('/code/widgets', { section: 'deployments', environment: '../x' });
  assert.equal(calls.at(-1).args[1].includes('environment'), false);
});

test('a list the role may not read, a section that is none, and a folder without a project are failures', async () => {
  gitlab({ '/runners': fake.failure(403, '403 Forbidden') });
  assert.equal((await manage.manage('/code/widgets', { section: 'runners' })).code, 'forbidden');
  gitlab({ '/pipeline_schedules?': fake.json('nothing') });
  assert.deepEqual((await manage.manage('/code/widgets', { section: 'schedules' })).items, []);
  for (const section of ['caches', undefined, 5, 'constructor']) assert.equal((await manage.manage('/code/widgets', { section })).code, 'bad-request', String(section));
  assert.equal((await manage.manage('/code/widgets')).code, 'bad-request');
  fake.install(() => null, { remotes: [] });
  assert.equal((await manage.manage('/code/widgets', { section: 'runners' })).code, 'no-remote');
});
