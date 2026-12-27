// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

import { queryClient } from '@/remote/query';
import { overviewLayoutKey } from '@/overview/keys';
import { onComputerChange, onDesktopEvent, useConnection } from '../connection';

// What the connection tells the Overview: that a layout was saved elsewhere, every event of the computer in use, and that another
// computer is in use.

type Says = { onEvent: (event: string, args: unknown[]) => void };
/** The connections, in the order they were made. */
let mockMade: Says[] = [];
const mockComputer = (deviceId: string) => ({ deviceId, name: deviceId, addresses: [], port: 1, desktopKey: deviceId });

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
  loadPaired: async () => ({ desktops: [mockComputer('a'), mockComputer('b')], active: mockComputer('a') }),
  setActiveDesktop: async () => {},
  linkOf: () => ({}),
  keyPairOf: () => ({}),
}));

const says = (at: number, event: string, ...args: unknown[]) => {
  const one = mockMade[at];
  if (!one) throw new Error(`No connection ${at} was made`);
  one.onEvent(event, args);
};

beforeEach(async () => {
  mockMade = [];
  queryClient.clear();
  await useConnection.getState().init();
});

describe('a layout saved on the computer or by another device', () => {
  it.each([
    ['of one project', 'p', [true, false]],
    ['of every project', null, [true, true]],
  ])('is read again: the one %s', (_name, projectId, isOld) => {
    const keys = ['p', 'q'].map((id) => overviewLayoutKey(id));
    for (const key of keys) queryClient.setQueryData(key, {});
    says(0, 'overview-layout-changed', projectId);
    expect(keys.map((key) => queryClient.getQueryState(key)?.isInvalidated)).toEqual(isOld);
  });
});

it('gives each event of the computer in use to who listens, whatever another listener does, and none of one left behind', async () => {
  const heard: unknown[] = [];
  const stops = [
    onDesktopEvent(() => {
      throw new Error('no');
    }),
    onDesktopEvent((event, args) => {
      heard.push([event, ...args]);
    }),
  ];
  let changes = 0;
  stops.push(
    onComputerChange(() => {
      changes += 1;
    }),
  );
  says(0, 'activity-changed', 'p');
  expect(heard).toEqual([['activity-changed', 'p']]);
  await useConnection.getState().switchTo('b');
  expect(changes).toBe(1);
  says(0, 'activity-changed', 'p');
  says(1, 'factory-changed', 'q');
  expect(heard.slice(1)).toEqual([['factory-changed', 'q']]);
  for (const stop of stops) stop();
  says(1, 'factory-changed', 'q');
  await useConnection.getState().switchTo('a');
  expect([heard.length, changes]).toEqual([2, 1]);
});
