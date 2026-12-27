// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The dialogs over the Pipelines view: the confirmation of a change, "Run pipeline" with its refs and variables, and the schedule.
import { act, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { flush, makeStore, nth, pick, renderLive, setUpApi, tearDownApi } from '../../../../../testing/pipelines-kit';
import type { Api } from '../../../../../testing/pipelines-kit';
import { Dialogs } from './Dialogs';
import type { Dialog, PipelinesStore } from './store';
import type { Schedule } from './types';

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

async function open(dialog: Dialog | null) {
  store.dialog = dialog;
  const view = renderLive(store, () => <Dialogs store={store} />);
  await flush();
  return view;
}
const primary = (): HTMLElement => pick(document.body, '.gg-dialog-primary');
const error = (): string | null => pick(document.body, '.gg-dialog-error').textContent;

describe('no dialog and confirmations', () => {
  test('with no dialog there is nothing', async () => {
    const view = await open(null);
    expect(view.container.innerHTML).toBe('');
  });

  test('a confirmation does the change, closes, and then does what comes after it', async () => {
    const after = vi.fn();
    await open({ kind: 'confirm', title: 'Delete pipeline?', body: 'Sure?', primaryLabel: 'Yes, delete', danger: true, params: { kind: 'delete-pipeline', pipelineId: 5 }, after });
    expect(screen.getByText('Sure?')).toBeTruthy();
    expect(primary().textContent).toBe('Yes, delete');
    expect(primary().className).toContain('danger');
    fireEvent.click(primary());
    await flush();
    expect(api.editGitlabPipelines).toHaveBeenCalledWith('p1', '/code/widgets', { remote: 'origin', kind: 'delete-pipeline', pipelineId: 5 });
    expect(store.dialog).toBeNull();
    expect(after).toHaveBeenCalledWith(expect.objectContaining({ ok: true }));
  });

  test('a confirmation with nothing to do after it just closes; a refusal shows its words and stays open; Cancel closes', async () => {
    await open({ kind: 'confirm', title: 'Erase job?', body: 'Sure?', primaryLabel: 'Yes', danger: false, params: { kind: 'erase-job', jobId: 1 } });
    api.editGitlabPipelines.mockResolvedValueOnce({ error: 'GitLab says no', code: 'forbidden' });
    fireEvent.click(primary());
    await flush();
    expect(error()).toBe('GitLab says no');
    expect(store.dialog).not.toBeNull();
    api.editGitlabPipelines.mockResolvedValueOnce({ cancelled: true });
    fireEvent.click(primary());
    await flush();
    expect(error()).toBe('GitLab did not do it.');
    fireEvent.click(primary());
    await flush();
    expect(store.dialog).toBeNull();
  });

  test('Cancel closes the dialog', async () => {
    await open({ kind: 'confirm', title: 'x', body: 'y', primaryLabel: 'Go', danger: false, params: { kind: 'erase-job', jobId: 1 } });
    fireEvent.click(pick(document.body, '.gg-dialog-cancel'));
    expect(store.dialog).toBeNull();
  });
});

describe('Run pipeline', () => {
  const form = (extra: Record<string, unknown> = {}) => ({
    ok: true,
    defaultBranch: 'main',
    branches: ['main', 'dev'],
    tags: ['v1'],
    ref: 'main',
    variables: [
      { key: 'DEPLOY_ENV', value: 'staging', description: 'Where to deploy', options: ['staging', 'production'] },
      { key: 'DEBUG', value: '0', description: '', options: [] },
    ],
    ...extra,
  });
  const ref = (): HTMLInputElement => screen.getByLabelText('Branch or tag');

  test('it offers the branches and tags, the default branch, and the variables the file declares', async () => {
    api.getGitlabRunForm.mockResolvedValue(form());
    await open({ kind: 'run' });
    expect(ref()).toHaveValue('main');
    expect([...document.querySelectorAll('#gitlab-run-refs option')].map((o) => o.getAttribute('value'))).toEqual(['main', 'dev', 'v1']);
    expect(screen.getByLabelText('Value of DEPLOY_ENV')).toHaveValue('staging');
    expect(screen.getByLabelText('Value of DEBUG')).toHaveValue('0');
    expect(document.body.textContent).toContain('Where to deploy');
    fireEvent.change(screen.getByLabelText('Value of DEPLOY_ENV'), { target: { value: 'production' } });
    expect(screen.getByLabelText('Value of DEPLOY_ENV')).toHaveValue('production');
    fireEvent.click(pick(document.body, '.gg-dialog-cancel'));
    expect(store.dialog).toBeNull();
  });

  test('a ref typed is searched after a moment; a ref left reads its variables, and what was typed for a name is kept', async () => {
    api.getGitlabRunForm.mockResolvedValue(form());
    await open({ kind: 'run' });
    vi.useFakeTimers();
    fireEvent.change(screen.getByLabelText('Value of DEBUG'), { target: { value: '1' } });
    fireEvent.change(ref(), { target: { value: 'de' } });
    fireEvent.change(ref(), { target: { value: 'dev' } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    expect(api.getGitlabRunForm).toHaveBeenLastCalledWith('p1', '/code/widgets', { remote: 'origin', query: 'dev' });
    api.getGitlabRunForm.mockResolvedValue(
      form({
        variables: [
          { key: 'DEBUG', value: '0', description: '', options: [] },
          { key: 'EXTRA', value: 'e', description: '', options: [] },
        ],
      }),
    );
    fireEvent.blur(ref());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(api.getGitlabRunForm).toHaveBeenLastCalledWith('p1', '/code/widgets', { remote: 'origin', query: '', ref: 'dev' });
    expect(screen.getByLabelText('Value of DEBUG')).toHaveValue('1');
    expect(screen.getByLabelText('Value of EXTRA')).toHaveValue('e');
    fireEvent.change(ref(), { target: { value: '  ' } });
    fireEvent.blur(ref());
    expect(api.getGitlabRunForm).toHaveBeenCalledTimes(3);
  });

  test('a variable can be added, changed in name, value and type, and removed; a name typed is kept when the refs are read again', async () => {
    api.getGitlabRunForm.mockResolvedValue(form({ variables: [] }));
    await open({ kind: 'run' });
    fireEvent.click(screen.getByText('Add a variable'));
    fireEvent.change(screen.getByLabelText('Variable name'), { target: { value: 'CERT' } });
    fireEvent.change(screen.getByLabelText('Value of CERT'), { target: { value: 'pem' } });
    fireEvent.change(screen.getByLabelText('Type of CERT'), { target: { value: 'file' } });
    fireEvent.change(screen.getByLabelText('Type of CERT'), { target: { value: 'env_var' } });
    fireEvent.change(screen.getByLabelText('Type of CERT'), { target: { value: 'file' } });
    expect(screen.getByLabelText('Type of CERT')).toHaveValue('file');
    fireEvent.click(screen.getByText('Add a variable'));
    expect(screen.getAllByLabelText('Variable name')).toHaveLength(2);
    fireEvent.click(nth(screen.getAllByLabelText('Remove the variable'), 1));
    expect(screen.getAllByLabelText('Variable name')).toHaveLength(1);
    expect(screen.getByLabelText('Value of CERT')).toHaveValue('pem');
  });

  test('it runs the pipeline on the ref with the variables that have a name, and opens the pipeline it made', async () => {
    api.getGitlabRunForm.mockResolvedValue(form());
    api.editGitlabPipelines.mockResolvedValueOnce({ ok: true, kind: 'run', message: 'A pipeline is running on main.', pipelineId: 900 });
    await open({ kind: 'run' });
    fireEvent.click(screen.getByText('Add a variable'));
    fireEvent.change(screen.getByLabelText('Type of DEPLOY_ENV'), { target: { value: 'file' } });
    fireEvent.click(primary());
    await flush();
    expect(api.editGitlabPipelines).toHaveBeenCalledWith('p1', '/code/widgets', {
      remote: 'origin',
      kind: 'run',
      ref: 'main',
      variables: [
        { key: 'DEPLOY_ENV', value: 'staging', variableType: 'file' },
        { key: 'DEBUG', value: '0', variableType: 'env_var' },
      ],
    });
    expect(store.dialog).toBeNull();
    expect(store.page).toEqual({ kind: 'pipeline', id: 900 });
  });

  test('a run GitLab answers without a pipeline just closes the dialog; a ref left empty is not sent; a refusal is shown', async () => {
    api.getGitlabRunForm.mockResolvedValue(form({ variables: [], ref: '' }));
    await open({ kind: 'run' });
    fireEvent.click(primary());
    await flush();
    expect(error()).toBe('Pick the branch or the tag to run on.');
    expect(api.editGitlabPipelines).not.toHaveBeenCalled();
    fireEvent.change(ref(), { target: { value: 'main' } });
    api.editGitlabPipelines.mockResolvedValueOnce({ error: 'ref is invalid', code: 'glab-failed' });
    fireEvent.click(primary());
    await flush();
    expect(error()).toBe('ref is invalid');
    api.editGitlabPipelines.mockResolvedValueOnce({ cancelled: true });
    fireEvent.click(primary());
    await flush();
    expect(error()).toBe('GitLab did not run the pipeline.');
    fireEvent.click(primary());
    await flush();
    expect(store.dialog).toBeNull();
    expect(store.page).toEqual({ kind: 'list' });
  });

  test('when GitLab cannot be read the dialog says so and stays usable', async () => {
    api.getGitlabRunForm.mockResolvedValueOnce({ error: 'GitLab is down', code: 'network' });
    await open({ kind: 'run' });
    expect(pick(document.body, '[data-run-note]').textContent).toBe('GitLab is down');
    api.getGitlabRunForm.mockResolvedValueOnce({ cancelled: true });
    fireEvent.change(ref(), { target: { value: 'x' } });
    fireEvent.blur(ref());
    await flush();
    expect(pick(document.body, '[data-run-note]').textContent).toBe('GitLab could not be read.');
    api.getGitlabRunForm.mockResolvedValue(form());
    fireEvent.blur(ref());
    await flush();
    expect(document.body.querySelector('[data-run-note]')).toBeNull();
  });
});

describe('the schedule dialog', () => {
  const schedule: Schedule = { id: 4, description: 'Nightly', ref: 'refs/heads/main', cron: '0 1 * * *', timezone: 'Europe/Rome', nextRunAt: null, active: false, owner: null, lastPipeline: null };

  test('a new schedule is made from what is typed', async () => {
    await open({ kind: 'schedule', schedule: null });
    expect(screen.getByLabelText('Interval pattern (cron)')).toHaveValue('0 3 * * *');
    fireEvent.change(screen.getByLabelText('Description'), { target: { value: ' Weekly ' } });
    fireEvent.change(screen.getByLabelText('Branch or tag'), { target: { value: 'main' } });
    fireEvent.change(screen.getByLabelText('Interval pattern (cron)'), { target: { value: '0 2 * * 0' } });
    fireEvent.change(screen.getByLabelText('Time zone'), { target: { value: 'Europe/Rome' } });
    fireEvent.click(screen.getByLabelText('Active'));
    fireEvent.click(primary());
    await flush();
    expect(api.editGitlabPipelines).toHaveBeenCalledWith('p1', '/code/widgets', { remote: 'origin', kind: 'schedule-create', description: 'Weekly', ref: 'main', cron: '0 2 * * 0', timezone: 'Europe/Rome', active: false });
    expect(store.dialog).toBeNull();
  });

  test('a schedule is edited from what it holds, and a refusal is shown', async () => {
    await open({ kind: 'schedule', schedule });
    expect(screen.getByLabelText('Branch or tag')).toHaveValue('main');
    expect(screen.getByLabelText('Time zone')).toHaveValue('Europe/Rome');
    expect(screen.getByLabelText('Active')).not.toBeChecked();
    fireEvent.change(screen.getByLabelText('Time zone'), { target: { value: 'UTC' } });
    api.editGitlabPipelines.mockResolvedValueOnce({ error: 'cron is invalid' });
    fireEvent.click(primary());
    await flush();
    expect(error()).toBe('cron is invalid');
    expect(api.editGitlabPipelines).toHaveBeenLastCalledWith('p1', '/code/widgets', { remote: 'origin', kind: 'schedule-edit', scheduleId: 4, description: 'Nightly', ref: 'main', cron: '0 1 * * *', timezone: 'UTC', active: false });
    api.editGitlabPipelines.mockResolvedValueOnce({ cancelled: true });
    fireEvent.click(primary());
    await flush();
    expect(error()).toBe('GitLab did not save the schedule.');
    fireEvent.click(primary());
    await flush();
    expect(store.dialog).toBeNull();
  });

  test('Cancel closes the dialog', async () => {
    await open({ kind: 'schedule', schedule });
    fireEvent.click(pick(document.body, '.gg-dialog-cancel'));
    expect(store.dialog).toBeNull();
  });
});
