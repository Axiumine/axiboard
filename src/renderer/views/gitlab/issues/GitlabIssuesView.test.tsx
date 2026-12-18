// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The GitLab tab's Issues view as the tab mounts it: it reads the list of the project's remote, opens an issue and the new issue
// page, and starts again on another remote.
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { PATH, PROJECT, flush, head, issue, setUpWorld, tearDownWorld, timeline } from '../../../../../testing/gitlab-issues-kit';
import type { World } from '../../../../../testing/gitlab-issues-kit';
import { GitlabController } from '../controller';
import type { GitlabTarget } from '../model';
import { GitlabIssuesView } from './GitlabIssuesView';

let world: World;
beforeEach(() => {
  world = setUpWorld();
  world.api.getGitlabIssues.mockResolvedValue({ ok: true, items: [issue(1), issue(2)], nextPage: null, openCount: 2, closedCount: 0, page: 1 });
});
afterEach(tearDownWorld);

const target = (extra: Partial<GitlabTarget> = {}): GitlabTarget => ({ remote: 'origin', host: 'gitlab.com', path: 'acme/widgets', remotes: [], ...extra });

function draw(shown = target()) {
  const tab = new GitlabController(PROJECT);
  const view = render(<GitlabIssuesView ctl={tab} repo={{ path: PATH }} target={shown} />);
  return { ...view, redraw: (next: GitlabTarget) => view.rerender(<GitlabIssuesView ctl={tab} repo={{ path: PATH }} target={next} />) };
}

test('the list of the project is read and drawn', async () => {
  const { container } = draw();
  await flush();
  expect(world.api.getGitlabIssues).toHaveBeenCalledWith('p1', PATH, expect.objectContaining({ remote: 'origin', page: 1 }));
  expect(container.querySelectorAll('.iss-item')).toHaveLength(2);
  expect(container.querySelector('#iss-summary')?.textContent).toBe('acme/widgets');
});

test('a click on an issue opens its page, and Issues goes back', async () => {
  const { container } = draw();
  await flush();
  world.api.getGitlabIssue.mockResolvedValue({ ok: true, issue: head({ title: 'The first' }), timeline: timeline() });
  fireEvent.click(container.querySelector('[data-issue="1"] .pr-row') as HTMLElement);
  await flush();
  expect(container.querySelector('.iss-title')?.textContent).toContain('The first');
  fireEvent.click(screen.getByRole('button', { name: 'Issues' }));
  await flush();
  expect(container.querySelector('.iss-list, #iss-list')).not.toBeNull();
});

test('New issue opens the page to write one', async () => {
  const { container } = draw();
  await flush();
  fireEvent.click(container.querySelector('#iss-new') as HTMLElement);
  await flush();
  expect(container.querySelector('#iss-new-title')).not.toBeNull();
  expect(world.api.getGitlabIssueTemplates).toHaveBeenCalledWith('p1', PATH, { remote: 'origin' });
});

test('another remote is another project: its issues are read, the page that was open is left', async () => {
  const { container, redraw } = draw();
  await flush();
  fireEvent.click(container.querySelector('#iss-new') as HTMLElement);
  await flush();
  world.api.getGitlabIssues.mockResolvedValue({ ok: true, items: [issue(9)], nextPage: null, openCount: 1, closedCount: 0, page: 1 });
  redraw(target({ remote: 'fork', path: 'ann/widgets' }));
  await flush();
  expect(world.api.getGitlabIssues).toHaveBeenLastCalledWith('p1', PATH, expect.objectContaining({ remote: 'fork' }));
  expect(container.querySelectorAll('.iss-item')).toHaveLength(1);
  expect(container.querySelector('#iss-summary')?.textContent).toBe('ann/widgets');
});
