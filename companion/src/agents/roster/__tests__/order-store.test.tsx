// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act } from 'react';

import { hook, newDesktop, settle, unmountAll } from '@/agents/testing/desktop';
import { later } from '@/agents/testing/roster-words';
import { setAgentsList, setAgentsOrder, useAgentsList, useAgentsOrder } from '@/agents/roster/order-store';

const mockStore = { get: jest.fn<() => Promise<string | null>>(), set: jest.fn<(key: string, value: string) => Promise<void>>() };
jest.mock('expo-secure-store', () => ({ getItemAsync: () => mockStore.get(), setItemAsync: (key: string, value: string) => mockStore.set(key, value) }));

beforeEach(() => {
  newDesktop();
  mockStore.get.mockReset().mockResolvedValue(null);
  mockStore.set.mockReset().mockResolvedValue(undefined);
});
afterEach(unmountAll);

// One store for the app's life: the cases follow one another.
describe('the order of the list', () => {
  it('is Recent until another was kept, and when it cannot be read', async () => {
    const first = await hook(useAgentsOrder);
    expect(first.current).toBe('recent');
    mockStore.get.mockRejectedValue(new Error('no store'));
    const second = await hook(useAgentsOrder);
    expect(second.current).toBe('recent');
  });

  it('is the one kept from the last time', async () => {
    mockStore.get.mockResolvedValue('name');
    const order = await hook(useAgentsOrder);
    expect(order.current).toBe('name');
  });

  it('keeps what is picked, also over one read late, and a store that fails breaks nothing', async () => {
    const read = later<string | null>();
    mockStore.get.mockReturnValue(read.promise);
    mockStore.set.mockRejectedValue(new Error('no store'));
    const order = await hook(useAgentsOrder);
    await act(async () => setAgentsOrder('recent'));
    await act(async () => read.give('name'));
    await settle();
    expect(order.current).toBe('recent');
    expect(mockStore.set).toHaveBeenCalledWith('agentsOrder', 'recent');
  });
});

describe('which of the two lists is on screen', () => {
  it('is none until one was kept, also when it cannot be read or is not a list', async () => {
    mockStore.get.mockRejectedValue(new Error('no store'));
    expect((await hook(useAgentsList)).current).toBeNull();
    mockStore.get.mockResolvedValue('name');
    expect((await hook(useAgentsList)).current).toBeNull();
  });

  it('is the one kept from the last time', async () => {
    mockStore.get.mockResolvedValue('catalog');
    expect((await hook(useAgentsList)).current).toBe('catalog');
  });

  it('keeps what is picked, and a store that fails breaks nothing', async () => {
    mockStore.set.mockRejectedValue(new Error('no store'));
    const list = await hook(useAgentsList);
    await act(async () => setAgentsList('used'));
    await settle();
    expect(list.current).toBe('used');
    expect(mockStore.set).toHaveBeenCalledWith('agentsList', 'used');
  });
});
