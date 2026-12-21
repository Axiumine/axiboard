// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

import { queryClient } from '@/remote/query';
import { reviewActivity, saveActivitySetting } from '../queries';
import { settings } from '../testing/fixtures';

const mockAct = jest.fn<(method: string, params: unknown[], options?: unknown) => Promise<unknown>>();
jest.mock('@/projects/queries', () => ({ act: (method: string, params: unknown[], options?: unknown) => mockAct(method, params, options) }));

beforeEach(() => {
  mockAct.mockReset();
  queryClient.clear();
});

describe('saveActivitySetting', () => {
  it('sends the switch, keeps the settings the computer answers with, and reads the project\'s activity again', async () => {
    const kept = settings({ cost: false });
    mockAct.mockResolvedValue(kept);
    queryClient.setQueryData(['activity', 'p1', 'overview', '30'], { stale: true });
    expect(await saveActivitySetting('p1', 'cost', false)).toEqual(kept);
    expect(mockAct).toHaveBeenCalledWith('save-activity-setting', ['p1', 'cost', false], undefined);
    expect(queryClient.getQueryData(['activity', 'p1', 'settings'])).toEqual(kept);
    expect(queryClient.getQueryState(['activity', 'p1', 'overview', '30'])?.isInvalidated).toBe(true);
  });

  it('throws what the computer refused, and still reads the activity again', async () => {
    mockAct.mockRejectedValue(new Error('There is no such project.'));
    queryClient.setQueryData(['activity', 'p1', 'overview', '30'], { stale: true });
    await expect(saveActivitySetting('p1', 'index', true)).rejects.toThrow('There is no such project.');
    expect(queryClient.getQueryData(['activity', 'p1', 'settings'])).toBeUndefined();
    expect(queryClient.getQueryState(['activity', 'p1', 'overview', '30'])?.isInvalidated).toBe(true);
  });
});

describe('reviewActivity', () => {
  it('gives the id of the session it started, given time to start it', async () => {
    mockAct.mockResolvedValue({ sessionId: 's42' });
    expect(await reviewActivity('p1')).toBe('s42');
    expect(mockAct).toHaveBeenCalledWith('review-activity', ['p1'], { timeoutMs: 60_000 });
  });

  it('throws the computer\'s refusal', async () => {
    mockAct.mockRejectedValue(new Error('Turn on the review of the harness in the project\'s settings first.'));
    await expect(reviewActivity('p1')).rejects.toThrow(/Turn on the review/);
  });
});
