// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The box that asks for a star on GitHub, in the app: due after an hour of use and only when the computer's account gave none.
import { act } from 'react';
import { beforeEach, expect, it, jest } from '@jest/globals';
import { createRoot } from 'test-renderer';

import { pressLabel, textsOf } from '@/activity/testing/press';
import { StarBox } from '@/components/StarBox';
import { starPrompt, useStarDue } from '@/store/star';

const mockOpen = jest.fn<(url: string) => Promise<void>>();
const mockRequest = jest.fn<(method: string) => Promise<unknown>>();
let mockPrefs: Record<string, unknown> = {};
jest.mock('expo-linking', () => ({ openURL: (url: string) => mockOpen(url) }));
jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('@/store/connection', () => ({ request: (method: string) => mockRequest(method) }));
jest.mock('@/store/prefs', () => ({
  loadPrefs: () => mockPrefs,
  savePrefs: (patch: object) => {
    mockPrefs = { ...mockPrefs, ...patch };
  },
}));

const MINUTE = 60_000;
const nearly = () => ({ star: { usageMs: 59 * MINUTE, hiddenUntil: 0, settled: false } });

function Foot() {
  return useStarDue() ? <StarBox /> : null;
}
const draw = async () => {
  const renderer = createRoot();
  await act(async () => renderer.render(<Foot />));
  return renderer;
};
const use = () => act(async () => starPrompt.use(MINUTE));

beforeEach(() => {
  mockPrefs = nearly();
  mockOpen.mockReset().mockResolvedValue(undefined);
  mockRequest.mockReset().mockResolvedValue('not-starred');
});

it('comes after an hour, goes with the X for a month, and the button opens the repository', async () => {
  const renderer = await draw();
  expect(textsOf(renderer)).toEqual([]);
  await use();
  expect(mockRequest.mock.calls).toEqual([['get-github-star']]);
  expect(textsOf(renderer)).toContain('Star on GitHub');
  await pressLabel(renderer, 'Close');
  expect(textsOf(renderer)).toEqual([]);
  expect((mockPrefs.star as { hiddenUntil: number }).hiddenUntil).toBeGreaterThan(Date.now() + 29 * 24 * 60 * MINUTE);

  mockPrefs = nearly();
  await use();
  mockOpen.mockRejectedValueOnce(new Error('no browser'));
  await pressLabel(renderer, 'Star on GitHub');
  expect(mockOpen).toHaveBeenCalledWith('https://github.com/Axiumine/axiboard');
  expect(textsOf(renderer)).toEqual([]);
});

it('never comes to who gave one, and waits for a computer that does not say', async () => {
  const renderer = await draw();
  mockRequest.mockResolvedValue('starred');
  await use();
  expect(textsOf(renderer)).toEqual([]);
  expect(mockPrefs.star).toMatchObject({ settled: true });
  mockPrefs = nearly();
  mockRequest.mockReset().mockRejectedValue(new Error('Not available remotely: get-github-star'));
  await use();
  await use();
  expect(mockRequest).toHaveBeenCalledTimes(1);
  expect(textsOf(renderer)).toEqual([]);
});
