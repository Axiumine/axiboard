// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Actions tab's controller on its own, against a canned window.api and stand-ins for the views it calls:
// reading the workflows, the runs, the dispatch form and the workflow file.
// Run: npx vitest run src/renderer/views/actions/tab/controller.coverage-c.test.tsx
import { callArg, must } from '../../../../../testing/must';
import { describe, expect, test, vi } from 'vitest';
import { ACT_STALE_MS } from './controller';
import { OTHER, REPO, controllerHarness, flush, repoInfo, started, workflow } from '../../../../../testing/actions-controller-harness';

const h = controllerHarness();

describe('the controller: reading the workflows', () => {
  test('keeps the workflows, the repository and the rate, and paints', async () => {
    const ctl = started();
    h.api.getActionsWorkflows.mockResolvedValue({ ok: true, workflows: [workflow()], lockfile: true, repo: repoInfo, rate: { remaining: 4000 }, remotes: [{ name: 'origin', slug: 'acme/demo-shop' }] });
    await ctl.loadWorkflows(REPO);
    const data = ctl.repoData(REPO);
    expect(data.workflows.data).toEqual({ workflows: [workflow()], lockfile: true });
    expect(data.repo).toBe(repoInfo);
    expect(data.rate).toEqual({ remaining: 4000 });
    expect(data.remotes).toHaveLength(1);
    expect(ctl.summary).toBe('acme/demo-shop · 1 workflow');
  });

  test('an answer with no workflows, no repository and no rate keeps what was there', async () => {
    const ctl = started();
    const data = ctl.repoData(REPO);
    data.repo = repoInfo;
    data.rate = { remaining: 99 };
    h.api.getActionsWorkflows.mockResolvedValue({ ok: true });
    await ctl.loadWorkflows(REPO, { quiet: true });
    expect(data.workflows.data).toEqual({ workflows: [], lockfile: false });
    expect(data.repo).toBe(repoInfo);
    expect(data.rate).toEqual({ remaining: 99 });
  });

  test('an error on the list of runs takes the page, and on another page only the entry', async () => {
    const ctl = started();
    h.api.getActionsWorkflows.mockResolvedValue({ ok: false, error: 'Sign in', code: 'gh-auth' });
    await ctl.loadWorkflows(REPO);
    const data = ctl.repoData(REPO);
    expect(data.workflows.error).toBe('Sign in');
    expect(data.workflows.errorCode).toBe('gh-auth');
    expect(ctl.mainError).toBe(data.workflows);
    ctl.mainError = null;
    data.page = { kind: 'caches' };
    await ctl.loadWorkflows(REPO);
    expect(ctl.mainError).toBeNull();
    h.api.getActionsWorkflows.mockResolvedValue({ ok: false });
    await ctl.loadWorkflows(REPO);
    expect(data.workflows.error).toBeNull();
    expect(data.workflows.errorCode).toBeNull();
  });

  test('a workflow page also reads its dispatch form', async () => {
    const ctl = started();
    ctl.repoData(REPO).page = { kind: 'runs', workflowId: 11 };
    await ctl.loadWorkflows(REPO);
    await flush();
    expect(h.api.getActionsDispatchForm).toHaveBeenCalledWith(ctl.project.id, REPO, { workflowId: 11 });
  });

  test('an answer that came after a newer request is dropped, and one for a repository that is no longer shown is not painted', async () => {
    const ctl = started([{ path: REPO }, { path: OTHER }]);
    let first: (value: unknown) => void = () => {};
    h.api.getActionsWorkflows.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          first = resolve;
        }),
    );
    const late = ctl.loadWorkflows(REPO);
    await ctl.loadWorkflows(REPO);
    const data = ctl.repoData(REPO);
    const loadedAt = data.workflows.loadedAt;
    first({ ok: true, workflows: [], lockfile: false });
    await late;
    expect(data.workflows.loadedAt).toBe(loadedAt);
    ctl.state.selectedRepo = OTHER;
    ctl.summary = 'kept';
    await ctl.loadWorkflows(REPO);
    expect(ctl.summary).toBe('kept');
    ctl.state.selectedRepo = REPO;
    ctl.mounted = false;
    await ctl.loadWorkflows(REPO);
    expect(ctl.summary).toBe('kept');
  });
});

describe('the controller: reading the runs', () => {
  test('asks for the page of runs and keeps the answer', async () => {
    const ctl = started();
    const data = ctl.repoData(REPO);
    data.query = ' fix ';
    data.remote = 'upstream';
    h.api.getActionsRuns.mockResolvedValue({ ok: true, total: 1, runs: [], rate: { remaining: 3000 }, remotes: [{ name: 'upstream', slug: 'a/b' }] });
    await ctl.loadRuns();
    expect(h.api.getActionsRuns).toHaveBeenCalledWith(ctl.project.id, REPO, { remote: 'upstream', workflowId: null, page: 1, perPage: 25, query: 'fix' });
    const entry = data.runs.get('|fix|1');
    expect(entry?.data?.total).toBe(1);
    expect(data.rate).toEqual({ remaining: 3000 });
    expect(data.remotes).toHaveLength(1);
  });

  test('does nothing without a repository, and a workflow page asks for its workflow', async () => {
    const ctl = started();
    ctl.state.repositories = [];
    await ctl.loadRuns();
    expect(h.api.getActionsRuns).not.toHaveBeenCalled();
    ctl.state.repositories = [{ path: REPO }];
    ctl.repoData(REPO).page = { kind: 'runs', workflowId: 12 };
    await ctl.loadRuns({ quiet: true });
    expect(callArg(h.api.getActionsRuns, 0, 2)).toMatchObject({ workflowId: 12 });
    ctl.repoData(REPO).page = { kind: 'caches' };
    await ctl.loadRuns();
    expect(callArg(h.api.getActionsRuns, 1, 2)).toMatchObject({ workflowId: null });
  });

  test('a failed read keeps the error, and says so when it was a quiet read over runs already shown', async () => {
    const ctl = started();
    h.api.getActionsRuns.mockResolvedValue({ ok: false, error: 'Rate limited', code: 'rate-limited' });
    await ctl.loadRuns();
    const entry = ctl.repoData(REPO).runs.get('|1') ?? ctl.repoData(REPO).runs.get('||1');
    expect(entry?.error).toBe('Rate limited');
    expect(entry?.errorCode).toBe('rate-limited');
    expect(ctl.state.notice).toBeNull();
    // Quiet with nothing shown yet: no notice either.
    await ctl.loadRuns({ quiet: true });
    expect(ctl.state.notice).toBeNull();
    // Quiet over runs that were read: a notice.
    must(entry, 'the entry').data = { total: 0, runs: [] };
    await ctl.loadRuns({ quiet: true });
    expect(ctl.state.notice).toEqual({ kind: 'error', text: 'Rate limited' });
    h.api.getActionsRuns.mockResolvedValue({ ok: false });
    await ctl.loadRuns({ quiet: true });
    expect(entry?.error).toBeNull();
    expect(entry?.errorCode).toBeNull();
    expect(ctl.state.notice).toEqual({ kind: 'error', text: '' });
  });

  test('an answer after a newer request is dropped, and the map of pages stays small', async () => {
    const ctl = started();
    const data = ctl.repoData(REPO);
    let first: (value: unknown) => void = () => {};
    h.api.getActionsRuns.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          first = resolve;
        }),
    );
    const late = ctl.loadRuns();
    await ctl.loadRuns();
    first({ ok: true, total: 99, runs: [] });
    await late;
    expect(data.runs.get('||1')?.data?.total).toBe(0);
    for (let i = 2; i < 50; i++) {
      data.pageNo = i;
      await ctl.loadRuns({ quiet: true });
    }
    expect(data.runs.size).toBe(40);
    expect(data.runs.has('||1')).toBe(false);
  });

  test('an answer for a page that is no longer shown is not painted', async () => {
    const ctl = started();
    const data = ctl.repoData(REPO);
    let release: (value: unknown) => void = () => {};
    h.api.getActionsRuns.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = resolve;
        }),
    );
    const pending = ctl.loadRuns();
    data.pageNo = 2;
    const epoch = ctl.epoch;
    release({ ok: true, total: 1, runs: [] });
    await pending;
    expect(ctl.epoch).toBe(epoch);
  });
});

describe('the controller: the dispatch form and the file', () => {
  test('reads the form of a workflow once, and again when it is stale', async () => {
    vi.useFakeTimers();
    const ctl = started();
    ctl.repoData(REPO).workflows.data = { workflows: [workflow(), workflow({ id: 12, dynamic: true })], lockfile: false };
    ctl.repoData(REPO).page = { kind: 'runs', workflowId: 11 };
    await ctl.loadDispatchInfo(REPO, 99);
    await ctl.loadDispatchInfo(REPO, 12);
    expect(h.api.getActionsDispatchForm).not.toHaveBeenCalled();
    await ctl.loadDispatchInfo(REPO, 11);
    await ctl.loadDispatchInfo(REPO, 11);
    expect(h.api.getActionsDispatchForm).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(ACT_STALE_MS + 1);
    await ctl.loadDispatchInfo(REPO, 11);
    expect(h.api.getActionsDispatchForm).toHaveBeenCalledTimes(2);
  });

  test('a form still being read is not asked for twice, and a failed one keeps its error', async () => {
    const ctl = started();
    const data = ctl.repoData(REPO);
    data.workflows.data = { workflows: [workflow()], lockfile: false };
    h.api.getActionsDispatchForm.mockResolvedValue({ ok: false, error: 'No form' });
    const first = ctl.loadDispatchInfo(REPO, 11);
    await ctl.loadDispatchInfo(REPO, 11);
    await first;
    expect(h.api.getActionsDispatchForm).toHaveBeenCalledTimes(1);
    expect(data.dispatch.get('11@')?.error).toBe('No form');
    h.api.getActionsDispatchForm.mockResolvedValue({ ok: false });
    await ctl.loadDispatchInfo(REPO, 11);
    expect(data.dispatch.get('11@')?.error).toBeNull();
  });

  test('the form is painted only while its workflow is the page', async () => {
    const ctl = started();
    const data = ctl.repoData(REPO);
    data.workflows.data = { workflows: [workflow()], lockfile: false };
    data.page = { kind: 'runs', workflowId: 11 };
    const epoch = ctl.epoch;
    await ctl.loadDispatchInfo(REPO, 11);
    expect(ctl.epoch).toBe(epoch + 1);
    data.dispatch.clear();
    data.page = { kind: 'runs', workflowId: 12 };
    await ctl.loadDispatchInfo(REPO, 11);
    expect(ctl.epoch).toBe(epoch + 1);
    data.dispatch.clear();
    data.page = { kind: 'caches' };
    await ctl.loadDispatchInfo(REPO, 11);
    expect(ctl.epoch).toBe(epoch + 1);
  });

  test('reads a workflow file, and paints it only while it is the page', async () => {
    const ctl = started();
    const data = ctl.repoData(REPO);
    await ctl.loadFile('ci.yml', 'main');
    expect(h.api.getActionsWorkflowFile).toHaveBeenCalledWith(ctl.project.id, REPO, { path: 'ci.yml', ref: 'main' });
    expect(data.files.get('ci.yml@main')?.data?.text).toBe('name: CI');
    data.page = { kind: 'file', path: 'ci.yml', ref: 'main' };
    const epoch = ctl.epoch;
    await ctl.loadFile('ci.yml', 'main');
    expect(ctl.epoch).toBe(epoch + 2);
    data.page = { kind: 'file', path: 'other.yml', ref: 'main' };
    await ctl.loadFile('ci.yml', 'main');
    data.page = { kind: 'file', path: 'ci.yml', ref: 'dev' };
    await ctl.loadFile('ci.yml', 'main');
    data.page = { kind: 'caches' };
    await ctl.loadFile('ci.yml', 'main');
  });

  test('paints a file read for the Workflow file tab of a run, and not for its other tabs', async () => {
    const ctl = started();
    const data = ctl.repoData(REPO);
    data.page = { kind: 'run', runId: 5, attempt: null, tab: 'workflow' };
    const epoch = ctl.epoch;
    await ctl.loadFile('ci.yml', 'abc');
    expect(ctl.epoch).toBe(epoch + 2);
    data.page = { kind: 'run', runId: 5, attempt: null, tab: 'usage' };
    await ctl.loadFile('ci.yml', 'abc');
    expect(ctl.epoch).toBe(epoch + 3);
  });

  test('a failed file read keeps its error, and none without a repository', async () => {
    const ctl = started();
    h.api.getActionsWorkflowFile.mockResolvedValue({ ok: false, error: 'Gone', code: 'not-found' });
    await ctl.loadFile('ci.yml', 'main');
    const entry = ctl.repoData(REPO).files.get('ci.yml@main');
    expect(entry?.error).toBe('Gone');
    expect(entry?.errorCode).toBe('not-found');
    h.api.getActionsWorkflowFile.mockResolvedValue({ ok: false });
    await ctl.loadFile('ci.yml', 'main');
    expect(entry?.error).toBeNull();
    expect(entry?.errorCode).toBeNull();
    ctl.state.repositories = [];
    await ctl.loadFile('ci.yml', 'main');
    expect(h.api.getActionsWorkflowFile).toHaveBeenCalledTimes(2);
  });
});
