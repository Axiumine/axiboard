// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Pipelines view as a whole: its side, the page beside it for each place, the notice, the dialogs, and what it
// reads again while it is on screen.
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { PATH, detailOf, flush, jobDetail, makeStore, pick, setUpApi, tearDownApi } from '../../../../../testing/pipelines-kit';
import type { Api } from '../../../../../testing/pipelines-kit';
import type { GitlabController } from '../controller';
import type { GitlabRepository } from '../page-deps';
import { POLL_MS, PipelinesView } from './PipelinesView';
import type { PipelinesStore } from './store';
import { LIST_EVERY_MS } from './store';
import { unchecked } from '../../../../../testing/stand-in';

let api: Api;
let store: PipelinesStore;
beforeEach(() => {
  api = setUpApi();
  store = makeStore();
});
afterEach(() => {
  vi.useRealTimers();
  tearDownApi();
});

const ctl = unchecked<GitlabController>({ project: { id: 'p1' } });
const repo: GitlabRepository = { path: PATH };
const target = { remote: 'origin', host: 'gitlab.com', path: 'acme/widgets', remotes: [] };

async function draw() {
  const view = render(<PipelinesView ctl={ctl} repo={repo} target={target} />);
  await flush();
  return view;
}

describe('the view and its side', () => {
  test('it reads the list when it opens, and draws the side with the pages it can go to', async () => {
    const view = await draw();
    expect(api.getGitlabPipelines).toHaveBeenCalledTimes(1);
    expect(view.container.querySelector('h2')?.textContent).toBe('Pipelines');
    expect([...view.container.querySelectorAll('.act-nav-item')].map((item) => item.textContent)).toEqual(['Pipelines', 'CI/CD file', 'Schedules', 'Runners', 'Environments', 'Deployments']);
    expect(pick(view.container, '[data-nav="pipelines"]').getAttribute('aria-current')).toBe('page');
  });

  test('the side goes to the CI/CD file and to each Manage list, and "Pipelines" comes back', async () => {
    const view = await draw();
    fireEvent.click(pick(view.container, '[data-nav="ci"]'));
    expect(store.page).toEqual({ kind: 'ci' });
    expect(pick(view.container, '[data-nav="ci"]').getAttribute('aria-current')).toBe('page');
    expect(api.getGitlabCiFile).toHaveBeenCalledTimes(1);
    fireEvent.click(pick(view.container, '[data-nav="ci"]'));
    expect(api.getGitlabCiFile).toHaveBeenCalledTimes(1);
    for (const section of ['schedules', 'runners', 'environments', 'deployments']) {
      fireEvent.click(pick(view.container, `[data-nav="${section}"]`));
      expect(store.page).toEqual({ kind: 'manage', section });
      expect(view.container.querySelector('h2')?.textContent).toBe(section.charAt(0).toUpperCase() + section.slice(1));
    }
    fireEvent.click(pick(view.container, '[data-nav="pipelines"]'));
    expect(store.page).toEqual({ kind: 'list' });
    await flush();
    expect(view.container.querySelector('h2')?.textContent).toBe('Pipelines');
  });

  test('a pipeline and a job keep "Pipelines" lit, and each has its page', async () => {
    api.getGitlabPipeline.mockImplementation(() => Promise.resolve({ ok: true, ...detailOf(2005, {}, { name: 'Nightly' }) }));
    api.getGitlabJob.mockImplementation(() => Promise.resolve({ ok: true, ...jobDetail(8) }));
    const view = await draw();
    act(() => store.go({ kind: 'pipeline', id: 2005 }));
    await flush();
    expect(view.container.querySelector('h2')?.textContent).toBe('Nightly');
    expect(pick(view.container, '[data-nav="pipelines"]').getAttribute('aria-current')).toBe('page');
    act(() => store.go({ kind: 'job', id: 8 }));
    await flush();
    expect(view.container.querySelector('h2')?.textContent).toBe('job-8');
    expect(pick(view.container, '[data-nav="pipelines"]').getAttribute('aria-current')).toBe('page');
    expect(pick(view.container, '[data-nav="ci"]').getAttribute('aria-current')).toBeNull();
  });
});

describe('the notice and the dialogs', () => {
  test('the notice of a change is shown and dismissed; an error is an alert', async () => {
    const view = await draw();
    expect(view.container.querySelector('#gitlab-pipelines-notice')).toBeNull();
    act(() => store.setNotice('The schedule is made.'));
    const notice = pick(view.container, '#gitlab-pipelines-notice');
    expect([notice.textContent, notice.getAttribute('role')]).toEqual(['The schedule is made.Dismiss', 'status']);
    act(() => store.setNotice('GitLab said no', true));
    expect(pick(view.container, '#gitlab-pipelines-notice').getAttribute('role')).toBe('alert');
    fireEvent.click(screen.getByText('Dismiss'));
    expect(store.notice).toBeNull();
  });

  test('"Run pipeline" opens its dialog over the page', async () => {
    await draw();
    fireEvent.click(pick(document.body, '[data-act="run-pipeline"]'));
    await flush();
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain('Branch or tag');
  });
});

describe('reading again', () => {
  test('the view looks every two seconds whether the list is due, and stops when it goes', async () => {
    vi.useFakeTimers();
    const view = render(<PipelinesView ctl={ctl} repo={repo} target={target} />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(api.getGitlabPipelines).toHaveBeenCalledTimes(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(POLL_MS);
    });
    expect(api.getGitlabPipelines).toHaveBeenCalledTimes(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(LIST_EVERY_MS);
    });
    expect(api.getGitlabPipelines).toHaveBeenCalledTimes(2);
    view.unmount();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(LIST_EVERY_MS * 2);
    });
    expect(api.getGitlabPipelines).toHaveBeenCalledTimes(2);
  });

  test('a view the Git tab has put away, kept until GitLab is drawn again, asks GitLab nothing', async () => {
    vi.useFakeTimers();
    const view = render(<PipelinesView ctl={ctl} repo={repo} target={target} />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    view.container.remove();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(LIST_EVERY_MS * 3);
    });
    expect(api.getGitlabPipelines).toHaveBeenCalledTimes(1);
  });
});
