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
const asked = () => mockAct.mock.calls.filter(([method]) => method !== 'get-dictation').map(([, [, search]]) => search);
const mounted: ReturnType<typeof createRoot>[] = [];

const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });

async function show(element: React.ReactElement) {
  const renderer = createRoot();
  mounted.push(renderer);
  await act(async () => {
    renderer.render(<QueryClientProvider client={queryClient}>{element}</QueryClientProvider>);
  });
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
  await act(async () => {
    for (const renderer of mounted.splice(0)) renderer.unmount();
  });
  queryClient.clear();
});

describe.each([
  ['timeline', timeline],
  ['search', search],
])('the filter by agent in the %s', (_name, view) => {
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

type Fiber = { memoizedProps?: { onValueChange?: (on: boolean) => void }; return: Fiber | null };

/** What turns "Only the errors" on: the host view of the switch has another handler, so it is found on the component above it. */
function errorsSwitch(renderer: ReturnType<typeof createRoot>) {
  const host = renderer.container.queryAll((node) => String(node.type).includes('Switch'))[0];
  for (let at = (host?.unstable_fiber ?? null) as Fiber | null; at; at = at.return) {
    if (at.memoizedProps?.onValueChange) return at.memoizedProps.onValueChange;
  }
  return undefined;
}

describe('the timeline while another filter has not answered yet', () => {
  const never = () => new Promise<ActivityPage>(() => {});
  const waiting = (renderer: ReturnType<typeof createRoot>) => renderer.container.queryAll((node) => node.type === 'ActivityIndicator').length;

  it('waits, with the agents to choose from, and shows nothing of the filter before', async () => {
    mockAct.mockImplementation((_method, [, { agentType, state }]) => (agentType === 'Explore' || state ? never() : Promise.resolve({ actions: agentType ? [] : [found], more: true, agents: AGENTS })));
    const renderer = await show(timeline());
    expect(waiting(renderer)).toBe(0);

    expect(await pressText(renderer, 'Main agent')).toBe(true);
    await settle();
    expect(texts(renderer)).toContain('No action matches.');
    expect(await pressText(renderer, 'Explore (2, 1 error)')).toBe(true);
    await settle();
    expect(texts(renderer)).toContain('Main agent');
    expect(texts(renderer)).not.toContain('No action matches.');
    expect(texts(renderer)).not.toContain('Show more');
    expect(waiting(renderer)).toBe(1);

    expect(await pressText(renderer, 'All')).toBe(true);
    await settle();
    expect(texts(renderer)).toContain('Explore');
    await act(async () => {
      errorsSwitch(renderer)?.(true);
    });
    await settle();
    expect(texts(renderer)).not.toContain('Explore');
    expect(texts(renderer)).not.toContain('Show more');
    expect(waiting(renderer)).toBe(1);
  });
});
