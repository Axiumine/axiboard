// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The run page of the Actions tab: the menu of the run, the actions that need a run and the dialogs they open.
// Run: npx vitest run src/renderer/views/actions/run/RunView.coverage-c.test.tsx
import { callArg } from '../../../../../testing/must';
import { nth } from '../../../../../testing/nth';
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { installApi, jobInfo, lastMenu, menuItem, makeHost, mountRunView, runAnswer, runInfo, settle } from '../../../../../testing/run-view-harness';
import type { Api } from '../../../../../testing/run-view-harness';
import type { RunAnswer } from './types';

let api: Api;
afterEach(() => {
  cleanup();
  Reflect.deleteProperty(window, 'api');
  vi.useRealTimers();
});
const results = (extra: Record<string, unknown> = {}) => ({
  getActionsRun: runAnswer(),
  getActionsJob: { ok: true, job: jobInfo(7), annotations: [] },
  saveActionsLog: { ok: true, message: 'Log saved.' },
  saveActionsArtifact: { ok: true, message: 'Artifact saved.' },
  editActions: { ok: true, message: 'Done it.' },
  openFileWindow: false,
  getActionsStepLog: { ok: true, text: 'a line', truncated: false },
  ...extra,
});
const open = (extra: Record<string, unknown> = {}, props: Parameters<typeof mountRunView>[0] = {}, host = makeHost()) => {
  api = installApi(results(extra));
  return mountRunView(props, host);
};

describe('the menu of the run', () => {
  const labels = (m: Awaited<ReturnType<typeof open>>) => lastMenu(m.host).map((i) => (i.sep ? '---' : i.label));

  test('a writer sees what to do with a run that ended, and each item acts', async () => {
    const m = await open();
    await m.press('run-more');
    expect(labels(m)).toEqual(['View workflow file', 'Download log archive', '---', 'Delete all logs', 'Delete workflow run']);
    const file = menuItem(m.host, 0);
    const archive = menuItem(m.host, 1);
    expect(archive.disabled).toBe(false);
    file.onClick?.();
    expect(m.host.go).toHaveBeenLastCalledWith({ kind: 'run', runId: 900, attempt: null, tab: 'workflow' });
    archive.onClick?.();
    await settle();
    expect(api.saveActionsLog).toHaveBeenCalledWith('p1', '/home/user/demo-shop', { runId: 900, attempt: null, suggestedName: 'logs_900' });
    expect(m.host.notice).toHaveBeenLastCalledWith({ kind: 'ok', text: 'Log saved.' });
  });

  test('saving the log can be cancelled, can fail, and has words of its own', async () => {
    const m = await open();
    await m.press('run-more');
    api.saveActionsLog.mockResolvedValueOnce({ ok: true, cancelled: true });
    menuItem(m.host, 1).onClick?.();
    await settle();
    expect(m.host.notice).not.toHaveBeenCalled();
    api.saveActionsLog.mockResolvedValueOnce({ ok: false, error: 'No space' });
    menuItem(m.host, 1).onClick?.();
    await settle();
    expect(m.host.notice).toHaveBeenLastCalledWith({ kind: 'error', text: 'No space' });
    api.saveActionsLog.mockResolvedValueOnce({ ok: false });
    menuItem(m.host, 1).onClick?.();
    await settle();
    expect(m.host.notice).toHaveBeenLastCalledWith({ kind: 'error', text: 'The log could not be saved.' });
    api.saveActionsLog.mockResolvedValueOnce({ ok: true });
    menuItem(m.host, 1).onClick?.();
    await settle();
    expect(m.host.notice).toHaveBeenLastCalledWith({ kind: 'ok', text: 'Saved.' });
    api.saveActionsLog.mockResolvedValueOnce(null);
    menuItem(m.host, 1).onClick?.();
    await settle();
    expect(m.host.notice).toHaveBeenLastCalledWith({ kind: 'error', text: 'No answer from Axiboard.' });
  });

  test('a run that goes on has its archive disabled and can be force cancelled', async () => {
    const m = await open({ getActionsRun: runAnswer({ run: runInfo({ status: 'in_progress', conclusion: null }) }) });
    await m.press('run-more');
    expect(labels(m)).toEqual(['View workflow file', 'Download log archive', '---', 'Force cancel workflow']);
    expect(menuItem(m.host, 1).disabled).toBe(true);
    act(() => {
      menuItem(m.host, 3).onClick?.();
    });
    expect(screen.getByText('Force cancel?')).toBeInTheDocument();
    fireEvent.click(nth(screen.getAllByRole('button', { name: 'Force cancel' }), -1));
    await waitFor(() => expect(api.editActions).toHaveBeenCalled());
    expect(callArg(api.editActions, 0, 2)).toEqual({ kind: 'force-cancel', runId: 900 });
  });

  test('a reader may only read, and nothing opens before the run is read', async () => {
    const m = await open({}, { canWrite: false });
    await m.press('run-more');
    expect(labels(m)).toEqual(['View workflow file', 'Download log archive']);
    const waiting = await open({ getActionsRun: () => new Promise(() => {}) });
    await waiting.press('run-more');
    expect(waiting.host.menu).not.toHaveBeenCalled();
  });

  test('Delete all logs and Delete workflow run ask first, and a deleted run takes the page back', async () => {
    const m = await open();
    await m.press('run-more');
    act(() => {
      menuItem(m.host, 3).onClick?.();
    });
    expect(screen.getByText('Delete all logs?')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByText('Delete all logs?')).toBeNull();
    act(() => {
      menuItem(m.host, 4).onClick?.();
    });
    fireEvent.click(screen.getByRole('button', { name: 'Yes, permanently delete this workflow run' }));
    await waitFor(() => expect(m.host.back).toHaveBeenCalledTimes(1));
    expect(m.host.refreshSoon).toHaveBeenCalled();
    expect(m.host.notice).toHaveBeenLastCalledWith({ kind: 'ok', text: 'Done it.' });
  });

  test('the dialogs open and close as the tab holds back its polling', async () => {
    const m = await open();
    await m.press('cancel-run');
    await m.press('run-more');
    act(() => {
      menuItem(m.host, 3).onClick?.();
    });
    expect(m.host.dialog).toHaveBeenCalledWith(true);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(m.host.dialog).toHaveBeenLastCalledWith(false);
  });

  test("a refusal stays in the dialog with GitHub's words, or ours", async () => {
    const m = await open({ editActions: () => Promise.resolve({ ok: false, error: 'Not allowed' }) });
    await m.press('run-more');
    act(() => {
      menuItem(m.host, 3).onClick?.();
    });
    fireEvent.click(nth(screen.getAllByRole('button', { name: 'Delete all logs' }), -1));
    expect(await screen.findByText('Not allowed')).toBeInTheDocument();
    api.editActions.mockResolvedValueOnce(null);
    fireEvent.click(nth(screen.getAllByRole('button', { name: 'Delete all logs' }), -1));
    expect(await screen.findByText('No answer from Axiboard.')).toBeInTheDocument();
    api.editActions.mockResolvedValueOnce({ ok: false });
    fireEvent.click(nth(screen.getAllByRole('button', { name: 'Delete all logs' }), -1));
    expect(await screen.findByText('GitHub did not do it.')).toBeInTheDocument();
    api.editActions.mockResolvedValueOnce({ ok: true });
    fireEvent.click(nth(screen.getAllByRole('button', { name: 'Delete all logs' }), -1));
    await waitFor(() => expect(m.host.notice).toHaveBeenLastCalledWith({ kind: 'ok', text: 'Done.' }));
  });
});

describe('the actions that need a run', () => {
  test('cancelling and approving a run from a fork ask first', async () => {
    const m = await open({ getActionsRun: runAnswer({ run: runInfo({ status: 'in_progress', conclusion: null }) }) });
    await m.press('cancel-run');
    expect(screen.getByText('Cancel workflow run #42?')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Keep running' })).toBeInTheDocument();
    fireEvent.click(nth(screen.getAllByRole('button', { name: 'Cancel workflow' }), -1));
    await waitFor(() => expect(api.editActions).toHaveBeenCalledTimes(1));
    expect(callArg(api.editActions, 0, 2)).toEqual({ kind: 'cancel', runId: 900 });
    await m.press('approve-fork');
    expect(screen.getByText(/comes from a fork/)).toBeInTheDocument();
    fireEvent.click(nth(screen.getAllByRole('button', { name: 'Approve and run' }), -1));
    await waitFor(() => expect(api.editActions).toHaveBeenCalledTimes(2));
    expect(callArg(api.editActions, 1, 2)).toEqual({ kind: 'approve-fork', runId: 900 });
  });

  test('before the run is read these do nothing', async () => {
    const m = await open({ getActionsRun: () => new Promise(() => {}) });
    for (const name of ['cancel-run', 'approve-fork', 'review-deployments', 'artifact-download', 'rerun-menu', 'attempt-menu']) await m.press(name);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(api.saveActionsArtifact).not.toHaveBeenCalled();
  });

  test('an artifact is downloaded (cancelled, saved, refused) or deleted after asking', async () => {
    const m = await open();
    await m.press('artifact-download', { name: 'coverage' });
    expect(m.host.notice).toHaveBeenNthCalledWith(1, { kind: 'busy', text: 'Downloading coverage…' });
    expect(m.host.notice).toHaveBeenLastCalledWith({ kind: 'ok', text: 'Artifact saved.' });
    expect(api.saveActionsArtifact).toHaveBeenCalledWith('p1', '/home/user/demo-shop', { runId: 900, name: 'coverage' });
    api.saveActionsArtifact.mockResolvedValueOnce({ ok: true, cancelled: true });
    await m.press('artifact-download', { name: 'coverage' });
    expect(m.host.notice).toHaveBeenLastCalledWith(null);
    api.saveActionsArtifact.mockResolvedValueOnce({ ok: false, error: 'Expired' });
    await m.press('artifact-download', { name: 'coverage' });
    expect(m.host.notice).toHaveBeenLastCalledWith({ kind: 'error', text: 'Expired' });
    api.saveActionsArtifact.mockResolvedValueOnce({ ok: false });
    await m.press('artifact-download', { name: 'coverage' });
    expect(m.host.notice).toHaveBeenLastCalledWith({ kind: 'error', text: 'The artifact could not be downloaded.' });
    api.saveActionsArtifact.mockResolvedValueOnce({ ok: true });
    await m.press('artifact-download', { name: 'coverage' });
    expect(m.host.notice).toHaveBeenLastCalledWith({ kind: 'ok', text: 'Downloaded.' });
    api.saveActionsArtifact.mockResolvedValueOnce(null);
    await m.press('artifact-download', { name: 'coverage' });
    expect(m.host.notice).toHaveBeenLastCalledWith({ kind: 'error', text: 'No answer from Axiboard.' });
    await m.press('artifact-delete', { id: '5', name: 'coverage' });
    expect(screen.getByText('Delete coverage?')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Delete artifact' }));
    await waitFor(() => expect(api.editActions).toHaveBeenCalled());
    expect(callArg(api.editActions, 0, 2)).toEqual({ kind: 'delete-artifact', artifactId: 5 });
  });

  test('a job is found in the jobs of the runs read, or not at all', async () => {
    const m = await open({ getActionsRun: runAnswer({ jobs: [jobInfo(8)] }) });
    await m.press('rerun-job', { id: '8' });
    expect(m.host.rerunDialog).toHaveBeenCalledTimes(1);
  });
});

// The dialog that reviews pending deployments.
describe('reviewing the deployments that wait', () => {
  const waiting = (extra: Partial<RunAnswer> = {}) =>
    runAnswer({
      run: runInfo({ status: 'waiting', conclusion: null }),
      pendingDeployments: [
        { environment: { id: 3, name: 'production' }, canApprove: true },
        { environment: { id: 4, name: 'staging' }, canApprove: false },
        { environment: { id: 5, name: 'qa' }, canApprove: true },
      ],
      ...extra,
    });

  test('a run with nothing the user may approve opens no dialog', async () => {
    const m = await open({ getActionsRun: waiting({ pendingDeployments: [{ environment: { id: 4, name: 'staging' }, canApprove: false }] }) });
    await m.press('review-deployments');
    expect(screen.queryByRole('dialog')).toBeNull();
    const without = waiting();
    delete without.pendingDeployments;
    const none = await open({ getActionsRun: without });
    await none.press('review-deployments');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  test('approves the environments that are checked, with a comment', async () => {
    const m = await open({ getActionsRun: waiting() });
    await m.press('review-deployments');
    expect(screen.getByText('Review pending deployments')).toBeInTheDocument();
    expect(screen.queryByLabelText('staging')).toBeNull();
    fireEvent.click(screen.getByLabelText('qa'));
    fireEvent.change(screen.getByLabelText('Leave a comment'), { target: { value: 'Looks fine' } });
    fireEvent.click(screen.getByRole('button', { name: 'Approve and deploy' }));
    await waitFor(() => expect(api.editActions).toHaveBeenCalled());
    expect(callArg(api.editActions, 0, 2)).toEqual({ kind: 'review-deployments', runId: 900, environmentIds: [3], state: 'approved', comment: 'Looks fine' });
  });

  test('the Reject button rejects, and nothing checked is refused', async () => {
    const m = await open({ getActionsRun: waiting() });
    await m.press('review-deployments');
    fireEvent.click(screen.getByRole('button', { name: 'Reject' }));
    await waitFor(() => expect(api.editActions).toHaveBeenCalled());
    expect(callArg(api.editActions, 0, 2)).toMatchObject({ state: 'rejected', environmentIds: [3, 5] });
    await m.press('review-deployments');
    fireEvent.click(screen.getByLabelText('production'));
    fireEvent.click(screen.getByLabelText('qa'));
    fireEvent.click(screen.getByRole('button', { name: 'Approve and deploy' }));
    expect(await screen.findByText('Choose at least one environment.')).toBeInTheDocument();
    expect(api.editActions).toHaveBeenCalledTimes(1);
  });
});
