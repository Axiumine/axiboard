// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Actions view whole: from the runs to each of its pages and back, and the page another view asks for.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import type { ViewTarget } from '../../../src/ui/contract';
import { VIEWS } from '../../../src/views/github/index';
import { createFakeLink } from '../../support/fake-link';
import { forgesAnswer } from '../../support/forges';
import { renderView, type Rendered } from '../../support/render-view';
import { asked, choose, confirm, hides, pickId, shows, write } from './drive';
import { deployment, DONE, job, repoInfo, run, runAnswer, runsAnswer, SITE, workflow, workflowsAnswer } from './fixtures';

const DEPLOYED = { id: 1, environment: 'production', state: 'active', ref: 'main', sha: 'abcdef1', creator: 'ann', createdAt: null, status: 'success', logUrl: SITE, environmentUrl: SITE, actions: { runId: 11, jobId: null } };
const WAITING = { key: 'a', runId: 11, attempt: 1, jobId: null, workflow: 'CI', title: 'Fix the parser', job: 'build', branch: 'main', event: 'push', actor: 'ann', labels: [], state: 'queued', reason: 'concurrency', url: SITE, since: '2026-01-02T10:00:00Z' };

const ANSWERS = {
  'get-project-forges': forgesAnswer([{ path: '/work/repo', github: true }]),
  'get-actions-runs': runsAnswer([run()]),
  'get-actions-workflows': workflowsAnswer([workflow()]),
  'get-actions-run': runAnswer({ pendingDeployments: [deployment(true)] }),
  'get-actions-job': { ok: true, job: job(), annotations: [], rate: null },
  'get-actions-step-log': { ok: true, text: 'the step ran', truncated: false },
  'get-actions-job-log': { ok: true, text: 'the job ran' },
  'get-actions-workflow-file': { ok: true, path: '.github/workflows/ci.yml', ref: 'main', text: 'name: CI' },
  'get-actions-dispatch-form': { ok: true, workflow: workflow(), ref: 'main', defaultBranch: 'main', canWrite: true, fields: [], environments: [], events: [], schedule: [], available: true, reason: '' },
  'get-actions-caches': { ok: true, caches: [], total: 0, page: 1, perPage: 100, usage: null },
  'get-actions-runners': { ok: true, admin: false, runners: [], total: 0, repo: repoInfo() },
  'get-actions-deployments': { ok: true, environments: [], deployments: [DEPLOYED, { ...DEPLOYED, id: 2, environmentUrl: '', actions: { runId: 11, jobId: 31 } }], totalCount: 2, hasNextPage: false, endCursor: null },
  'get-actions-pending': { ok: true, owner: 'acme', repo: 'widgets', jobs: [WAITING], runs: 1, truncated: false, runnersComplete: true, rate: null },
  'edit-actions': { ok: true, kind: 'x', message: 'Done' },
};

async function view(t: TestContext, focusOn?: ViewTarget['focusOn']) {
  const definition = VIEWS.find((one) => one.id === 'github.actions');
  assert.ok(definition);
  const link = createFakeLink(ANSWERS);
  const target: ViewTarget = focusOn ? { projectId: 'p1', focusOn } : { projectId: 'p1' };
  const screen = await renderView(definition, target, link, { width: 160, height: 40 });
  t.after(screen.destroy);
  return { screen, link };
}

const RUNS = 'All workflows';
const RUN = 'Jobs 1';

test('a run, its job, the log of a step and of the job, and the review', async (t) => {
  const { screen, link } = await view(t);
  await shows(screen, RUNS, 'Fix the parser');
  await screen.press('return');
  await shows(screen, RUN);
  await screen.press('return');
  await shows(screen, 'runner-one', '1. Set up');
  await screen.press('return');
  await shows(screen, 'the step ran');
  await screen.press('.');
  await choose(screen, 'Show the whole log');
  await shows(screen, 'build · log', 'the job ran');
  await screen.press('escape', 'escape');
  await shows(screen, RUN);
  await screen.press('v');
  await pickId(screen, DONE);
  await choose(screen, 'Approve and deploy');
  await write(screen, 'Go');
  await confirm(screen);
  assert.deepEqual(link.callsOf('edit-actions')[0]?.[2], { kind: 'review-deployments', runId: 11, environmentIds: [7], state: 'approved', comment: 'Go' });
  await screen.press('escape');
  await shows(screen, RUNS);
});

test('the workflow file, and "Run workflow", which comes back once sent', async (t) => {
  const { screen, link } = await view(t);
  await screen.press('.');
  await choose(screen, 'View workflow file');
  await shows(screen, 'Workflow file · .github/workflows/ci.yml', 'name: CI');
  await screen.press('escape', 'w');
  await choose(screen, 'CI');
  await screen.press('d');
  await shows(screen, 'Run CI', 'This workflow takes no inputs.');
  await screen.press('ctrl+s');
  assert.equal(link.callsOf('edit-actions').length, 1);
  await hides(screen, 'This workflow takes no inputs.');
});

async function manage(screen: Rendered, title: string): Promise<void> {
  await screen.press('m');
  assert.equal(asked(screen, 'pick').title, 'Management');
  await choose(screen, title);
}

test('the pages of Management, and the runs they lead to', async (t) => {
  const { screen } = await view(t);
  await manage(screen, 'Pending jobs');
  await shows(screen, 'Pending jobs', 'Concurrency limit');
  await screen.press('return');
  await shows(screen, RUN);
  await screen.press('escape', 'escape');
  await manage(screen, 'Caches');
  await shows(screen, 'Caches (enter deletes one)');
  await screen.press('escape');
  await manage(screen, 'Runners');
  await shows(screen, 'This repository has no runners of its own.');
  await screen.press('escape');
  await manage(screen, 'Deployments');
  await shows(screen, 'Deployments · All environments');
  await screen.press('return');
  await choose(screen, 'View logs');
  await shows(screen, RUN);
  await screen.press('escape', 'down', 'return');
  await shows(screen, 'runner-one', '1. Set up');
});

test('another view can ask for a run', async (t) => {
  const { screen } = await view(t, { run: '11' });
  await shows(screen, RUN);
  await screen.press('escape');
  await shows(screen, RUNS);
});

test('another view can ask for a job, of a run or by itself', async (t) => {
  const both = await view(t, { run: '11', job: '31' });
  await shows(both.screen, 'runner-one', '1. Set up');
  await both.screen.press('escape');
  await shows(both.screen, RUN);
  const alone = await view(t, { job: '31' });
  await shows(alone.screen, 'runner-one');
  await alone.screen.press('escape');
  await shows(alone.screen, RUNS);
});

test('another view can ask for a page of Management', async (t) => {
  const { screen } = await view(t, { page: 'caches' });
  await shows(screen, 'Caches (enter deletes one)');
  await screen.press('escape');
  await shows(screen, RUNS);
});

test('what names no page opens the runs', async (t) => {
  const { screen } = await view(t, { page: 'nothing' });
  await shows(screen, RUNS);
  await hides(screen, 'Caches (enter deletes one)');
});
