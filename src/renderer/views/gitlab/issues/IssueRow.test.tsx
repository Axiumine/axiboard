// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One issue of the list: its mark, meta, labels, what opens it, and its tools and Start button.
import { fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { PATH, PROJECT, TARGET, issue, label, person, setUpWorld, tearDownWorld } from '../../../../../testing/gitlab-issues-kit';
import { IssueRow } from './IssueRow';
import type { Issue } from './model';
import { first } from '../../../../../testing/must';
import { unchecked } from '../../../../../testing/stand-in';

beforeEach(() => {
  setUpWorld();
});
afterEach(tearDownWorld);

const source = { project: PROJECT, repoPath: PATH, target: TARGET };

function draw(item: Issue, onOpen = vi.fn()) {
  const view = render(<IssueRow source={source} issue={item} links={[]} onOpen={onOpen} />);
  const pick = (selector: string): HTMLElement => unchecked<HTMLElement>(view.container.querySelector(selector));
  return { ...view, onOpen, pick, row: pick('.pr-row'), text: (): string => pick('.pr-meta').textContent };
}

describe('what the row says', () => {
  test.each([
    [issue(1), 'pr-state--open', 'opened '],
    [issue(1, { state: 'CLOSED', closedAt: '2026-01-05T00:00:00Z' }), 'pr-state--merged', 'closed '],
  ])('the mark and the words of %#', (item, tone, words) => {
    const { pick, text } = draw(item);
    expect(pick('.pr-state').className).toContain(tone);
    expect(text()).toContain(`ann · ${words}`);
  });

  test('the number, the title, the labels and the confidential mark', () => {
    const { pick, container } = draw(issue(4, { confidential: true, labels: [label('bug'), label('type::feature', 'a8d695')] }));
    expect(pick('.pr-number').textContent).toBe('#4');
    expect(pick('.pr-title').textContent).toBe('Issue 4');
    expect(pick('.iss-item').getAttribute('data-issue')).toBe('4');
    expect(pick('.iss-confidential').textContent).toBe('Confidential');
    expect([...container.querySelectorAll('.pr-label')].map((item) => item.textContent)).toEqual(['bug', 'type::feature']);
  });

  test('a row shows three labels at most, with a +N chip that names the rest in its title', () => {
    const many = ['a', 'b', 'c', 'd', 'e'].map((name) => label(name));
    const { pick, container } = draw(issue(4, { labels: many }));
    expect([...container.querySelectorAll('.pr-label')].map((item) => item.textContent)).toEqual(['a', 'b', 'c', '+2']);
    expect(pick('.iss-more-labels').title).toBe('d, e');
    const three = draw(issue(5, { labels: many.slice(0, 3) }));
    expect(three.container.querySelector('.iss-more-labels')).toBeNull();
  });

  test('a milestone, comments, merge requests, a due date and assignees are told when there are some', () => {
    const none = draw(issue(1));
    expect(none.text()).toMatch(/^#1ann · opened /);
    expect(none.text()).not.toMatch(/milestone|comment|merge|due|assigned/);
    expect(none.container.querySelector('.iss-confidential')).toBeNull();
    none.unmount();
    const one = draw(issue(1, { comments: 1, mergeRequests: 1, dueDate: '2027-02-01', milestone: { id: '5', number: 2, title: 'v2' }, assignees: [person('bob'), person('cy')] }));
    for (const part of ['milestone v2', '1 comment', '1 merge request', 'due 2027-02-01', 'assigned to bob, cy']) expect(one.text()).toContain(part);
    one.unmount();
    expect(draw(issue(1, { comments: 3, mergeRequests: 2 })).text()).toContain('3 comments');
  });
});

describe('opening it', () => {
  test('a click on the row opens it; Enter and Space on the row do, other keys and keys inside do not', () => {
    const { row, onOpen } = draw(issue(1));
    fireEvent.click(row);
    expect(onOpen).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(row, { key: 'Enter' });
    fireEvent.keyDown(row, { key: ' ' });
    expect(onOpen).toHaveBeenCalledTimes(3);
    fireEvent.keyDown(row, { key: 'a' });
    expect(onOpen).toHaveBeenCalledTimes(3);
  });

  test('a click on the tools or the badge does not open it; Start asks for the menu', () => {
    const { pick, onOpen, container } = draw(issue(1));
    fireEvent.click(pick('.pr-actions'));
    fireEvent.click(first(container, '[data-act="copy-url"]'));
    fireEvent.keyDown(first(container, '.ws-item-start'), { key: 'Enter' });
    expect(onOpen).not.toHaveBeenCalled();
    expect(pick('.badge').textContent).toBe('acme/widgets#1');
  });
});
