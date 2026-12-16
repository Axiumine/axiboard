// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Claude accounts' state: the label of an account, the several-accounts flag and the reload that keeps the list on a failure.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { accountLabel, claudeAccounts, loadClaudeAccounts, sessionInFront, severalAccounts } from './claude-accounts';

const HOME = { id: 'default', dir: '/h/.claude', label: '~/.claude', signedIn: true };
const WORK = { id: '/h/.claude-work', dir: '/h/.claude-work', label: '~/.claude-work', signedIn: false };
const BARE = { id: '/h/.claude-bare', dir: '/h/.claude-bare', label: '', signedIn: false };

let getClaudeAccounts: ReturnType<typeof vi.fn>;
beforeEach(() => {
  getClaudeAccounts = vi.fn();
  (window as unknown as { api: unknown }).api = { getClaudeAccounts };
});
afterEach(() => {
  claudeAccounts.set([]);
  sessionInFront.set(null);
});

describe('labels and counts', () => {
  test('accountLabel gives the label, and the id for an unknown account or an empty label', () => {
    claudeAccounts.set([HOME, WORK, BARE]);
    expect(accountLabel('default')).toBe('~/.claude');
    expect(accountLabel(WORK.id)).toBe('~/.claude-work');
    expect(accountLabel(BARE.id)).toBe(BARE.id);
    expect(accountLabel('/nowhere')).toBe('/nowhere');
  });

  test('severalAccounts is true from the second account', () => {
    expect(severalAccounts()).toBe(false);
    claudeAccounts.set([HOME]);
    expect(severalAccounts()).toBe(false);
    claudeAccounts.set([HOME, WORK]);
    expect(severalAccounts()).toBe(true);
  });

  test('sessionInFront starts empty and holds the session in front', () => {
    expect(sessionInFront.get()).toBeNull();
    sessionInFront.set('s1');
    expect(sessionInFront.get()).toBe('s1');
  });
});

describe('loadClaudeAccounts', () => {
  test('stores the accounts of the answer, asking for no session', async () => {
    getClaudeAccounts.mockResolvedValue({ accounts: [HOME, WORK], current: 'default', pending: false });
    await loadClaudeAccounts();
    expect(getClaudeAccounts).toHaveBeenCalledWith(null);
    expect(claudeAccounts.get()).toEqual([HOME, WORK]);
  });

  test.each([[null], [undefined], [{}], [{ accounts: 'x' }]])('keeps the list when the answer is %j', async (answer) => {
    claudeAccounts.set([HOME]);
    getClaudeAccounts.mockResolvedValue(answer);
    await loadClaudeAccounts();
    expect(claudeAccounts.get()).toEqual([HOME]);
  });

  test('keeps the list when the call fails', async () => {
    claudeAccounts.set([HOME]);
    getClaudeAccounts.mockRejectedValue(new Error('gone'));
    await expect(loadClaudeAccounts()).resolves.toBeUndefined();
    expect(claudeAccounts.get()).toEqual([HOME]);
  });
});
