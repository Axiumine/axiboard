// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act } from 'react';
import { describe, expect, it, jest } from '@jest/globals';
import { createRoot } from 'test-renderer';

import { QueueTab } from '@/components/project/tabs/QueueTab';
import type { Project } from '@/projects/model';

// A rejected commit offered as a trial: the Queue tab hands on the repository of the queue.

const mockTrial = jest.fn<(request: object) => void>();
const item = { id: 'e1', title: 'feat: cart', state: 'rejected', sender: 'api', branch: 'feat/cart', sessionId: null, since: null, blockedBy: null, failure: { reason: 'check-failed', summary: '', gate: 'check', failedTest: '', files: [], hasLog: false, retry: false } };
const mockState = { enabled: true, unsupported: null, repository: '/demo/shop/api', landing: 'approve', target: 'main', paused: false, drain: 'idle', problem: null, autoFixer: false, mainFolder: null, check: null, items: [item], sharedWith: [] };

jest.mock('@/components/agents/away/SaveAsTrialButton', () => ({ SaveAsTrialButton: ({ request }: { request: object }) => (mockTrial(request), null) }));
jest.mock('@tanstack/react-query', () => ({ useQuery: (options: { queryKey: unknown[] }) => ({ data: options.queryKey[0] === 'agent' || options.queryKey[0] === 'merge-queue-setup' ? undefined : mockState, refetch: () => {} }) }));
jest.mock('@expo/vector-icons/Ionicons', () => 'Ionicons');
jest.mock('react-native-keyboard-controller', () => jest.requireActual('react-native-keyboard-controller/jest'));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));
jest.mock('@/remote/query', () => ({ queryClient: { invalidateQueries: async () => {} } }));
jest.mock('@/store/connection', () => ({ useCapability: () => true, useConnection: () => true }));
jest.mock('@/projects/queries', () => ({ useMinute: () => 0, act: async () => {} }));
jest.mock('@/projects/open-session', () => ({ useOpenSession: () => () => {} }));
jest.mock('@/components/PullRefresh', () => ({ usePullRefresh: () => undefined }));
jest.mock('@/components/merge-queue/LiveDashboard', () => ({ LiveDashboardButton: () => null }));
jest.mock('@/components/project/useTabScroll', () => ({ useTabScroll: () => ({}) }));

describe('the Queue tab', () => {
  it("saves a rejected commit as a trial in the queue's repository, not in the project's folder", async () => {
    const renderer = createRoot();
    await act(async () => renderer.render(<QueueTab project={{ id: 'p', root: '/demo/shop', sessions: [], tracks: [] } as unknown as Project} />));
    expect(mockTrial).toHaveBeenLastCalledWith({ projectId: 'p', folder: '/demo/shop/api', head: 'feat/cart', title: 'feat: cart' });
    await act(async () => renderer.unmount());
  });
});
