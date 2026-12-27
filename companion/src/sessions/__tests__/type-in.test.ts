// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { beforeEach, expect, it, jest } from '@jest/globals';
import { Alert } from 'react-native';

import { ConnectionError } from '@/remote/client';
import { typeIn } from '../type-in';

const mockRequest = jest.fn<(method: string, params: unknown[]) => Promise<unknown>>();
jest.mock('@/store/connection', () => ({ request: (method: string, params: unknown[]) => mockRequest(method, params) }));

const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
beforeEach(() => {
  alert.mockClear();
  mockRequest.mockReset().mockResolvedValue(null);
});

it('says once why the computer does not take the keys, and again after some were taken', async () => {
  mockRequest.mockRejectedValue(new Error('This session may use the screen'));
  await typeIn('s1', 'a');
  await typeIn('s1', 'b');
  expect(alert.mock.calls).toEqual([['Not typed', 'This session may use the screen']]);
  await typeIn('s2', 'a');
  expect(alert).toHaveBeenCalledTimes(2);
  mockRequest.mockResolvedValueOnce(null);
  await typeIn('s1', 'c');
  await typeIn('s1', 'd');
  expect(alert).toHaveBeenCalledTimes(3);
  expect(mockRequest.mock.calls[0]).toEqual(['terminal-input', ['s1', 'a']]);
});

it('says nothing of a program that is scrolled or touched, where nobody types', async () => {
  mockRequest.mockRejectedValue(new Error('This session may use the screen'));
  const wheel = '\x1b[<64;10;5M';
  for (const report of [wheel, wheel.repeat(3), '\x1b[<0;10;5m', '\x1b[M`+%', '\x1b[M`+\n']) await typeIn('s4', report);
  expect(alert).not.toHaveBeenCalled();
  expect(mockRequest).toHaveBeenCalledTimes(5);
  await typeIn('s4', `${wheel}a`);
  expect(alert).toHaveBeenCalledTimes(1);
});

it('says nothing of a connection that is lost, which shows by itself', async () => {
  mockRequest.mockRejectedValue(new ConnectionError('The connection was lost'));
  await typeIn('s3', 'a');
  expect(alert).not.toHaveBeenCalled();
});
