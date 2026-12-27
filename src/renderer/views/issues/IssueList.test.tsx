// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The list of issues: its toolbar, what it says when there are no rows, the rows, and Load more.
import { act, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { issue, makeCtl, renderLive, setUpWorld, tearDownWorld, PATH } from '../../../../testing/issues-kit';
import type { World } from '../../../../testing/issues-kit';
import { IssueList } from './IssueList';
import type { IssuesRepoData } from './model';
import { instance, must } from '../../../../testing/must';

let world: World;
beforeEach(() => {
  world = setUpWorld();
});
afterEach(tearDownWorld);

function draw(extra: Partial<IssuesRepoData> = {}) {
  const rig = makeCtl(extra);
  const spies = {
    go: vi.spyOn(rig.ctl, 'go').mockImplementation(() => {}),
    refresh: vi.spyOn(rig.ctl, 'refresh').mockImplementation(() => {}),
    load: vi.spyOn(rig.ctl, 'load').mockResolvedValue(undefined),
    setRemote: vi.spyOn(rig.ctl, 'setRemote').mockImplementation(() => {}),
  };
  const view = renderLive(rig.ctl, () => <IssueList ctl={rig.ctl} repo={rig.repo} data={rig.data} />);
  const pick = (selector: string): HTMLElement => must(view.container.querySelector<HTMLElement>(selector));
  return { ...view, ...rig, ...spies, pick, rows: (): string[] => [...view.container.querySelectorAll('.iss-item')].map((row) => row.getAttribute('data-issue') ?? '') };
}

const REMOTES = [
  { name: 'origin', slug: 'me/widgets' },
  { name: 'upstream', slug: 'acme/widgets' },
];

describe('the toolbar', () => {
  test('names the repository by its address, with its folder as the title', () => {
    const { pick } = draw();
    expect(pick('.git-tab-title').textContent).toBe('Issues');
    expect(pick('#iss-summary').textContent).toBe('acme/widgets');
    expect(pick('#iss-summary').title).toBe(PATH);
  });

  test('has no remote choice with one remote, or none', () => {
    expect(draw({ remotes: [must(REMOTES[0])] }).container.querySelector('#iss-remote')).toBeNull();
    expect(draw().container.querySelector('#iss-remote')).toBeNull();
  });

  test('has one with two, showing the first when none was asked for, and a change reads the other', () => {
    const { pick, setRemote } = draw({ remotes: REMOTES });
    const select = instance(pick('#iss-remote'), HTMLSelectElement);
    expect([...select.options].map((option) => option.textContent)).toEqual(['origin · me/widgets', 'upstream · acme/widgets']);
    expect(select.value).toBe('origin');
    fireEvent.change(select, { target: { value: 'upstream' } });
    expect(setRemote).toHaveBeenCalledWith(PATH, 'upstream');
  });

  test('shows the remote that was asked for', () => {
    expect(draw({ remotes: REMOTES, remote: 'upstream' }).pick('#iss-remote')).toHaveValue('upstream');
  });

  test('New issue opens the page to write one', () => {
    const { pick, go } = draw();
    fireEvent.click(pick('#iss-new'));
    expect(go).toHaveBeenCalledWith(PATH, { kind: 'new' });
  });

  test('Refresh reads the list again, and is off while it is read', () => {
    const { pick, refresh } = draw();
    fireEvent.click(pick('#iss-refresh'));
    expect(refresh).toHaveBeenCalledWith(PATH);
    expect(instance(pick('#iss-refresh'), HTMLButtonElement).disabled).toBe(false);
    expect(instance(draw({ loading: true }).pick('#iss-refresh'), HTMLButtonElement).disabled).toBe(true);
  });

  test('the line over the list shows a notice, and Dismiss clears it', () => {
    const { container, data, ctl } = draw();
    act(() => {
      ctl.notice(PATH, { kind: 'error', text: 'Nope' });
    });
    expect(container.querySelector('.wt-notice--error')?.textContent).toContain('Nope');
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(data.notice).toBeNull();
  });
});

describe('with no rows', () => {
  test('a failure says why, and Try again reads the list again', () => {
    const { container, pick, load } = draw({ error: 'Sign in to GitHub' });
    expect(container.querySelector('.git-empty-title')?.textContent).toBe('Could not read the issues');
    expect(container.textContent).toContain('Sign in to GitHub');
    fireEvent.click(pick('#iss-retry'));
    expect(load).toHaveBeenCalledWith(PATH);
  });

  test.each([
    ['a list on its way', { loading: true }],
    ['a list never read', { loadedAt: 0 }],
  ])('%s says it is being read', (_name, extra) => {
    expect(draw(extra).container.textContent).toContain('Reading issues…');
  });

  test('an empty list of open issues says there are none', () => {
    const { container } = draw();
    expect(container.querySelector('.git-empty-title')?.textContent).toBe('No open issues');
    expect(container.querySelector('.git-empty-state')?.textContent).toContain('acme/widgets');
  });

  test('an empty list for another query says nothing matches', () => {
    const { container } = draw({ query: 'is:closed label:bug' });
    expect(container.querySelector('.git-empty-title')?.textContent).toBe('No issues match your search');
    expect(container.textContent).toContain('Change the search or the filters, or clear them.');
  });
});

describe('the rows', () => {
  test("are one for each issue, with the sessions' badge", () => {
    const { rows, pick, ctl } = draw({ items: [issue(3), issue(2)] });
    ctl.state.links = [];
    expect(rows()).toEqual(['3', '2']);
    expect(pick('.badge').textContent).toBe('acme/widgets#3');
  });

  test('a click on one opens its page', () => {
    const { container, go } = draw({ items: [issue(3), issue(2)] });
    fireEvent.click(container.querySelectorAll('.pr-row').item(1));
    expect(go).toHaveBeenCalledWith(PATH, { kind: 'issue', number: 2 });
  });

  test('there is no Load more on the last page, and no error line when all is well', () => {
    const { container } = draw({ items: [issue(1)] });
    expect(container.querySelector('#iss-more')).toBeNull();
    expect(container.querySelector('.git-empty-state')).toBeNull();
  });

  test('Load more reads the next page', () => {
    const { pick, load } = draw({ items: [issue(1)], hasNextPage: true });
    expect(pick('#iss-more').textContent).toBe('Load more');
    fireEvent.click(pick('#iss-more'));
    expect(load).toHaveBeenCalledWith(PATH, { more: true });
  });

  test('Load more says it is reading, and is off, while the page is read', () => {
    const reading = instance(draw({ items: [issue(1)], hasNextPage: true, loading: true }).pick('#iss-more'), HTMLButtonElement);
    expect(reading.textContent).toBe('Reading…');
    expect(reading.disabled).toBe(true);
  });

  test('a next page that failed keeps the rows and shows the failure after them', () => {
    const { container, rows, pick, load } = draw({ items: [issue(1)], error: 'HTTP 502' });
    expect(rows()).toEqual(['1']);
    expect(container.querySelector('.git-empty-state')?.textContent).toContain('HTTP 502');
    fireEvent.click(pick('#iss-retry'));
    expect(load).toHaveBeenCalledWith(PATH);
    expect(world.api.getIssues).not.toHaveBeenCalled();
  });
});
