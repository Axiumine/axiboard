// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One merge request of the list: what its row says, the tools on it, the badge of its sessions, and what a click does.
import { fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { FULL, ann, bob, bug, row, setUpWorld, tearDownWorld } from '../../../../../testing/gitlab-mrs-kit';
import type { World } from '../../../../../testing/gitlab-mrs-kit';
import { MrRow, itemTextOf, promptOf } from './MrRow';
import type { MrSource } from './MrRow';
import { callsOf } from '../../../../../testing/must';
import { unchecked } from '../../../../../testing/stand-in';

let world: World;
beforeEach(() => {
  world = setUpWorld();
});
afterEach(tearDownWorld);

const source: MrSource = { project: { id: 'p1' }, repoPath: '/code/widgets', host: 'gitlab.com', fullPath: FULL };

function draw(extra: Parameters<typeof row>[1] = {}, onOpen = vi.fn()) {
  const view = render(<MrRow source={source} mr={row(12, extra)} links={[]} onOpen={onOpen} />);
  const pick = (selector: string): HTMLElement => unchecked<HTMLElement>(view.container.querySelector(selector));
  return { ...view, pick, onOpen };
}

describe('what the row says', () => {
  test('the title, the labels, the number, who opened it and when, and the branches', () => {
    const { pick, container } = draw({ title: 'Fix the cart', labels: [bug] });
    expect(pick('.pr-title').textContent).toBe('Fix the cart');
    expect(pick('.pr-label').textContent).toBe('bug');
    expect(pick('.pr-number').textContent).toBe('!12');
    expect(pick('.pr-meta').textContent).toContain('ann · opened');
    expect(pick('.pr-meta').textContent).toContain('feat/x → main');
    expect(container.querySelector('.pr-state--open')).not.toBeNull();
    expect(pick('.iss-item').getAttribute('data-mr')).toBe('12');
  });

  test('shows at most three labels, and "+N" with the others in its title', () => {
    const labels = ['a', 'b', 'c', 'd', 'e'].map((name) => ({ name, color: '', description: '' }));
    const { container } = draw({ labels });
    const chips = [...container.querySelectorAll('.pr-label')];
    expect(chips.map((label) => label.textContent)).toEqual(['a', 'b', 'c', '+2']);
    expect(chips[3]?.getAttribute('title')).toBe('d\ne');
    expect(draw({ labels: labels.slice(0, 3) }).container.querySelectorAll('.pr-label')).toHaveLength(3);
  });

  test('a merged one says when it was merged, a closed one when it was closed', () => {
    expect(draw({ state: 'merged', mergedAt: '2026-01-05T00:00:00Z' }).pick('.pr-meta').textContent).toContain('merged');
    expect(draw({ state: 'closed', closedAt: '2026-01-05T00:00:00Z' }).pick('.pr-meta').textContent).toContain('closed');
  });

  test('the milestone, the comments, the assignees and the reviewers, when there are any', () => {
    const text = draw({ milestone: { id: 1, iid: 1, title: '1.0', state: 'active', dueDate: null }, comments: 1, assignees: [ann, bob], reviewers: [bob] }).pick('.pr-meta').textContent;
    expect(text).toContain('milestone 1.0');
    expect(text).toContain('1 comment');
    expect(text).not.toContain('1 comments');
    expect(text).toContain('assigned to ann, bob');
    expect(text).toContain('review by bob');
    expect(draw({ comments: 4 }).pick('.pr-meta').textContent).toContain('4 comments');
    const bare = draw().pick('.pr-meta').textContent;
    expect(bare).not.toMatch(/milestone|comment|assigned|review by/);
  });

  test('the chips and the badge of the sessions started on it, under its name', () => {
    const { container } = draw({ draft: true });
    expect(container.querySelector('.pr-badge')?.textContent).toBe('Draft');
    expect(container.querySelector('.badge')?.textContent).toBe('acme/widgets!12');
  });
});

describe('what a click does', () => {
  test('a click on the row opens the merge request, Enter and Space too, a key on a tool does not', () => {
    const { pick, onOpen } = draw();
    fireEvent.click(pick('.pr-row'));
    expect(onOpen).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(pick('.pr-row'), { key: 'Enter' });
    fireEvent.keyDown(pick('.pr-row'), { key: ' ' });
    fireEvent.keyDown(pick('.pr-row'), { key: 'a' });
    expect(onOpen).toHaveBeenCalledTimes(3);
    fireEvent.keyDown(pick('.pr-actions button'), { key: 'Enter', bubbles: true });
    expect(onOpen).toHaveBeenCalledTimes(3);
  });

  test('a click on a tool or the badge area does not open it', () => {
    const { pick, onOpen } = draw();
    fireEvent.click(pick('.pr-actions'));
    fireEvent.click(pick('.pr-actions [title="Copy the address"]'));
    expect(onOpen).not.toHaveBeenCalled();
    expect(world.api.writeClipboard).toHaveBeenCalled();
  });

  test('Start files the session under the project and its number, with a prompt that names the merge request', () => {
    const { pick } = draw({ title: 'Fix' });
    fireEvent.click(pick('.ws-item-start'));
    const [, kind, item] = unchecked<[unknown, string, { itemText: string; prompt: string }]>(callsOf(world.deps.startMenu)[0]);
    expect(kind).toBe('gitlab-mrs');
    expect(item.itemText).toBe('acme/widgets!12');
    expect(item.prompt).toContain('merge request !12 of acme/widgets: "Fix"');
  });
});

test('the name and the prompt are made from the project and the merge request', () => {
  expect(itemTextOf(source, 7)).toBe('acme/widgets!7');
  expect(promptOf(source, { iid: 7, title: 'T', sourceBranch: 'a', targetBranch: 'b' })).toContain('glab mr view 7 --comments --repo gitlab.com/acme/widgets');
});
