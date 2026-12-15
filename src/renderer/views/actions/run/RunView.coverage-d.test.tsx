// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The run page when what it holds on to is gone or half there: the tab keeps the page's store between visits, so a
// page can be drawn from a store that lost a run, a job or the steps it opened. The store is changed through the
// map the tab hands the page.
// Run: npx vitest run src/renderer/views/actions/run/RunView.coverage-d.test.tsx
import { act, cleanup, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { installApi, jobAnswer, jobInfo, lastMenu, menuItem, mountRunView, runAnswer, settle, stepInfo } from '../../../../../testing/run-view-harness';
import type { Api } from '../../../../../testing/run-view-harness';
import type { RunPageRef } from './types';

let api: Api;
afterEach(() => {
  cleanup();
  delete (window as unknown as { api?: unknown }).api;
  vi.useRealTimers();
});
const JOB_PAGE: RunPageRef = { kind: 'job', runId: 900, jobId: 7, attempt: null };
type Entry = { data: Record<string, unknown> | null };
interface Store { openSteps: Map<string, Set<number>> }

const open = (results: Record<string, unknown> = {}, props: Parameters<typeof mountRunView>[0] = {}) => {
  api = installApi({
    getActionsRun: runAnswer({ jobs: [jobInfo(7)] }), getActionsJob: jobAnswer(jobInfo(7)), getActionsStepLog: { ok: true, text: 'x\n', truncated: false },
    editActions: { ok: true }, saveActionsArtifact: { ok: true }, ...results,
  });
  const keep = new Map<string, unknown>();
  return mountRunView({ keep, ...props }).then((m) => ({ m, keep }));
};
const runEntry = (keep: Map<string, unknown>) => keep.get('run:900@') as Entry;

describe('a job page whose run is not read yet', () => {
  test('the actions that need the run do nothing', async () => {
    const { m } = await open({ getActionsRun: () => new Promise(() => {}) }, { page: JOB_PAGE });
    for (const name of ['attempt-menu', 'rerun-menu', 'run-more', 'cancel-run', 'approve-fork', 'review-deployments', 'artifact-download', 'rerun-job']) {
      await m.press(name, { name: 'coverage', id: '7' });
    }
    expect(m.host.menu).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(api.saveActionsArtifact).not.toHaveBeenCalled();
    expect(m.host.rerunDialog).not.toHaveBeenCalled();
  });

  test('the archive of the run cannot be downloaded yet', async () => {
    const { m } = await open({ getActionsRun: () => new Promise(() => {}) }, { page: JOB_PAGE });
    await m.press('job-more');
    expect(menuItem(m.host, 5).disabled).toBe(true);
  });
});

describe('a run page whose answer lost a part', () => {
  test('a run whose jobs are gone has only the first re-run item', async () => {
    const { m, keep } = await open();
    (runEntry(keep).data as { jobs?: unknown }).jobs = undefined;
    await m.press('rerun-menu');
    expect(lastMenu(m.host).map((i) => i.label)).toEqual(['Re-run all jobs']);
    await m.press('rerun-job', { id: '404' });
    expect(m.host.rerunDialog).not.toHaveBeenCalled();
  });

  test('a run with no list of deployments waiting has nothing to review', async () => {
    const { m, keep } = await open();
    (runEntry(keep).data as { pendingDeployments?: unknown }).pendingDeployments = undefined;
    await m.press('review-deployments');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  test('a job that nothing knows has no menu, no step to open and no re-run', async () => {
    const { m, keep } = await open({}, { page: JOB_PAGE });
    (keep.get('job:7') as Entry).data = null;
    (runEntry(keep).data as { jobs: unknown[] }).jobs = [];
    await m.press('job-more');
    await m.press('step-toggle', { step: '1' });
    await m.press('rerun-job', { id: '7' });
    expect(m.host.menu).not.toHaveBeenCalled();
    expect(m.host.rerunDialog).not.toHaveBeenCalled();
  });

  test('the attempts menu on a job page goes back to the summary of the run, and on a run page with no tab to the summary', async () => {
    const { m } = await open({}, { page: JOB_PAGE });
    await m.press('attempt-menu');
    menuItem(m.host, 0).onClick?.();
    expect(m.host.go).toHaveBeenLastCalledWith({ kind: 'run', runId: 900, attempt: null, tab: 'summary' }, { replace: true });
    cleanup();
    const run = await open({}, { page: { kind: 'run', runId: 900, attempt: null, tab: '' } });
    expect(document.body.textContent).toContain('Fix the cart');
    await run.m.press('attempt-menu');
    menuItem(run.m.host, 0).onClick?.();
    expect(run.m.host.go).toHaveBeenLastCalledWith({ kind: 'run', runId: 900, attempt: null, tab: 'summary' }, { replace: true });
  });
});

describe('a job drawn from what the tab kept', () => {
  /** The store of the page after one visit, with the steps it opened forgotten and the job being read again. */
  async function revisit(jobs: Record<string, unknown>) {
    const { m, keep } = await open({ ...jobs }, { page: JOB_PAGE });
    const store = (keep.get('run-store') as { store: Store }).store;
    m.unmount();
    store.openSteps.clear();
    cleanup();
    api = installApi({ getActionsRun: runAnswer({ jobs: [jobInfo(7)] }), getActionsJob: () => new Promise(() => {}), getActionsStepLog: { ok: true, text: 'x\n', truncated: false }, saveActionsLog: { ok: true } });
    const again = await mountRunView({ keep, page: JOB_PAGE });
    return { m: again, store };
  }

  test('Expand all and a step opened by hand start from no open steps', async () => {
    const { m, store } = await revisit({});
    expect(document.querySelectorAll('.act-step.is-open')).toHaveLength(0);
    await m.press('job-more');
    act(() => { menuItem(m.host, 1).onClick?.(); });
    await settle();
    expect(document.querySelectorAll('.act-step.is-open').length).toBeGreaterThan(0);
    store.openSteps.clear();
    await m.press('step-toggle', { step: '1' });
    expect(store.openSteps.get('7')?.has(1)).toBe(true);
  });

  test('a job read without annotations or steps is drawn, and its steps can still be toggled', async () => {
    const answer = { ok: true, job: jobInfo(7, { steps: undefined as never }) };
    const { m } = await open({ getActionsJob: answer }, { page: JOB_PAGE });
    await m.press('step-toggle', { step: '1' });
    await m.press('job-more');
    act(() => { menuItem(m.host, 1).onClick?.(); });
    expect(document.body.textContent).toContain('This job has no steps.');
  });

  test('a job read twice, the first time without steps, opens its failed steps the second time', async () => {
    const first = jobAnswer(jobInfo(7, { steps: undefined as never }));
    delete first.annotations;
    const { m } = await open({ getActionsJob: first }, { page: JOB_PAGE });
    api.getActionsJob.mockResolvedValue(jobAnswer(jobInfo(7, { steps: [stepInfo(1, { conclusion: 'failure' })] })));
    m.rerender({ refreshToken: 1 });
    await settle();
    expect(document.querySelectorAll('.act-step.is-open')).toHaveLength(0);
    api.getActionsJob.mockResolvedValue(jobAnswer(jobInfo(7, { steps: [stepInfo(1, { status: 'in_progress', conclusion: null })] })));
    m.rerender({ refreshToken: 2 });
    await settle();
    expect(document.querySelectorAll('.act-step.is-open')).toHaveLength(1);
  });
});

describe('a run found by its job', () => {
  test('the job of a run that has no jobs read is not found', async () => {
    const { m, keep } = await open({ getActionsRun: runAnswer({ jobs: [jobInfo(8)] }) });
    (keep.get('run-store') as { store: { runs: Map<string, Entry> } }).store.runs.set('1@', { data: null });
    await m.press('rerun-job', { id: '404' });
    expect(m.host.rerunDialog).not.toHaveBeenCalled();
    await m.press('rerun-job', { id: '8' });
    expect(m.host.rerunDialog).toHaveBeenCalledTimes(1);
  });
});
