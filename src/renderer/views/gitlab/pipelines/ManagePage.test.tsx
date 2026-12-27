// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Manage pages: schedules (run, edit, take over, delete), runners, environments (stop) and deployments, with their
// states, filters and pager.
import { act, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { ann, flush, makeStore, nth, pick, renderLive, setUpApi, tearDownApi } from '../../../../../testing/pipelines-kit';
import type { Api } from '../../../../../testing/pipelines-kit';
import { ManagePage } from './ManagePage';
import type { PipelinesStore } from './store';
import type { Deployment, Environment, ManageAnswer, Runner, Schedule, Section } from './types';

let api: Api;
let store: PipelinesStore;
beforeEach(() => {
  api = setUpApi();
  store = makeStore();
});
afterEach(tearDownApi);

async function draw(section: Section, items: ManageAnswer['items'], extra: Partial<ManageAnswer> = {}) {
  api.getGitlabPipelinesManage.mockResolvedValue({ ok: true, section, items, page: 1, nextPage: null, ...extra });
  store.page = { kind: 'manage', section };
  const view = renderLive(store, () => <ManagePage store={store} section={section} />);
  await store.loadManage(section);
  await flush();
  return view;
}

const schedule = (id: number, extra: Partial<Schedule> = {}): Schedule => ({
  id,
  description: `Schedule ${id}`,
  ref: 'refs/heads/main',
  cron: '0 1 * * *',
  timezone: 'UTC',
  nextRunAt: '2099-01-01T00:00:00Z',
  active: true,
  owner: ann,
  lastPipeline: { id: 77, status: 'failed', webUrl: null },
  ...extra,
});
const runner = (id: number, extra: Partial<Runner> = {}): Runner => ({ id, description: `runner-${id}`, shared: false, type: 'project_type', paused: false, online: true, status: 'online', ...extra });
const deployment = (id: number, extra: Partial<Deployment> = {}): Deployment => ({
  id,
  iid: id,
  status: 'success',
  ref: 'main',
  sha: 'a'.repeat(40),
  environment: 'production',
  createdAt: '2026-12-18T10:00:00Z',
  updatedAt: '2026-12-18T10:05:00Z',
  user: ann,
  jobId: 101,
  jobName: 'deploy',
  pipelineId: 77,
  ...extra,
});
const environment = (id: number, extra: Partial<Environment> = {}): Environment => ({ id, name: `env-${id}`, externalUrl: null, state: 'available', tier: null, lastDeployment: null, ...extra });

describe('states', () => {
  test('a page says it is reading, a failure says why and tries again, a quiet failure keeps the rows', async () => {
    const view = renderLive(store, () => <ManagePage store={store} section="runners" />);
    expect(view.container.textContent).toContain('Reading runners…');
    api.getGitlabPipelinesManage.mockResolvedValueOnce({ error: 'GitLab says no', code: 'forbidden' });
    await store.loadManage('runners');
    await flush();
    expect(view.container.querySelector('.git-empty-title')?.textContent).toBe('GitLab says no');
    api.getGitlabPipelinesManage.mockResolvedValue({ ok: true, section: 'runners', items: [runner(1)], page: 1, nextPage: null });
    fireEvent.click(screen.getByText('Try again'));
    await flush();
    expect(view.container.querySelectorAll('.act-tr')).toHaveLength(2);
    api.getGitlabPipelinesManage.mockResolvedValueOnce({ error: 'Slow down' });
    await store.loadManage('runners', true);
    await flush();
    expect(view.container.querySelector('.act-banner--warn')?.textContent).toBe('Slow down');
    expect(view.container.querySelectorAll('.act-tr')).toHaveLength(2);
    api.getGitlabPipelinesManage.mockClear();
    fireEvent.click(screen.getByLabelText('Read again'));
    expect(api.getGitlabPipelinesManage).toHaveBeenCalledTimes(1);
    await flush();
  });

  test('each page has its title; runners say what they are', async () => {
    const view = await draw('runners', []);
    expect(view.container.querySelector('h2')?.textContent).toBe('Runners');
    expect(view.container.querySelector('.act-page-title .act-subtle')?.textContent).toBe('The runners that can take the jobs of this project');
    expect(view.container.querySelector('.act-empty-list')?.textContent).toBe("No runner can take this project's jobs.");
    expect(screen.queryByText('New schedule')).toBeNull();
  });
});

describe('schedules', () => {
  test('a schedule says what it is, when it runs next and the pipeline it last ran; the last pipeline opens', async () => {
    const view = await draw('schedules', [schedule(1), schedule(2, { active: false, owner: null, lastPipeline: null, ref: 'v1', nextRunAt: null, timezone: 'Europe/Rome' })]);
    const rows = [...view.container.querySelectorAll('.act-table .act-tr:not(.act-th)')];
    expect(nth(rows, 0).textContent).toContain('Schedule 1');
    expect(nth(rows, 0).textContent).toContain('main');
    expect(nth(rows, 0).textContent).toContain('Owner: Ann Lee');
    expect(nth(rows, 0).textContent).not.toContain('inactive');
    expect(nth(rows, 1).textContent).toContain('inactive');
    expect(nth(rows, 1).textContent).toContain('Owner: nobody');
    expect(nth(rows, 1).textContent).toContain('not planned');
    expect(nth(rows, 1).textContent).toContain('none yet');
    expect(pick(nth(rows, 1), '.act-mono').getAttribute('title')).toBe('Europe/Rome');
    fireEvent.click(pick(nth(rows, 0), '[data-act="open-pipeline"]'));
    expect(store.page).toEqual({ kind: 'pipeline', id: 77 });
  });

  test('a next run too far to say in words is written as it came', async () => {
    const view = await draw('schedules', [schedule(1, { nextRunAt: 'tomorrow-ish' })]);
    expect(view.container.textContent).toContain('tomorrow-ish');
  });

  test('run now, edit, take ownership and delete', async () => {
    await draw('schedules', [schedule(1)]);
    fireEvent.click(screen.getByLabelText('Run Schedule 1 now'));
    expect(api.editGitlabPipelines).toHaveBeenLastCalledWith('p1', '/code/widgets', { remote: 'origin', kind: 'schedule-run', scheduleId: 1 });
    await flush();
    fireEvent.click(screen.getByText('Take ownership'));
    expect(api.editGitlabPipelines).toHaveBeenLastCalledWith('p1', '/code/widgets', { remote: 'origin', kind: 'schedule-take-ownership', scheduleId: 1 });
    await flush();
    fireEvent.click(screen.getByText('Edit'));
    expect(store.dialog).toMatchObject({ kind: 'schedule', schedule: { id: 1 } });
    fireEvent.click(screen.getByText('Delete'));
    expect(store.dialog).toMatchObject({ kind: 'confirm', title: 'Delete schedule?', danger: true, params: { kind: 'schedule-delete', scheduleId: 1 } });
    fireEvent.click(screen.getByText('New schedule'));
    expect(store.dialog).toEqual({ kind: 'schedule', schedule: null });
  });

  test('an inactive schedule cannot be run, and nothing is clicked while a change runs', async () => {
    await draw('schedules', [schedule(1, { active: false })]);
    expect(screen.getByLabelText('Run Schedule 1 now')).toBeDisabled();
    await flush();
    act(() => {
      store.busy = true;
      store.bump();
    });
    expect(screen.getByText('Take ownership')).toBeDisabled();
    expect(screen.getByText('Delete')).toBeDisabled();
  });

  test('no schedule says so', async () => {
    const view = await draw('schedules', []);
    expect(view.container.querySelector('.act-empty-list')?.textContent).toBe('There are no pipeline schedules.');
  });
});

describe('runners', () => {
  test('a runner says its kind and state; a shared one is marked, a nameless one is named by its id', async () => {
    const view = await draw('runners', [runner(1, { shared: true, type: 'instance_type' }), runner(2, { paused: true }), runner(3, { online: false, status: 'never_contacted' }), runner(4, { online: false, status: '', description: '' })]);
    const rows = [...view.container.querySelectorAll('.act-table .act-tr:not(.act-th)')].map((row) => row.textContent);
    expect(rows).toEqual(['runner-1 sharedinstanceonline#1', 'runner-2projectpaused#2', 'runner-3projectnever contacted#3', 'Runner 4projectoffline#4']);
    expect(view.container.querySelectorAll('.act-runner-status--idle')).toHaveLength(1);
    expect(view.container.querySelectorAll('.act-runner-status--offline')).toHaveLength(3);
  });
});

describe('environments', () => {
  test('the chips say which environments are shown and read the others', async () => {
    const view = await draw('environments', [environment(1)]);
    expect(screen.getByText('Available').getAttribute('aria-pressed')).toBe('true');
    api.getGitlabPipelinesManage.mockClear();
    fireEvent.click(screen.getByText('Stopped'));
    expect(store.manageFilters.environments.state).toBe('stopped');
    expect(api.getGitlabPipelinesManage).toHaveBeenCalledTimes(1);
    await flush();
    expect(view.container.querySelectorAll('.act-chip.is-on')).toHaveLength(1);
  });

  test('a card says what the environment is, opens its address, and stops it after a confirmation', async () => {
    const dep = deployment(5, { ref: 'v2', status: 'running' });
    const view = await draw('environments', [environment(1, { name: 'production', externalUrl: 'https://example.com', tier: 'production', lastDeployment: dep }), environment(2, { name: 'review/x' }), environment(3, { name: 'old', state: 'stopped', lastDeployment: deployment(6) })]);
    const cards = [...view.container.querySelectorAll<HTMLElement>('.act-env-card')];
    expect(cards.map((card) => card.querySelector('.act-subtle')?.textContent)).toEqual(['Last deployment: v2', 'No deployment yet', 'Stopped']);
    expect(nth(cards, 0).textContent).toContain('production');
    fireEvent.click(pick(nth(cards, 0), '[data-act="open-environment"]'));
    expect(api.openExternal).toHaveBeenCalledWith('https://example.com');
    expect(nth(cards, 1).querySelector('[data-act="open-environment"]')).toBeNull();
    expect(nth(cards, 2).querySelector('[data-act="environment-stop"]')).toBeNull();
    fireEvent.click(pick(nth(cards, 1), '[data-act="environment-stop"]'));
    expect(store.dialog).toMatchObject({ kind: 'confirm', title: 'Stop environment?', params: { kind: 'environment-stop', environmentId: 2 } });
  });

  test('no environment says so', async () => {
    const view = await draw('environments', []);
    expect(view.container.querySelector('.act-empty-list')?.textContent).toBe('There are no environments here.');
  });
});

describe('deployments', () => {
  test('a deployment says where, what, which job and pipeline, who and when; the links open the pages', async () => {
    const view = await draw('deployments', [deployment(1), deployment(2, { jobId: null, pipelineId: null, user: null, jobName: null }), deployment(3, { jobName: null, updatedAt: null })]);
    const rows = [...view.container.querySelectorAll<HTMLElement>('.act-table .act-tr:not(.act-th)')];
    expect(nth(rows, 0).textContent).toContain('production');
    expect(nth(rows, 0).textContent).toContain('aaaaaaaa');
    expect(nth(rows, 0).textContent).toContain('Ann Lee');
    expect(nth(rows, 1).textContent).toContain('none');
    expect(nth(rows, 1).querySelector('[data-act="open-pipeline"]')).toBeNull();
    expect(pick(nth(rows, 2), '[data-act="open-job"]').textContent).toBe('#101');
    fireEvent.click(pick(nth(rows, 0), '[data-act="open-job"]'));
    expect(store.page).toEqual({ kind: 'job', id: 101 });
    fireEvent.click(pick(nth(rows, 0), '[data-act="open-pipeline"]'));
    expect(store.page).toEqual({ kind: 'pipeline', id: 77 });
  });

  test('the environment filter applies on Enter or when left, and only when it changed', async () => {
    await draw('deployments', [deployment(1)]);
    const box = screen.getByLabelText('Environment');
    fireEvent.blur(box);
    fireEvent.change(box, { target: { value: ' staging ' } });
    fireEvent.keyDown(box, { key: 'a' });
    expect(api.getGitlabPipelinesManage).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(store.manageFilters.deployments.environment).toBe('staging');
    expect(api.getGitlabPipelinesManage).toHaveBeenCalledTimes(2);
    fireEvent.blur(box);
    expect(api.getGitlabPipelinesManage).toHaveBeenCalledTimes(2);
    fireEvent.change(box, { target: { value: 'review' } });
    fireEvent.blur(box);
    expect(store.manageFilters.deployments.environment).toBe('review');
    await flush();
  });

  test('no deployment says so', async () => {
    const view = await draw('deployments', []);
    expect(view.container.querySelector('.act-empty-list')?.textContent).toBe('There are no deployments here.');
  });

  test('the pager reads the page after', async () => {
    await draw('deployments', [deployment(1)], { nextPage: 2 });
    api.getGitlabPipelinesManage.mockClear();
    fireEvent.click(screen.getByText('Next'));
    expect(store.manageFilters.deployments.page).toBe(2);
    await flush();
  });
});
