// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { beforeEach, expect, it, jest } from '@jest/globals';

import { createFitWatch } from '../fit-watch';

let mockAnswer: () => Promise<unknown> = () => Promise.resolve();
const mockRequest = jest.fn((..._call: unknown[]) => mockAnswer());
jest.mock('@/store/connection', () => ({ request: (...call: unknown[]) => mockRequest(...call) }));

const answered = () => new Promise((done) => setTimeout(done, 0));

beforeEach(() => {
  mockAnswer = () => Promise.resolve();
  mockRequest.mockClear();
});

it('says once that the computer took its size back', async () => {
  const fit = createFitWatch();
  fit.ask('s1', 45, 30);
  expect(mockRequest.mock.calls).toEqual([['fit-terminal', ['s1', 45, 30]]]);
  await answered();
  expect([fit.sized(45, 30), fit.sized(45, 40), fit.sized(168, 48)]).toEqual([false, true, false]);
});

it('waits for the answer to every request before it compares a size', async () => {
  const fit = createFitWatch();
  fit.ask('s1', 45, 30);
  await answered();
  fit.ask('s1', 45, 20);
  // The size an earlier request asked for, on its way while the next one is.
  expect(fit.sized(45, 30)).toBe(false);
  await answered();
  expect([fit.sized(45, 20), fit.sized(168, 20)]).toEqual([false, true]);
});

it('says nothing with no size given: a request refused, a size let go by the phone, no size said', async () => {
  const fit = createFitWatch();
  const said = [fit.sized(168, 48)];
  mockAnswer = () => Promise.reject(new Error('This session is not running'));
  fit.ask('s1', 45, 30);
  await answered();
  said.push(fit.sized(168, 48));
  mockAnswer = () => Promise.resolve();
  fit.ask('s1', 45, 30);
  await answered();
  said.push(fit.sized(null, null), fit.sized(45, undefined));
  fit.forget();
  said.push(fit.sized(168, 48));
  // Let go before the computer answered: the answer gives nothing back.
  fit.ask('s1', 45, 30);
  fit.forget();
  await answered();
  said.push(fit.sized(168, 48));
  expect(said).toEqual(said.map(() => false));
});
