// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Over the list: the search box, the filter menus, Clear filters, and the state tabs with their counts.
import { fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

vi.mock('./filter-menus', () => ({ openFilter: vi.fn() }));

import { makeCtl, setUpWorld, tearDownWorld } from '../../../../../testing/gitlab-mrs-kit';
import { FilterBar } from './FilterBar';
import { openFilter } from './filter-menus';
import { first, must } from '../../../../../testing/must';
import { unchecked } from '../../../../../testing/stand-in';

beforeEach(() => {
  setUpWorld();
});
afterEach(tearDownWorld);

function draw(extra = {}) {
  const rig = makeCtl(extra);
  const spies = { setFilters: vi.spyOn(rig.ctl, 'setFilters').mockImplementation(() => {}), setState: vi.spyOn(rig.ctl, 'setState').mockImplementation(() => {}), clear: vi.spyOn(rig.ctl, 'clear').mockImplementation(() => {}) };
  const view = render(<FilterBar ctl={rig.ctl} data={rig.data} />);
  const pick = (selector: string): HTMLElement => unchecked<HTMLElement>(view.container.querySelector(selector));
  return { ...view, ...rig, ...spies, pick };
}

describe('the search', () => {
  test('shows the search that is on, and Enter searches for what was typed, trimmed', () => {
    const { pick, setFilters } = draw();
    const box = unchecked<HTMLInputElement>(pick('#mr-search'));
    fireEvent.change(box, { target: { value: '  cart  ' } });
    fireEvent.keyDown(box, { key: 'a' });
    expect(setFilters).not.toHaveBeenCalled();
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(setFilters).toHaveBeenCalledWith({ search: 'cart' });
  });

  test('a search already on is in the box', () => {
    const rig = makeCtl();
    rig.data.filters.search = 'cart';
    expect(must(render(<FilterBar ctl={rig.ctl} data={rig.data} />).container.querySelector<HTMLInputElement>('#mr-search')).value).toBe('cart');
  });
});

describe('the menus', () => {
  test('each button opens its menu, and the ones that are on are marked', () => {
    const rig = makeCtl();
    rig.data.filters.author = 'ann';
    const { container } = render(<FilterBar ctl={rig.ctl} data={rig.data} />);
    const ids = [...container.querySelectorAll('.pr-filter-btn')].map((button) => button.id);
    expect(ids).toEqual(['mr-filter-author', 'mr-filter-assignee', 'mr-filter-reviewer', 'mr-filter-labels', 'mr-filter-milestone', 'mr-filter-target', 'mr-filter-draft', 'mr-filter-sort']);
    expect([...container.querySelectorAll('.pr-filter-btn.is-on')].map((button) => button.id)).toEqual(['mr-filter-author']);
    fireEvent.click(first(container, '#mr-filter-labels'));
    expect(openFilter).toHaveBeenCalledWith(rig.ctl, 'labels', container.querySelector('#mr-filter-labels'));
  });

  test('Clear filters shows when one is on, and clears them', () => {
    expect(draw().container.querySelector('#mr-clear')).toBeNull();
    const rig = makeCtl();
    rig.data.filters.search = 'x';
    const clear = vi.spyOn(rig.ctl, 'clear').mockImplementation(() => {});
    const { container } = render(<FilterBar ctl={rig.ctl} data={rig.data} />);
    fireEvent.click(first(container, '#mr-clear'));
    expect(clear).toHaveBeenCalled();
  });
});

describe('the state tabs', () => {
  test('say how many each holds, "All" included, and a state not counted has no number', () => {
    const { pick } = draw({ counts: { opened: 3, merged: 10, closed: null, all: 13 } });
    expect([pick('#mr-tab-opened').textContent, pick('#mr-tab-merged').textContent, pick('#mr-tab-closed').textContent, pick('#mr-tab-all').textContent]).toEqual(['3 Open', '10 Merged', 'Closed', '13 All']);
  });

  test('the one in use is on, and a click shows another', () => {
    const { pick, setState } = draw();
    expect(pick('#mr-tab-opened').className).toContain(' on');
    expect(pick('#mr-tab-merged').className).not.toContain(' on');
    fireEvent.click(pick('#mr-tab-merged'));
    expect(setState).toHaveBeenCalledWith('merged');
  });
});
