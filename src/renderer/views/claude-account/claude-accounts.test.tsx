// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Claude accounts in the page: the status bar follows the session in
// front, the Stats have a tab for each account, and the picker takes a folder
// written by hand.
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Mock } from 'vitest';
import { app } from '../../app/shell/state';
import { refreshQuotaGauge } from '../../app/shell/status-bar';
import { StatusBar, statusBarView } from '../../app/shell/StatusBar';
import { claudeAccounts } from '../../state/claude-accounts';
import { StatsBody } from '../stats/StatsView';
import type { LoadStats } from '../stats/StatsView';
import { ClaudeDirPicker } from './ClaudeDirPicker';
import { instance, must, callsOf } from '../../../../testing/must';

const ACCOUNTS = [
  { id: 'default', dir: '/home/me/.claude', label: '~/.claude', signedIn: true },
  { id: '/home/me/.claude-work', dir: '/home/me/.claude-work', label: '~/.claude-work', signedIn: true },
];
const WORK = must(ACCOUNTS[1]).id;
const limits = (percent: number) => ({ limits: [{ kind: 'session', label: 'Current session', percent }] });

let api: Record<string, Mock>;
beforeEach(() => {
  api = {
    getClaudeAccounts: vi.fn((id: string) => Promise.resolve({ accounts: ACCOUNTS, current: id === 'work' ? WORK : 'default', pending: id === 'new' })),
    getUsage: vi.fn((id?: string) => Promise.resolve(limits(id === WORK ? 12 : 62))),
    getCodexUsage: vi.fn(() => Promise.resolve({})),
  };
  Object.assign(window, { api: api });
  claudeAccounts.set(ACCOUNTS);
  statusBarView.set({ ...statusBarView.get(), quota: null, quotaShown: false });
});
afterEach(() => {
  cleanup();
  claudeAccounts.set([]);
  app.activeSessionId = null;
});

const gauge = () => must(document.getElementById('status-bar-quota')).textContent;
/** A click, with what it starts waited for inside act(). */
const clickAndSettle = (element: Element) =>
  act(() => {
    fireEvent.click(element);
    return Promise.resolve();
  });

test('the status bar shows the account of the session in front', async () => {
  render(<StatusBar onOpenQuota={() => {}} />);
  app.activeSessionId = 'work';
  await act(() => refreshQuotaGauge());
  expect(gauge()).toBe('~/.claude-work5h12%');
  app.activeSessionId = 'mine';
  await act(() => refreshQuotaGauge({ sessionOnly: true }));
  expect(gauge()).toBe('~/.claude5h62%');
  expect(api.getCodexUsage).toHaveBeenCalledTimes(1);
});

test('an answer for a session left meanwhile is dropped, and a new session has no bars yet', async () => {
  render(<StatusBar onOpenQuota={() => {}} />);
  let late: (usage: unknown) => void = () => {};
  must(api.getUsage).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        late = resolve;
      }),
  );
  app.activeSessionId = 'work';
  const first = refreshQuotaGauge({ sessionOnly: true });
  await Promise.resolve();
  app.activeSessionId = 'mine';
  await act(() => refreshQuotaGauge({ sessionOnly: true }));
  await act(async () => {
    late(limits(99));
    await first;
  });
  expect(gauge()).toBe('~/.claude5h62%');
  app.activeSessionId = 'new';
  await act(() => refreshQuotaGauge({ sessionOnly: true }));
  expect(statusBarView.get().quotaShown).toBe(false);
});

test('an account whose usage cannot be read says so, under its own name', async () => {
  render(<StatusBar onOpenQuota={() => {}} />);
  must(api.getUsage).mockResolvedValue({ _error: true, message: 'no token' });
  app.activeSessionId = 'work';
  await act(() => refreshQuotaGauge());
  expect(gauge()).toBe('~/.claude-workn/a');
});

test('with one account nothing speaks of accounts', async () => {
  claudeAccounts.set(ACCOUNTS.slice(0, 1));
  render(<StatusBar onOpenQuota={() => {}} />);
  await act(() => refreshQuotaGauge());
  expect(gauge()).toBe('5h62%');
  expect(api.getUsage).toHaveBeenCalledWith();
});

test('the Stats open on the account of the session in front, and read another only when its tab is shown', async () => {
  must(api.getClaudeAccounts).mockResolvedValue({ accounts: ACCOUNTS, current: WORK, pending: false });
  api.refreshStats = vi.fn((id: string) => Promise.resolve({ stats: null, usage: limits(id === WORK ? 12 : 62) }));
  let load: LoadStats = async () => {};
  const { container } = render(
    <StatsBody
      onReady={(fn) => {
        load = fn;
      }}
    />,
  );
  await act(() => load());
  expect(screen.getByRole('tab', { selected: true }).textContent).toBe('~/.claude-work');
  expect(container.textContent).toContain('12%');
  expect(callsOf(api.refreshStats)).toEqual([[WORK]]);
  await clickAndSettle(screen.getByRole('tab', { name: '~/.claude' }));
  await waitFor(() => expect(container.textContent).toContain('62%'));
  await clickAndSettle(screen.getByRole('tab', { name: '~/.claude-work' }));
  expect(container.textContent).toContain('12%');
  expect(callsOf(api.refreshStats)).toEqual([[WORK], ['default']]);
});

test('the picker saves the account chosen, or the folder written by hand', async () => {
  const onSave = vi.fn(async () => {});
  api.addClaudeFolder = vi.fn((folder: string) => Promise.resolve(folder === '~/.claude-new' ? { ok: true, id: '/home/me/.claude-new' } : { ok: false, error: 'Write the whole path' }));
  const picker = () => render(<ClaudeDirPicker title="Claude account" current={WORK} automatic="~/.claude" onSave={onSave} onClose={() => {}} />);
  picker();
  expect(instance(screen.getByRole('radio', { name: /claude-work/ }), HTMLInputElement).checked).toBe(true);
  fireEvent.click(screen.getByRole('radio', { name: /Automatic/ }));
  await clickAndSettle(screen.getByText('Save'));
  expect(onSave).toHaveBeenLastCalledWith(null);
  cleanup();
  picker();
  fireEvent.change(screen.getByLabelText('Claude folder'), { target: { value: 'wrong' } });
  await clickAndSettle(screen.getByText('Save'));
  expect(screen.getByRole('alert').textContent).toBe('Write the whole path');
  fireEvent.change(screen.getByLabelText('Claude folder'), { target: { value: '~/.claude-new' } });
  await clickAndSettle(screen.getByText('Save'));
  expect(onSave).toHaveBeenLastCalledWith('/home/me/.claude-new');
});
