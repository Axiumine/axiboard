// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act } from 'react';
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { QueryClientProvider } from '@tanstack/react-query';
import { createRoot } from 'test-renderer';

import { textsOf } from '@/activity/testing/press';
import UsageScreen from '@/app/(tabs)/stats';
import { queryClient } from '@/remote/query';

// The limits of the Stats page over the real queries: when they were read, if the computer says it.

const mockAnswers: Record<string, unknown> = {};
jest.mock('@/store/connection', () => ({
  request: async (method: string) => mockAnswers[method] ?? null,
  useCapability: () => false,
  useConnection: (pick: (s: unknown) => unknown) => pick({ status: { state: 'online' } }),
}));
jest.mock('@/components/page/ComputerLine', () => ({ UnderHeader: ({ children }: { children: unknown }) => children }));
jest.mock('@/layout/shown', () => ({ useShown: () => false }));
jest.mock('react-native-keyboard-controller', () => jest.requireActual('react-native-keyboard-controller/jest'));

const limits = [{ kind: 'session', label: 'Current session', percent: 42 }];
let renderer: ReturnType<typeof createRoot>;

async function shown(claude: object, codex: object): Promise<string[]> {
  Object.assign(mockAnswers, { 'get-usage': claude, 'get-codex-usage': codex });
  renderer = createRoot();
  await act(async () => {
    renderer.render(
      <QueryClientProvider client={queryClient}>
        <UsageScreen />
      </QueryClientProvider>,
    );
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
  return textsOf(renderer);
}

afterEach(async () => {
  await act(async () => renderer.unmount());
  queryClient.clear();
});

describe('the limits of the Stats page', () => {
  it('say when they were read, or why there are none', async () => {
    const readAt = new Date(2027, 0, 2, 9, 5).getTime();
    const texts = await shown({ limits, readAt }, { _error: true, message: 'Codex did not answer in time.' });
    expect(texts).toEqual(expect.arrayContaining(['Current session', '42%', 'Read at 09:05', 'Codex did not answer in time.']));
  });

  it('are as they were with a computer that does not say when', async () => {
    const texts = await shown({ limits }, { limits });
    expect(texts.filter((text) => text === '42%')).toHaveLength(2);
    expect(texts.some((text) => text.startsWith('Read at'))).toBe(false);
  });
});
