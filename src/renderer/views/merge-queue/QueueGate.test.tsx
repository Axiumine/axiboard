// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { installQueueApi, offState, project, removeQueueApi, repositoryOf, settle, setupOf } from './merge-queue.scenarios';
import { QueueGate } from './QueueGate';
import { resetTabState } from '../factory/tab-state';

afterEach(() => {
  removeQueueApi();
  resetTabState();
});

const onChanged = vi.fn();

async function show(over: Record<string, unknown> = {}, unsupported: string | null = null) {
  const installed = installQueueApi(over);
  const view = render(<QueueGate project={project} state={offState({ unsupported })} onChanged={onChanged} />);
  await settle();
  return { ...installed, view };
}

const answering = (setup: unknown) => ({ getMergeQueueSetup: vi.fn().mockResolvedValue(setup) });
const button = (name: string | RegExp): HTMLButtonElement => screen.getByRole('button', { name });

describe('the screen of a queue that is off', () => {
  test('says what it does, what will check the commits, the ways to land and the effects, then turns it on', async () => {
    const { api, view } = await show();
    const text = (): string => view.container.textContent;
    expect(text()).toContain('each sends its finished commit to the merge queue');
    expect(text()).toContain('Repository: /work/shop');
    expect(text()).toContain('npm ci && npm test');
    expect(text()).toContain('Writes .mq.toml in the main folder, kept out of git, and two git hooks');
    expect(text()).toContain('stop a direct push to main, yours too');
    expect(text()).toContain('core.hooksPath');
    fireEvent.click(screen.getByLabelText('Check, then wait for your yes before landing on main'));
    fireEvent.click(screen.getByLabelText('Land on the branch merge-queue first, and take it to main with one pull request'));
    expect(text()).toContain('Creates the branch merge-queue on origin');
    expect(text()).toContain('stop a direct push to merge-queue');
    fireEvent.click(screen.getByLabelText('Land on main by itself'));
    fireEvent.click(button('Turn on the merge queue'));
    await settle();
    expect(api.activateMergeQueue).toHaveBeenCalledWith('p1', { repository: '/work/shop', landing: 'direct' });
    expect(onChanged).toHaveBeenCalled();
  });

  test('a refusal is shown', async () => {
    await show({ activateMergeQueue: vi.fn().mockResolvedValue({ ok: false, error: 'The default branch is protected.' }) });
    fireEvent.click(button('Turn on the merge queue'));
    await settle();
    expect(screen.getByRole('alert').textContent).toBe('The default branch is protected.');
  });

  test('a refused call is shown', async () => {
    await show({ activateMergeQueue: vi.fn().mockResolvedValue({ error: 'There is no such project.' }) });
    fireEvent.click(button('Turn on the merge queue'));
    await settle();
    expect(screen.getByRole('alert').textContent).toBe('There is no such project.');
  });

  test('one of several repositories is chosen; its own file and its hooks are said', async () => {
    const api = repositoryOf({ root: '/work/api', ownConfig: '[[gates]]\nrun = "make all"', check: '', gate: '', noHooks: 'This repository has hooks of its own.' });
    const { api: calls, view } = await show(answering(setupOf({ repositories: [repositoryOf(), api] })));
    fireEvent.change(screen.getByRole('combobox'), { target: { value: '/work/api' } });
    expect(view.container.textContent).toContain('has its own .mq.toml');
    expect(view.container.textContent).toContain('run = "make all"');
    expect(view.container.textContent).not.toContain('two git hooks');
    expect(view.container.textContent).toContain('This repository has hooks of its own.');
    fireEvent.click(button('Turn on the merge queue'));
    await settle();
    expect(calls.activateMergeQueue).toHaveBeenCalledWith('p1', { repository: '/work/api', landing: 'direct' });
  });

  test('without a check or a default branch it cannot be turned on', async () => {
    const { view } = await show(answering(setupOf({ repositories: [repositoryOf({ check: '', branch: null })] })));
    expect(view.container.textContent).toContain('No command that checks this repository was found');
    expect(view.container.textContent).toContain('git remote set-head origin --auto');
    expect(view.container.textContent).toContain('Land on the default branch by itself');
    expect(view.container.textContent).toContain('stop a direct push to the target branch');
    expect(button('Turn on the merge queue').disabled).toBe(true);
  });

  test('without a repository it says so', async () => {
    const { view } = await show(answering(setupOf({ repositories: [] })));
    expect(view.container.textContent).toContain('No folder of this project is in a git repository with a remote named origin');
  });

  test('a missing program is installed from Installers, and looked for again', async () => {
    const { api, view } = await show(answering(setupOf({ installed: false })));
    expect(view.container.textContent).toContain('Installers tab');
    expect(view.container.textContent).toContain('cargo install queue');
    api.getMergeQueueSetup.mockResolvedValue(setupOf());
    fireEvent.click(button('Check again'));
    await settle();
    expect(button('Turn on the merge queue').disabled).toBe(false);
  });

  test.each([
    ['an error', vi.fn().mockResolvedValue({ error: 'git is missing' })],
    ['a failed call', vi.fn().mockRejectedValue(new Error('git is missing'))],
  ])('says %s and tries again', async (_what, getMergeQueueSetup) => {
    const { api } = await show({ getMergeQueueSetup });
    expect(screen.getByRole('alert').textContent).toContain('git is missing');
    fireEvent.click(button('Try again'));
    expect(api.getMergeQueueSetup).toHaveBeenCalledTimes(2);
  });

  test('on a computer that cannot run it, only that is said', async () => {
    const { api, view } = await show({}, 'The merge queue is not available on this system.');
    expect(view.container.textContent).toContain('not available on this system');
    expect(api.getMergeQueueSetup).not.toHaveBeenCalled();
  });

  test('an answer that comes after the screen is gone is left', async () => {
    const answer = vi.fn<(value: unknown) => void>();
    installQueueApi({
      getMergeQueueSetup: vi.fn(
        () =>
          new Promise((resolve) => {
            answer.mockImplementation(resolve);
          }),
      ),
    });
    const view = render(<QueueGate project={project} state={offState()} onChanged={onChanged} />);
    expect(view.container.textContent).toContain('Looking at the project');
    view.unmount();
    answer(setupOf());
    await settle();
  });

  test('a queue another project has on keeps its way unless another is chosen, and says so', async () => {
    const shared = repositoryOf({ shared: { projects: ['Other'], landing: 'approve' }, noHooks: 'This repository has hooks of its own.' });
    const { api, view } = await show(answering(setupOf({ repositories: [shared] })));
    expect(view.container.textContent).toContain('The queue of this repository is on for Other');
    expect(view.container.textContent).toContain('Writes .mq.toml in the main folder, kept out of git.');
    expect(view.container.textContent).not.toContain('changes it for Other');
    fireEvent.click(screen.getByLabelText('Land on main by itself'));
    expect(view.container.textContent).toContain('changes it for Other too');
    fireEvent.click(screen.getByLabelText('Check, then wait for your yes before landing on main'));
    fireEvent.click(button('Turn on the merge queue'));
    await settle();
    expect(api.activateMergeQueue).toHaveBeenCalledWith('p1', { repository: '/work/shop', landing: 'approve' });
  });
});
