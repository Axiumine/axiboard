// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What stands between a merge request and its merge, and the buttons: approve, mark ready, rebase, close, reopen, merge.
import { fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { ann, approvals, bob, ctxOf, flush, makeCtl, renderLive, setUpWorld, tearDownWorld } from '../../../../../testing/gitlab-mrs-kit';
import type { World } from '../../../../../testing/gitlab-mrs-kit';
import { MergeBox, statusRows } from './MergeBox';
import { callsOf } from '../../../../../testing/must';
import { unchecked } from '../../../../../testing/stand-in';

let world: World;
beforeEach(() => {
  world = setUpWorld();
});
afterEach(tearDownWorld);

function draw(extra: Parameters<typeof ctxOf>[1] = {}) {
  const ctx = ctxOf(makeCtl().ctl, extra);
  const view = renderLive(ctx.ctl, () => <MergeBox ctx={ctx} />);
  const rows = (): string[] => [...view.container.querySelectorAll('.pr-status-row')].map((row) => row.textContent);
  const pick = (selector: string): HTMLElement => unchecked<HTMLElement>(view.container.querySelector(selector));
  return { ...view, ctx, rows, pick };
}

const sentKinds = (): string[] => callsOf(world.api.editGitlabMergeRequest).map((call) => unchecked<{ kind: string }>(call[2]).kind);
const press = async (id: string, view: ReturnType<typeof draw>): Promise<void> => {
  fireEvent.click(view.pick(id));
  await flush();
};

describe('what is known', () => {
  test('the merge status, the pipeline, who approved and what is left, the threads, the branch', () => {
    const { rows } = draw({
      head: {
        mergeability: { code: 'discussions_not_resolved', text: 'Threads are not resolved', tone: 'blocked' },
        pipeline: { id: 1, status: 'running', url: null },
        blockingDiscussionsResolved: false,
        divergedCommits: 3,
        rebaseInProgress: true,
        mergeError: 'Branch was modified',
      },
      detail: { approvals: approvals({ approvedBy: [ann, bob], left: 1, required: 2 }) },
    });
    expect(rows()).toEqual(['Threads are not resolved', 'Pipeline running', 'Approved by ann, bob', '1 approval left of 2', 'Some threads are not resolved', 'The target branch is 3 commits ahead', 'The branch is being rebased', 'Branch was modified']);
  });

  test('a ready merge request with a passing pipeline, an approval and one commit behind', () => {
    const { rows, container } = draw({ head: { pipeline: { id: 1, status: 'success', url: null }, divergedCommits: 1 }, detail: { approvals: approvals({ approved: true, approvedBy: [ann] }) } });
    expect(rows()).toEqual(['Ready to merge', 'Pipeline passed', 'Approved by ann', 'The target branch is 1 commit ahead']);
    expect(container.querySelectorAll('.pr-dot--ok')).toHaveLength(3);
  });

  test('kinds: waiting, failing and unknown pipelines each have their dot; a status with no words has no row', () => {
    const rows = (head: Parameters<typeof ctxOf>[1]) => statusRows(ctxOf(makeCtl().ctl, head)).map((row) => row.kind);
    expect(rows({ head: { mergeability: { code: 'checking', text: 'Checking', tone: 'wait' }, pipeline: { id: 1, status: 'failed', url: null } } })).toEqual(['wait', 'fail']);
    expect(rows({ head: { mergeability: { code: '', text: '', tone: 'none' }, pipeline: { id: 1, status: 'skipped', url: null } } })).toEqual(['wait']);
    expect(rows({ head: { mergeability: { code: 'conflict', text: 'It has conflicts', tone: 'blocked' } } })).toEqual(['fail']);
  });

  test('only an open merge request has a merge status, threads or a branch to tell of', () => {
    const { rows } = draw({ head: { state: 'merged', blockingDiscussionsResolved: false, divergedCommits: 2 } });
    expect(rows()).toEqual(['Merged.']);
  });
});

describe('after the end', () => {
  test('a merged one says who merged it, and has no buttons', () => {
    const { container, pick } = draw({ head: { state: 'merged', mergedBy: bob } });
    expect(pick('.pr-status-row').textContent).toBe('Merged by bob.');
    expect(container.querySelector('button')).toBeNull();
    expect(pick('.pr-dot--ok')).not.toBeNull();
  });

  test('a merged one of nobody known, and a closed one that can be reopened', async () => {
    expect(draw({ head: { state: 'merged' } }).pick('.pr-status-row').textContent).toBe('Merged.');
    const view = draw({ head: { state: 'closed', closedBy: ann } });
    expect(view.pick('.pr-status-row').textContent).toBe('Closed by ann.');
    expect(view.container.querySelector('.pr-dot--muted')).not.toBeNull();
    await press('#mr-reopen', view);
    expect(sentKinds()).toEqual(['reopen']);
    expect(draw({ head: { state: 'closed' } }).pick('.pr-status-row').textContent).toBe('Closed.');
  });
});

describe('the buttons of an open merge request', () => {
  test('Mark as draft, Close and (for the one who may) Approve', async () => {
    const view = draw({ detail: { approvals: approvals() } });
    await press('#mr-approve', view);
    await press('#mr-draft', view);
    await press('#mr-close', view);
    expect(sentKinds()).toEqual(['approve', 'draft', 'close']);
    expect(view.container.querySelector('#mr-unapprove')).toBeNull();
    expect(view.container.querySelector('#mr-rebase')).toBeNull();
  });

  test('a draft is marked ready; one already approved by the user can be revoked', async () => {
    const view = draw({ head: { draft: true }, detail: { approvals: approvals({ userHasApproved: true }) } });
    expect(view.pick('#mr-draft').textContent).toBe('Mark as ready');
    expect(view.container.querySelector('#mr-approve')).toBeNull();
    await press('#mr-unapprove', view);
    expect(sentKinds()).toEqual(['unapprove']);
  });

  test('Rebase shows when the branch is behind or GitLab says it needs one, and is off while one runs', async () => {
    const view = draw({ head: { divergedCommits: 2 } });
    await press('#mr-rebase', view);
    expect(sentKinds()).toEqual(['rebase']);
    expect(draw({ head: { mergeability: { code: 'need_rebase', text: 'It needs a rebase', tone: 'blocked' } } }).pick('#mr-rebase')).not.toBeNull();
    expect(unchecked<HTMLButtonElement>(draw({ head: { divergedCommits: 1, rebaseInProgress: true } }).pick('#mr-rebase')).disabled).toBe(true);
  });

  test('a refusal is shown by the button, and the button comes back', async () => {
    world.api.editGitlabMergeRequest.mockResolvedValueOnce({ error: 'Nope' });
    const view = draw();
    await press('#mr-close', view);
    expect(screen.getByRole('alert').textContent).toBe('Nope');
    expect(unchecked<HTMLButtonElement>(view.pick('#mr-close')).disabled).toBe(false);
    world.api.editGitlabMergeRequest.mockResolvedValueOnce({ ok: false });
    await press('#mr-close', view);
    expect(screen.getByRole('alert').textContent).toBe('GitLab did not take the change.');
    await press('#mr-close', view);
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('merging', () => {
  test('Merge sends the options as set, starting from what the merge request says', async () => {
    const view = draw({ head: { squash: true, removeSourceBranch: true } });
    const boxes = [...view.container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')];
    expect(boxes.map((box) => box.checked)).toEqual([true, true]);
    boxes.forEach((box) => fireEvent.click(box));
    await press('#mr-merge', view);
    expect(world.api.editGitlabMergeRequest).toHaveBeenCalledWith('p1', '/code/widgets', expect.objectContaining({ kind: 'merge', squash: false, removeSourceBranch: false, whenPipelineSucceeds: false }));
    expect(view.pick('#mr-merge').textContent).toBe('Merge');
  });

  test('with the pipeline still running it waits for it, and says so', async () => {
    const view = draw({ head: { mergeability: { code: 'ci_still_running', text: 'The pipeline is still running', tone: 'wait' } } });
    expect(view.pick('#mr-merge').textContent).toBe('Merge when the pipeline succeeds');
    await press('#mr-merge', view);
    expect(world.api.editGitlabMergeRequest).toHaveBeenCalledWith('p1', '/code/widgets', expect.objectContaining({ whenPipelineSucceeds: true }));
  });

  test('is off when something blocks it, with the reason as the title; a draft and one the user may not merge too', () => {
    const blocked = draw({ head: { mergeability: { code: 'conflict', text: 'It has conflicts', tone: 'blocked' } } });
    expect(unchecked<HTMLButtonElement>(blocked.pick('#mr-merge')).disabled).toBe(true);
    expect(blocked.pick('#mr-merge').title).toBe('It has conflicts');
    expect(unchecked<HTMLButtonElement>(draw({ head: { draft: true } }).pick('#mr-merge')).disabled).toBe(true);
    const denied = draw({ head: { canMerge: false } });
    expect(unchecked<HTMLButtonElement>(denied.pick('#mr-merge')).disabled).toBe(true);
    expect(denied.pick('#mr-merge').title).toBe('Your account may not merge here');
    expect(draw().pick('#mr-merge').title).toBe('');
  });
});
