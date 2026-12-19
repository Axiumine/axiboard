// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The list of merge requests: its toolbar, what it says when there are no rows, the rows, and Load more.
import { act, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { PATH, FULL, makeCtl, renderLive, row, setUpWorld, tearDownWorld } from '../../../../../testing/gitlab-mrs-kit';
import type { MrsData } from './model';
import { MrList } from './MrList';

beforeEach(() => { setUpWorld(); });
afterEach(tearDownWorld);

const source = { project: { id: 'p1' }, repoPath: PATH, host: 'gitlab.com', fullPath: FULL };

function draw(extra: Partial<MrsData> = {}) {
  const rig = makeCtl(extra);
  const spies = {
    go: vi.spyOn(rig.ctl, 'go').mockImplementation(() => {}),
    refresh: vi.spyOn(rig.ctl, 'refresh').mockImplementation(() => {}),
    load: vi.spyOn(rig.ctl, 'load').mockResolvedValue(undefined),
  };
  const view = renderLive(rig.ctl, () => <MrList ctl={rig.ctl} data={rig.data} source={source} />);
  const $ = (selector: string): HTMLElement => view.container.querySelector(selector) as HTMLElement;
  return { ...view, ...rig, ...spies, $, rows: (): string[] => [...view.container.querySelectorAll('.iss-item')].map(item => item.getAttribute('data-mr') ?? '') };
}

describe('the toolbar', () => {
  test('names the project by its address, with its folder as the title', () => {
    const { $ } = draw();
    expect($('.git-tab-title').textContent).toBe('Merge requests');
    expect($('#mr-summary').textContent).toBe(FULL);
    expect($('#mr-summary').title).toBe(PATH);
  });

  test('New merge request opens the page to write one', () => {
    const { $, go } = draw();
    fireEvent.click($('#mr-new'));
    expect(go).toHaveBeenCalledWith({ kind: 'new' });
  });

  test('Refresh reads again, and is off while it is read', () => {
    const { $, refresh } = draw();
    fireEvent.click($('#mr-refresh'));
    expect(refresh).toHaveBeenCalled();
    expect(($('#mr-refresh') as HTMLButtonElement).disabled).toBe(false);
    expect((draw({ loading: true }).$('#mr-refresh') as HTMLButtonElement).disabled).toBe(true);
  });

  test('the line over the list shows a notice, and Dismiss clears it', () => {
    const { container, data, ctl } = draw();
    act(() => { ctl.notice({ kind: 'error', text: 'Nope' }); });
    expect(container.querySelector('.wt-notice--error')?.textContent).toContain('Nope');
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(data.notice).toBeNull();
  });
});

describe('with no rows', () => {
  test('a failure says why, and Try again reads the list again', () => {
    const { $, load } = draw({ error: 'GitLab is down', loadedAt: 0 });
    expect($('.git-empty-title').textContent).toBe('Could not read the merge requests');
    expect($('.git-empty-state').textContent).toContain('GitLab is down');
    fireEvent.click($('#mr-retry'));
    expect(load).toHaveBeenCalled();
  });

  test('reading says so, whether it is the first read or not', () => {
    expect(draw({ loading: true, loadedAt: 5 }).container.textContent).toContain('Reading merge requests…');
    expect(draw({ loadedAt: 0 }).container.textContent).toContain('Reading merge requests…');
  });

  test('an empty project says it has no open merge requests; with a filter or another state, that none match', () => {
    expect(draw().container.querySelector('.git-empty-title')?.textContent).toBe('No open merge requests');
    const filtered = makeCtl();
    filtered.data.filters.author = 'ann';
    expect(renderLive(filtered.ctl, () => <MrList ctl={filtered.ctl} data={filtered.data} source={source} />).container.querySelector('.git-empty-title')?.textContent).toBe('No merge requests match');
    const merged = makeCtl();
    merged.data.filters.state = 'merged';
    expect(renderLive(merged.ctl, () => <MrList ctl={merged.ctl} data={merged.data} source={source} />).container.querySelector('.git-empty-title')?.textContent).toBe('No merge requests match');
  });
});

describe('with rows', () => {
  test('one row each, and a click opens the merge request', () => {
    const { $, rows, go } = draw({ items: [row(3), row(4)] });
    expect(rows()).toEqual(['3', '4']);
    fireEvent.click($('[data-mr="4"] .pr-row'));
    expect(go).toHaveBeenCalledWith({ kind: 'mr', iid: 4 });
    expect(document.querySelector('#mr-more')).toBeNull();
  });

  test('Load more shows with a next page, reads it, and says so while it does', () => {
    const { $, load } = draw({ items: [row(1)], nextPage: 2 });
    expect($('#mr-more').textContent).toBe('Load more');
    fireEvent.click($('#mr-more'));
    expect(load).toHaveBeenCalledWith({ more: true });
    expect(draw({ items: [row(1)], nextPage: 2, loading: true }).$('#mr-more').textContent).toBe('Reading…');
  });

  test('an error after rows keeps them and offers to try again', () => {
    const { $, rows, load } = draw({ items: [row(1)], error: 'Slow down' });
    expect(rows()).toEqual(['1']);
    expect($('.git-empty-state').textContent).toContain('Slow down');
    fireEvent.click($('#mr-retry'));
    expect(load).toHaveBeenCalled();
  });
});
