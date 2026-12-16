// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Actions tab's controller on its own, against a canned window.api and stand-ins for the views it calls:
// what is read when, and the timer that reads by itself.
// Run: npx vitest run src/renderer/views/actions/tab/controller.coverage-d.test.tsx
import { describe, expect, test, vi } from 'vitest';
import { ACT_BACKGROUND_POLL_MS, ACT_LIST_POLL_MS, ACT_STALE_MS, actEntry } from './controller';
import { REPO, controllerHarness, started, workflow } from '../../../../../testing/actions-controller-harness';

const h = controllerHarness();

describe('the controller: what is read when', () => {
  test('loadPage reads what the page needs, and hands the others to their hook', () => {
    const ctl = started();
    const load = vi.fn();
    ctl.hooks = { load };
    const data = ctl.repoData(REPO);
    ctl.loadPage();
    expect(h.api.getActionsRuns).toHaveBeenCalledTimes(1);
    data.page = { kind: 'file', path: 'ci.yml', ref: 'main' };
    ctl.loadPage();
    expect(h.api.getActionsWorkflowFile).toHaveBeenCalledTimes(1);
    data.page = { kind: 'run', runId: 5, attempt: null, tab: 'summary' };
    ctl.loadPage({ quiet: true });
    expect(load).toHaveBeenCalledWith(ctl, data.page, { quiet: true });
    ctl.hooks = {};
    ctl.loadPage();
  });

  test('loadPage reads nothing for a folder that is not a repository, or without one', () => {
    const ctl = started([{ path: REPO, git: false }]);
    ctl.loadPage();
    ctl.ensureLoaded();
    expect(h.api.getActionsRuns).not.toHaveBeenCalled();
    expect(h.api.getActionsWorkflows).not.toHaveBeenCalled();
    ctl.state.repositories = [];
    ctl.loadPage();
    ctl.ensureLoaded();
    ctl.refresh();
    expect(h.api.getActionsRuns).not.toHaveBeenCalled();
  });

  test('a workflow page also reads its form', () => {
    const ctl = started();
    ctl.repoData(REPO).workflows.data = { workflows: [workflow()], lockfile: false };
    ctl.repoData(REPO).page = { kind: 'runs', workflowId: 11 };
    ctl.loadPage();
    expect(h.api.getActionsDispatchForm).toHaveBeenCalledTimes(1);
  });

  test('ensureLoaded reads the workflows when never read or long ago, not while they are being read', async () => {
    vi.useFakeTimers();
    const ctl = started();
    const data = ctl.repoData(REPO);
    data.workflows.loading = true;
    ctl.ensureLoaded();
    expect(h.api.getActionsWorkflows).not.toHaveBeenCalled();
    data.workflows.loading = false;
    ctl.ensureLoaded();
    await vi.advanceTimersByTimeAsync(0);
    expect(h.api.getActionsWorkflows).toHaveBeenCalledTimes(1);
    ctl.ensureLoaded();
    expect(h.api.getActionsWorkflows).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(5 * ACT_STALE_MS + 1);
    ctl.ensureLoaded();
    expect(h.api.getActionsWorkflows).toHaveBeenCalledTimes(2);
  });

  test('refresh reads the workflows and the page again, and can clear the notice', () => {
    const ctl = started();
    ctl.setNotice({ kind: 'error', text: 'Old' });
    ctl.refresh();
    expect(ctl.state.notice).not.toBeNull();
    ctl.refresh({ notice: true });
    expect(ctl.state.notice).toBeNull();
    expect(h.api.getActionsWorkflows).toHaveBeenCalledTimes(2);
    expect(h.api.getActionsRuns).toHaveBeenCalledTimes(2);
  });

  test('refreshSoon reads the page twice, when the tab is still shown', () => {
    vi.useFakeTimers();
    const ctl = started();
    ctl.refreshSoon();
    vi.advanceTimersByTime(2500);
    expect(h.api.getActionsRuns).toHaveBeenCalledTimes(1);
    ctl.isActive = () => false;
    vi.advanceTimersByTime(5500);
    expect(h.api.getActionsRuns).toHaveBeenCalledTimes(1);
    ctl.isActive = () => true;
    ctl.refreshSoon();
    ctl.mounted = false;
    vi.advanceTimersByTime(9000);
    expect(h.api.getActionsRuns).toHaveBeenCalledTimes(1);
  });

  test('workflowChanged forgets the form and reads the workflows', () => {
    const ctl = started();
    const data = ctl.repoData(REPO);
    data.dispatch.set('11@', actEntry());
    ctl.workflowChanged(REPO, 11);
    expect(data.dispatch.has('11@')).toBe(false);
    expect(h.api.getActionsWorkflows).toHaveBeenCalledTimes(1);
  });
});

describe('the controller: reading by itself', () => {
  test('sets a timer for the delay of the page, and reads when it fires', () => {
    vi.useFakeTimers();
    vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    const ctl = started();
    ctl.schedule();
    expect(ctl.state.timer).not.toBeNull();
    vi.advanceTimersByTime(ACT_LIST_POLL_MS);
    expect(h.api.getActionsRuns).toHaveBeenCalledTimes(1);
    ctl.schedule();
    ctl.schedule();
    expect(vi.getTimerCount()).toBe(1);
  });

  test('a window in the background waits longer', () => {
    vi.useFakeTimers();
    vi.spyOn(document, 'hasFocus').mockReturnValue(false);
    const ctl = started();
    ctl.schedule();
    vi.advanceTimersByTime(ACT_LIST_POLL_MS);
    expect(h.api.getActionsRuns).not.toHaveBeenCalled();
    vi.advanceTimersByTime(ACT_BACKGROUND_POLL_MS);
    expect(h.api.getActionsRuns).toHaveBeenCalledTimes(1);
  });

  test('does not read while a dialog is open, nor when the tab is hidden, but keeps asking', () => {
    vi.useFakeTimers();
    vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    const ctl = started();
    ctl.state.dialogOpen = true;
    ctl.schedule();
    vi.advanceTimersByTime(ACT_LIST_POLL_MS);
    expect(h.api.getActionsRuns).not.toHaveBeenCalled();
    expect(ctl.state.timer).not.toBeNull();
    ctl.state.dialogOpen = false;
    ctl.mounted = false;
    ctl.schedule();
    expect(ctl.state.timer).toBeNull();
    ctl.mounted = true;
    ctl.isActive = () => false;
    ctl.schedule();
    expect(ctl.state.timer).toBeNull();
    ctl.state.repositories = [];
    ctl.isActive = () => true;
    ctl.schedule();
    expect(ctl.state.timer).toBeNull();
  });

  test('a page with nothing to wait for sets no timer', () => {
    vi.useFakeTimers();
    const ctl = started();
    ctl.repoData(REPO).page = { kind: 'caches' };
    ctl.schedule();
    expect(ctl.state.timer).toBeNull();
  });

  test('a nearly used up budget stops the reading and says so once', () => {
    vi.useFakeTimers();
    const ctl = started();
    const data = ctl.repoData(REPO);
    data.rate = { remaining: 5, resetAt: '2026-12-07T10:45:00Z' };
    ctl.schedule();
    expect(ctl.state.notice?.text).toContain('(5 requests left)');
    expect(ctl.state.notice?.text).toMatch(/until \d\d:\d\d\./);
    expect(ctl.state.timer).toBeNull();
    const text = ctl.state.notice?.text;
    ctl.schedule();
    expect(ctl.state.notice?.text).toBe(text);
    ctl.state.notice = null;
    data.rate = { remaining: 5 };
    ctl.schedule();
    expect((ctl.state as { notice: { text: string } | null }).notice?.text).toContain('until within the hour.');
  });

  test('the window coming back reads again, unless the tab is hidden or a dialog is open', () => {
    vi.useFakeTimers();
    const ctl = started();
    ctl.onWindowFocus();
    expect(h.api.getActionsWorkflows).toHaveBeenCalledTimes(1);
    expect(ctl.state.timer).not.toBeNull();
    ctl.state.dialogOpen = true;
    ctl.onWindowFocus();
    ctl.state.dialogOpen = false;
    ctl.isActive = () => false;
    ctl.onWindowFocus();
    ctl.isActive = () => true;
    ctl.mounted = false;
    ctl.onWindowFocus();
    expect(h.api.getActionsWorkflows).toHaveBeenCalledTimes(1);
  });
});

