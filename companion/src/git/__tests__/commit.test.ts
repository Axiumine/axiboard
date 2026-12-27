// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

import { canCommitWith, clearCommitDraft, commitDraft, commitOutcome, expectedBranch, MAX_MESSAGE, pullError, setCommitDraft } from '../commit';
import { commitStaged, pullBranch } from '../stage-requests';

const mockRequest = jest.fn<(method: string, params?: unknown[], options?: unknown) => Promise<unknown>>();

jest.mock('@/store/connection', () => ({
  request: (method: string, params?: unknown[], options?: unknown) => mockRequest(method, params, options),
  useCapability: () => true,
}));

describe('the branch the computer checks', () => {
  it('is the one shown, or HEAD when detached', () => {
    expect(expectedBranch({ branch: 'main' })).toBe('main');
    expect(expectedBranch({ branch: 'feature/a-b', detached: false })).toBe('feature/a-b');
    expect(expectedBranch({ detached: true, branch: 'main' })).toBe('HEAD');
    expect(expectedBranch({ detached: true })).toBe('HEAD');
  });

  it('is HEAD when no branch is known, so a checkout the phone does not know of is refused', () => {
    expect(expectedBranch({})).toBe('HEAD');
  });
});

describe('a commit message', () => {
  it("needs something besides blanks, within the computer's limit", () => {
    expect(canCommitWith('Fix the build')).toBe(true);
    expect(canCommitWith('')).toBe(false);
    expect(canCommitWith(' \n\t ')).toBe(false);
    expect(canCommitWith('x'.repeat(MAX_MESSAGE))).toBe(true);
    expect(canCommitWith('x'.repeat(MAX_MESSAGE + 1))).toBe(false);
  });
});

describe('the draft of a message', () => {
  beforeEach(() => {
    clearCommitDraft('p1', '/work/app');
    clearCommitDraft('p1', '/work/lib');
    clearCommitDraft('p2', '/work/app');
  });

  it('is kept per project and repository, so closing and opening again finds the text', () => {
    expect(commitDraft('p1', '/work/app')).toBe('');
    setCommitDraft('p1', '/work/app', 'Fix the\n\nbuild');
    expect(commitDraft('p1', '/work/app')).toBe('Fix the\n\nbuild');
    expect(commitDraft('p1', '/work/lib')).toBe('');
    expect(commitDraft('p2', '/work/app')).toBe('');
  });

  it('is forgotten when cleared or emptied', () => {
    setCommitDraft('p1', '/work/app', 'text');
    setCommitDraft('p1', '/work/app', '');
    expect(commitDraft('p1', '/work/app')).toBe('');
    setCommitDraft('p1', '/work/app', 'text');
    clearCommitDraft('p1', '/work/app');
    expect(commitDraft('p1', '/work/app')).toBe('');
  });
});

describe('the answer of a commit', () => {
  it('is ok with the new commit', () => {
    expect(commitOutcome({ ok: true, hash: 'a'.repeat(40), branch: 'main' })).toEqual({ ok: true, hash: 'a'.repeat(40) });
    expect(commitOutcome({ ok: true })).toEqual({ ok: true });
  });

  it('says why it did not go through', () => {
    expect(commitOutcome({ error: 'The branch changed' })).toEqual({ ok: false, error: 'The branch changed' });
    expect(commitOutcome({ ok: false })).toEqual({ ok: false, error: 'Git could not commit' });
    expect(commitOutcome(null)).toEqual({ ok: false, error: 'Git could not commit' });
    expect(commitOutcome({})).toEqual({ ok: false, error: 'Git could not commit' });
  });
});

describe('the answer of a pull', () => {
  it('is no error when it went through', () => {
    expect(pullError({ ok: true, branch: 'main', upstream: 'origin/main' })).toBeNull();
    expect(pullError({})).toBeNull();
  });

  it("is the computer's message otherwise", () => {
    expect(pullError({ error: 'Not possible to fast-forward' })).toBe('Not possible to fast-forward');
    expect(pullError({ ok: false })).toBe('Git could not pull');
    expect(pullError(undefined)).toBe('Git could not pull');
  });
});

describe('the requests', () => {
  beforeEach(() => {
    mockRequest.mockReset();
  });

  it('commits with the branch shown, waiting up to ten minutes for the hooks', async () => {
    mockRequest.mockResolvedValue({ ok: true, hash: 'b'.repeat(40) });
    await expect(commitStaged('p', '/repo', 'Add filters', 'main')).resolves.toEqual({ ok: true, hash: 'b'.repeat(40) });
    expect(mockRequest).toHaveBeenCalledWith('commit-project-git-staged', ['p', '/repo', 'Add filters', 'main'], { timeoutMs: 600_000 });
  });

  it('turns a refusal or a lost connection into an error to show, never a throw', async () => {
    mockRequest.mockResolvedValue({ ok: false, error: 'You are on another branch now' });
    await expect(commitStaged('p', '/repo', 'm', 'main')).resolves.toEqual({ ok: false, error: 'You are on another branch now' });
    mockRequest.mockRejectedValue(new Error('Not connected to the computer'));
    await expect(commitStaged('p', '/repo', 'm', 'main')).resolves.toEqual({ ok: false, error: 'Not connected to the computer' });
  });

  it('pulls the branch shown, with the network allowance of the other actions', async () => {
    mockRequest.mockResolvedValue({ ok: true, branch: 'main', upstream: 'origin/main' });
    await expect(pullBranch('p', '/repo', 'main')).resolves.toBeNull();
    expect(mockRequest).toHaveBeenCalledWith('pull-project-git-branch', ['p', '/repo', 'main'], { timeoutMs: 130_000 });
    mockRequest.mockResolvedValue({ ok: false, error: 'Your local changes would be overwritten' });
    await expect(pullBranch('p', '/repo', 'main')).resolves.toBe('Your local changes would be overwritten');
  });
});
