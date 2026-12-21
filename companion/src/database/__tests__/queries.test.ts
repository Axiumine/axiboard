// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

import { queryClient } from '@/remote/query';
import { compactDatabase, deleteOldData } from '../queries';

const mockAct = jest.fn<(method: string, params: unknown[], options?: { timeoutMs: number }) => Promise<unknown>>();
jest.mock('@/projects/queries', () => ({ act: (method: string, params: unknown[], options?: { timeoutMs: number }) => mockAct(method, params, options) }));

const stale = () => queryClient.getQueryState(['database', 'space'])?.isInvalidated;

beforeEach(() => {
  mockAct.mockReset();
  queryClient.clear();
  queryClient.setQueryData(['database', 'space'], { bytes: 1 });
});

describe('the work on the computer\'s database', () => {
  it('is given the time it takes, and what the phone shows of it is read again', async () => {
    mockAct.mockResolvedValue({ before: 2, after: 1 });
    expect(await compactDatabase()).toEqual({ before: 2, after: 1 });
    expect(mockAct).toHaveBeenCalledWith('compact-database', [], { timeoutMs: 600_000 });
    expect(stale()).toBe(true);
  });

  it('names the project, the day and the parts to delete', async () => {
    mockAct.mockResolvedValue({ canCompact: false });
    expect(await deleteOldData('p1', '2026-09-21', ['activity', 'plan'])).toEqual({ canCompact: false });
    expect(mockAct).toHaveBeenCalledWith('delete-old-project-data', ['p1', '2026-09-21', ['activity', 'plan']], { timeoutMs: 600_000 });
    expect(stale()).toBe(true);
  });

  it('throws what the computer refused, and still reads it again', async () => {
    mockAct.mockRejectedValue(new Error('database is locked'));
    await expect(compactDatabase()).rejects.toThrow('database is locked');
    await expect(deleteOldData('p1', '2026-09-21', ['plan'])).rejects.toThrow('database is locked');
    expect(stale()).toBe(true);
  });
});
