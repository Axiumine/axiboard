// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The merge requests view: the list, a merge request's page, its files, pipelines and jobs.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import type { MergeRequestHead, MrApprovals, MrFile, MrTimelineItem } from '@axiboard/shared/remote/dto-gitlab';
import type { ViewTarget } from '../../../src/ui/contract';
import { VIEWS } from '../../../src/views/gitlab/index';
import { createFakeLink, type FakeLink } from '../../support/fake-link';
import { forgesAnswer } from '../../support/forges';
import { renderView, type Rendered } from '../../support/render-view';
import { field, job, mrHead, mrRow, note, person, pipeline, thread } from './fixtures';

const view = VIEWS.find((one) => one.id === 'gitlab.mrs');

const file = (over: Partial<MrFile> & Pick<MrFile, 'path'>): MrFile => ({ oldPath: '', status: 'modified', diff: '', insertions: 1, deletions: 2, tooLarge: false, collapsed: false, ...over });

const FILES: MrFile[] = [
  file({ path: 'added.ts', status: 'added', diff: '@@ -1 +1 @@\n-before\n+after\n' }),
  file({ path: 'large.ts', oldPath: 'old.ts', status: 'renamed', tooLarge: true }),
  file({ path: 'folded.ts', oldPath: 'folded.ts', collapsed: true }),
  file({ path: 'mode.ts', oldPath: 'mode.ts' }),
  file({ path: 'moved.ts', oldPath: 'from.ts', status: 'renamed', diff: '@@ -1 +1 @@\n-x\n+y\n' }),
];

const HEAD = mrHead({
  description: 'What it does',
  draft: true,
  assignees: [person(1, 'ann')],
  reviewers: [person(2, 'bob')],
  milestone: { id: 3, iid: 1, title: 'v1', state: 'active', dueDate: null },
  labels: [{ name: 'bug', color: '', description: '' }],
  mergeError: 'The last merge failed',
});

const APPROVALS: MrApprovals = { approved: false, required: 1, left: 1, approvedBy: [], userHasApproved: false, userCanApprove: true };

const overview = (head: MergeRequestHead, items: MrTimelineItem[] = [], approvals: MrApprovals | null = null) => ({ ok: true, part: 'overview', head, timeline: { items, truncated: false, error: null }, approvals, me: null });

const PARTS: Record<string, unknown> = {
  overview: overview(HEAD, [thread({ notes: [note({ body: 'Why this?' })] })], APPROVALS),
  commits: { ok: true, part: 'commits', truncated: false, commits: [{ sha: 'abc', shortId: 'abc', title: 'Fix it', message: '', authorName: 'Ann', authoredAt: null, url: null }] },
  changes: { ok: true, part: 'changes', truncated: false, files: FILES },
  pipelines: { ok: true, part: 'pipelines', pipelines: [{ id: 55, status: 'failed', url: null, iid: 1, ref: 'feature', sha: 'abc', source: 'push', createdAt: null, updatedAt: null }] },
};

function linkFor(parts: Record<string, unknown> = PARTS): FakeLink {
  return createFakeLink({
    'get-project-forges': forgesAnswer([{ path: '/work/repo', gitlab: true }]),
    'get-gitlab-merge-requests': { ok: true, items: [mrRow()], page: 1, nextPage: null, counts: { opened: 1, merged: 0, closed: 0, all: 1 } },
    'get-gitlab-merge-request': (_project: unknown, _folder: unknown, params: unknown) => parts[String(field(params, 'part'))],
    'get-gitlab-pipeline': { ok: true, pipeline: pipeline({ id: 55 }), stages: [{ name: 'test', status: 'success', jobs: [job()] }], summary: null, variables: null },
    'get-gitlab-job': { ok: true, job: job({ name: 'lint' }), commit: null, pipeline: null },
    'get-gitlab-job-log': { ok: true, text: 'all good', truncated: false },
  });
}

async function show(t: TestContext, link: FakeLink, target: ViewTarget = { projectId: 'p1', focusOn: { iid: '7' } }): Promise<Rendered> {
  assert.ok(view);
  const screen = await renderView(view, target, link, { width: 160, height: 45 });
  t.after(() => screen.destroy());
  return screen;
}

test('the list opens a merge request, and escape goes back to it', async (t) => {
  const link = linkFor();
  const screen = await show(t, link, { projectId: 'p1' });
  assert.match(await screen.frame(), /!7 Add the thing/);
  assert.equal(link.callsOf('get-gitlab-merge-request').length, 0);
  await screen.press('return');
  assert.match(await screen.frame(), /feature → main/);
  assert.equal(link.callsOf('get-gitlab-merge-request').length, 1);
  await screen.press('escape');
  assert.match(await screen.frame(), /1 open/);
});

test('the overview says where the merge request stands', async (t) => {
  const link = linkFor();
  const screen = await show(t, link);
  const frame = await screen.frame();
  for (const part of [/Draft · 1 unresolved thread/, /1 approval left of 1/, /Merge: It is a draft/, /Assignees: ann · Reviewers: bob · Milestone: v1/, /bug/, /The last merge failed/, /draft · Ann · feature → main/]) assert.match(frame, part);
  await screen.press('.');
  assert.match(await screen.frame(), /Merge request !7/);
  await screen.press('escape');
  await screen.press('c');
  assert.match(await screen.frame(), /Comment on !7/);
  await screen.press('escape', 'return');
  assert.match(await screen.frame(), /Comment/);
  await screen.press('escape', 'r');
  assert.equal(link.callsOf('get-gitlab-merge-request').length, 2);
});

test('a merged request and one ready to merge say less', async (t) => {
  for (const head of [mrHead({ state: 'merged' }), mrHead()]) {
    const screen = await show(t, linkFor({ overview: overview(head) }));
    const frame = await screen.frame();
    assert.doesNotMatch(frame, /Merge:/);
    assert.doesNotMatch(frame, /Assignees/);
    assert.match(frame, /Description/);
  }
});

test('the tabs show the commits, the changes with each diff, and the pipelines down to a job', async (t) => {
  const link = linkFor();
  const screen = await show(t, link);
  await screen.press('right');
  assert.match(await screen.frame(), /abc Fix it/);
  await screen.press('right');
  const changes = await screen.frame();
  assert.match(changes, /old\.ts → large\.ts/);
  assert.match(changes, /\+1 -2/);
  await screen.press('return');
  assert.match(await screen.frame(), /after/);
  await screen.press('escape', 'down', 'return');
  assert.match(await screen.frame(), /too large to show/);
  await screen.press('escape', 'down', 'return');
  assert.match(await screen.frame(), /too large to show/);
  await screen.press('escape', 'down', 'return');
  assert.match(await screen.frame(), /No text changed\./);
  await screen.press('escape', 'down', 'return');
  assert.match(await screen.frame(), /moved\.ts/);
  await screen.press('escape', 'right');
  assert.match(await screen.frame(), /#55 feature/);
  await screen.press('return');
  assert.equal(link.callsOf('get-gitlab-pipeline').length, 1);
  assert.match(await screen.frame(), /test › unit/);
  await screen.press('return');
  assert.match(await screen.frame(), /test › lint/);
  assert.match(await screen.frame(), /all good/);
  await screen.press('escape', 'escape');
  assert.match(await screen.frame(), /#55 feature/);
});

test('an answer of another part shows nothing and offers no action', async (t) => {
  const screen = await show(t, linkFor({ overview: PARTS['commits'] }));
  await screen.press('.', 'c');
  const frame = await screen.frame();
  assert.doesNotMatch(frame, /Merge request !7/);
  assert.doesNotMatch(frame, /Comment on/);
});

test('a pipelines tab answered with another part is empty, and left goes round to it', async (t) => {
  const screen = await show(t, linkFor({ overview: PARTS['overview'], pipelines: { ok: true, part: 'jobs', pipeline: 1, jobs: [], truncated: false } }));
  await screen.press('left');
  assert.match(await screen.frame(), /No pipelines\./);
});

test('a discussion that could not be read or was cut says so, and so do cut commits and changes', async (t) => {
  const cut = {
    overview: { ok: true, part: 'overview', head: mrHead(), timeline: { items: [], truncated: true, error: 'Too many requests' }, approvals: null, me: null },
    commits: { ok: true, part: 'commits', truncated: true, commits: [] },
    changes: { ok: true, part: 'changes', truncated: true, files: [] },
  };
  const screen = await show(t, linkFor(cut));
  const frame = await screen.frame();
  assert.match(frame, /The discussion could not be read: Too many requests/);
  assert.match(frame, /Only the first part of the discussion is shown\./);
  await screen.press('right');
  assert.match(await screen.frame(), /The rest is on GitLab\./);
  await screen.press('right');
  assert.match(await screen.frame(), /The rest is on GitLab\./);
});

test('a job run again from a merge request takes the place of the old one, and escape goes back to the pipeline', async (t) => {
  const link = linkFor();
  link.answer('get-gitlab-job', (_project: unknown, _folder: unknown, params: unknown) => ({ ok: true, job: field(params, 'jobId') === 77 ? job({ id: 77, name: 'again' }) : job({ name: 'lint' }), commit: null, pipeline: null }));
  link.answer('edit-gitlab-pipelines', { ok: true, kind: 'retry-job', message: 'Job run again.', jobId: 77 });
  const screen = await show(t, link);
  await screen.press('right', 'right', 'right', 'return', 'return');
  assert.match(await screen.frame(), /test › lint/);
  await screen.press('.', 'return', 'y');
  assert.match(await screen.frame(), /test › again/);
  await screen.press('escape');
  const frame = await screen.frame();
  assert.match(frame, /test › unit/);
  assert.doesNotMatch(frame, /test › lint/);
});

test('while a message is read the arrows are its own, and the tab stays', async (t) => {
  const screen = await show(t, linkFor());
  await screen.press('tab', 'right');
  assert.match(await screen.frame(), /draft · Ann · feature → main/);
  assert.doesNotMatch(await screen.frame(), /abc Fix it/);
  await screen.press('tab', 'right');
  assert.match(await screen.frame(), /abc Fix it/);
});
