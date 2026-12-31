// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, it, jest } from '@jest/globals';

import { queryClient } from '@/remote/query';
import { useConnection } from '../connection';

type Says = { onEvent: (event: string, args: unknown[]) => void };
const mockMade: Says[] = [];

jest.mock('@/remote/client', () => ({
  ...jest.requireActual<object>('@/remote/client'),
  RemoteClient: class {
    constructor(says: Says) {
      mockMade.push(says);
    }
    start() {}
    stop() {}
  },
}));
jest.mock('../desktops', () => ({
  ...jest.requireActual<object>('../desktops'),
  loadPaired: async () => {
    const computer = { deviceId: 'a', name: 'a', addresses: [], port: 1, desktopKey: 'a' };
    return { desktops: [computer], active: computer };
  },
  linkOf: () => ({}),
  keyPairOf: () => ({}),
}));

describe('a change of the agents on the computer', () => {
  it('has everything that names an agent read again', async () => {
    queryClient.clear();
    await useConnection.getState().init();
    const keys = [['agents'], ['agent-page', 'a1'], ['agent-defaults', 'p'], ['agent-check', {}], ['schedules']];
    for (const key of [...keys, ['projects-untouched']]) queryClient.setQueryData(key, {});
    mockMade[0].onEvent('agent-profiles-changed', []);
    expect(keys.map((key) => queryClient.getQueryState(key)?.isInvalidated)).toEqual(keys.map(() => true));
    expect(queryClient.getQueryState(['projects-untouched'])?.isInvalidated).toBe(false);
    queryClient.clear();
  });
});
