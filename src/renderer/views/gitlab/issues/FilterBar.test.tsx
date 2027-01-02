// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Over the list: the search box, the filter menus, the tabs of open, closed and all issues with their counts.
import { fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

vi.mock('./filters', async (importOriginal) => ({ ...(await importOriginal<typeof import('./filters')>()), openFilter: vi.fn() }));

import { defaultFilter } from '../../../../../shared/src/gitlab-issue-filter';
import { makeCtl, setUpWorld, tearDownWorld } from '../../../../../testing/gitlab-issues-kit';
import type { IssuesController } from './controller';
import { FilterBar } from './FilterBar';
import { openFilter } from './filters';
import { unchecked } from '../../../../../testing/stand-in';

let ctl: IssuesController;
beforeEach(() => {
  setUpWorld();
  ctl = makeCtl({ openCount: 3, closedCount: 4 });
  vi.spyOn(ctl, 'setFilter').mockImplementation(() => {});
  vi.spyOn(ctl, 'setState').mockImplementation(() => {});
});
afterEach(() => {
  tearDownWorld();
  vi.clearAllMocks();
});

const draw = () => {
  const view = render(<FilterBar ctl={ctl} />);
  const pick = (selector: string): HTMLElement => unchecked<HTMLElement>(view.container.querySelector(selector));
  return { ...view, pick };
};

test('the tabs say how many issues each holds, and a click on one reads that state', () => {
  const { pick } = draw();
  expect([pick('#iss-tab-opened').textContent, pick('#iss-tab-closed').textContent, pick('#iss-tab-all').textContent]).toEqual(['3 Open', '4 Closed', '7 All']);
  expect(pick('#iss-tab-opened').className).toContain('on');
  fireEvent.click(pick('#iss-tab-closed'));
  fireEvent.click(pick('#iss-tab-all'));
  expect(vi.mocked(ctl.setState).mock.calls).toEqual([['closed'], ['all']]);
});

test('counts that GitLab did not give are left out of the tabs', () => {
  ctl.data.openCount = null;
  const { pick } = draw();
  expect([pick('#iss-tab-opened').textContent, pick('#iss-tab-all').textContent]).toEqual(['Open', 'All']);
  ctl.data.openCount = 1;
  ctl.data.closedCount = null;
  expect(draw().pick('#iss-tab-all').textContent).toBe('All');
});

test('each filter button opens its menu, and the ones that narrow are marked', () => {
  ctl.data.filter = { ...defaultFilter(), author: 'ann' };
  const { pick, container } = draw();
  expect([...container.querySelectorAll('.pr-filter-btn')].map((button) => button.textContent)).toEqual(['Author', 'Labels', 'Milestones', 'Assignees', 'Confidential', 'Sort']);
  expect(pick('#iss-filter-author').className).toContain('is-on');
  expect(pick('#iss-filter-sort').className).not.toContain('is-on');
  fireEvent.click(pick('#iss-filter-label'));
  expect(openFilter).toHaveBeenCalledWith(ctl, 'label', pick('#iss-filter-label'));
});

test('Enter in the search box searches those words; another key does not', () => {
  const { pick } = draw();
  const box = unchecked<HTMLInputElement>(pick('#iss-search'));
  fireEvent.change(box, { target: { value: ' leak ' } });
  fireEvent.keyDown(box, { key: 'a' });
  expect(ctl.setFilter).not.toHaveBeenCalled();
  fireEvent.keyDown(box, { key: 'Enter' });
  expect(ctl.setFilter).toHaveBeenCalledWith({ ...defaultFilter(), search: 'leak' });
});

test('a filter that narrows can be cleared, and the state of the tab stays', () => {
  const { container } = draw();
  expect(container.querySelector('#iss-clear')).toBeNull();
  ctl.data.filter = { ...defaultFilter(), state: 'closed', labels: ['bug'] };
  const { pick } = draw();
  fireEvent.click(pick('#iss-clear'));
  expect(ctl.setFilter).toHaveBeenCalledWith({ ...defaultFilter(), state: 'closed' });
});
