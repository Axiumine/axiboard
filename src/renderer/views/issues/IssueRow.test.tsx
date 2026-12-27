// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One issue of the list: its mark, meta, labels, what opens it, and its tools and Start button.
import { fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { issue, setUpWorld, tearDownWorld, NWO, PATH, PROJECT, URL_OF } from '../../../../testing/issues-kit';
import type { World } from '../../../../testing/issues-kit';
import { IssueRow } from './IssueRow';
import { issuePrompt } from './model';
import type { Issue } from './model';
import { must } from '../../../../testing/must';

let world: World;
beforeEach(() => {
  world = setUpWorld();
});
afterEach(tearDownWorld);

const source = { project: PROJECT, repoPath: PATH, nameWithOwner: NWO };

function draw(item: Issue, onOpen = vi.fn()) {
  const view = render(<IssueRow source={source} issue={item} links={[]} onOpen={onOpen} />);
  const pick = (selector: string): HTMLElement => must(view.container.querySelector<HTMLElement>(selector));
  return { ...view, onOpen, pick, row: pick('.pr-row'), text: (): string => pick('.pr-meta').textContent };
}

describe('what the row says', () => {
  test.each([
    [issue(1), 'pr-state--open', 'opened '],
    [issue(1, { state: 'CLOSED', closedAt: '2026-01-05T00:00:00Z' }), 'pr-state--merged', 'closed '],
    [issue(1, { state: 'CLOSED', stateReason: 'NOT_PLANNED', closedAt: '2026-01-05T00:00:00Z' }), 'pr-state--draft', 'closed as not planned '],
  ])('the mark and the words of %#', (item, tone, words) => {
    const { pick, text } = draw(item);
    expect(pick('.pr-state').className).toContain(tone);
    expect(text()).toContain(`ann · ${words}`);
  });

  test('the number, the title and the labels (a label with no id is told by its name)', () => {
    const { pick, container } = draw(
      issue(4, {
        labels: [
          { id: 'L1', name: 'bug', color: 'd73a4a' },
          { id: '', name: 'plain', color: '' },
        ],
      }),
    );
    expect(pick('.pr-number').textContent).toBe('#4');
    expect(pick('.pr-title').textContent).toBe('Issue 4');
    expect(pick('.iss-item').getAttribute('data-issue')).toBe('4');
    expect([...container.querySelectorAll('.pr-label')].map((label) => label.textContent)).toEqual(['bug', 'plain']);
  });

  test('a milestone, its comments (one or more) and its assignees are told when there are some', () => {
    const none = draw(issue(1));
    expect(none.text()).toMatch(/^#1ann · opened /);
    expect(none.text()).not.toMatch(/milestone|comment|assigned/);
    none.unmount();
    const one = draw(
      issue(1, {
        comments: 1,
        milestone: { number: 2, title: 'v2' },
        assignees: [
          { login: 'bob', avatar: null },
          { login: 'cy', avatar: null },
        ],
      }),
    );
    expect(one.text()).toContain('milestone v2');
    expect(one.text()).toContain('1 comment');
    expect(one.text()).not.toContain('1 comments');
    expect(one.text()).toContain('assigned to bob, cy');
    one.unmount();
    expect(draw(issue(1, { comments: 3 })).text()).toContain('3 comments');
  });

  test("the sessions badge is the todos'", () => {
    const { pick } = draw(issue(9));
    expect(pick('.badge').textContent).toBe(`${NWO}#9`);
  });
});

describe('opening the row', () => {
  test('a click opens it', () => {
    const { row, onOpen } = draw(issue(1));
    fireEvent.click(row);
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  test.each(['Enter', ' '])('the key "%s" opens it', (key) => {
    const { row, onOpen } = draw(issue(1));
    fireEvent.keyDown(row, { key });
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  test('another key does not, and neither does a key pressed on a tool', () => {
    const { row, onOpen, pick } = draw(issue(1));
    fireEvent.keyDown(row, { key: 'x' });
    fireEvent.keyDown(pick('.ws-item-start'), { key: 'Enter' });
    expect(onOpen).not.toHaveBeenCalled();
  });

  test('a click on a tool or on the badge does not open it', () => {
    const { pick, onOpen } = draw(issue(1));
    fireEvent.click(pick('.badge'));
    fireEvent.click(pick('[data-act="copy-url"]'));
    fireEvent.click(pick('.ws-item-start'));
    expect(onOpen).not.toHaveBeenCalled();
  });
});

describe('the tools', () => {
  test('Start hands the issue, filed under its key, and the button to the Start menu', () => {
    const item = issue(5);
    const { pick } = draw(item);
    const start = pick('.ws-item-start');
    expect(start.getAttribute('aria-label')).toBe('Start a session on issue #5');
    fireEvent.click(start);
    expect(world.deps.startMenu).toHaveBeenCalledWith(PROJECT, { itemText: `${NWO}#5`, prompt: issuePrompt(NWO, item, PATH) }, start);
  });

  test('the address is copied, and opened here, in a window and in the browser', () => {
    const { pick } = draw(issue(5));
    const url = URL_OF(5);
    fireEvent.click(pick('[data-act="copy-url"]'));
    fireEvent.click(pick('[data-act="view"]'));
    fireEvent.click(pick('[data-act="window"]'));
    fireEvent.click(pick('[data-act="browser"]'));
    expect(world.api.writeClipboard).toHaveBeenCalledWith(url);
    expect(world.deps.openHere).toHaveBeenCalledWith(url, '#5 Issue 5');
    expect(world.api.openWebWindow).toHaveBeenCalledWith(url, '#5 Issue 5');
    expect(world.api.openExternal).toHaveBeenCalledWith(url);
    expect(pick('.pr-link-tools').getAttribute('aria-label')).toBe('Issue #5 on GitHub');
  });
});
