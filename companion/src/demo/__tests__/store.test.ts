// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { expect, jest, test } from '@jest/globals';

import { request, useConnection } from '@/store/connection';
import { DEMO_ID, isDemo } from '../demo';

// The demo over the real store: it stands in for a computer, and is never saved as one.

const mockKeychain = new Map<string, string>();
jest.mock('expo-secure-store', () => ({
  getItemAsync: async (key: string) => mockKeychain.get(key) ?? null,
  setItemAsync: async (key: string, value: string) => {
    mockKeychain.set(key, value);
  },
  deleteItemAsync: async (key: string) => {
    mockKeychain.delete(key);
  },
}));

const state = () => useConnection.getState();

test('the demo is used like a computer and leaves nothing behind', async () => {
  await state().init();
  state().startDemo();
  expect(state().desktop?.deviceId).toBe(DEMO_ID);
  expect(isDemo(state().desktop)).toBe(true);
  expect(state().status.state).toBe('online');
  expect(await request('get-projects', [false])).not.toHaveLength(0);
  state().checkConnection();
  state().reconnect();

  state().leaveDemo();
  expect(state().desktop).toBeNull();
  expect(state().status.state).toBe('closed');
  await expect(request('get-projects', [false])).rejects.toThrow('No computer is paired');
  expect(state().desktops).toEqual([]);
  expect([...mockKeychain.keys()]).toEqual([]);
  // Leaving again, with no demo, changes nothing.
  state().leaveDemo();
  expect(isDemo(state().desktop)).toBe(false);
});
