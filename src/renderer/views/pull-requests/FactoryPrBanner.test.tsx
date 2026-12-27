// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';

const routing = vi.hoisted(() => ({ showPageTab: vi.fn() }));
vi.mock('../project-page/routing', () => routing);

import { makeItem, makeJob } from '../factory/factory.scenarios';
import { installApi, restoreApi, stateOf } from '../factory/panels.scenarios';
import { forgetWantedJob, wantedJob } from '../factory/pending-job';
import { FactoryPrBanner } from './FactoryPrBanner';
import { instance } from '../../../../testing/must';

const factoryAction = vi.fn();
let counter = 0;

afterEach(() => {
  restoreApi();
  routing.showPageTab.mockReset();
  factoryAction.mockReset();
  forgetWantedJob('x');
});

const made = (patch = {}) => makeJob({ id: 'job-1', stage: 'pr-ready', folder: '/work/app', pr: { number: 7, url: 'https://github.test/acme/app/pull/7' }, item: makeItem({ title: 'Export CSV' }), ...patch });

/** Shows the banner of pull request 7 of /work/app; every test gets a project of its own (the state is shared by project). */
async function show(jobs: ReturnType<typeof makeJob>[], pr: { number: number; url?: string } = { number: 7, url: 'https://github.test/acme/app/pull/7' }, enabled = true, repoPath = '/work/app') {
  const projectId = `banner-${counter++}`;
  factoryAction.mockResolvedValue({ ok: true });
  installApi({
    getFactoryState: vi.fn().mockResolvedValue(stateOf({ jobs }, { enabled })),
    onFactoryChanged: vi.fn(() => () => undefined),
    factoryAction,
  });
  const view = render(<FactoryPrBanner projectId={projectId} repoPath={repoPath} pr={pr} />);
  await waitFor(() => expect(window.api.getFactoryState).toHaveBeenCalled());
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  return { projectId, view };
}

const banner = (): HTMLElement | null => screen.queryByRole('note');

describe('which pull requests get the banner', () => {
  test('one made by the factory, found by number and folder', async () => {
    await show([made()]);
    expect(await screen.findByText('Made by the factory for Export CSV')).toBeInTheDocument();
  });

  test('found by number and URL when the folder is another', async () => {
    await show([made({ folder: '/work/other' })]);
    expect(await screen.findByRole('note')).toBeInTheDocument();
  });

  test('not one with another number, or in another repository', async () => {
    await show([made()], { number: 8, url: 'https://github.test/acme/app/pull/8' });
    expect(banner()).toBeNull();
    await show([made({ folder: '/work/other' })], { number: 7 }, true, '/work/app');
    expect(banner()).toBeNull();
    await show([made({ folder: '/work/other' })], { number: 7, url: 'https://github.test/acme/other/pull/7' });
    expect(banner()).toBeNull();
  });

  test('not a job with no pull request, and not while the factory is off', async () => {
    await show([made({ pr: undefined })]);
    expect(banner()).toBeNull();
    await show([made()], undefined, false);
    expect(banner()).toBeNull();
  });

  test('not when the window has no factory', () => {
    installApi({});
    render(<FactoryPrBanner projectId="banner-none" repoPath="/work/app" pr={{ number: 7 }} />);
    expect(banner()).toBeNull();
  });
});

describe('the banner', () => {
  test('Open the job opens the Factory tab with the job wanted', async () => {
    const { projectId } = await show([made()]);
    fireEvent.click(await screen.findByRole('button', { name: 'Open the job' }));
    expect(routing.showPageTab).toHaveBeenCalledWith({ id: projectId }, 'factory');
    expect(wantedJob(projectId)).toBe('job-1');
    forgetWantedJob(projectId);
  });

  test('Send feedback is there only while the job has its worktree, and sends the text', async () => {
    await show([made()]);
    await screen.findByRole('note');
    expect(screen.queryByRole('button', { name: 'Send feedback' })).toBeNull();
    document.body.innerHTML = '';
    const { projectId } = await show([made({ worktree: '/work/wt' })]);
    fireEvent.click(await screen.findByRole('button', { name: 'Send feedback' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('textbox')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Send feedback' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'What should change?' }), { target: { value: 'Rename it' } });
    fireEvent.click(instance(screen.getAllByRole('button', { name: 'Send feedback' }).at(1), HTMLElement));
    await waitFor(() => expect(factoryAction).toHaveBeenCalledWith(projectId, { op: 'job', jobId: 'job-1', action: { op: 'feedback', text: 'Rename it' } }));
    await waitFor(() => expect(screen.queryByRole('textbox')).toBeNull());
  });

  test('Reject sends the reason, and shows what the engine refuses', async () => {
    const { projectId } = await show([made()]);
    fireEvent.click(await screen.findByRole('button', { name: 'Reject' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Why reject it?' }), { target: { value: 'Not needed' } });
    factoryAction.mockResolvedValueOnce({ error: 'Too late.' });
    fireEvent.click(instance(screen.getAllByRole('button', { name: 'Reject' }).at(1), HTMLElement));
    expect(await screen.findByRole('alert')).toHaveTextContent('Too late.');
    fireEvent.click(instance(screen.getAllByRole('button', { name: 'Reject' }).at(1), HTMLElement));
    await waitFor(() => expect(factoryAction).toHaveBeenLastCalledWith(projectId, { op: 'job', jobId: 'job-1', action: { op: 'reject', reason: 'Not needed' } }));
    await waitFor(() => expect(screen.queryByRole('textbox')).toBeNull());
  });

  test('a job that is over can be opened but not rejected', async () => {
    await show([made({ stage: 'merged' })]);
    await screen.findByRole('note');
    expect(screen.getByRole('button', { name: 'Open the job' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reject' })).toBeNull();
  });
});
