// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Over the list: the search box, the five filter buttons, Clear filter, and the Open and Closed tabs with their counts.
import { fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { makeCtl, setUpWorld, tearDownWorld, PATH } from '../../../../testing/issues-kit';
import { FilterBar } from './FilterBar';
import { openFilter } from './filters';
import type { IssuesRepoData } from './model';
import { instance, must } from '../../../../testing/must';

vi.mock('./filters', async (importOriginal) => ({ ...(await importOriginal<typeof import('./filters')>()), openFilter: vi.fn() }));

beforeEach(() => {
  setUpWorld();
});
afterEach(() => {
  tearDownWorld();
  vi.clearAllMocks();
});

function draw(extra: Partial<IssuesRepoData> = {}) {
  const rig = makeCtl({ openCount: 3, closedCount: 5, ...extra });
  const setQuery = vi.spyOn(rig.ctl, 'setQuery').mockImplementation(() => {});
  const view = render(<FilterBar ctl={rig.ctl} path={PATH} data={rig.data} />);
  const pick = (selector: string): HTMLElement => must(view.container.querySelector<HTMLElement>(selector));
  return { ...view, ...rig, pick, setQuery, search: instance(pick('#iss-search'), HTMLInputElement) };
}

describe('the search box', () => {
  test('holds the query', () => {
    const { search } = draw({ query: 'is:open label:bug' });
    expect(search.value).toBe('is:open label:bug');
    expect(search.placeholder).toBe('Search issues');
  });

  test('Enter reads the list for what is typed, trimmed', () => {
    const { search, setQuery } = draw();
    search.value = '  is:closed cart  ';
    fireEvent.keyDown(search, { key: 'Enter' });
    expect(setQuery).toHaveBeenCalledWith(PATH, 'is:closed cart');
  });

  test('another key reads nothing', () => {
    const { search, setQuery } = draw();
    search.value = 'cart';
    fireEvent.keyDown(search, { key: 'a' });
    expect(setQuery).not.toHaveBeenCalled();
  });

  test('a query that a menu changed puts its text in the box', () => {
    const { container, rerender, ctl, data } = draw({ query: 'is:open' });
    must(container.querySelector<HTMLInputElement>('#iss-search')).value = 'typed over';
    rerender(<FilterBar ctl={ctl} path={PATH} data={{ ...data, query: 'is:open label:bug' }} />);
    expect(must(container.querySelector<HTMLInputElement>('#iss-search')).value).toBe('is:open label:bug');
  });
});

describe('the filter buttons', () => {
  const KEYS = ['author', 'label', 'milestone', 'assignee', 'sort'] as const;
  const on = (container: HTMLElement): string[] => KEYS.filter((key) => container.querySelector(`#iss-filter-${key}`)?.classList.contains('is-on'));

  test('are all off for the query GitHub opens with', () => {
    const { container } = draw();
    expect(on(container)).toEqual([]);
    expect([...container.querySelectorAll('.pr-filter-btn')].map((button) => button.textContent)).toEqual(['Author', 'Labels', 'Milestones', 'Assignees', 'Sort']);
  });

  test('light up for what the query names', () => {
    const { container } = draw({ query: 'is:open author:ann label:bug milestone:v2 assignee:bob sort:updated-desc' });
    expect(on(container)).toEqual([...KEYS]);
  });

  test('"no:assignee" lights up Assignees, and the default sort does not light Sort', () => {
    const { container } = draw({ query: 'is:open no:assignee sort:created-desc' });
    expect(on(container)).toEqual(['assignee']);
  });

  test.each(KEYS)('%s opens its menu from its button', (key) => {
    const { pick, ctl } = draw();
    fireEvent.click(pick(`#iss-filter-${key}`));
    expect(openFilter).toHaveBeenCalledWith(ctl, PATH, key, pick(`#iss-filter-${key}`));
  });
});

describe('Clear filter', () => {
  test('is not there for the query GitHub opens with', () => {
    expect(draw().container.querySelector('#iss-clear')).toBeNull();
  });

  test('is there for any other, and goes back to the open issues', () => {
    const { pick, setQuery } = draw({ query: 'is:open label:bug' });
    fireEvent.click(pick('#iss-clear'));
    expect(setQuery).toHaveBeenCalledWith(PATH, 'is:open');
  });
});

describe('the Open and Closed tabs', () => {
  test('have their counts, and the one of the query is on', () => {
    const { pick } = draw();
    expect(pick('#iss-tab-open').textContent).toBe('3 Open');
    expect(pick('#iss-tab-closed').textContent).toBe('5 Closed');
    expect(pick('#iss-tab-open').className).toContain('on');
    expect(pick('#iss-tab-closed').className).not.toContain('on');
  });

  test('the closed tab is on for a closed query', () => {
    const { pick } = draw({ query: 'is:closed' });
    expect(pick('#iss-tab-closed').className).toContain('on');
    expect(pick('#iss-tab-open').className).not.toContain('on');
  });

  test('neither is on for a query that takes both', () => {
    const { container } = draw({ query: 'label:bug' });
    expect(container.querySelectorAll('.iss-state-tab.on')).toHaveLength(0);
  });

  test('a click puts the state in the query and keeps the rest', () => {
    const { pick, setQuery } = draw({ query: 'is:open label:bug' });
    fireEvent.click(pick('#iss-tab-closed'));
    expect(setQuery).toHaveBeenLastCalledWith(PATH, 'is:closed label:bug');
    fireEvent.click(pick('#iss-tab-open'));
    expect(setQuery).toHaveBeenLastCalledWith(PATH, 'is:open label:bug');
  });
});
