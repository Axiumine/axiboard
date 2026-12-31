// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act } from 'react';
import { beforeEach, expect, it, jest } from '@jest/globals';
import { createRoot } from 'test-renderer';

import type { Session } from '@/sessions/model';
import { SessionActions } from '../SessionActions';

type Option = { label: string; onPress: () => void };
let mockOptions: Option[] = [];
let mockState: unknown;
const mockRequest = jest.fn<(method: string, params: unknown[]) => Promise<unknown>>(async () => ({ sessionId: 'forked' }));
const mockOpen = jest.fn<(id: string) => void>();
const mockCopy = jest.fn<(text: string) => Promise<boolean>>(async () => true);

jest.mock('../Sheet', () => ({
  Sheet: ({ options }: { options: Option[] }) => {
    if (options.length) mockOptions = options;
    return null;
  },
}));
jest.mock('../TextPrompt', () => ({ TextPrompt: () => null }));
jest.mock('../session-extras/useSessionExtras', () => ({ useSessionExtras: () => ({ options: [], dialogs: null }) }));
jest.mock('@tanstack/react-query', () => ({ useQuery: () => ({}) }));
jest.mock('expo-clipboard', () => ({ setStringAsync: (text: string) => mockCopy(text) }));
jest.mock('@/projects/open-session', () => ({ useOpenSession: () => (id: string) => mockOpen(id) }));
jest.mock('@/sessions/refresh', () => ({ refreshSessionLists: () => {} }));
jest.mock('@/windows/open', () => ({ useCanOpenWindows: () => false }));
jest.mock('@/windows/session-windows', () => ({ openSessionWindow: () => {} }));
jest.mock('@/sessions/model', () => ({ ...jest.requireActual<object>('@/sessions/model'), sessionState: () => mockState }));
jest.mock('@/store/connection', () => ({
  request: (method: string, params: unknown[]) => mockRequest(method, params),
  useConnection: Object.assign((select: (state: unknown) => unknown) => select({ live: {}, notices: { ready: new Set() } }), { getState: () => ({ refreshLive: async () => {} }) }),
}));

const session = { sessionId: 'abc', summary: 'Fix it' } as Session;

async function show(value: Partial<Session> = {}) {
  await act(async () => {
    createRoot().render(<SessionActions session={{ ...session, ...value }} onClose={() => {}} />);
  });
}
const option = (label: string) => mockOptions.find((o) => o.label === label);

beforeEach(() => {
  mockState = 'idle';
  mockRequest.mockClear();
});

it("copies the session's id", async () => {
  await show();
  await act(async () => option('Copy session ID')?.onPress());
  expect(mockCopy).toHaveBeenCalledWith('abc');
  expect(option('Fork')).toBeUndefined();
});

it('forks a running session and shows the new one', async () => {
  mockState = 'busy';
  await show();
  await act(async () => option('Fork')?.onPress());
  expect(mockRequest).toHaveBeenCalledWith('launch-session', [{ mode: 'fork', sessionId: 'abc' }]);
  expect(mockOpen).toHaveBeenCalledWith('forked');
});

it('offers no fork to a terminal, nor to a CLI that cannot', async () => {
  mockState = 'busy';
  await show({ type: 'terminal' });
  expect(option('Fork')).toBeUndefined();
  await show({ runtime: 'opencode' });
  expect(option('Fork')).toBeUndefined();
});
