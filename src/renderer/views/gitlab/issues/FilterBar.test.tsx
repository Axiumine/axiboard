// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Over the list: the search box, the filter menus, the tabs of open, closed and all issues with their counts.
import { fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

vi.mock('./filters', async importOriginal => ({ ...await importOriginal<typeof import('./filters')>(), openFilter: vi.fn() }));

import { defaultFilter } from '../../../../common/gitlab-issue-filter';
import { makeCtl, setUpWorld, tearDownWorld } from '../../../../../testing/gitlab-issues-kit';
import type { IssuesController } from './controller';
import { FilterBar } from './FilterBar';
import { openFilter } from './filters';

let ctl: IssuesController;
beforeEach(() => {
  setUpWorld();
  ctl = makeCtl({ openCount: 3, closedCount: 4 });
  vi.spyOn(ctl, 'setFilter').mockImplementation(() => {});
  vi.spyOn(ctl, 'setState').mockImplementation(() => {});
});
afterEach(() => { tearDownWorld(); vi.clearAllMocks(); });

const draw = () => {
  const view = render(<FilterBar ctl={ctl} />);
  const $ = (selector: string): HTMLElement => view.container.querySelector(selector) as HTMLElement;
  return { ...view, $ };
};

test('the tabs say how many issues each holds, and a click on one reads that state', () => {
  const { $ } = draw();
  expect([$('#iss-tab-opened').textContent, $('#iss-tab-closed').textContent, $('#iss-tab-all').textContent]).toEqual(['3 Open', '4 Closed', '7 All']);
  expect($('#iss-tab-opened').className).toContain('on');
  fireEvent.click($('#iss-tab-closed'));
  fireEvent.click($('#iss-tab-all'));
  expect(vi.mocked(ctl.setState).mock.calls).toEqual([['closed'], ['all']]);
});

test('counts that GitLab did not give are left out of the tabs', () => {
  ctl.data.openCount = null;
  const { $ } = draw();
  expect([$('#iss-tab-opened').textContent, $('#iss-tab-all').textContent]).toEqual(['Open', 'All']);
  ctl.data.openCount = 1;
  ctl.data.closedCount = null;
  expect(draw().$('#iss-tab-all').textContent).toBe('All');
});

test('each filter button opens its menu, and the ones that narrow are marked', () => {
  ctl.data.filter = { ...defaultFilter(), author: 'ann' };
  const { $, container } = draw();
  expect([...container.querySelectorAll('.pr-filter-btn')].map(button => button.textContent)).toEqual(['Author', 'Labels', 'Milestones', 'Assignees', 'Confidential', 'Sort']);
  expect($('#iss-filter-author').className).toContain('is-on');
  expect($('#iss-filter-sort').className).not.toContain('is-on');
  fireEvent.click($('#iss-filter-label'));
  expect(openFilter).toHaveBeenCalledWith(ctl, 'label', $('#iss-filter-label'));
});

test('Enter in the search box searches those words; another key does not', () => {
  const { $ } = draw();
  const box = $('#iss-search') as HTMLInputElement;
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
  const { $ } = draw();
  fireEvent.click($('#iss-clear'));
  expect(ctl.setFilter).toHaveBeenCalledWith({ ...defaultFilter(), state: 'closed' });
});
