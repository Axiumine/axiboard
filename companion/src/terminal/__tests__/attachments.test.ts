// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { beforeEach, expect, it, jest } from '@jest/globals';

import { attachTerminal, detachTerminal } from '../attachments';

const mockRequest = jest.fn((..._call: unknown[]) => Promise.resolve(true));
jest.mock('@/store/connection', () => ({ request: (...call: unknown[]) => mockRequest(...call) }));

const asked = () => mockRequest.mock.calls.splice(0);

beforeEach(() => {
  mockRequest.mockClear();
});

it('one view of a session goes on from where it was, and stops the output as it closes', () => {
  const place = { current: 's1' };
  void attachTerminal(place, null);
  detachTerminal(place, false);
  void attachTerminal(place, 40);
  detachTerminal(place, true);
  expect(asked()).toEqual([
    ['attach-terminal', ['s1']],
    ['detach-terminal', ['s1']],
    ['attach-terminal', ['s1', 40]],
    ['detach-terminal', ['s1']],
  ]);
});

it('two views of one session share its output: the second starts both from a replay, and only the last to close stops it', () => {
  const main = { current: 's1' };
  const own = { current: 's1' };
  void attachTerminal(main, 40);
  void attachTerminal(own, 40);
  detachTerminal(own, false);
  expect(asked()).toEqual([
    ['attach-terminal', ['s1', 40]],
    ['attach-terminal', ['s1']],
  ]);
  detachTerminal(main, false);
  expect(asked()).toEqual([['detach-terminal', ['s1']]]);
});

it('a view that had fitted the terminal gives the size back though another stays', () => {
  const main = { current: 's1' };
  const own = { current: 's1' };
  void attachTerminal(main, null);
  void attachTerminal(own, null);
  asked();
  detachTerminal(own, true);
  expect(asked()).toEqual([['unfit-terminal', ['s1']]]);
  detachTerminal(main, false);
});

it('follows a session whose id changes, and leaves the others alone', () => {
  const forked = { current: 's1' };
  const other = { current: 's2' };
  void attachTerminal(forked, null);
  void attachTerminal(other, null);
  forked.current = 's3';
  asked();
  detachTerminal(forked, false);
  detachTerminal(other, false);
  expect(asked()).toEqual([
    ['detach-terminal', ['s3']],
    ['detach-terminal', ['s2']],
  ]);
});
