// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The list of merge requests: its toolbar, what it says when there are no rows, the rows, and Load more.
import { act, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { PATH, FULL, makeCtl, renderLive, row, setUpWorld, tearDownWorld } from '../../../../../testing/gitlab-mrs-kit';
import type { MrsData } from './model';
import { MrList } from './MrList';
import { unchecked } from '../../../../../testing/stand-in';

beforeEach(() => {
  setUpWorld();
});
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
  const pick = (selector: string): HTMLElement => unchecked<HTMLElement>(view.container.querySelector(selector));
  return { ...view, ...rig, ...spies, pick, rows: (): string[] => [...view.container.querySelectorAll('.iss-item')].map((item) => item.getAttribute('data-mr') ?? '') };
}

describe('the toolbar', () => {
  test('names the project by its address, with its folder as the title', () => {
    const { pick } = draw();
    expect(pick('.git-tab-title').textContent).toBe('Merge requests');
    expect(pick('#mr-summary').textContent).toBe(FULL);
    expect(pick('#mr-summary').title).toBe(PATH);
  });

  test('New merge request opens the page to write one', () => {
    const { pick, go } = draw();
    fireEvent.click(pick('#mr-new'));
    expect(go).toHaveBeenCalledWith({ kind: 'new' });
  });

  test('Refresh reads again, and is off while it is read', () => {
    const { pick, refresh } = draw();
    fireEvent.click(pick('#mr-refresh'));
    expect(refresh).toHaveBeenCalled();
    expect(unchecked<HTMLButtonElement>(pick('#mr-refresh')).disabled).toBe(false);
    expect(unchecked<HTMLButtonElement>(draw({ loading: true }).pick('#mr-refresh')).disabled).toBe(true);
  });

  test('the line over the list shows a notice, and Dismiss clears it', () => {
    const { container, data, ctl } = draw();
    act(() => {
      ctl.notice({ kind: 'error', text: 'Nope' });
    });
    expect(container.querySelector('.wt-notice--error')?.textContent).toContain('Nope');
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(data.notice).toBeNull();
  });
});

describe('with no rows', () => {
  test('a failure says why, and Try again reads the list again', () => {
    const { pick, load } = draw({ error: 'GitLab is down', loadedAt: 0 });
    expect(pick('.git-empty-title').textContent).toBe('Could not read the merge requests');
    expect(pick('.git-empty-state').textContent).toContain('GitLab is down');
    fireEvent.click(pick('#mr-retry'));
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
    const { pick, rows, go } = draw({ items: [row(3), row(4)] });
    expect(rows()).toEqual(['3', '4']);
    fireEvent.click(pick('[data-mr="4"] .pr-row'));
    expect(go).toHaveBeenCalledWith({ kind: 'mr', iid: 4 });
    expect(document.querySelector('#mr-more')).toBeNull();
  });

  test('Load more shows with a next page, reads it, and says so while it does', () => {
    const { pick, load } = draw({ items: [row(1)], nextPage: 2 });
    expect(pick('#mr-more').textContent).toBe('Load more');
    fireEvent.click(pick('#mr-more'));
    expect(load).toHaveBeenCalledWith({ more: true });
    expect(draw({ items: [row(1)], nextPage: 2, loading: true }).pick('#mr-more').textContent).toBe('Reading…');
  });

  test('an error after rows keeps them and offers to try again', () => {
    const { pick, rows, load } = draw({ items: [row(1)], error: 'Slow down' });
    expect(rows()).toEqual(['1']);
    expect(pick('.git-empty-state').textContent).toContain('Slow down');
    fireEvent.click(pick('#mr-retry'));
    expect(load).toHaveBeenCalled();
  });
});
