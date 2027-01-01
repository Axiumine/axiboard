// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { afterEach, beforeEach, expect, jest, test } from '@jest/globals';
import { QueryObserver } from '@tanstack/react-query';

import { queryClient } from '@/remote/query';
import { FakeDesktop } from '@/remote/testing/fake-desktop';
import { LISTS_REST_MS } from '@/sessions/refresh';
import { request, useConnection } from '../connection';

// How often the lists of sessions and projects are read again while the computer reports changes, over the real client
// and the real store: only the sockets, the keychain and the clock are the test's own.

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

const ADDRESS = '192.168.1.20';
const state = () => useConnection.getState();
/** Time for what was sent to be answered, much less than a rest. */
const settle = () => jest.advanceTimersByTimeAsync(200);

let computer: FakeDesktop;
let sessions: string[];
let asked: Record<string, number>;
let stop: () => void;

const changed = async (...args: unknown[]) => {
  computer.emit('projects-changed', ...args);
  await settle();
};
const counted =
  <T>(name: string, answer: () => T) =>
  () => {
    asked[name] = (asked[name] ?? 0) + 1;
    return answer();
  };

beforeEach(async () => {
  jest.useFakeTimers();
  mockKeychain.clear();
  sessions = ['s1'];
  asked = {};
  computer = new FakeDesktop();
  computer.reachable = new Set([ADDRESS]);
  computer.methods = {
    'get-projects': counted('projects', () => []),
    'get-project-tree': counted('tree', () => ({ projects: [] })),
    'get-session-states': counted('states', () => sessions.map((sessionId) => ({ sessionId }))),
    'set-viewing': () => true,
  } as any;
  (globalThis as any).WebSocket = function FakeWebSocket(url: string) {
    return computer.factory(url);
  };
  // The screens on show, the Sessions list and the projects: they ask as soon as the computer is connected.
  const lists = [
    { queryKey: ['projects'], queryFn: () => request<any>('get-projects', [false]) },
    { queryKey: ['project-tree'], queryFn: () => request<any>('get-project-tree', [false]) },
  ];
  const leave: (() => void)[] = [];
  leave.push(
    useConnection.subscribe(({ status }) => {
      if (status.state === 'online' && leave.length === 1) for (const list of lists) leave.push(new QueryObserver<any>(queryClient, list).subscribe(() => {}));
    }),
  );
  stop = () => {
    for (const each of leave) each();
  };
  const paired = state().pair(
    {
      version: 1,
      desktopName: 'Studio',
      addresses: [ADDRESS],
      port: 47100,
      desktopKey: computer.identity.publicKey,
      code: computer.openPairing(),
      expiresAt: Date.now() + 60_000,
      routes: {},
    },
    'Phone',
  );
  await settle();
  await paired;
  await settle();
  expect(state().status.state).toBe('online');
});

afterEach(async () => {
  stop();
  const gone = state().forget();
  await settle();
  await gone;
  queryClient.clear();
  jest.useRealTimers();
});

test('connecting reads each list once', () => {
  expect(asked).toEqual({ projects: 1, tree: 1, states: 1 });
});

test('while sessions write, the lists are read at once and then once per rest, and the states every time', async () => {
  asked = {};
  for (let i = 0; i < 5; i++) await changed('sessions');
  expect(asked).toEqual({ projects: 1, tree: 1, states: 5 });
  await jest.advanceTimersByTimeAsync(LISTS_REST_MS);
  expect(asked).toEqual({ projects: 2, tree: 2, states: 5 });
  await jest.advanceTimersByTimeAsync(LISTS_REST_MS);
  expect(asked.projects).toBe(2);
});

test('a change of the projects is read at once, and so is one an older computer gives no reason for', async () => {
  await changed('sessions');
  asked = {};
  await changed('project');
  expect(asked).toEqual({ projects: 1, tree: 1, states: 1 });
  await changed();
  expect(asked).toEqual({ projects: 2, tree: 2, states: 2 });
});

test('a session that started is listed at once, whether the computer said so or this device started it', async () => {
  await changed('sessions');
  asked = {};
  sessions.push('s2');
  await changed('sessions');
  expect(asked).toEqual({ projects: 1, tree: 1, states: 1 });
  sessions.push('s3');
  void state().refreshLive();
  await settle();
  expect(asked).toEqual({ projects: 2, tree: 2, states: 2 });
});

test('a session whose first sign is that it works is listed at once too', async () => {
  await changed('sessions');
  asked = {};
  computer.emit('cli-busy-state', 's2', true);
  await settle();
  expect(asked).toEqual({ projects: 1, tree: 1 });
  computer.emit('cli-busy-state', 's2', false);
  await settle();
  expect(asked).toEqual({ projects: 1, tree: 1 });
});

test('what waited for the end of a rest goes with the computer it was about', async () => {
  await changed('sessions');
  await changed('sessions');
  const gone = state().forget();
  await settle();
  await gone;
  asked = {};
  await jest.advanceTimersByTimeAsync(LISTS_REST_MS);
  expect(asked).toEqual({});
});

test('a change of the projects reads the scheduled tasks and their calendar again, what a session writes does not', async () => {
  const reads = [0, 0];
  const onShow = [['schedules'], ['schedule-calendar', 'p']].map((queryKey, i) => new QueryObserver(queryClient, { queryKey, queryFn: async () => ++reads[i] }).subscribe(() => {}));
  await settle();
  await changed('sessions');
  expect(reads).toEqual([1, 1]);
  await changed('project');
  expect(reads).toEqual([2, 2]);
  // An older computer gives no reason.
  await changed();
  expect(reads).toEqual([3, 3]);
  for (const leave of onShow) leave();
});
