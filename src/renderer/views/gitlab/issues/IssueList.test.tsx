// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Issues view's list: its rows, the states when there are none (reading, failed, no issues), the next page and the buttons
// over it.
import { fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { defaultFilter } from '../../../../../shared/src/gitlab-issue-filter';
import { PATH, TARGET, issue, makeCtl, renderLive, setUpWorld, tearDownWorld } from '../../../../../testing/gitlab-issues-kit';
import type { IssuesController } from './controller';
import { IssueList } from './IssueList';
import type { IssuesData } from './model';
import { first } from '../../../../../testing/must';
import { unchecked } from '../../../../../testing/stand-in';

beforeEach(() => {
  setUpWorld();
});
afterEach(tearDownWorld);

function draw(extra: Partial<IssuesData> = {}) {
  const ctl: IssuesController = makeCtl(extra);
  const view = renderLive(ctl, () => <IssueList ctl={ctl} repo={{ path: PATH }} target={TARGET} />);
  const pick = (selector: string): HTMLElement => unchecked<HTMLElement>(view.container.querySelector(selector));
  return { ...view, ctl, pick };
}

test('the heading names the project, and each issue is a row; a click on a row opens its page', () => {
  const { pick, ctl, container } = draw({ items: [issue(1), issue(2)] });
  expect(pick('#iss-summary').textContent).toBe('acme/widgets');
  expect(pick('#iss-summary').title).toBe(PATH);
  expect(container.querySelectorAll('.iss-item')).toHaveLength(2);
  vi.spyOn(ctl, 'go').mockImplementation(() => {});
  fireEvent.click(first(container, '[data-issue="2"] .pr-row'));
  expect(ctl.go).toHaveBeenCalledWith({ kind: 'issue', number: 2 });
});

test('New issue opens the page to write one; Refresh reads again, and is off while the list is read', () => {
  const { pick, ctl } = draw({ items: [issue(1)] });
  vi.spyOn(ctl, 'go').mockImplementation(() => {});
  vi.spyOn(ctl, 'refresh').mockImplementation(() => {});
  fireEvent.click(pick('#iss-new'));
  fireEvent.click(pick('#iss-refresh'));
  expect(ctl.go).toHaveBeenCalledWith({ kind: 'new' });
  expect(ctl.refresh).toHaveBeenCalled();
  expect(unchecked<HTMLButtonElement>(pick('#iss-refresh')).disabled).toBe(false);
});

test('a list that is being read says so, and the refresh button waits', () => {
  const { pick } = draw({ loadedAt: 0, loading: true });
  expect(pick('.git-loading').textContent).toBe('Reading issues…');
  expect(unchecked<HTMLButtonElement>(pick('#iss-refresh')).disabled).toBe(true);
});

test('a list never read says so too', () => {
  expect(draw({ loadedAt: 0 }).pick('.git-loading')).not.toBeNull();
});

test.each([
  ['opened', {}, 'No open issues'],
  ['closed', { state: 'closed' as const }, 'No closed issues'],
  ['all', { state: 'all' as const }, 'No issues'],
  ['narrowed', { labels: ['bug'] }, 'No issues match your search'],
])('an empty list of the %s tab says what it lacks', (_name, change, title) => {
  const { pick } = draw({ filter: { ...defaultFilter(), ...change } });
  expect(pick('.git-empty-title').textContent).toBe(title);
});

test('a list that failed says why, and Try again reads it', () => {
  const { pick, ctl } = draw({ error: 'GitLab is down' });
  expect(pick('.git-empty-title').textContent).toBe('Could not read the issues');
  expect(pick('.git-empty-state').textContent).toContain('GitLab is down');
  vi.spyOn(ctl, 'load').mockResolvedValue();
  fireEvent.click(pick('#iss-retry'));
  expect(ctl.load).toHaveBeenCalledWith();
});

test('the next page can fail while the rows stay, and Load more reads it', () => {
  const { pick, ctl } = draw({ items: [issue(1)], error: 'Page failed', nextPage: 2 });
  expect(pick('.git-empty-title').textContent).toBe('Could not read the issues');
  vi.spyOn(ctl, 'load').mockResolvedValue();
  fireEvent.click(pick('#iss-more'));
  expect(ctl.load).toHaveBeenCalledWith({ more: true });
  expect(pick('#iss-more').textContent).toBe('Load more');
});

test('Load more is off, and says so, while the page is read; with no next page there is none', () => {
  const reading = draw({ items: [issue(1)], nextPage: 2, loading: true });
  expect([reading.pick('#iss-more').textContent, unchecked<HTMLButtonElement>(reading.pick('#iss-more')).disabled]).toEqual(['Reading…', true]);
  reading.unmount();
  expect(draw({ items: [issue(1)], nextPage: null, loading: false }).container.querySelector('#iss-more')).toBeNull();
});

test('the line over the list shows a notice, and can be dismissed', () => {
  const { ctl } = draw({ notice: { kind: 'ok', text: 'Saved' } });
  expect(screen.getByText('Saved')).not.toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
  expect(ctl.data.notice).toBeNull();
});
