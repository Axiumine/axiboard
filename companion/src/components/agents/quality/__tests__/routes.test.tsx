// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { createRoot } from 'test-renderer';
import { act } from 'react';

import BranchRoute from '@/app/agents/branch';
import DuelRoute from '@/app/agents/duel';
import DuelCompareRoute from '@/app/agents/duel-compare';
import HandOverRoute from '@/app/agents/hand-over';
import ReviewRoute from '@/app/agents/review';

// The pages of this area take ids alone from their address; anything else opens nothing.

let mockParams: Record<string, unknown> = {};
const mockOpened = jest.fn<(screen: string, props: object) => void>();
jest.mock('expo-router', () => ({ useLocalSearchParams: () => mockParams }));
jest.mock('@/agents/routes', () => ({ idParam: (value: unknown) => (typeof value === 'string' && /^[A-Za-z0-9._:-]{1,200}$/.test(value) ? value : undefined) }));
jest.mock('@/components/agents/NotHereYet', () => ({ CannotOpen: ({ title }: { title: string }) => (mockOpened('cannot', { title }), null) }));
jest.mock('@/components/agents/quality/ReviewScreen', () => ({ ReviewScreen: (props: object) => (mockOpened('review', props), null) }));
jest.mock('@/components/agents/quality/BranchScreen', () => ({ BranchScreen: (props: object) => (mockOpened('branch', props), null) }));
jest.mock('@/components/agents/quality/DuelScreen', () => ({ DuelScreen: (props: object) => (mockOpened('duel', props), null) }));
jest.mock('@/components/agents/quality/DuelCompareScreen', () => ({ DuelCompareScreen: (props: object) => (mockOpened('compare', props), null) }));
jest.mock('@/components/agents/away/HandOverScreen', () => ({ HandOverScreen: (props: object) => (mockOpened('hand-over', props), null) }));

async function open(Route: () => React.ReactNode, params: Record<string, unknown>) {
  mockParams = params;
  const renderer = createRoot();
  await act(async () => renderer.render(<Route />));
  await act(async () => renderer.unmount());
  return mockOpened.mock.calls.at(-1);
}

beforeEach(() => {
  mockOpened.mockClear();
});

describe('the pages of reviews, branches and two-agent tries', () => {
  it.each([
    ['review', ReviewRoute, 'sessionId', 'Review'],
    ['branch', BranchRoute, 'sessionId', 'Branch check'],
    ['duel', DuelRoute, 'projectId', 'Try with two agents'],
    ['compare', DuelCompareRoute, 'sessionId', 'Compare the two tries'],
  ] as const)('%s opens on an id, and nothing else', async (screen, Route, key, title) => {
    expect(await open(Route, { [key]: 'abc-1' })).toEqual([screen, { [key]: 'abc-1' }]);
    for (const bad of [{}, { [key]: '../etc' }, { [key]: ['a'] }]) expect(await open(Route, bad)).toEqual(['cannot', { title }]);
  });

  it('hand over drops a parameter that is no id', async () => {
    expect(await open(HandOverRoute, { projectId: 'p', profileId: 'not an id' })).toEqual(['hand-over', { projectId: 'p', profileId: undefined }]);
  });
});
