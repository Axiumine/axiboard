// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act } from 'react';
import { jest } from '@jest/globals';
import { QueryClientProvider } from '@tanstack/react-query';
import { createRoot } from 'test-renderer';

import { queryClient } from '@/remote/query';
import type { RemoteAgent } from '@axiboard/shared/remote/dto-agents';

// A made-up computer for the tests of the agents' views: what it can do, what it answers, and what it was asked. A test
// puts it in place of the connection with
//   jest.mock('@/store/connection', () => jest.requireActual<typeof import('@/agents/testing/desktop')>('@/agents/testing/desktop').connection);

type Answer = (params: any[]) => unknown;

export const desktop = {
  methods: new Set<string>(),
  answers: {} as Record<string, Answer>,
  state: { status: { state: 'online' }, desktop: { deviceId: 'd' } as object | null, loaded: true, live: {}, notices: { ready: new Set<string>(), attention: new Set<string>() }, offlineSince: null as number | null, refreshLive: jest.fn(async () => {}) },
};

export const request = jest.fn(async (method: string, params: unknown[] = []) => {
  const answer = desktop.answers[method];
  if (!answer) throw new Error(`The computer has no answer for ${method}`);
  return answer(params as any[]);
});

/** What the computer was asked with `method`: the parameters of each call. */
export const asked = (method: string): unknown[][] => request.mock.calls.filter((call) => call[0] === method).map((call) => call[1] as unknown[]);

const useConnection = Object.assign((pick: (state: typeof desktop.state) => unknown) => pick(desktop.state), { getState: () => desktop.state });

/** The exports of @/store/connection the views read. */
export const connection = { request, useConnection, useCapability: (method: string) => desktop.methods.has(method) };

export const agent = (id: string, over: Partial<RemoteAgent> = {}): RemoteAgent => ({ id, name: `Agent ${id}`, slug: id, role: '', cli: 'claude', icon: 'search', color: 'blue', running: 0, ...over });

/** A computer with every method of the agents, two of them, and no default. */
export function newDesktop(): void {
  desktop.methods = new Set(['get-agents', 'get-agent-page', 'get-agent-defaults', 'check-agent-start']);
  desktop.answers = {
    'get-agents': () => ({ agents: [agent('a1', { name: 'Reviewer' }), agent('a2', { name: 'Night triage', cli: 'codex' })] }),
    'get-agent-defaults': () => ({ project: null, tracks: {} }),
    'check-agent-start': () => ({ ok: true, cli: 'claude', billing: 'unknown', problems: [], notes: [] }),
  };
  desktop.state.status = { state: 'online' };
  desktop.state.desktop = { deviceId: 'd' };
  desktop.state.loaded = true;
  desktop.state.offlineSince = null;
  desktop.state.refreshLive.mockClear();
  request.mockClear();
  queryClient.setDefaultOptions({ queries: { staleTime: Infinity, retry: false, gcTime: Infinity } });
  queryClient.clear();
}

type Renderer = ReturnType<typeof createRoot>;
const mounted: Renderer[] = [];

/** Lets the answers arrive and what they lead to be drawn. */
export async function settle(): Promise<void> {
  for (let turn = 0; turn < 6; turn++)
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
}

const inApp = (element: React.ReactElement) => <QueryClientProvider client={queryClient}>{element}</QueryClientProvider>;

export async function show(element: React.ReactElement): Promise<Renderer & { again(next: React.ReactElement): Promise<void> }> {
  const renderer = createRoot();
  mounted.push(renderer);
  await act(async () => {
    renderer.render(inApp(element));
  });
  await settle();
  const again = async (next: React.ReactElement) => {
    await act(async () => {
      renderer.render(inApp(next));
    });
    await settle();
  };
  return Object.assign(renderer, { again });
}

/** A hook on its own: `current` is what it gave last. */
export async function hook<T>(use: () => T): Promise<{ current: T; again(): Promise<void> }> {
  const out = { current: undefined as T, again: async () => {} };
  function Probe({ turn }: { turn: number }) {
    out.current = use();
    return turn < 0 ? null : null;
  }
  let turn = 0;
  const renderer = await show(<Probe turn={turn} />);
  out.again = () => renderer.again(<Probe turn={++turn} />);
  return out;
}

export async function unmountAll(): Promise<void> {
  await act(async () => {
    for (const renderer of mounted.splice(0)) renderer.unmount();
  });
  queryClient.clear();
}
