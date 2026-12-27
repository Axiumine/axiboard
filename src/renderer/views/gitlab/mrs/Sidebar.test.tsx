// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sidebar of a merge request's page: assignees, reviewers, labels, the milestone and who approved, each with its gear.
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

vi.mock('./pickers', () => ({ pickLabels: vi.fn(), pickMilestone: vi.fn(() => Promise.resolve()), pickPeople: vi.fn() }));

import { ann, approvals, bob, bug, ctxOf, makeCtl, setUpWorld, tearDownWorld } from '../../../../../testing/gitlab-mrs-kit';
import type { World } from '../../../../../testing/gitlab-mrs-kit';
import { pickLabels, pickMilestone, pickPeople } from './pickers';
import { People, Sidebar } from './Sidebar';
import { first } from '../../../../../testing/must';
import { unchecked } from '../../../../../testing/stand-in';

let world: World;
beforeEach(() => {
  world = setUpWorld();
  vi.clearAllMocks();
});
afterEach(tearDownWorld);

const section = (container: HTMLElement, name: string): HTMLElement => first(container, `[data-side="${name}"]`);

describe('what it shows', () => {
  test('the people, the labels and the milestone of the merge request, and who approved', () => {
    const ctx = ctxOf(makeCtl().ctl, {
      head: { assignees: [ann], reviewers: [bob], labels: [bug], milestone: { id: 1, iid: 1, title: '1.0', state: 'active', dueDate: null } },
      detail: { approvals: approvals({ approvedBy: [bob] }) },
    });
    const { container } = render(<Sidebar ctx={ctx} />);
    expect(section(container, 'assignees').textContent).toContain('ann');
    expect(section(container, 'reviewers').textContent).toContain('bob');
    expect(section(container, 'labels').textContent).toContain('bug');
    expect(section(container, 'milestone').textContent).toContain('1.0');
    expect(section(container, 'approvals').textContent).toContain('bob');
  });

  test('says when there is nobody, nothing, and no approval', () => {
    const { container } = render(<Sidebar ctx={ctxOf(makeCtl().ctl)} />);
    expect(section(container, 'assignees').textContent).toContain('No one');
    expect(section(container, 'labels').textContent).toContain('None yet');
    expect(section(container, 'milestone').textContent).toContain('No milestone');
    expect(section(container, 'approvals').textContent).toContain('Not approved yet');
  });

  test('People says who, with a word of its own for none', () => {
    expect(render(<People people={[ann]} />).container.querySelector('.pr-side-person span:last-child')?.textContent).toBe('ann');
    expect(render(<People people={[]} none="Nobody" />).container.textContent).toBe('Nobody');
  });
});

describe('the gears', () => {
  const draw = (extra: Parameters<typeof ctxOf>[1] = {}) => {
    const ctx = ctxOf(makeCtl().ctl, extra);
    const view = render(<Sidebar ctx={ctx} />);
    const gear = (name: string): HTMLElement => unchecked<HTMLElement>(section(view.container, name).querySelector('.pr-side-edit'));
    return { ...view, ctx, gear };
  };

  test('Assignees and Reviewers open the people picker with the ones held, and what is chosen is saved', () => {
    const { gear } = draw({ head: { assignees: [ann], reviewers: [bob] } });
    fireEvent.click(gear('assignees'));
    const assignees = vi.mocked(pickPeople).mock.lastCall?.[0];
    expect(assignees?.current).toEqual([ann]);
    assignees?.done([bob]);
    expect(world.api.editGitlabMergeRequest).toHaveBeenLastCalledWith('p1', '/code/widgets', expect.objectContaining({ kind: 'assignees', userIds: [8] }));
    fireEvent.click(gear('reviewers'));
    const reviewers = vi.mocked(pickPeople).mock.lastCall?.[0];
    expect(reviewers?.current).toEqual([bob]);
    reviewers?.done([]);
    expect(world.api.editGitlabMergeRequest).toHaveBeenLastCalledWith('p1', '/code/widgets', expect.objectContaining({ kind: 'reviewers', userIds: [] }));
  });

  test('Labels open the labels picker, and only what changed is saved', () => {
    const { gear } = draw({ head: { labels: [bug] } });
    fireEvent.click(gear('labels'));
    const options = vi.mocked(pickLabels).mock.lastCall?.[0];
    expect(options?.current).toEqual([bug]);
    options?.done([bug, { name: 'ui', color: '', description: '' }]);
    expect(world.api.editGitlabMergeRequest).toHaveBeenLastCalledWith('p1', '/code/widgets', expect.objectContaining({ kind: 'labels', add: ['ui'], remove: [] }));
  });

  test('Milestone opens the menu, and a choice is saved', () => {
    const { gear, ctx } = draw();
    fireEvent.click(gear('milestone'));
    const [ctl, , current, done] = vi.mocked(pickMilestone).mock.lastCall ?? [];
    expect([ctl, current]).toEqual([ctx.ctl, null]);
    done?.({ id: 4, iid: 1, title: '1.0', state: 'active', dueDate: null });
    expect(world.api.editGitlabMergeRequest).toHaveBeenLastCalledWith('p1', '/code/widgets', expect.objectContaining({ kind: 'milestone', milestoneId: 4 }));
    expect(screen.queryAllByTitle('Edit approvals')).toHaveLength(0);
  });
});
