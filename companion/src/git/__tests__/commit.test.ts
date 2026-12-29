// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

import { commitStaged, pullBranch } from '../stage-requests';

const mockRequest = jest.fn<(method: string, params?: unknown[], options?: unknown) => Promise<unknown>>();

jest.mock('@/store/connection', () => ({
  request: (method: string, params?: unknown[], options?: unknown) => mockRequest(method, params, options),
  useCapability: () => true,
}));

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
