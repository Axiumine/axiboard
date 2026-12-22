// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { QueryClientProvider } from '@tanstack/react-query';
import { createRoot } from 'test-renderer';

import { action, overview, project } from '@/activity/testing/fixtures';
import { pressText, textsOf as texts } from '@/activity/testing/press';
import { ActivitySearchView } from '@/components/activity/ActivitySearch';
import { ActivityTimeline } from '@/components/activity/ActivityTimeline';
import { queryClient } from '@/remote/query';
import type { ActivityPage, ActivitySearch } from '@axiboard/shared/activity-types';

// The filter by agent, over the real queries: what the computer answers, and what it is asked.

const mockAct = jest.fn<(method: string, params: [string, ActivitySearch]) => Promise<ActivityPage>>();
jest.mock('@/projects/queries', () => ({ act: (method: string, params: [string, ActivitySearch]) => mockAct(method, params) }));
jest.mock('@/store/connection', () => ({ useCapability: () => true, useConnection: (pick: (s: unknown) => unknown) => pick({ status: { state: 'online' } }) }));
jest.mock('react-native-keyboard-controller', () => jest.requireActual('react-native-keyboard-controller/jest'));
jest.mock('@/projects/open-session', () => ({ useOpenSession: () => jest.fn() }));

const AGENTS = [{ type: 'Explore', count: 2, errors: 1 }];
const found = action({ agent: 'a1', subagent: { type: 'Explore', task: null, model: null } });
const asked = () => mockAct.mock.calls.map(([, [, search]]) => search);
const mounted: ReturnType<typeof createRoot>[] = [];

const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });

async function show(element: React.ReactElement) {
  const renderer = createRoot();
  mounted.push(renderer);
  await act(async () => { renderer.render(<QueryClientProvider client={queryClient}>{element}</QueryClientProvider>); });
  await settle();
  return renderer;
}

const timeline = () => <ActivityTimeline project={project()} session={overview().sessions[0] ?? null} hasCost={false} onBack={jest.fn()} />;
const search = () => <ActivitySearchView project={project()} period="all" overview={overview()} onOpen={jest.fn()} signal={null} onSignal={jest.fn()} />;

beforeEach(() => {
  mockAct.mockReset();
  queryClient.clear();
});

afterEach(async () => {
  await act(async () => { for (const renderer of mounted.splice(0)) renderer.unmount(); });
  queryClient.clear();
});

describe.each([['timeline', timeline], ['search', search]])('the filter by agent in the %s', (_name, view) => {
  it('offers the types the computer counted, asks for the one picked and goes back to everyone', async () => {
    mockAct.mockImplementation(async (_method, [, { agentType }]) => ({ actions: agentType === ':main' ? [] : [found], more: false, agents: AGENTS }));
    const renderer = await show(view());
    expect(texts(renderer)).toEqual(expect.arrayContaining(['All', 'Main agent', 'Explore (2, 1 error)', 'Explore']));
    expect(await pressText(renderer, 'Main agent')).toBe(true);
    await settle();
    expect(asked().at(-1)?.agentType).toBe(':main');
    expect(texts(renderer)).toEqual(expect.arrayContaining(['No action matches.', 'Explore (2, 1 error)']));
    expect(await pressText(renderer, 'All')).toBe(true);
    await settle();
    expect(texts(renderer)).toContain('Explore');
  });

  it('is not there with a computer that does not know it, which is never sent the field', async () => {
    mockAct.mockResolvedValue({ actions: [action({ agent: 'a1' })], more: false });
    const renderer = await show(view());
    expect(texts(renderer)).toContain('subagent a1');
    expect(texts(renderer)).not.toContain('Main agent');
    expect(asked().every((one) => !('agentType' in one))).toBe(true);
  });
});
