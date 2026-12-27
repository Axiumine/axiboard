// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Merge Requests view as the tab draws it: reading the list when it comes on screen, the page it is on, and what a change
// of project or remote does.
import { fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { PATH, PROJECT, TARGET, flush, head, row, setUpWorld, tearDownWorld } from '../../../../../testing/gitlab-mrs-kit';
import type { World } from '../../../../../testing/gitlab-mrs-kit';
import { GitlabController } from '../controller';
import { MergeRequestsView } from './MergeRequestsView';
import { mrsController } from './controller';
import { unchecked } from '../../../../../testing/stand-in';

let world: World;
beforeEach(() => {
  world = setUpWorld();
});
afterEach(tearDownWorld);

const draw = (target = TARGET) => {
  const ctl = new GitlabController(PROJECT);
  const view = render(<MergeRequestsView ctl={ctl} repo={{ path: PATH }} target={target} />);
  return { ...view, ctl, pick: (selector: string): HTMLElement => unchecked<HTMLElement>(view.container.querySelector(selector)) };
};

describe('the list', () => {
  test('is read when the view comes on screen, for the remote the tab shows, and drawn', async () => {
    world.api.getGitlabMergeRequests.mockResolvedValue({ ok: true, items: [row(3), row(4)], counts: { opened: 2, merged: 0, closed: 0, all: 2 }, nextPage: null });
    const { container, pick } = draw();
    expect(container.textContent).toContain('Reading merge requests…');
    await flush();
    expect(world.api.getGitlabMergeRequests).toHaveBeenCalledWith('p1', PATH, { remote: 'origin', state: 'opened', page: 1, maxAge: 60_000 });
    expect(container.querySelectorAll('.iss-item')).toHaveLength(2);
    expect(pick('#mr-summary').textContent).toBe('acme/widgets');
  });

  test('coming back to it does not read it again while it is fresh', async () => {
    const first = draw();
    await flush();
    first.unmount();
    draw();
    await flush();
    expect(world.api.getGitlabMergeRequests).toHaveBeenCalledTimes(1);
  });

  test('another remote is another project: it is read again', async () => {
    const first = draw();
    await flush();
    first.rerender(<MergeRequestsView ctl={first.ctl} repo={{ path: PATH }} target={{ ...TARGET, remote: 'upstream' }} />);
    await flush();
    expect(world.api.getGitlabMergeRequests).toHaveBeenCalledTimes(2);
    expect(world.api.getGitlabMergeRequests).toHaveBeenLastCalledWith('p1', PATH, expect.objectContaining({ remote: 'upstream' }));
  });
});

describe('the pages', () => {
  test('a click on a row opens the merge request, Back comes back', async () => {
    world.api.getGitlabMergeRequests.mockResolvedValue({ ok: true, items: [row(3)], counts: { opened: 1, merged: 0, closed: 0, all: 1 } });
    world.api.getGitlabMergeRequest.mockResolvedValue({ ok: true, head: head({ iid: 3 }), timeline: { items: [], truncated: false, error: null } });
    const { pick, container } = draw();
    await flush();
    fireEvent.click(pick('[data-mr="3"] .pr-row'));
    await flush();
    expect(container.querySelector('.iss-header')).not.toBeNull();
    fireEvent.click(pick('#mr-back'));
    await flush();
    expect(container.querySelector('#mr-list')).not.toBeNull();
  });

  test('New merge request opens the page to write one', async () => {
    const { pick, container } = draw();
    await flush();
    fireEvent.click(pick('#mr-new'));
    await flush();
    expect(container.textContent).toContain('New merge request');
    expect(container.querySelector('#mr-new-title')).not.toBeNull();
    expect(mrsController(PROJECT, PATH, TARGET).data.view).toEqual({ kind: 'new' });
  });
});
