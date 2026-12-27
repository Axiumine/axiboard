// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { beforeEach, expect, jest, test } from '@jest/globals';
import { QueryObserver } from '@tanstack/react-query';

import { queryClient } from '@/remote/query';
import { FakeDesktop } from '@/remote/testing/fake-desktop';
import { onComputerChange, request, useConnection } from '../connection';
import { loadPaired, onePerComputer, placeOf, type SavedDesktop } from '../desktops';

// Two computers paired with one phone, over the real client and the real store:
// only the sockets and the keychain are the test's own.

jest.setTimeout(30_000);

const mockKeychain = new Map<string, string>();
const mockLocked = new Set<string>();
jest.mock('expo-secure-store', () => ({
  getItemAsync: async (key: string) => {
    if (mockLocked.has(key) || mockLocked.has('*')) throw new Error('The keychain is locked');
    return mockKeychain.get(key) ?? null;
  },
  setItemAsync: async (key: string, value: string) => {
    mockKeychain.set(key, value);
  },
  deleteItemAsync: async (key: string) => {
    mockKeychain.delete(key);
  },
}));

const computers = new Map<string, FakeDesktop>();
(globalThis as any).WebSocket = function FakeWebSocket(url: string) {
  const computer = computers.get(new URL(url.replace(/^ws:/, 'http:')).hostname);
  if (!computer) throw new Error(`No computer at ${url}`);
  return computer.factory(url);
};

const until = async (check: () => boolean) => {
  const deadline = Date.now() + 20_000;
  while (!check()) {
    if (Date.now() > deadline) throw new Error('Timed out waiting');
    await new Promise((r) => setTimeout(r, 20));
  }
};
const state = () => useConnection.getState();
const online = (name: string) => until(() => state().status.state === 'online' && state().desktop?.name === name);

/** A computer at `address` with one project, its ids its own. */
function computerAt(address: string, project: string) {
  const computer = new FakeDesktop();
  computer.reachable = new Set([address]);
  computer.methods = { 'get-project-tree': () => ({ projects: [{ id: project }] }), 'get-session-states': () => [], 'set-viewing': () => true } as any;
  // Device ids are the computer's own, never the same on two of them.
  const devices = computer.devices;
  computer.devices = new Map();
  const set = computer.devices.set.bind(computer.devices);
  computer.devices.set = (key, device) => set(key, { ...device, id: `${address}-${devices.size + computer.devices.size + 1}` });
  computers.set(address, computer);
  return computer;
}

const pair = (computer: FakeDesktop, address: string) =>
  state().pair(
    {
      version: 1,
      desktopName: address,
      addresses: [address],
      port: 47100,
      desktopKey: computer.identity.publicKey,
      code: computer.openPairing(),
      expiresAt: Date.now() + 60_000,
      routes: {},
    },
    'Phone',
  );

let studio: FakeDesktop;
let laptop: FakeDesktop;

beforeEach(async () => {
  for (const { deviceId } of [...state().desktops]) await state().forget(deviceId);
  mockKeychain.clear();
  studio = computerAt('192.168.1.20', 'p-studio');
  laptop = computerAt('192.168.1.30', 'p-laptop');
  await pair(studio, '192.168.1.20');
  await state().rename(state().desktop!.deviceId, 'Studio');
  await pair(laptop, '192.168.1.30');
  await state().rename(state().desktop!.deviceId, 'Laptop');
  await online('Laptop');
});

test('both stay paired, the last one in use, and a switch connects to the other', async () => {
  expect(state().desktops.map((d) => d.name)).toEqual(['Studio', 'Laptop']);
  await state().switchTo(state().desktops[0].deviceId);
  await online('Studio');
  expect(mockKeychain.get('desktops.active')).toBe(state().desktops[0].deviceId);
});

test("a screen on show loses the last computer's answer and gets the new one's", async () => {
  const observer = new QueryObserver<any>(queryClient, { queryKey: ['project-tree'], queryFn: () => request<any>('get-project-tree', [false]), staleTime: Infinity });
  const seen: (string | undefined)[] = [];
  const stop = observer.subscribe((result) => {
    seen.push(result.data?.projects[0].id);
  });
  await until(() => seen.at(-1) === 'p-laptop');
  seen.length = 0;
  await state().switchTo(state().desktops[0].deviceId);
  expect(observer.getCurrentResult().data).toBeUndefined();
  await until(() => seen.at(-1) === 'p-studio');
  expect(seen).not.toContain('p-laptop');
  stop();
});

test('what the computer left behind still says is not heard', async () => {
  const heard = jest.fn();
  const stop = onComputerChange(heard);
  const left = laptop.sockets.at(-1)!;
  await state().switchTo(state().desktops[0].deviceId);
  expect(heard).toHaveBeenCalledTimes(1);
  left.onclose?.({ code: 4004, reason: 'Device revoked' });
  await online('Studio');
  expect(state().desktop?.name).toBe('Studio');
  stop();
});

test('two quick switches end on the last one asked', async () => {
  const [a, b] = state().desktops;
  await Promise.all([state().switchTo(a.deviceId), state().switchTo(b.deviceId)]);
  await online('Laptop');
  expect(mockKeychain.get('desktops.active')).toBe(b.deviceId);
});

test('pairing again with a computer replaces its entry and keeps the name given here', async () => {
  const before = state().desktop!.deviceId;
  await pair(laptop, '192.168.1.30');
  await online('Laptop');
  expect(state().desktops.map((d) => d.name)).toEqual(['Studio', 'Laptop']);
  expect(state().desktop!.deviceId).not.toBe(before);
  expect(mockKeychain.has(`desktop.${before}`)).toBe(false);
});

test('forgetting the one in use goes to the next, and the last one to none', async () => {
  await state().forget();
  await online('Studio');
  expect(state().desktops).toHaveLength(1);
  expect(mockKeychain.get('desktops.active')).toBe(state().desktop!.deviceId);
  await state().forget();
  expect(state().desktop).toBeNull();
  expect(state().status.state).toBe('closed');
  expect(JSON.parse(mockKeychain.get('desktops')!)).toEqual([]);
});

test('forgetting another one leaves the connection alone', async () => {
  await state().forget(state().desktops[0].deviceId);
  expect(state().desktop?.name).toBe('Laptop');
  expect(state().status.state).toBe('online');
});

test('a way to reach it, a name and forgetting it, all at once, leave nothing behind', async () => {
  const { deviceId } = state().desktop!;
  const saved = () => JSON.parse(mockKeychain.get(`desktop.${deviceId}`) ?? 'null');
  await Promise.all([state().setRoute('ngrok'), state().rename(deviceId, 'Portable')]);
  expect(saved()).toMatchObject({ route: 'ngrok', name: 'Portable' });
  await Promise.all([state().setRoute('lan'), state().forget(deviceId)]);
  expect(saved()).toBeNull();
  expect(state().desktops.map((d) => d.name)).toEqual(['Studio']);
});

test('forgetting a computer forgets its older entries too, which were not shown', async () => {
  const desktop = state().desktop!;
  const old = { ...desktop, deviceId: 'old-entry', pairedAt: 1 };
  mockKeychain.set('desktop.old-entry', JSON.stringify(old));
  mockKeychain.set('desktops', JSON.stringify(['old-entry', ...JSON.parse(mockKeychain.get('desktops')!)]));
  await state().forget(desktop.deviceId);
  expect(mockKeychain.has('desktop.old-entry')).toBe(false);
  expect((await loadPaired()).desktops.map((d) => d.name)).toEqual(['Studio']);
});

test('a screen that asks again at a switch asks the new computer, not none', async () => {
  const failures: string[] = [];
  const observer = new QueryObserver<any>(queryClient, {
    queryKey: ['project-tree'],
    retry: false,
    staleTime: Infinity,
    queryFn: () =>
      request<any>('get-project-tree', [false]).catch((err: Error) => {
        failures.push(err.message);
        throw err;
      }),
  });
  const stop = observer.subscribe(() => {});
  await until(() => observer.getCurrentResult().isSuccess);
  await state().switchTo(state().desktops[0].deviceId);
  await online('Studio');
  expect(failures).not.toContain('No computer is paired');
  stop();
});

test('a keychain that does not answer says so, loses nothing, and is read at the next try', async () => {
  const index = mockKeychain.get('desktops');
  useConnection.setState({ loaded: false, desktops: [], desktop: null });
  mockLocked.add('*');
  try {
    await state().init();
    expect(state()).toMatchObject({ loaded: false, unreadable: 'The keychain is locked' });
    // Pairing meanwhile must not write a list of one over the list that cannot be read.
    await expect(pair(studio, '192.168.1.20')).rejects.toThrow('The keychain is locked');
    expect(mockKeychain.get('desktops')).toBe(index);
  } finally {
    mockLocked.clear();
  }
  await state().init();
  expect(state()).toMatchObject({ loaded: true, unreadable: null });
  expect(state().desktops.map((d) => d.name)).toEqual(['Studio', 'Laptop']);
});

test('one computer that cannot be read leaves the others', async () => {
  mockLocked.add(`desktop.${state().desktops[0].deviceId}`);
  try {
    expect((await loadPaired()).desktops.map((d) => d.name)).toEqual(['Laptop']);
  } finally {
    mockLocked.clear();
  }
});

test('starting over forgets the computers that cannot be read', async () => {
  await state().startOver();
  expect(state()).toMatchObject({ loaded: true, desktop: null, desktops: [] });
});

test('old double entries of a computer show once: the one in use, else the last paired', () => {
  const entry = (deviceId: string, desktopKey: string, pairedAt: number) => ({ deviceId, desktopKey, pairedAt }) as SavedDesktop;
  const list = [entry('a', 'k1', 1), entry('b', 'k1', 2), entry('c', 'k2', 3)];
  expect(onePerComputer(list).map((d) => d.deviceId)).toEqual(['b', 'c']);
  expect(onePerComputer(list, 'a').map((d) => d.deviceId)).toEqual(['a', 'c']);
});

test('the place of a computer is the address that worked, with its port', () => {
  expect(placeOf({ addresses: ['10.0.0.1', '10.0.0.2'], port: 47210, lastAddress: '10.0.0.2' })).toBe('10.0.0.2:47210');
  expect(placeOf({ addresses: ['10.0.0.1'], port: 47100, lastAddress: 'gone.example' })).toBe('10.0.0.1:47100');
});
