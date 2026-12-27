// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Actions tab's confirmations: what a run's menu offers, a change that is confirmed or made at once, the re-run
// dialog, the status badge dialog and the pages opened in the web panel.
// Run: npx vitest run src/renderer/views/actions/tab/dialogs.coverage-a.test.tsx
import { callArg } from '../../../../../testing/must';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { installKit, readyController, REPO_PATH, ciWorkflow } from '../../../../../testing/actions-coverage-kit';
import type { Kit } from '../../../../../testing/actions-coverage-kit';
import type { ActionsTabController } from './controller';
import { resetActionsTabState } from './controller';
import { actBadgeDialog, actConfirm, actEditNow, actOpenGitHubPage, actOpenWeb, actRerunDialog, actRunMenuItems } from './dialogs';
import type { Run } from './types';

let kit: Kit;
const RUN: Run = { id: 900, number: 42, title: 'Fix', workflow: 'CI', event: 'push', status: 'completed', conclusion: 'success', url: 'https://github.com/acme/widgets/actions/runs/900' };
const run = (extra: Partial<Run> = {}): Run => ({ ...RUN, ...extra });

/** Draws the dialog the controller is showing. */
const show = (ctl: ActionsTabController) => render(<>{ctl.dialog?.node}</>);
const settle = () =>
  act(async () => {
    for (let i = 0; i < 5; i++)
      await new Promise((resolve) => {
        setTimeout(resolve, 0);
      });
  });

beforeEach(() => {
  kit = installKit({ id: 'p', name: 'p', root: REPO_PATH, folders: [{ path: REPO_PATH }] }, { editActions: { ok: true, message: 'Cancelled.' } });
});
afterEach(() => {
  cleanup();
  resetActionsTabState();
  kit.restore();
  vi.useRealTimers();
});

describe('the web panel', () => {
  test('opens a page, or nothing for no address', () => {
    actOpenWeb(null, 'None');
    actOpenWeb('', 'None');
    actOpenWeb('https://example.com', 'Example');
    expect(kit.web).toEqual([{ url: 'https://example.com', title: 'Example' }]);
  });

  test('opens a page of the repository on GitHub by its name, and nothing without the repository', () => {
    const ctl = readyController();
    const data = ctl.repoData(REPO_PATH);
    actOpenGitHubPage(data, 'attestations');
    expect(kit.web.at(-1)).toEqual({ url: 'https://github.com/acme/widgets/attestations', title: 'Attestations' });
    // A page GitHub's list does not know has no address: nothing opens.
    actOpenGitHubPage(data, 'unknown');
    expect(kit.web).toHaveLength(1);
    data.repo = null;
    actOpenGitHubPage(data, 'caches');
    expect(kit.web).toHaveLength(1);
  });
});

describe('actRunMenuItems', () => {
  const keys = (r: Run, canWrite: boolean) => actRunMenuItems(r, { canWrite }).map((item) => item.key ?? '---');

  test('a reader may only read and open', () => {
    expect(keys(run(), false)).toEqual(['view-file', '---', 'web', 'browser']);
    expect(actRunMenuItems(run()).map((item) => item.key ?? '---')).toEqual(['view-file', '---', 'web', 'browser']);
  });

  test('a writer may cancel a run that goes on, and re-run or delete one that ended', () => {
    expect(keys(run({ status: 'in_progress', conclusion: null }), true)).toEqual(['view-file', 'cancel', '---', 'web', 'browser']);
    expect(keys(run(), true)).toEqual(['view-file', 'rerun', '---', 'web', 'browser', '---', 'delete']);
    expect(keys(run({ conclusion: 'failure' }), true)).toEqual(['view-file', 'rerun', 'rerun-failed', '---', 'web', 'browser', '---', 'delete']);
    expect(keys(run({ conclusion: null }), true)).toContain('rerun');
    expect(keys(run({ conclusion: 'action_required' }), true)).toContain('approve');
    expect(actRunMenuItems(run(), { canWrite: true }).at(-1)).toMatchObject({ key: 'delete', danger: true });
  });
});

describe('actConfirm', () => {
  const confirm = (ctl: ActionsTabController, extra: Record<string, unknown> = {}) =>
    actConfirm(ctl, {
      title: 'Cancel run?',
      body: <p>The body</p>,
      primaryLabel: 'Cancel run',
      params: { kind: 'cancel', runId: 900 },
      ...extra,
    });

  test('does nothing without a repository', () => {
    const ctl = readyController();
    ctl.state.repositories = [];
    confirm(ctl);
    expect(ctl.dialog).toBeNull();
  });

  test('shows the dialog, holds the polling and closes on Cancel', async () => {
    const ctl = readyController();
    confirm(ctl, { danger: true, cancelLabel: 'Keep running' });
    expect(ctl.state.dialogOpen).toBe(true);
    show(ctl);
    expect(screen.getByText('The body')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Keep running' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Keep running' }));
    expect(ctl.dialog).toBeNull();
    expect(ctl.state.dialogOpen).toBe(false);
    await settle();
  });

  test('a confirmed change is sent, closes the dialog, shows what GitHub said and reads again soon', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const ctl = readyController();
    const after = vi.fn();
    ctl.repoData(REPO_PATH).remote = 'upstream';
    confirm(ctl, { after });
    show(ctl);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel run' }));
    await waitFor(() => expect(ctl.dialog).toBeNull());
    expect(kit.api.editActions).toHaveBeenCalledWith(ctl.project.id, REPO_PATH, { remote: 'upstream', kind: 'cancel', runId: 900 });
    expect(ctl.state.notice).toEqual({ kind: 'ok', text: 'Cancelled.' });
    expect(after).toHaveBeenCalledWith({ ok: true, message: 'Cancelled.' });
    expect(ctl.state.dialogOpen).toBe(false);
  });

  test('the fields of the form are read when it is sent, and a change with no message says Done', async () => {
    kit.api.editActions.mockResolvedValue({ ok: true });
    const ctl = readyController();
    const params = vi.fn(() => ({ kind: 'rerun' }));
    confirm(ctl, { params });
    show(ctl);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel run' }));
    await waitFor(() => expect(ctl.dialog).toBeNull());
    expect(params).toHaveBeenCalledTimes(1);
    expect(ctl.state.notice).toEqual({ kind: 'ok', text: 'Done.' });
  });

  test("a refusal stays in the dialog with GitHub's words, or with ours when it said none", async () => {
    kit.api.editActions.mockResolvedValueOnce({ ok: false, error: 'Not allowed' }).mockResolvedValueOnce({ ok: false }).mockResolvedValueOnce(null);
    const ctl = readyController();
    confirm(ctl);
    show(ctl);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel run' }));
    expect(await screen.findByText('Not allowed')).toBeInTheDocument();
    expect(ctl.dialog).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel run' }));
    expect(await screen.findByText('GitHub did not do it.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel run' }));
    await waitFor(() => expect(kit.api.editActions).toHaveBeenCalledTimes(3));
    expect(ctl.state.dialogOpen).toBe(true);
  });
});

describe('actEditNow', () => {
  test('does nothing without a repository', async () => {
    const ctl = readyController();
    ctl.state.repositories = [];
    await actEditNow(ctl, { kind: 'enable', workflowId: 11 });
    expect(kit.api.editActions).not.toHaveBeenCalled();
  });

  test('makes the change, says so, runs what follows and reads again soon', async () => {
    const ctl = readyController();
    const after = vi.fn();
    const soon = vi.spyOn(ctl, 'refreshSoon').mockImplementation(() => {});
    await actEditNow(ctl, { kind: 'enable', workflowId: 11 }, after);
    expect(kit.api.editActions).toHaveBeenCalledWith(ctl.project.id, REPO_PATH, { kind: 'enable', workflowId: 11 });
    expect(ctl.state.notice).toEqual({ kind: 'ok', text: 'Cancelled.' });
    expect(after).toHaveBeenCalledTimes(1);
    expect(soon).toHaveBeenCalledTimes(1);
  });

  test('a change with no message says Done, and one with no follow-up needs none', async () => {
    kit.api.editActions.mockResolvedValue({ ok: true });
    const ctl = readyController();
    vi.spyOn(ctl, 'refreshSoon').mockImplementation(() => {});
    await actEditNow(ctl, { kind: 'enable', workflowId: 11 });
    expect(ctl.state.notice).toEqual({ kind: 'ok', text: 'Done.' });
  });

  test("a refusal is a notice with GitHub's words or ours, and nothing follows it", async () => {
    const ctl = readyController();
    vi.spyOn(ctl, 'refreshSoon').mockImplementation(() => {});
    const after = vi.fn();
    kit.api.editActions.mockResolvedValueOnce({ ok: false, error: 'Nope' }).mockResolvedValueOnce(null).mockResolvedValueOnce({ ok: false });
    await actEditNow(ctl, { kind: 'enable' }, after);
    expect(ctl.state.notice).toEqual({ kind: 'error', text: 'Nope' });
    await actEditNow(ctl, { kind: 'enable' }, after);
    expect(ctl.state.notice).toEqual({ kind: 'error', text: 'No answer from Axiboard.' });
    await actEditNow(ctl, { kind: 'enable' }, after);
    expect(ctl.state.notice).toEqual({ kind: 'error', text: 'GitHub did not do it.' });
    expect(after).not.toHaveBeenCalled();
  });
});

describe('actRerunDialog', () => {
  const rerun = (ctl: ActionsTabController, options?: Parameters<typeof actRerunDialog>[2]) => {
    actRerunDialog(ctl, run({ conclusion: 'failure' }), options);
    return show(ctl);
  };

  test('re-runs every job by default', async () => {
    const ctl = readyController();
    vi.spyOn(ctl, 'refreshSoon').mockImplementation(() => {});
    rerun(ctl);
    expect(screen.getByText('Re-run all jobs')).toBeInTheDocument();
    expect(screen.getByText('This re-runs every job of the run.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Re-run jobs' }));
    await waitFor(() => expect(ctl.dialog).toBeNull());
    expect(callArg(kit.api.editActions, 0, 2)).toEqual({ kind: 'rerun', runId: 900, failedOnly: false, debug: false });
  });

  test('re-runs the failed jobs, with debug logging when asked', async () => {
    const ctl = readyController();
    vi.spyOn(ctl, 'refreshSoon').mockImplementation(() => {});
    rerun(ctl, { failedOnly: true });
    expect(screen.getByText('This re-runs the failed jobs and the jobs that depend on them.')).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('Enable debug logging'));
    fireEvent.click(screen.getByRole('button', { name: 'Re-run jobs' }));
    await waitFor(() => expect(ctl.dialog).toBeNull());
    expect(callArg(kit.api.editActions, 0, 2)).toEqual({ kind: 'rerun', runId: 900, failedOnly: true, debug: true });
  });

  test('re-runs one job and the jobs that depend on it', async () => {
    const ctl = readyController();
    vi.spyOn(ctl, 'refreshSoon').mockImplementation(() => {});
    rerun(ctl, { jobId: '7', jobName: 'Build' });
    expect(screen.getByText('Re-run Build')).toBeInTheDocument();
    expect(screen.getByText('This re-runs Build and the jobs that depend on it.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Re-run jobs' }));
    await waitFor(() => expect(ctl.dialog).toBeNull());
    expect(callArg(kit.api.editActions, 0, 2)).toEqual({ kind: 'rerun-job', jobId: 7, debug: false });
  });
});

describe('the status badge dialog', () => {
  test('does nothing without a repository or before the repository is known', () => {
    const ctl = readyController();
    ctl.state.repositories = [];
    actBadgeDialog(ctl, ciWorkflow());
    expect(ctl.dialog).toBeNull();
    const unknown = readyController();
    unknown.repoData(REPO_PATH).repo = null;
    actBadgeDialog(unknown, ciWorkflow());
    expect(unknown.dialog).toBeNull();
  });

  test('offers the events of the workflow, and writes the Markdown for the branch and event chosen', async () => {
    const ctl = readyController();
    ctl.repoData(REPO_PATH).dispatch.set('11@', { data: { fields: [], events: ['push', 'workflow_dispatch'] }, error: null, errorCode: null, loading: false, loadedAt: 1, request: 0 });
    actBadgeDialog(ctl, ciWorkflow());
    expect(ctl.state.dialogOpen).toBe(true);
    show(ctl);
    const md = screen.getByLabelText<HTMLTextAreaElement>('Markdown');
    expect(md.value).toContain('actions/workflows/ci.yml');
    expect(Array.from(screen.getByLabelText('Event').querySelectorAll('option')).map((o) => o.textContent)).toEqual(['Default', 'push', 'workflow_dispatch']);
    fireEvent.input(screen.getByLabelText('Branch'), { target: { value: ' dev ' } });
    expect(md.value).toContain('branch=dev');
    fireEvent.change(screen.getByLabelText('Event'), { target: { value: 'push' } });
    expect(md.value).toContain('event=push');
    const copy = vi.fn();
    window.api.writeClipboard = copy;
    fireEvent.click(screen.getByRole('button', { name: 'Copy status badge Markdown' }));
    await waitFor(() => expect(ctl.dialog).toBeNull());
    expect(copy).toHaveBeenCalledWith(md.value);
    expect(ctl.state.notice).toEqual({ kind: 'ok', text: "The status badge's Markdown is copied." });
    expect(ctl.state.dialogOpen).toBe(false);
  });

  test('without a clipboard the dialog still closes, and the usual events are offered when the form has none', async () => {
    const ctl = readyController();
    actBadgeDialog(ctl, ciWorkflow());
    show(ctl);
    expect(Array.from(screen.getByLabelText('Event').querySelectorAll('option')).map((o) => o.textContent)).toEqual(['Default', 'push', 'pull_request', 'schedule', 'workflow_dispatch']);
    fireEvent.click(screen.getByRole('button', { name: 'Copy status badge Markdown' }));
    await waitFor(() => expect(ctl.dialog).toBeNull());
  });

  test('Cancel closes it and lets the polling go on', async () => {
    const ctl = readyController();
    actBadgeDialog(ctl, ciWorkflow());
    show(ctl);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(ctl.dialog).toBeNull();
    expect(ctl.state.dialogOpen).toBe(false);
    await settle();
  });
});
