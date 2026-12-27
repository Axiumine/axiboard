// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The pull requests in a session's menu: linking one, opening one, taking one away.
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { SessionPullRequest } from '../../../../shared/src/session-next-step';
import { partly } from '../../../../testing/stand-in';

const ui = vi.hoisted(() => ({ showPromptDialog: vi.fn(), alertOnTarget: vi.fn() }));
vi.mock('../../ui/prompt-dialog', () => ({ showPromptDialog: ui.showPromptDialog }));
vi.mock('../../ui/overlay-target', () => ({ alertOnTarget: ui.alertOnTarget }));

import { sessionPullRequests } from '../../state/session-pull-requests';
import { pullRequestMenuItems } from './pull-request-menu';

const url = (number: number) => `https://github.com/o/shop/pull/${number}`;
const pr = (number: number, title: string): SessionPullRequest => ({ url: url(number), repo: 'o/shop', number, title, isDraft: false, review: null, checks: null });

beforeEach(() => {
  vi.clearAllMocks();
  window.api = partly<typeof window.api>({ linkPullRequest: vi.fn(), unlinkPullRequest: vi.fn(), openExternal: vi.fn() });
});
afterEach(() => {
  sessionPullRequests.set({});
});

test('a session with none offers to link one; a terminal has no pull requests', async () => {
  expect(pullRequestMenuItems({ sessionId: 'a', type: 'terminal' })).toEqual([]);
  const items = pullRequestMenuItems({ sessionId: 'a' });
  expect(items.map((item) => item.label)).toEqual(['Link pull request…']);
  const link = async (address: string, answer: { ok: true } | { error: string } = { ok: true }) => {
    ui.showPromptDialog.mockResolvedValueOnce(address);
    vi.mocked(window.api.linkPullRequest).mockResolvedValueOnce(answer);
    await items[0]?.onClick?.();
  };
  ui.showPromptDialog.mockResolvedValueOnce(null);
  await items[0]?.onClick?.();
  expect(window.api.linkPullRequest).not.toHaveBeenCalled();
  await link(url(3), { ok: true });
  expect(window.api.linkPullRequest).toHaveBeenCalledWith('a', url(3));
  expect(ui.alertOnTarget).not.toHaveBeenCalled();
  await link('nonsense', { error: 'Paste the address' });
  expect(ui.alertOnTarget).toHaveBeenCalledWith('Paste the address');
});

test('one with some has them in a submenu: to open, with their titles, to link another, to take away', () => {
  sessionPullRequests.set({ a: [pr(1, 'Fix the cart'), pr(2, 'x'.repeat(60))] });
  const items = pullRequestMenuItems({ sessionId: 'a' });
  expect(items.map((item) => item.label)).toEqual(['Pull requests']);
  const submenu = items.at(0)?.submenu ?? [];
  expect(submenu.map((entry) => entry.label)).toEqual(['Open shop#1', 'Open shop#2', 'Link pull request…', 'Unlink shop#1', 'Unlink shop#2']);
  expect([submenu.at(0)?.hint, submenu.at(1)?.hint?.length]).toEqual(['Fix the cart', 40]);
  for (const label of ['Open shop#2', 'Unlink shop#1']) submenu.find((entry) => entry.label === label)?.onClick?.();
  expect(window.api.openExternal).toHaveBeenCalledWith(url(2));
  expect(window.api.unlinkPullRequest).toHaveBeenCalledWith('a', url(1));
});
