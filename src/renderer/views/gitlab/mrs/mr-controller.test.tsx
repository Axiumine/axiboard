// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A merge request's page and its changes: reading the overview and the other parts, every change to GitLab, and the new
// merge request page.
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { PATH, commit, flush, head, job, makeCtl, pipeline, setUpWorld, tearDownWorld } from '../../../../../testing/gitlab-mrs-kit';
import type { World } from '../../../../../testing/gitlab-mrs-kit';
import { applyTemplate, change, changeMr, createMr, loadJobs, loadMr, loadPart, openNewMr, reloadMr, setTab, togglePipeline } from './mr-controller';
import { emptyDraft } from './model';
import { unchecked } from '../../../../../testing/stand-in';

let world: World;
beforeEach(() => {
  world = setUpWorld();
});
afterEach(tearDownWorld);

const overview = (extra: Record<string, unknown> = {}) => ({
  ok: true,
  head: head(),
  timeline: { items: [], truncated: true, error: 'Could not read' },
  approvals: { approved: true },
  me: 'ann',
  ...extra,
});

/** A call that waits until it is let go. */
function hold(fn: typeof world.api.getGitlabMergeRequest): () => void {
  let release: () => void = () => {};
  fn.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        release = () => resolve({ ok: true });
      }),
  );
  return () => release();
}

describe('the overview', () => {
  test('reads the merge request, its discussions, its approvals and who is signed in', async () => {
    world.api.getGitlabMergeRequest.mockResolvedValue(overview());
    const { ctl } = makeCtl();
    await loadMr(ctl, 12);
    const detail = ctl.detailOf(12);
    expect(world.api.getGitlabMergeRequest).toHaveBeenCalledWith('p1', PATH, { remote: 'origin', iid: 12, part: 'overview' });
    expect([detail.head?.iid, detail.truncated, detail.timelineError, detail.me, detail.loading, detail.error]).toEqual([12, true, 'Could not read', 'ann', false, null]);
    expect(detail.approvals).toEqual({ approved: true });
  });

  test('an answer with little in it leaves the empty values, and keeps the head it had', async () => {
    const { ctl } = makeCtl();
    world.api.getGitlabMergeRequest.mockResolvedValue({ ok: true });
    await loadMr(ctl, 12);
    expect(ctl.detailOf(12)).toMatchObject({ head: null, items: [], timelineError: null, truncated: false, approvals: null, me: null });
    world.api.getGitlabMergeRequest.mockResolvedValue(overview({ timeline: undefined }));
    await loadMr(ctl, 12);
    world.api.getGitlabMergeRequest.mockResolvedValue({ ok: true });
    await loadMr(ctl, 12);
    expect(ctl.detailOf(12).head?.iid).toBe(12);
  });

  test("an error is kept in words, and an older answer does not take a newer one's place", async () => {
    const { ctl } = makeCtl();
    world.api.getGitlabMergeRequest.mockResolvedValue({ ok: false });
    await loadMr(ctl, 12);
    expect(ctl.detailOf(12).error).toBe('Could not read the merge request.');
    world.api.getGitlabMergeRequest.mockResolvedValue({ error: 'Not found' });
    await loadMr(ctl, 12);
    expect(ctl.detailOf(12).error).toBe('Not found');
    const release = hold(world.api.getGitlabMergeRequest);
    const slow = loadMr(ctl, 12);
    world.api.getGitlabMergeRequest.mockResolvedValue(overview());
    await loadMr(ctl, 12);
    release();
    await slow;
    expect(ctl.detailOf(12).head?.iid).toBe(12);
  });
});

describe('the other parts', () => {
  test('the commits, the changed files and the pipelines are read, each into its own part', async () => {
    const { ctl } = makeCtl();
    world.api.getGitlabMergeRequest.mockResolvedValueOnce({ ok: true, commits: [commit('aaaa1111')], truncated: true });
    await loadPart(ctl, 12, 'commits');
    world.api.getGitlabMergeRequest.mockResolvedValueOnce({ ok: true, files: [] });
    await loadPart(ctl, 12, 'changes');
    expect(world.api.getGitlabMergeRequest).toHaveBeenLastCalledWith('p1', PATH, { remote: 'origin', iid: 12, part: 'changes' });
    const detail = ctl.detailOf(12);
    expect([detail.commits.data?.length, detail.commits.truncated, detail.changes.data, detail.changes.truncated]).toEqual([1, true, [], false]);
    world.api.getGitlabMergeRequest.mockResolvedValueOnce({ ok: true });
    await loadPart(ctl, 12, 'commits');
    expect(detail.commits.data).toEqual([]);
  });

  test('a part that cannot be read keeps the error, and a late answer is dropped', async () => {
    const { ctl } = makeCtl();
    world.api.getGitlabMergeRequest.mockResolvedValueOnce({ ok: false });
    await loadPart(ctl, 12, 'changes');
    expect(ctl.detailOf(12).changes.error).toBe('Could not read the changes.');
    world.api.getGitlabMergeRequest.mockResolvedValueOnce({ error: 'Too big' });
    await loadPart(ctl, 12, 'changes');
    expect(ctl.detailOf(12).changes.error).toBe('Too big');
    const release = hold(world.api.getGitlabMergeRequest);
    const slow = loadPart(ctl, 12, 'commits');
    world.api.getGitlabMergeRequest.mockResolvedValueOnce({ ok: true, commits: [commit('bbbb2222')] });
    await loadPart(ctl, 12, 'commits');
    release();
    await slow;
    expect(ctl.detailOf(12).commits.data).toHaveLength(1);
  });

  test('the pipelines open the latest one, which reads its jobs', async () => {
    const { ctl } = makeCtl();
    world.api.getGitlabMergeRequest.mockImplementation((_id, _folder, opts) => Promise.resolve(unchecked<{ part: string }>(opts).part === 'jobs' ? { ok: true, jobs: [job(1)], truncated: false } : { ok: true, pipelines: [pipeline(9), pipeline(8)] }));
    await loadPart(ctl, 12, 'pipelines');
    await flush();
    const detail = ctl.detailOf(12);
    expect([...detail.openPipelines]).toEqual([9]);
    expect(detail.jobs.get(9)?.data).toHaveLength(1);
    expect(world.api.getGitlabMergeRequest).toHaveBeenLastCalledWith('p1', PATH, { remote: 'origin', iid: 12, part: 'jobs', pipeline: 9 });
    await loadPart(ctl, 12, 'pipelines');
    expect([...detail.openPipelines]).toEqual([9]);
    world.api.getGitlabMergeRequest.mockResolvedValue({ ok: true, pipelines: [] });
    await loadPart(ctl, 99, 'pipelines');
    expect(ctl.detailOf(99).openPipelines.size).toBe(0);
  });

  test('the jobs of a pipeline: read, an error in words, and a late answer dropped', async () => {
    const { ctl } = makeCtl();
    world.api.getGitlabMergeRequest.mockResolvedValueOnce({ ok: true });
    await loadJobs(ctl, 12, 9);
    expect(ctl.detailOf(12).jobs.get(9)?.data).toEqual([]);
    world.api.getGitlabMergeRequest.mockResolvedValueOnce({ ok: false });
    await loadJobs(ctl, 12, 9);
    expect(ctl.detailOf(12).jobs.get(9)?.error).toBe('Could not read the jobs.');
    world.api.getGitlabMergeRequest.mockResolvedValueOnce({ error: 'Gone' });
    await loadJobs(ctl, 12, 9);
    expect(ctl.detailOf(12).jobs.get(9)?.error).toBe('Gone');
    const release = hold(world.api.getGitlabMergeRequest);
    const slow = loadJobs(ctl, 12, 9);
    world.api.getGitlabMergeRequest.mockResolvedValueOnce({ ok: true, jobs: [job(2)] });
    await loadJobs(ctl, 12, 9);
    release();
    await slow;
    expect(ctl.detailOf(12).jobs.get(9)?.data).toHaveLength(1);
  });

  test('a pipeline is shown and hidden, and its jobs are read only the first time', async () => {
    const { ctl } = makeCtl();
    world.api.getGitlabMergeRequest.mockResolvedValue({ ok: true, jobs: [job(1)] });
    togglePipeline(ctl, 12, 9);
    await flush();
    expect(world.api.getGitlabMergeRequest).toHaveBeenCalledTimes(1);
    togglePipeline(ctl, 12, 9);
    expect(ctl.detailOf(12).openPipelines.size).toBe(0);
    togglePipeline(ctl, 12, 9);
    expect(world.api.getGitlabMergeRequest).toHaveBeenCalledTimes(1);
    expect(ctl.detailOf(12).openPipelines.has(9)).toBe(true);
  });

  test('a tab is shown, and what it draws is read when it was not', async () => {
    const { ctl } = makeCtl();
    world.api.getGitlabMergeRequest.mockResolvedValue({ ok: true, commits: [commit('aaaa1111')] });
    setTab(ctl, 12, 'commits');
    await flush();
    expect([ctl.detailOf(12).tab, world.api.getGitlabMergeRequest.mock.calls.length]).toEqual(['commits', 1]);
    setTab(ctl, 12, 'overview');
    setTab(ctl, 12, 'commits');
    await flush();
    expect(world.api.getGitlabMergeRequest).toHaveBeenCalledTimes(1);
    ctl.detailOf(12).commits.loading = true;
    ctl.detailOf(12).commits.data = null;
    setTab(ctl, 12, 'commits');
    expect(world.api.getGitlabMergeRequest).toHaveBeenCalledTimes(1);
  });

  test('reading it again forgets the parts, and reads the overview and the tab on show', async () => {
    const { ctl } = makeCtl();
    const detail = ctl.detailOf(12);
    world.api.getGitlabMergeRequest.mockResolvedValue({ ...overview(), commits: [commit('aaaa1111')] });
    detail.commits.data = [];
    detail.jobs.set(1, unchecked<never>(detail.commits));
    await reloadMr(ctl, 12);
    expect([detail.commits.data, detail.jobs.size, world.api.getGitlabMergeRequest.mock.calls.length]).toEqual([null, 0, 1]);
    detail.tab = 'commits';
    await reloadMr(ctl, 12);
    expect(world.api.getGitlabMergeRequest).toHaveBeenCalledTimes(3);
    expect(detail.commits.data).toHaveLength(1);
  });
});

describe('changes', () => {
  test('a change shows a line while it goes, then what GitLab said', async () => {
    const { ctl } = makeCtl();
    const seen: unknown[] = [];
    const stop = ctl.subscribe(() => seen.push(ctl.data.notice));
    world.api.editGitlabMergeRequest.mockResolvedValue({ ok: true, message: 'Title saved.' });
    ctl.data.loadedAt = 5;
    const answer = await change(ctl, { kind: 'title', iid: 12, title: 'x' });
    stop();
    expect(world.api.editGitlabMergeRequest).toHaveBeenCalledWith('p1', PATH, { remote: 'origin', kind: 'title', iid: 12, title: 'x' });
    expect(answer.ok).toBe(true);
    expect(seen).toEqual([
      { kind: 'busy', text: 'Saving…' },
      { kind: 'ok', text: 'Title saved.' },
    ]);
    expect(ctl.data.loadedAt).toBe(0);
  });

  test('no message shows no line, and a refusal shows its words or plain ones', async () => {
    const { ctl } = makeCtl();
    world.api.editGitlabMergeRequest.mockResolvedValueOnce({ ok: true });
    await change(ctl, { kind: 'close' });
    expect(ctl.data.notice).toBeNull();
    world.api.editGitlabMergeRequest.mockResolvedValueOnce({ error: 'Nope' });
    expect((await change(ctl, { kind: 'close' })).ok).toBeUndefined();
    expect(ctl.data.notice).toEqual({ kind: 'error', text: 'Nope' });
    world.api.editGitlabMergeRequest.mockResolvedValueOnce({ ok: false });
    await change(ctl, { kind: 'close' });
    expect(ctl.data.notice).toEqual({ kind: 'error', text: 'GitLab did not take the change.' });
  });

  test('a change to the open merge request names it, then reads the page again; a refusal does not', async () => {
    const { ctl } = makeCtl();
    world.api.getGitlabMergeRequest.mockResolvedValue(overview());
    await changeMr(ctl, 12, { kind: 'close' });
    expect(world.api.editGitlabMergeRequest).toHaveBeenCalledWith('p1', PATH, { remote: 'origin', iid: 12, kind: 'close' });
    expect(world.api.getGitlabMergeRequest).toHaveBeenCalledTimes(1);
    world.api.editGitlabMergeRequest.mockResolvedValueOnce({ error: 'Nope' });
    await changeMr(ctl, 12, { kind: 'close' });
    expect(world.api.getGitlabMergeRequest).toHaveBeenCalledTimes(1);
  });
});

describe('the new merge request', () => {
  test('opening makes a draft, reads the templates and takes the default branch as the target', async () => {
    const { ctl } = makeCtl();
    world.api.getGitlabMergeRequestCandidates.mockResolvedValue({ ok: true, items: [{ name: 'Bug', path: '.gitlab/merge_request_templates/Bug.md' }], ref: 'main' });
    await openNewMr(ctl);
    expect(world.api.getGitlabMergeRequestCandidates).toHaveBeenCalledWith('p1', PATH, { remote: 'origin', kind: 'templates' });
    expect(ctl.data.draft).toMatchObject({ templates: [{ name: 'Bug', path: '.gitlab/merge_request_templates/Bug.md' }], templatesRef: 'main', defaultBranch: 'main', target: 'main' });
    await openNewMr(ctl);
    expect(world.api.getGitlabMergeRequestCandidates).toHaveBeenCalledTimes(1);
  });

  test('templates that cannot be read, or none, leave a draft to write; a target chosen stays', async () => {
    const { ctl } = makeCtl();
    world.api.getGitlabMergeRequestCandidates.mockResolvedValue({ error: 'Nope' });
    await openNewMr(ctl);
    expect(ctl.data.draft).toMatchObject({ templates: [], templatesRef: '' });
    ctl.data.draft = Object.assign(emptyDraft(), { target: 'dev' });
    world.api.getGitlabMergeRequestCandidates.mockResolvedValue({ ok: true, ref: 'main' });
    await openNewMr(ctl);
    expect(ctl.data.draft).toMatchObject({ templates: [], defaultBranch: 'main', target: 'dev' });
    ctl.data.draft = Object.assign(emptyDraft('main'), { target: 'main' });
    world.api.getGitlabMergeRequestCandidates.mockResolvedValue({ ok: true });
    await openNewMr(ctl);
    expect(ctl.data.draft.defaultBranch).toBe('main');
  });

  test('a draft that was left meanwhile is not filled', async () => {
    const { ctl } = makeCtl();
    world.api.getGitlabMergeRequestCandidates.mockImplementation(() => {
      ctl.data.draft = null;
      return Promise.resolve({ ok: true, ref: 'main' });
    });
    await openNewMr(ctl);
    expect(ctl.data.draft).toBeNull();
  });

  test('a template becomes the description, and the editor starts over with it', async () => {
    const { ctl } = makeCtl();
    ctl.data.draft = Object.assign(emptyDraft('main'), { templatesRef: 'main' });
    world.api.getGitlabMergeRequestCandidates.mockResolvedValue({ ok: true, text: '## What' });
    await applyTemplate(ctl, '.gitlab/merge_request_templates/Bug.md');
    expect(world.api.getGitlabMergeRequestCandidates).toHaveBeenCalledWith('p1', PATH, { remote: 'origin', kind: 'template', path: '.gitlab/merge_request_templates/Bug.md', ref: 'main' });
    expect([ctl.data.draft.description, ctl.data.draft.templateVersion]).toEqual(['## What', 1]);
    world.api.getGitlabMergeRequestCandidates.mockResolvedValue({ error: 'Gone' });
    expect((await applyTemplate(ctl, 'x')).error).toBe('Gone');
    expect(ctl.data.notice).toEqual({ kind: 'error', text: 'Gone' });
    world.api.getGitlabMergeRequestCandidates.mockResolvedValue({ ok: false });
    await applyTemplate(ctl, 'x');
    expect(ctl.data.notice?.text).toBe('The template could not be read.');
    ctl.data.draft = null;
    world.api.getGitlabMergeRequestCandidates.mockResolvedValue({ ok: true, text: 'x' });
    expect((await applyTemplate(ctl, 'x')).ok).toBe(true);
    expect(world.api.getGitlabMergeRequestCandidates).toHaveBeenLastCalledWith('p1', PATH, expect.objectContaining({ ref: '' }));
  });

  test('creating sends what was written and opens the page of the new merge request', async () => {
    const { ctl } = makeCtl();
    ctl.data.draft = Object.assign(emptyDraft('main'), {
      source: 'feat/x',
      title: 'Add x',
      description: 'why',
      draft: true,
      squash: true,
      removeSourceBranch: true,
      labels: [{ name: 'bug', color: '', description: '' }],
      assignees: [{ id: 7, username: 'ann', name: 'Ann', avatar: null }],
      reviewers: [{ id: 8, username: 'bob', name: 'Bob', avatar: null }],
      milestone: { id: 4, iid: 1, title: '1.0', state: 'active', dueDate: null },
    });
    world.api.editGitlabMergeRequest.mockResolvedValue({ ok: true, message: 'Merge request created.', result: { iid: 33, url: 'u' } });
    world.api.getGitlabMergeRequest.mockResolvedValue(overview());
    await createMr(ctl);
    await flush();
    expect(world.api.editGitlabMergeRequest).toHaveBeenCalledWith('p1', PATH, {
      remote: 'origin',
      kind: 'create',
      sourceBranch: 'feat/x',
      targetBranch: 'main',
      title: 'Add x',
      description: 'why',
      draft: true,
      squash: true,
      removeSourceBranch: true,
      labels: ['bug'],
      assigneeIds: [7],
      reviewerIds: [8],
      milestoneId: 4,
    });
    expect([ctl.data.draft, ctl.data.view]).toEqual([null, { kind: 'mr', iid: 33 }]);
  });

  test('a refusal keeps the draft; no number sends back to the list; no draft is no merge request', async () => {
    const { ctl } = makeCtl();
    expect(await createMr(ctl)).toEqual({ error: 'There is no merge request to create.' });
    ctl.data.draft = emptyDraft('main');
    world.api.editGitlabMergeRequest.mockResolvedValueOnce({ error: 'Nope' });
    expect((await createMr(ctl)).error).toBe('Nope');
    expect(ctl.data.draft).not.toBeNull();
    world.api.editGitlabMergeRequest.mockResolvedValueOnce({ ok: true, result: null });
    await createMr(ctl);
    expect([ctl.data.draft, ctl.data.view]).toEqual([null, { kind: 'list' }]);
  });
});
